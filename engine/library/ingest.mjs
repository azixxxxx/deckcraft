import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { resolveChromeExecutable } from '../compiler/capture.mjs';
import {
  apcaContrast,
  BANNED_DISPLAY_FONTS,
  getUserLibraryDir,
  hexToOklch,
  loadFontsRegistry,
  loadVisualWorlds,
  repairContrastHex,
  rgbToHex,
  validateWorldGenome,
} from '../compiler/resolve-world.mjs';
import { resolveSofficePath } from '../qa/contact-sheet.mjs';
import { compilePatternSkeleton } from './blueprint.mjs';
import { loadKnowledgeStore } from './store.mjs';

const execFileAsync = promisify(execFile);

function cosineSim(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const den = Math.sqrt(na) * Math.sqrt(nb);
  return den > 0 ? dot / den : 0;
}

export async function extractPptxThemePeek(pptxPath) {
  const buf = await fs.readFile(pptxPath);
  const zip = await JSZip.loadAsync(buf);
  const themeEntry = zip.file('ppt/theme/theme1.xml');
  const out = { colors: {}, fonts: {} };
  if (!themeEntry) return out;
  const xml = await themeEntry.async('string');

  const tagExtract = (tag) => {
    const m = xml.match(new RegExp(`<a:${tag}[^>]*>[\\s\\S]*?<a:srgbClr\\s+val="([0-9A-Fa-f]{6})"`, 'i'));
    return m ? `#${m[1].toUpperCase()}` : null;
  };
  for (const k of ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4']) {
    const c = tagExtract(k);
    if (c) out.colors[k] = c;
  }
  const majorM = xml.match(/<a:majorFont>[\s\S]*?<a:latin\s+typeface="([^"]+)"/i);
  const minorM = xml.match(/<a:minorFont>[\s\S]*?<a:latin\s+typeface="([^"]+)"/i);
  if (majorM) out.fonts.display = majorM[1];
  if (minorM) out.fonts.body = minorM[1];
  return out;
}

async function analyzeImageColorsAndInk(pngPath) {
  const { data, info } = await sharp(pngPath)
    .resize(96, 54, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;

  // Sample perimeter pixels to estimate canvas background (L0)
  const bgSamples = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < 4 || x >= w - 4 || y < 3 || y >= h - 3) {
        const i = (y * w + x) * 3;
        bgSamples.push([data[i], data[i + 1], data[i + 2]]);
      }
    }
  }
  bgSamples.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
  const midBg = bgSamples[Math.floor(bgSamples.length * 0.5)] || [245, 245, 245];
  const bgHex = rgbToHex({ r: midBg[0], g: midBg[1], b: midBg[2] });
  const bgOklch = hexToOklch(bgHex);
  const polarity = bgOklch.L < 0.42 ? 'dark' : bgOklch.C > 0.04 ? 'tinted' : 'light';

  // Find saturated accent pixels that stand apart from background
  const accentCandidates = [];
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const hex = rgbToHex({ r, g, b });
    const lch = hexToOklch(hex);
    if (lch.C >= 0.09 && Math.abs(apcaContrast(hex, bgHex)) >= 36) {
      accentCandidates.push({ hex, score: lch.C * Math.abs(apcaContrast(hex, bgHex)) });
    }
  }
  accentCandidates.sort((a, b) => b.score - a.score);
  const accentHex = repairContrastHex(
    accentCandidates[0]?.hex || (polarity === 'dark' ? '#6EE7F8' : '#1E5AA8'),
    bgHex,
    50
  );

  // Build 32x18 luminance-centered ink vector for deduplication clustering
  const { data: gData } = await sharp(pngPath)
    .resize(32, 18, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let sum = 0;
  for (let i = 0; i < gData.length; i++) sum += gData[i];
  const mean = sum / gData.length;
  const inkVec = new Float64Array(gData.length);
  for (let i = 0; i < gData.length; i++) inkVec[i] = Math.abs(gData[i] - mean);

  return { bgHex, accentHex, polarity, inkVec };
}

function mapFontSafe(rawFont, role, fontsRegistry) {
  const fam = String(rawFont || '').trim();
  const eq = fontsRegistry.proprietaryEquivalents?.[fam];
  const candidate = eq || fam;
  if (candidate && fontsRegistry.fonts?.[candidate] && !BANNED_DISPLAY_FONTS.has(candidate.toLowerCase())) {
    return candidate;
  }
  if (role === 'display') return 'Golos Text';
  if (role === 'mono') return 'IBM Plex Mono';
  return 'Onest';
}

export async function sanitizeDistilledDna(rawDna, opts = {}) {
  const fontsRegistry = await loadFontsRegistry();
  const worldsMeta = await loadVisualWorlds();

  // Strip potentially copied text / URLs / embedded images anywhere in the payload
  const serialized = JSON.stringify(rawDna || {});
  if (/data:image\//i.test(serialized)) {
    throw new Error('Sanitizer rejected embedded data:image URI in distilled DNA');
  }

  const wRaw = rawDna.world || rawDna;
  const rawPal = wRaw.palette || {};
  const bgHex = repairContrastHex(rawPal.bg || '#F5F4F0', '#111111', 10) === '#111111' ? '#F5F4F0' : (rawPal.bg || '#F5F4F0');
  const isDark = hexToOklch(bgHex).L < 0.42;

  const surfSolid = rawPal.surfaceSolid || (isDark ? '#191E28' : '#E7E4DC');
  const fgHex = repairContrastHex(rawPal.fg || (isDark ? '#F4F5F8' : '#141518'), bgHex, 85);
  let mutedHex = repairContrastHex(rawPal.muted || (isDark ? '#B2BAC6' : '#525760'), bgHex, 60);
  mutedHex = repairContrastHex(mutedHex, surfSolid, 58);
  const accentHex = repairContrastHex(rawPal.accent || (isDark ? '#6EE7F8' : '#B83B1D'), bgHex, 52);
  const accent2Hex = repairContrastHex(rawPal.accent2 || (isDark ? '#F59E0B' : '#1D4E56'), bgHex, 48);
  const chartBase = rawPal.chartBase || (isDark ? '#4E586B' : '#8C8980');

  const slug = String(wRaw.id || opts.id || 'ingested-world')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'ingested-world';

  const displayFont = mapFontSafe(wRaw.fonts?.display, 'display', fontsRegistry);
  const bodyFont = mapFontSafe(wRaw.fonts?.body, 'body', fontsRegistry);
  const monoFont = mapFontSafe(wRaw.fonts?.mono, 'mono', fontsRegistry);

  const chromeGrammar = worldsMeta.chromeGrammars?.[wRaw.chromeGrammar] ? wRaw.chromeGrammar : 'editorial-hairline';
  // Check forbidden serif + pill overlap automatically
  const cleanChrome =
    chromeGrammar === 'optical-pill' &&
    ['Oranienbaum', 'Prata', 'Forum', 'Yeseva One', 'Bona Nova'].includes(displayFont)
      ? 'soft-dossier'
      : chromeGrammar;

  const sanitizedWorld = {
    id: slug,
    name: String(wRaw.name || slug).slice(0, 48),
    group: 'ingested',
    basePack: wRaw.basePack || (isDark ? 'spatial-dark-3d' : 'editorial-swiss'),
    polarity: isDark ? 'dark' : hexToOklch(bgHex).C > 0.04 ? 'tinted' : 'light',
    surfaceMaterial: wRaw.surfaceMaterial || (isDark ? 'cinema-obsidian' : 'matte-paper'),
    chromeGrammar: cleanChrome,
    motif: wRaw.motif || 'minimal-lineart',
    coverSignature: wRaw.coverSignature || 'magazine-asymmetric',
    genres: Array.isArray(wRaw.genres) && wRaw.genres.length ? wRaw.genres.slice(0, 6) : ['strategy', 'editorial'],
    registers: ['pitch', 'boardroom'],
    typicality: 0.15,
    references: ['Distilled via deckcraft ingest'],
    palette: {
      bg: bgHex,
      surface: rawPal.surface || surfSolid,
      surfaceSolid: surfSolid,
      fg: fgHex,
      muted: mutedHex,
      accent: accentHex,
      accent2: accent2Hex,
      chartBase,
      border: isDark ? 'rgba(244,245,248,0.16)' : 'rgba(20,21,24,0.16)',
      guide: isDark ? 'rgba(244,245,248,0.14)' : 'rgba(20,21,24,0.14)',
      chartScale: [chartBase, accentHex, accent2Hex, mutedHex],
    },
    fonts: {
      display: displayFont,
      body: bodyFont,
      mono: monoFont,
      displayWeight: Number(wRaw.fonts?.displayWeight) || 700,
      displayTracking: wRaw.fonts?.displayTracking || '-0.02em',
    },
    featureVec: [
      isDark ? 0.08 : 0.9,
      hexToOklch(bgHex).C * 3,
      cleanChrome === 'optical-pill' ? 0.8 : 0.1,
      cleanChrome === 'razor-0' ? 0.9 : 0.2,
      0.5,
      0.2,
      0.6,
      0.6,
      0.5,
      0.3,
      0.3,
      0.7,
      0.5,
      0.5,
      0.5,
      0.4,
    ],
    nb3PromptSuffix: `Cohesive aesthetic based on ${bgHex} background with ${accentHex} focal accents and ${accent2Hex} secondary tone, clean studio lighting, zero text.`,
  };

  const worldCheck = validateWorldGenome(sanitizedWorld, worldsMeta, fontsRegistry, { lang: 'ru' });
  if (!worldCheck.ok) {
    throw new Error(`Sanitized world failed verification: ${worldCheck.errors.join('; ')}`);
  }

  // Sanitize any distilled blueprints (ensure zero raw copy/URLs/emails + valid 12-col spans)
  const rawPatterns = Array.isArray(rawDna.blueprints || rawDna.patterns) ? (rawDna.blueprints || rawDna.patterns) : [];
  const sanitizedPatterns = [];
  for (let idx = 0; idx < rawPatterns.length; idx++) {
    const p = rawPatterns[idx];
    if (!p?.geometry || !p?.grid) continue;
    const patText = JSON.stringify(p);
    if (/(https?:\/\/|@|mailto:)/i.test(patText)) continue;
    const pat = {
      id: String(p.id || `ING-${slug.slice(0, 6).toUpperCase()}-${idx + 1}`),
      name: String(p.name || `Distilled Layout ${idx + 1}`).replace(/[^\w\s\-/()+]/g, '').slice(0, 48),
      category: p.category || 'evidence',
      grid: p.grid === 'G8' ? 'G8' : 'Ff',
      geometry: p.geometry,
      dgs: `${p.id || `ING-${idx + 1}`}|${p.grid || 'Ff'}|${p.geometry}|${p.densKey || 'ed'}|T3-T4|L,D|b1|${p.topo || 'SPLIT-H'}`,
      densities: Array.isArray(p.densities) && p.densities.length ? p.densities : ['editorial', 'structured'],
      scaleRange: p.scaleRange || 'T3-T4',
      poles: Array.isArray(p.poles) ? p.poles : ['L', 'D'],
      maxbox: p.maxbox || 'b1',
      topo: p.topo || 'SPLIT-H',
      colSig: p.colSig || '7:5',
      dom: p.dom || 'CHART',
      ruSafe: p.ruSafe !== false,
      enWords: p.enWords || [45, 130],
      ruWords: p.ruWords || [35, 110],
      whenToUse: String(p.whenToUse || 'Distilled geometric template').slice(0, 110),
      asciiMap: p.asciiMap || '+---------+-------+\n| ZONE A  | ZONE B|\n+---------+-------+',
    };
    const skeleton = compilePatternSkeleton(pat, 'ru');
    if (skeleton.includes('class="dc-slide"')) {
      sanitizedPatterns.push(pat);
    }
  }

  return {
    world: sanitizedWorld,
    patterns: sanitizedPatterns,
  };
}

export async function runIngest(input, opts = {}) {
  const visionMode = opts.vision || (opts.commit ? 'commit' : 'prompt-pack');
  const scope = opts.scope === 'repo' ? 'repo' : 'user';
  const fontsRegistry = await loadFontsRegistry();

  // Direct commit path (--commit dna.json)
  if (opts.commit) {
    const rawDna = JSON.parse(await fs.readFile(path.resolve(opts.commit), 'utf8'));
    const clean = await sanitizeDistilledDna(rawDna, opts);

    if (opts.verify) {
      await loadKnowledgeStore();
    }

    const baseDir =
      scope === 'repo'
        ? path.join(path.resolve(opts.repoRoot || process.cwd()), 'knowledge', 'ingested')
        : getUserLibraryDir();
    const worldsDir = scope === 'repo' ? baseDir : path.join(baseDir, 'worlds');
    const bpDir = scope === 'repo' ? baseDir : path.join(baseDir, 'blueprints');
    await fs.mkdir(worldsDir, { recursive: true });
    await fs.mkdir(bpDir, { recursive: true });

    const worldPath = path.join(worldsDir, `${clean.world.id}.json`);
    await fs.writeFile(worldPath, JSON.stringify(clean.world, null, 2) + '\n', 'utf8');

    let bpPath = null;
    if (clean.patterns.length > 0) {
      bpPath = path.join(bpDir, `${clean.world.id}-blueprints.json`);
      await fs.writeFile(bpPath, JSON.stringify({ patterns: clean.patterns }, null, 2) + '\n', 'utf8');
    }

    return {
      status: 'committed',
      scope,
      worldId: clean.world.id,
      worldPath,
      patternsCommitted: clean.patterns.length,
      blueprintsPath: bpPath,
    };
  }

  if (!input) {
    throw new Error('Usage: deckcraft ingest <path.pdf|path.pptx|url|dir> | --commit <dna.json>');
  }

  const isUrl = /^https?:\/\//i.test(input);
  const absInput = isUrl ? input : path.resolve(input);
  const slug = path.basename(absInput, path.extname(absInput)).toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'deck';
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dc-ingest-'));

  try {
    let slideImages = [];
    let pptxTheme = null;

    if (isUrl) {
      const browser = await chromium.launch({
        executablePath: await resolveChromeExecutable(),
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
      });
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
        await page.goto(absInput, { waitUntil: 'networkidle', timeout: 30000 });
        for (let i = 0; i < 6; i++) {
          const shotPath = path.join(tmpDir, `url-${String(i + 1).padStart(2, '0')}.png`);
          await page.screenshot({ path: shotPath });
          slideImages.push(shotPath);
          const scrolled = await page.evaluate(() => {
            const before = window.scrollY;
            window.scrollBy(0, window.innerHeight);
            return window.scrollY > before;
          });
          if (!scrolled) break;
          await page.waitForTimeout(300);
        }
      } finally {
        await browser.close();
      }
    } else {
      const stat = await fs.stat(absInput);
      if (stat.isDirectory()) {
        const entries = (await fs.readdir(absInput))
          .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
          .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
        slideImages = entries.map((f) => path.join(absInput, f));
      } else if (/\.pdf$/i.test(absInput)) {
        await execFileAsync('pdftoppm', ['-png', '-r', '130', absInput, path.join(tmpDir, 'page')]);
        const entries = (await fs.readdir(tmpDir))
          .filter((f) => f.endsWith('.png'))
          .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
        slideImages = entries.map((f) => path.join(tmpDir, f));
      } else if (/\.pptx$/i.test(absInput)) {
        pptxTheme = await extractPptxThemePeek(absInput);
        const soffice = await resolveSofficePath();
        if (soffice) {
          const pdfOutDir = path.join(tmpDir, 'lo');
          await fs.mkdir(pdfOutDir, { recursive: true });
          await execFileAsync(soffice, ['--headless', '--convert-to', 'pdf', '--outdir', pdfOutDir, absInput]);
          const loFiles = await fs.readdir(pdfOutDir);
          const pdfFile = loFiles.find((f) => f.endsWith('.pdf'));
          if (pdfFile) {
            await execFileAsync('pdftoppm', ['-png', '-r', '130', path.join(pdfOutDir, pdfFile), path.join(tmpDir, 'page')]);
            const entries = (await fs.readdir(tmpDir))
              .filter((f) => f.endsWith('.png'))
              .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
            slideImages = entries.map((f) => path.join(tmpDir, f));
          }
        }
      }
    }

    // Stage 2: Analyze palette, polarity & cluster unique slide compositions
    const analyzed = [];
    for (let i = 0; i < slideImages.length; i++) {
      const info = await analyzeImageColorsAndInk(slideImages[i]);
      analyzed.push({ index: i + 1, path: slideImages[i], ...info });
    }

    const clusters = [];
    for (const item of analyzed) {
      const dup = clusters.some((c) => cosineSim(item.inkVec, c.inkVec) > 0.91);
      if (!dup) clusters.push(item);
      if (clusters.length >= 12) break;
    }

    const dominant = clusters[0] || analyzed[0] || { bgHex: '#F5F4F0', accentHex: '#1D4ED8', polarity: 'light' };
    const prefillBg = pptxTheme?.colors?.lt1 || dominant.bgHex;
    const prefillAccent = pptxTheme?.colors?.accent1 || dominant.accentHex;
    const isDark = hexToOklch(prefillBg).L < 0.42;

    const draftDna = {
      world: {
        id: `${slug}-world`,
        name: slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        basePack: isDark ? 'spatial-dark-3d' : 'editorial-swiss',
        chromeGrammar: 'editorial-hairline',
        coverSignature: 'magazine-asymmetric',
        genres: ['editorial', 'strategy'],
        palette: {
          bg: prefillBg,
          fg: isDark ? '#F4F5F8' : '#141518',
          muted: isDark ? '#B2BAC6' : '#525760',
          accent: prefillAccent,
          accent2: pptxTheme?.colors?.accent2 || (isDark ? '#F59E0B' : '#1D4E56'),
        },
        fonts: {
          display: mapFontSafe(pptxTheme?.fonts?.display, 'display', fontsRegistry),
          body: mapFontSafe(pptxTheme?.fonts?.body, 'body', fontsRegistry),
          mono: 'IBM Plex Mono',
        },
      },
      rhythmObserved: analyzed.map((a) => `${a.index}:${a.polarity}`),
      blueprints: [],
    };

    // Persist clean numbered contact sheet of unique clusters (never raw source text)
    const outCacheDir = path.join(os.homedir(), '.cache', 'deckcraft', 'ingest', slug);
    await fs.mkdir(outCacheDir, { recursive: true });
    let sheetPath = null;
    if (clusters.length > 0) {
      const cols = Math.min(3, clusters.length);
      const rows = Math.ceil(clusters.length / cols);
      const cellW = 480;
      const cellH = 270;
      const tiles = await Promise.all(
        clusters.map(async (cl, idx) => {
          const buf = await sharp(cl.path).resize(cellW, cellH, { fit: 'contain', background: '#141518' }).png().toBuffer();
          return { input: buf, left: (idx % cols) * cellW, top: Math.floor(idx / cols) * cellH };
        })
      );
      sheetPath = path.join(outCacheDir, 'clusters-sheet.png');
      await sharp({
        create: { width: cols * cellW, height: rows * cellH, channels: 4, background: '#111216' },
      })
        .composite(tiles)
        .png()
        .toFile(sheetPath);
    }

    const draftPath = path.join(outCacheDir, 'dna.draft.json');
    await fs.writeFile(draftPath, JSON.stringify(draftDna, null, 2) + '\n', 'utf8');

    // Auto-commit deterministic draft when running in openrouter or --auto-draft
    if (visionMode === 'openrouter' && process.env.OPENROUTER_API_KEY && sheetPath) {
      const b64 = (await fs.readFile(sheetPath)).toString('base64');
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: opts.model || 'google/gemini-2.5-flash',
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: `Extract ONLY abstract design DNA (zero source words, zero brand names, zero URLs) matching this JSON draft: ${JSON.stringify(draftDna)}. Fill blueprints[] with DGS-1 patterns ({id, name, category, grid:"Ff"|"G8", geometry, colSig, topo, dom}) where Ff bands sum strictly to 12.`,
                },
                { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
              ],
            },
          ],
        }),
      });
      if (resp.ok) {
        const json = await resp.json();
        const rawText = json.choices?.[0]?.message?.content || '{}';
        const parsed = JSON.parse(rawText);
        const merged = { ...draftDna, ...parsed, world: { ...draftDna.world, ...(parsed.world || {}) } };
        await fs.writeFile(draftPath, JSON.stringify(merged, null, 2) + '\n', 'utf8');
      }
    }

    return {
      status: 'prompt-pack-ready',
      totalPagesAnalyzed: analyzed.length,
      uniqueClusters: clusters.length,
      pptxThemePeek: pptxTheme,
      clustersSheetPath: sheetPath,
      draftDnaPath: draftPath,
      nextCommand: `deckcraft ingest --commit "${draftPath}" --scope ${scope} --verify`,
      visionInstruction:
        'Inspect clustersSheetPath with read_file, refine palette/fonts/chromeGrammar and add abstract DGS-1 patterns into draftDnaPath (zero copied text), then run nextCommand.',
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}
