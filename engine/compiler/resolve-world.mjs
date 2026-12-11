import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const BANNED_DISPLAY_FONTS = new Set([
  'inter',
  'space grotesk',
  'playfair display',
  'fraunces',
  'cormorant',
  'syne',
]);

export function getUserLibraryDir() {
  if (process.env.DECKCRAFT_LIBRARY_DIR) {
    return path.resolve(process.env.DECKCRAFT_LIBRARY_DIR);
  }
  const home = os.homedir() || process.env.HOME || process.env.USERPROFILE || '';
  return path.join(home, '.config', 'deckcraft', 'library');
}

export function getFontsCacheDir() {
  if (process.env.DECKCRAFT_FONTS_DIR) {
    return path.resolve(process.env.DECKCRAFT_FONTS_DIR);
  }
  const home = os.homedir() || process.env.HOME || process.env.USERPROFILE || '';
  return path.join(home, '.cache', 'deckcraft', 'fonts');
}

export function parseHexColor(hex) {
  const raw = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) {
    return {
      r: parseInt(raw[0] + raw[0], 16),
      g: parseInt(raw[1] + raw[1], 16),
      b: parseInt(raw[2] + raw[2], 16),
      a: 1,
    };
  }
  if (/^[0-9a-f]{6}$/i.test(raw)) {
    return {
      r: parseInt(raw.slice(0, 2), 16),
      g: parseInt(raw.slice(2, 4), 16),
      b: parseInt(raw.slice(4, 6), 16),
      a: 1,
    };
  }
  return null;
}

export function rgbToHex({ r, g, b }) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0').toUpperCase())
      .join('')
  );
}

function parseColorAny(str, fallbackBgHex = '#FFFFFF') {
  const hex = parseHexColor(str);
  if (hex) return hex;
  const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/i);
  if (!m) return null;
  const fg = {
    r: parseInt(m[1], 10),
    g: parseInt(m[2], 10),
    b: parseInt(m[3], 10),
    a: m[4] !== undefined ? parseFloat(m[4]) : 1,
  };
  if (fg.a < 1) {
    const bg = parseHexColor(fallbackBgHex) || { r: 255, g: 255, b: 255, a: 1 };
    return {
      r: bg.r * (1 - fg.a) + fg.r * fg.a,
      g: bg.g * (1 - fg.a) + fg.g * fg.a,
      b: bg.b * (1 - fg.a) + fg.b * fg.a,
      a: 1,
    };
  }
  return fg;
}

function srgbToY(rgb) {
  const lin = (c) => Math.pow(Math.max(0, Math.min(255, c)) / 255, 2.4);
  return 0.2126729 * lin(rgb.r) + 0.7151522 * lin(rgb.g) + 0.072175 * lin(rgb.b);
}

export function apcaContrast(txtColor, bgColor) {
  const bgRgb = parseColorAny(bgColor) || { r: 255, g: 255, b: 255, a: 1 };
  const txtRgb = parseColorAny(txtColor, bgColor) || { r: 0, g: 0, b: 0, a: 1 };
  let Ytxt = srgbToY(txtRgb);
  let Ybg = srgbToY(bgRgb);
  if (Ytxt < 0.022) Ytxt += Math.pow(0.022 - Ytxt, 1.414);
  if (Ybg < 0.022) Ybg += Math.pow(0.022 - Ybg, 1.414);
  if (Math.abs(Ybg - Ytxt) < 0.0005) return 0;
  if (Ybg > Ytxt) {
    const sapc = (Math.pow(Ybg, 0.56) - Math.pow(Ytxt, 0.57)) * 1.14;
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  }
  const sapc = (Math.pow(Ybg, 0.65) - Math.pow(Ytxt, 0.62)) * 1.14;
  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
}

function srgbChannelToLinear(c) {
  const v = Math.max(0, Math.min(255, c)) / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgbChannel(v) {
  const clamped = Math.max(0, Math.min(1, v));
  const srgb = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(255, srgb * 255)));
}

export function hexToOklch(hex) {
  const rgb = parseHexColor(hex);
  if (!rgb) return { L: 0.5, C: 0, H: 0 };
  const r = srgbChannelToLinear(rgb.r);
  const g = srgbChannelToLinear(rgb.g);
  const b = srgbChannelToLinear(rgb.b);

  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bk = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;

  const C = Math.sqrt(a * a + bk * bk);
  let H = (Math.atan2(bk, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { L, C, H };
}

export function oklchToHex({ L, C, H }) {
  const hRad = (H * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const bk = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * bk;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * bk;
  const s_ = L - 0.0894841775 * a - 1.291485548 * bk;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return rgbToHex({
    r: linearToSrgbChannel(r),
    g: linearToSrgbChannel(g),
    b: linearToSrgbChannel(b),
  });
}

export function oklchDistance(hexA, hexB) {
  const a = hexToOklch(hexA);
  const b = hexToOklch(hexB);
  const a1 = a.C * Math.cos((a.H * Math.PI) / 180);
  const b1 = a.C * Math.sin((a.H * Math.PI) / 180);
  const a2 = b.C * Math.cos((b.H * Math.PI) / 180);
  const b2 = b.C * Math.sin((b.H * Math.PI) / 180);
  const dL = a.L - b.L;
  const da = a1 - a2;
  const db = b1 - b2;
  return Math.sqrt(dL * dL + da * da + db * db);
}

export function repairContrastHex(fgHex, bgHex, minAbsLc = 60) {
  if (Math.abs(apcaContrast(fgHex, bgHex)) >= minAbsLc) return fgHex;
  const bgL = hexToOklch(bgHex).L;
  const fgOklch = hexToOklch(fgHex);
  const moveDarker = bgL > 0.5;
  let best = fgHex;
  for (let i = 1; i <= 40; i++) {
    const step = i * 0.022;
    const candidateL = moveDarker
      ? Math.max(0.06, fgOklch.L - step)
      : Math.min(0.97, fgOklch.L + step);
    const cand = oklchToHex({ L: candidateL, C: fgOklch.C, H: fgOklch.H });
    if (Math.abs(apcaContrast(cand, bgHex)) >= minAbsLc) {
      return cand;
    }
    best = cand;
  }
  return best;
}

export async function loadFontsRegistry() {
  const regPath = path.join(ENGINE_ROOT, 'packs', '_genome', 'fonts.json');
  const raw = await fs.readFile(regPath, 'utf8');
  return JSON.parse(raw);
}

export async function loadVisualWorlds() {
  const genomePath = path.join(ENGINE_ROOT, 'packs', '_genome', 'visual-worlds.json');
  const base = JSON.parse(await fs.readFile(genomePath, 'utf8'));

  // Merge user-ingested or custom worlds from user library
  const userWorldsDir = path.join(getUserLibraryDir(), 'worlds');
  const mergedWorlds = [...(base.worlds || [])];
  const byId = new Map(mergedWorlds.map((w, idx) => [w.id, idx]));

  try {
    const files = await fs.readdir(userWorldsDir);
    for (const file of files.sort()) {
      if (!file.endsWith('.json')) continue;
      try {
        const parsed = JSON.parse(await fs.readFile(path.join(userWorldsDir, file), 'utf8'));
        const list = Array.isArray(parsed.worlds) ? parsed.worlds : [parsed];
        for (const w of list) {
          if (!w?.id) continue;
          const userWorld = { ...w, source: 'user-library' };
          if (byId.has(w.id)) {
            mergedWorlds[byId.get(w.id)] = userWorld;
          } else {
            byId.set(w.id, mergedWorlds.length);
            mergedWorlds.push(userWorld);
          }
        }
      } catch {
        // Ignore malformed user world file
      }
    }
  } catch {
    // No user library worlds yet
  }

  return {
    ...base,
    worlds: mergedWorlds,
  };
}

export function validateWorldGenome(world, genomeMeta, fontsRegistry, opts = {}) {
  const errors = [];
  const warnings = [];
  const lang = String(opts.lang || 'en').toLowerCase();
  const isRu = lang.startsWith('ru');
  const fonts = world.fonts || {};
  const displayFont = String(fonts.display || '').trim();
  const bodyFont = String(fonts.body || '').trim();
  const monoFont = String(fonts.mono || '').trim();

  if (BANNED_DISPLAY_FONTS.has(displayFont.toLowerCase())) {
    errors.push(`Display font "${displayFont}" is in BANNED_DISPLAY_FONTS`);
  }
  if (BANNED_DISPLAY_FONTS.has(bodyFont.toLowerCase())) {
    errors.push(`Body font "${bodyFont}" is in BANNED_DISPLAY_FONTS`);
  }

  // Cyrillic check
  if (isRu && fontsRegistry?.fonts) {
    for (const [role, fam] of [
      ['display', displayFont],
      ['body', bodyFont],
      ['mono', monoFont],
    ]) {
      if (!fam) continue;
      const entry = fontsRegistry.fonts[fam];
      if (!entry) {
        warnings.push(`Font "${fam}" (${role}) is not registered in packs/_genome/fonts.json; cyrillic coverage unverified`);
      } else if (!entry.cyrillic) {
        errors.push(`Font "${fam}" (${role}) lacks verified cyrillic support required for lang=ru`);
      }
    }
  }

  // Compatibility guardrails
  for (const rule of genomeMeta?.incompatibilities || []) {
    const when = rule.when || {};
    if (Array.isArray(when.chromeGrammar) && when.chromeGrammar.includes(world.chromeGrammar)) {
      if (Array.isArray(rule.forbidDisplayFonts) && rule.forbidDisplayFonts.includes(displayFont)) {
        errors.push(
          `Incompatible combination: chromeGrammar="${world.chromeGrammar}" with display="${displayFont}". ${rule.reason || ''}`.trim()
        );
      }
    }
    if (Array.isArray(when.motif) && when.motif.includes(world.motif)) {
      if (Array.isArray(rule.forbidChromeGrammars) && rule.forbidChromeGrammars.includes(world.chromeGrammar)) {
        errors.push(
          `Incompatible combination: motif="${world.motif}" with chromeGrammar="${world.chromeGrammar}". ${rule.reason || ''}`.trim()
        );
      }
    }
  }

  // APCA contrast checks
  const pal = world.palette || {};
  if (pal.fg && pal.bg) {
    const lcFg = Math.abs(apcaContrast(pal.fg, pal.bg));
    if (lcFg < 80) {
      errors.push(`APCA contrast too low for fg(${pal.fg}) on bg(${pal.bg}): |Lc|=${lcFg.toFixed(1)} < 80`);
    }
  }
  if (pal.muted && pal.bg) {
    const lcMuted = Math.abs(apcaContrast(pal.muted, pal.bg));
    if (lcMuted < 58) {
      errors.push(`APCA contrast too low for muted(${pal.muted}) on bg(${pal.bg}): |Lc|=${lcMuted.toFixed(1)} < 58`);
    }
  }
  if (pal.muted && pal.surfaceSolid) {
    const lcMutedSurf = Math.abs(apcaContrast(pal.muted, pal.surfaceSolid));
    if (lcMutedSurf < 52) {
      errors.push(`APCA contrast too low for muted(${pal.muted}) on surfaceSolid(${pal.surfaceSolid}): |Lc|=${lcMutedSurf.toFixed(1)} < 52`);
    }
  }
  if (pal.accent && pal.bg) {
    const lcAccent = Math.abs(apcaContrast(pal.accent, pal.bg));
    if (lcAccent < 48) {
      errors.push(`APCA contrast too low for accent(${pal.accent}) on bg(${pal.bg}): |Lc|=${lcAccent.toFixed(1)} < 48`);
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

function buildFontStack(family, fontsRegistry, fallbackDefault) {
  const entry = fontsRegistry?.fonts?.[family];
  const fallbacks = entry?.fallbacks || [fallbackDefault];
  return [`"${family}"`, ...fallbacks].join(', ');
}

function buildFontFaceCss(families, fontsRegistry, cacheManifest) {
  if (!cacheManifest?.files) return '';
  const rules = [];
  for (const fam of new Set(families.filter(Boolean))) {
    const entry = fontsRegistry?.fonts?.[fam];
    const cached = cacheManifest.files[fam];
    if (!cached || !Array.isArray(cached) || cached.length === 0) continue;
    for (const variant of cached) {
      if (!variant?.path || !variant.weight) continue;
      const urlHref = pathToFileURL(variant.path).href;
      const gdiFace = entry?.gdiFonts?.[String(variant.weight)]?.face || fam;
      rules.push(`@font-face {
  font-family: "${fam}";
  src: local("${gdiFace}"), local("${fam}"), url("${urlHref}");
  font-weight: ${variant.weight};
  font-style: ${variant.style || 'normal'};
}`);
    }
  }
  return rules.join('\n');
}

function deriveSurfaceBgTone(bgHex, polarity) {
  const oklch = hexToOklch(bgHex);
  const targetL = polarity === 'dark' ? Math.min(0.28, oklch.L + 0.06) : Math.max(0.88, oklch.L - 0.04);
  return oklchToHex({ L: targetL, C: oklch.C * 0.85, H: oklch.H });
}

export async function resolveWorldForConfig(config = {}, pack = null, opts = {}) {
  const worldId = opts.world || config.world || null;
  if (!worldId) {
    return null;
  }

  const genomeMeta = await loadVisualWorlds();
  const fontsRegistry = await loadFontsRegistry();
  const baseWorld = genomeMeta.worlds.find((w) => w.id === worldId);
  if (!baseWorld) {
    throw new Error(`Unknown visual world "${worldId}". Run "deckcraft worlds" to see available worlds.`);
  }

  const dna = config.dna || {};
  const merged = structuredClone(baseWorld);

  if (dna.typography) {
    const pair = typeof dna.typography === 'string'
      ? genomeMeta.typographyPairs?.[dna.typography]
      : dna.typography;
    if (!pair) {
      throw new Error(`Unknown typography pairing "${dna.typography}"`);
    }
    merged.fonts = { ...merged.fonts, ...pair };
  }
  if (dna.chrome) {
    if (!genomeMeta.chromeGrammars?.[dna.chrome]) {
      throw new Error(`Unknown chromeGrammar "${dna.chrome}"`);
    }
    merged.chromeGrammar = dna.chrome;
  }
  if (dna.motif) merged.motif = dna.motif;
  if (dna.coverSignature) merged.coverSignature = dna.coverSignature;
  if (dna.palette && typeof dna.palette === 'object') {
    merged.palette = { ...merged.palette, ...dna.palette };
  }
  if (dna.accentOverride) {
    const repaired = repairContrastHex(dna.accentOverride, merged.palette.bg, 50);
    merged.palette.accent = repaired;
    if (Array.isArray(merged.palette.chartScale) && merged.palette.chartScale.length > 1) {
      merged.palette.chartScale = [
        merged.palette.chartScale[0],
        repaired,
        ...merged.palette.chartScale.slice(2),
      ];
    }
  }

  const check = validateWorldGenome(merged, genomeMeta, fontsRegistry, { lang: config.lang || 'en' });
  if (!check.ok && !opts.skipValidate) {
    throw new Error(`Invalid visual genome "${worldId}":\n- ${check.errors.join('\n- ')}`);
  }

  const chromeSpec = genomeMeta.chromeGrammars?.[merged.chromeGrammar] || genomeMeta.chromeGrammars['editorial-hairline'];
  const chartScale = Array.isArray(merged.palette.chartScale) && merged.palette.chartScale.length
    ? merged.palette.chartScale
    : [merged.palette.chartBase, merged.palette.accent, merged.palette.accent2, merged.palette.muted];

  let cacheManifest = null;
  try {
    const manifestRaw = await fs.readFile(path.join(getFontsCacheDir(), 'manifest.json'), 'utf8');
    cacheManifest = JSON.parse(manifestRaw);
  } catch {
    cacheManifest = null;
  }

  const displayFam = merged.fonts.display;
  const bodyFam = merged.fonts.body;
  const monoFam = merged.fonts.mono;
  const fontFaceCss = buildFontFaceCss([displayFam, bodyFam, monoFam], fontsRegistry, cacheManifest);

  const displayStack = buildFontStack(displayFam, fontsRegistry, 'sans-serif');
  const bodyStack = buildFontStack(bodyFam, fontsRegistry, 'sans-serif');
  const monoStack = buildFontStack(monoFam, fontsRegistry, 'monospace');

  const isDarkWorld = merged.polarity === 'dark';
  const invertedBg = isDarkWorld ? merged.palette.fg : merged.palette.fg;
  const invertedFg = isDarkWorld ? merged.palette.bg : merged.palette.bg;
  const invertedSurface = isDarkWorld ? '#FFFFFF' : 'rgba(255,255,255,0.08)';
  const invertedAccent = repairContrastHex(merged.palette.accent, invertedBg, 58);
  const invertedAccent2 = repairContrastHex(merged.palette.accent2 || merged.palette.accent, invertedBg, 52);
  const accentFg = Math.abs(apcaContrast('#FFFFFF', merged.palette.accent)) >= 55 ? '#FFFFFF' : '#111111';
  const focusBg = isDarkWorld ? 'rgba(255,255,255,0.09)' : deriveSurfaceBgTone(merged.palette.bg, merged.polarity);

  const seriesVars = chartScale
    .slice(0, 6)
    .map((c, idx) => `  --dc-chart-series-${idx + 1}: ${c};`)
    .join('\n');

  const worldCss = `${fontFaceCss ? fontFaceCss + '\n' : ''}:root {
  --dc-bg: ${merged.palette.bg};
  --dc-surface: ${merged.palette.surface};
  --dc-surface-solid: ${merged.palette.surfaceSolid};
  --dc-fg: ${merged.palette.fg};
  --dc-muted: ${merged.palette.muted};
  --dc-accent: ${merged.palette.accent};
  --dc-accent-2: ${merged.palette.accent2};
  --dc-border: ${merged.palette.border};
  --dc-guide: ${merged.palette.guide || merged.palette.border};
  --dc-lead-color: ${merged.palette.muted};
  --dc-focus-bg: ${focusBg};
  --dc-bg-gradient: ${merged.bgGradient || merged.palette.bg};
  --dc-chart-base: ${merged.palette.chartBase};
${seriesVars}
  --dc-chart-bar-radius: ${chromeSpec.chartBarRadius};
  --dc-chart-grid-style: ${chromeSpec.chartGridStyle};
  --dc-radius: ${chromeSpec.radius};
  --dc-radius-xs: ${chromeSpec.radiusXs};
  --dc-radius-sm: ${chromeSpec.radiusSm};
  --dc-radius-md: ${chromeSpec.radiusMd};
  --dc-radius-lg: ${chromeSpec.radiusLg};
  --dc-rule-weight: ${chromeSpec.ruleWeight};
  --dc-table-header-border: ${chromeSpec.tableHeaderBorder};
  --dc-font-display: ${displayStack};
  --dc-font-body: ${bodyStack};
  --dc-font-mono: ${monoStack};
  --dc-display-weight: ${merged.fonts.displayWeight || 700};
  --dc-display-tracking: ${merged.fonts.displayTracking || '-0.02em'};
}
.dc-slide {
  background: ${merged.bgGradient || 'var(--dc-bg)'};
  color: var(--dc-fg);
  font-family: var(--dc-font-body);
}
.dc-hero-title, .dc-title {
  font-family: var(--dc-font-display);
  font-weight: var(--dc-display-weight, 700);
  letter-spacing: var(--dc-display-tracking, -0.02em);
  color: var(--dc-fg);
}
.dc-kpi-num {
  font-family: var(--dc-font-display);
  line-height: 1.18;
  margin-bottom: 8px;
}
.dc-eyebrow, .dc-kicker {
  font-family: var(--dc-font-mono);
}
.dc-slide.is-inverted,
.dc-slide.is-dark {
  background: ${invertedBg};
  color: ${invertedFg};
  --dc-bg: ${invertedBg};
  --dc-surface: ${invertedSurface};
  --dc-surface-solid: ${isDarkWorld ? '#FFFFFF' : '#1E222A'};
  --dc-fg: ${invertedFg};
  --dc-muted: ${isDarkWorld ? '#525866' : 'rgba(255,255,255,0.72)'};
  --dc-lead-color: ${isDarkWorld ? '#525866' : 'rgba(255,255,255,0.72)'};
  --dc-accent: ${invertedAccent};
  --dc-accent-2: ${invertedAccent2};
  --dc-border: ${isDarkWorld ? 'rgba(17,17,17,0.16)' : 'rgba(255,255,255,0.20)'};
  --dc-guide: ${isDarkWorld ? 'rgba(17,17,17,0.16)' : 'rgba(255,255,255,0.18)'};
}
.dc-slide.is-inverted .dc-title,
.dc-slide.is-inverted .dc-hero-title,
.dc-slide.is-dark .dc-title,
.dc-slide.is-dark .dc-hero-title {
  color: ${invertedFg};
}
.dc-slide.is-accent-band,
.dc-slide.is-red {
  background: ${merged.palette.accent};
  color: ${accentFg};
  --dc-bg: ${merged.palette.accent};
  --dc-fg: ${accentFg};
  --dc-muted: ${accentFg === '#FFFFFF' ? 'rgba(255,255,255,0.82)' : 'rgba(17,17,17,0.78)'};
  --dc-border: ${accentFg === '#FFFFFF' ? 'rgba(255,255,255,0.28)' : 'rgba(17,17,17,0.22)'};
  --dc-guide: ${accentFg === '#FFFFFF' ? 'rgba(255,255,255,0.24)' : 'rgba(17,17,17,0.20)'};
}
.dc-slide.is-accent-band .dc-title,
.dc-slide.is-accent-band .dc-hero-title,
.dc-slide.is-red .dc-title,
.dc-slide.is-red .dc-hero-title {
  color: ${accentFg};
}`;

  const mergedGdiFonts = { ...(pack?.tokens?.gdiFonts || {}) };
  for (const fam of [displayFam, bodyFam, monoFam]) {
    if (fontsRegistry?.fonts?.[fam]?.gdiFonts) {
      mergedGdiFonts[fam] = fontsRegistry.fonts[fam].gdiFonts;
    }
  }

  const mergedTokens = pack
    ? {
        ...pack.tokens,
        worldId: merged.id,
        name: merged.name,
        visualRegister: config.visualRegister || merged.registers?.[0] || pack.tokens?.visualRegister,
        palette: {
          ...(pack.tokens?.palette || {}),
          ...merged.palette,
        },
        chartScale,
        chromeGrammar: merged.chromeGrammar,
        chartBarRadius: chromeSpec.chartBarRadius,
        fonts: {
          display: displayFam,
          body: bodyFam,
          mono: monoFam,
        },
        gdiFonts: mergedGdiFonts,
        lighting: {
          ...(pack.tokens?.lighting || {}),
          nb3PromptSuffix: merged.nb3PromptSuffix || pack.tokens?.lighting?.nb3PromptSuffix,
        },
      }
    : null;

  return {
    world: merged,
    chromeSpec,
    validation: check,
    worldCss,
    mergedTokens,
  };
}
