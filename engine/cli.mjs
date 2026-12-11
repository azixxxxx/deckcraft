#!/usr/bin/env node
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { inspectAndCutout } from './assets/cutout.mjs';
import { planAssets } from './assets/plan.mjs';
import { syncAssets } from './assets/sync.mjs';
import { assembleCaptureHtml, ENGINE_ROOT, loadDeckConfig, loadPack } from './compiler/assemble.mjs';
import { CHROME_EXECUTABLE, resolveChromeExecutable, withCapturePage } from './compiler/capture.mjs';
import { exportPdf } from './compiler/export-pdf.mjs';
import { exportPptx } from './compiler/export-pptx.mjs';
import { exportWeb } from './compiler/export-web.mjs';
import { extractSceneIR } from './compiler/scene-ir.mjs';
import { applyAutoFitToAssembled, applyAutoFitToSources, runAutoFit } from './compiler/auto-fit.mjs';
import { renderGridOverlaySheet, renderPreviewsAndSheet, resolveSofficePath, verifyPptxWithLibreOffice } from './qa/contact-sheet.mjs';
import { runCopyfit } from './qa/copyfit.mjs';
import { runDomLint } from './qa/dom-lint.mjs';
import { lintPdf, lintPptx } from './qa/ooxml-lint.mjs';

const execFileAsync = promisify(execFile);

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') {
      flags.help = true;
    } else if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(a);
    }
  }
  return { positionals, flags };
}

function resolveDeckDir(flags, fallbackPositional = null) {
  if (flags.deck) return path.resolve(flags.cwd || process.cwd(), flags.deck);
  if (fallbackPositional) return path.resolve(flags.cwd || process.cwd(), fallbackPositional);
  return path.resolve(flags.cwd || process.cwd());
}

function parseSlideFilter(raw) {
  if (!raw) return null;
  const out = [];
  for (const part of String(raw).split(',')) {
    const trimmed = part.trim();
    const range = trimmed.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range) {
      const a = parseInt(range[1], 10);
      const b = parseInt(range[2], 10);
      for (let n = Math.min(a, b); n <= Math.max(a, b); n++) out.push(n);
    } else {
      const n = parseInt(trimmed, 10);
      if (!Number.isNaN(n)) out.push(n);
    }
  }
  return out.length ? out : null;
}

function slugify(str) {
  return (
    (str || 'presentation')
      .toLowerCase()
      .replace(/[^a-z0-9а-яё_-]+/gi, '-')
      .replace(/^-+|-+$/g, '') || 'presentation'
  );
}

async function cmdInit(pos, flags) {
  const dir = resolveDeckDir(flags, pos[1]);
  const packId = flags.pack || 'editorial-swiss';
  const register = flags.register || (packId === 'ascii-brutalist' ? 'showcase' : 'pitch');
  const track = flags.track || 'fast';
  const format = flags.format || '16x9';
  const readingMode = flags.reading || (register === 'showcase' ? 'present' : 'hybrid');
  const variant = flags.variant || null;
  const lang = flags.lang || 'en';
  const title = flags.title || path.basename(dir) || 'New Presentation';

  const loadedPack = await loadPack(packId);
  const scaffold = loadedPack.brand?.scaffold || null;

  await fs.mkdir(path.join(dir, 'slides'), { recursive: true });
  await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
  await fs.mkdir(path.join(dir, 'output'), { recursive: true });

  const cfg = {
    title,
    slug: slugify(path.basename(dir)),
    pack: packId,
    format,
    visualRegister: register,
    readingMode,
    autoFit: true,
    ...(variant ? { variant } : {}),
    track,
    lang,
    slides: ['slides/01-cover.html', 'slides/02-thesis.html'],
  };
  await fs.writeFile(path.join(dir, 'deck.config.json'), JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  await fs.writeFile(path.join(dir, 'assets', 'manifest.json'), JSON.stringify({ assets: [] }, null, 2) + '\n', 'utf8');

  const isEn = !String(lang).toLowerCase().startsWith('ru');
  const coverHtml = scaffold?.coverHtml
    ? scaffold.coverHtml.replace(/\{\{title\}\}/g, title)
    : isEn
      ? `<section class="dc-slide" data-slide-kind="cover" data-topology="cover" data-scale="T5" style="justify-content: space-between;">
  <div class="dc-eyebrow">01 · THESIS</div>
  <div style="max-width: 1120px;">
    <h1 class="dc-hero-title">${title}</h1>
    <p class="dc-lead" style="margin-top: 28px;">Concise strategic subtitle summarizing the core thesis of the deck.</p>
  </div>
  <div class="dc-rule"></div>
  <aside data-notes>Opening thesis and strategic framing.</aside>
</section>\n`
      : `<section class="dc-slide" data-slide-kind="cover" data-topology="cover" data-scale="T5" style="justify-content: space-between;">
  <div class="dc-eyebrow">01 · THESIS</div>
  <div style="max-width: 1120px;">
    <h1 class="dc-hero-title">${title}</h1>
    <p class="dc-lead" style="margin-top: 28px;">Короткий подзаголовок с главным выводом презентации.</p>
  </div>
  <div class="dc-rule"></div>
  <aside data-notes>Вступительный тезис выступления.</aside>
</section>\n`;

  const contentHtml = scaffold?.contentHtml
    ? scaffold.contentHtml
    : isEn
      ? `<section class="dc-slide" data-slide-kind="content" data-topology="chart-split" data-scale="T3" data-section="Key Evidence">
  <header class="dc-header">
    <h2 class="dc-title">Primary growth accelerates 3.3x when focused on core segments</h2>
  </header>
  <div class="dc-field dc-field--full">
    <div data-span="7" data-stretch="chart" style="display:flex; flex-direction:column; min-height:0;">
      <dc-chart style="width: 100%; height: 100%;">
        <script type="application/json">
          {
            "type": "bar",
            "title": "Revenue Trajectory",
            "unit": "$M",
            "ruLocale": false,
            "categories": ["2024", "2025", "2026", "2027"],
            "series": [{ "name": "Revenue", "values": [12.4, 19.8, 28.5, 41.0], "highlightIndices": [3] }]
          }
        </script>
      </dc-chart>
    </div>
    <div data-span="5" class="dc-hairline-stack dc-kpi-rail">
      <div>
        <div class="dc-kpi-num tabular">+3.3x</div>
        <p class="dc-lead" style="margin-top: 12px;">Compounding expansion driven by disciplined enterprise adoption and lower unit churn.</p>
      </div>
    </div>
  </div>
  <footer class="dc-footer" data-role="footnote">Source: Internal financial model.</footer>
  <aside data-notes>Walk through the core trajectory and underlying unit assumptions.</aside>
</section>\n`
      : `<section class="dc-slide" data-slide-kind="content" data-topology="chart-split" data-scale="T3" data-section="Ключевой тезис">
  <header class="dc-header">
    <h2 class="dc-title">Ключевой вывод подтверждается данными</h2>
  </header>
  <div class="dc-field dc-field--full">
    <div data-span="7" data-stretch="chart" style="display:flex; flex-direction:column; min-height:0;">
      <dc-chart style="width: 100%; height: 100%;">
        <script type="application/json">
          {
            "type": "bar",
            "title": "Динамика показателя",
            "unit": "млн ₽",
            "categories": ["2024", "2025", "2026", "2027"],
            "series": [{ "name": "Показатель", "values": [12.4, 19.8, 28.5, 41.0], "highlightIndices": [3] }]
          }
        </script>
      </dc-chart>
    </div>
    <div data-span="5" class="dc-hairline-stack dc-kpi-rail">
      <div>
        <div class="dc-kpi-num tabular">+3,3×</div>
        <p class="dc-lead" style="margin-top: 12px;">Рост за счёт концентрации на приоритетных сценариях.</p>
      </div>
    </div>
  </div>
  <footer class="dc-footer" data-role="footnote">Источник: внутренний расчёт.</footer>
  <aside data-notes>Разбор ключевого графика.</aside>
</section>\n`;

  await fs.writeFile(path.join(dir, 'slides', '01-cover.html'), coverHtml, 'utf8');
  await fs.writeFile(path.join(dir, 'slides', '02-thesis.html'), contentHtml, 'utf8');

  console.log(
    `Initialized DeckCraft V2 deck at ${dir} (pack=${packId}, format=${format}, reading=${readingMode}, register=${register})`
  );
}

async function cmdAssets(pos, flags) {
  const sub = pos[1];
  if (sub === 'cutout') {
    const target = pos[2];
    if (!target) throw new Error('Usage: deckcraft assets cutout <image-path> [--out <path>]');
    const absIn = path.resolve(flags.cwd || process.cwd(), target);
    const absOut = flags.out ? path.resolve(flags.cwd || process.cwd(), flags.out) : absIn;
    const res = await inspectAndCutout(absIn, {
      outPath: absOut,
      threshold: flags.threshold ? Number(flags.threshold) : 34,
      trim: Boolean(flags.trim),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  const deckDir = resolveDeckDir(flags, pos[2]);
  const cfg = await loadDeckConfig(deckDir);
  const pack = await loadPack(cfg.pack || 'editorial-swiss');

  if (sub === 'plan') {
    const plan = await planAssets(deckDir, pack.tokens);
    if (flags.json) {
      console.log(JSON.stringify(plan, null, 2));
    } else {
      console.log(`Assets plan: ${plan.existingCount}/${plan.total} ready, ${plan.missingCount} missing`);
      for (const m of plan.missing) {
        console.log(`- [${m.id}] ${m.path} (${m.aspect}, transparent=${m.transparent})`);
      }
    }
    return;
  }

  if (sub === 'sync') {
    const res = await syncAssets(deckDir, pack.tokens, {
      provider: flags.provider || 'auto',
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  throw new Error(`Unknown assets subcommand: ${sub}`);
}

async function cmdFit(pos, flags) {
  const deckDir = resolveDeckDir(flags, pos[1]);
  const slidesFilter = parseSlideFilter(flags.slides);
  const assembled = await assembleCaptureHtml(deckDir, {
    slides: slidesFilter,
    format: flags.format,
    reading: flags.reading,
    variant: flags.variant,
    chromeMode: flags['chrome-mode'],
  });

  let report = null;
  let autoFitReport = null;
  await withCapturePage(assembled, async (page, { errors: runtimeErrors }) => {
    if (runtimeErrors.length > 0) {
      throw new Error(`Browser console/page errors during fit:\n${runtimeErrors.join('\n')}`);
    }
    if (flags.apply) {
      autoFitReport = await runAutoFit(page, assembled);
    }
    report = await runCopyfit(page, assembled);
  });

  if (flags.apply && autoFitReport) {
    const updatedFiles = await applyAutoFitToSources(deckDir, assembled, autoFitReport);
    report.autoFitApplied = { adjustedSlides: autoFitReport.adjustedSlides, updatedFiles };
  }

  if (flags.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const s of report.slides || []) {
      const scaleNote = flags.scale ? ` [scale: ${s.currentScale || 'auto'} -> ${s.recommendedScale || 'keep'}, bottomGap=${s.bottomGapPx}px]` : '';
      console.log(`Slide ${s.slide}:${scaleNote}`);
      for (const f of s.flows || []) {
        const tgt = f.targetLines ? ` (target ${f.targetLines})` : '';
        console.log(`  - [${f.id}] ${f.visualLines} lines${tgt}, ${f.wordCount}w, fill=${f.fillPct}% -> ${f.verdict}`);
      }
    }
    if ((flags.scale || flags.json === undefined) && Array.isArray(report.layoutSuggestions) && report.layoutSuggestions.length > 0) {
      console.log('\nLayout & Optical Scale Suggestions:');
      for (const sug of report.layoutSuggestions) {
        console.log(`  - Slide ${sug.slide} [${sug.kind}]: ${sug.action}`);
      }
    }
  }
}

async function cmdBuild(pos, flags) {
  const deckDir = resolveDeckDir(flags, pos[1]);
  const slidesFilter = parseSlideFilter(flags.slides);
  const targets = new Set(
    String(flags.target || 'web,pdf,pptx')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  const scrub = flags['no-scrub'] ? false : true;
  const metaProfile = flags['meta-profile'] || (scrub ? 'blank' : 'raw');
  const doQa = Boolean(flags.qa);
  const doSheet = Boolean(flags.sheet);
  const doGridOverlay = Boolean(flags['grid-overlay']);
  const doVerifyPptx = Boolean(flags['verify-pptx']);

  const assembled = await assembleCaptureHtml(deckDir, {
    slides: slidesFilter,
    format: flags.format,
    reading: flags.reading,
    variant: flags.variant,
    chromeMode: flags['chrome-mode'],
  });
  const slug = assembled.config.slug || slugify(assembled.config.title);
  const outDir = flags.out ? path.resolve(flags.cwd || process.cwd(), flags.out) : path.join(deckDir, 'output');
  const previewDir = path.join(deckDir, '.deckcraft', 'preview');
  const brandMetadata = assembled.pack.brand?.metadata || null;

  const autoFitFlag = flags['auto-fit'];
  const enableAutoFit =
    !flags['no-auto-fit'] &&
    autoFitFlag !== 'off' &&
    (Boolean(autoFitFlag) || assembled.config.autoFit === true);
  const writeAutoFitSources = autoFitFlag === 'write';

  const summary = {
    deck: assembled.config.title,
    pack: assembled.config.pack,
    format: assembled.stageSpec.format,
    readingMode: assembled.config.readingMode || null,
    variant: assembled.config.variant || null,
    metaProfile,
    autoFit: enableAutoFit ? { enabled: true, adjustedSlides: 0, slides: [] } : null,
    needs3d: assembled.needs3d,
    outputs: {},
    qa: { dom: null, pdf: null, pptx: null },
  };

  let ir = null;
  await withCapturePage(assembled, async (page, { errors: runtimeErrors }) => {
    if (runtimeErrors.length > 0) {
      throw new Error(`Browser console/page errors during render:\n${runtimeErrors.join('\n')}`);
    }

    if (enableAutoFit) {
      summary.autoFit = await runAutoFit(page, assembled);
      applyAutoFitToAssembled(assembled, summary.autoFit);
      if (writeAutoFitSources) {
        summary.autoFit.writtenFiles = await applyAutoFitToSources(deckDir, assembled, summary.autoFit);
      }
    }

    if (doQa) {
      summary.qa.dom = await runDomLint(page, assembled);
    }

    if (doSheet) {
      summary.preview = await renderPreviewsAndSheet(page, previewDir, assembled.stageSpec);
      if (doGridOverlay && summary.preview?.slidePngs?.length) {
        const gridOverlayPath = path.join(previewDir, 'contact-sheet-grid.png');
        summary.preview.gridSheetPath = await renderGridOverlaySheet(
          summary.preview.slidePngs,
          summary.qa.dom,
          gridOverlayPath,
          assembled.stageSpec
        );
      }
    }

    if (targets.has('pdf')) {
      const pdfPath = path.join(outDir, `${slug}.pdf`);
      summary.outputs.pdf = await exportPdf(page, pdfPath, {
        scrub,
        metaProfile,
        brandMetadata,
        stageSpec: assembled.stageSpec,
        createdIso: flags['created-local'] || undefined,
        modifiedIso: flags['modified-local'] || undefined,
      });
      if (doQa) {
        summary.qa.pdf = await lintPdf(pdfPath, {
          metaProfile: metaProfile === 'raw' ? 'blank' : metaProfile,
          brandMetadata,
        });
      }
    }

    if (targets.has('pptx')) {
      ir = await extractSceneIR(page, assembled);
    }
  });

  if (targets.has('web')) {
    const webPath = path.join(outDir, `${slug}.html`);
    summary.outputs.web = await exportWeb(assembled, deckDir, webPath);
  }

  if (targets.has('pptx') && ir) {
    const pptxPath = path.join(outDir, `${slug}.pptx`);
    summary.outputs.pptx = await exportPptx(ir, pptxPath, {
      scrub,
      metaProfile,
      brandMetadata,
      createdIso: flags['created-local'] || undefined,
      modifiedIso: flags['modified-local'] || undefined,
    });
    if (doQa) {
      const lintBrand = assembled.pack.brand
        ? {
            ...assembled.pack.brand,
            chromeLayouts: assembled.chromeLayouts,
          }
        : null;
      summary.qa.pptx = await lintPptx(pptxPath, ir, {
        metaProfile: metaProfile === 'raw' ? 'blank' : metaProfile,
        brandMetadata,
        pack: { ...assembled.pack, brand: lintBrand },
        packTokens: assembled.pack.tokens,
      });
    }
    if (doVerifyPptx) {
      summary.pptxVerify = await verifyPptxWithLibreOffice(pptxPath, path.join(previewDir, 'pptx-verify'), {
        stageSpec: assembled.stageSpec,
        previewDir,
      });
    }
  }

  await fs.mkdir(path.join(deckDir, '.deckcraft'), { recursive: true });
  await fs.writeFile(
    path.join(deckDir, '.deckcraft', 'build-report.json'),
    JSON.stringify(summary, null, 2) + '\n',
    'utf8'
  );

  console.log(JSON.stringify(summary, null, 2));

  const allErrors = [
    ...(summary.qa.dom?.errors || []),
    ...(summary.qa.pdf?.errors || []),
    ...(summary.qa.pptx?.errors || []),
  ];
  if (allErrors.length > 0) {
    console.error(`\nQA FAILED (${allErrors.length} error(s)):\n- ${allErrors.join('\n- ')}`);
    process.exitCode = 1;
  }
}

async function cmdQa(pos, flags) {
  await cmdBuild(pos, { ...flags, target: 'pdf,pptx', qa: true, sheet: true });
}

async function cmdDoctor() {
  const checks = {};
  checks.node = process.version;
  checks.engineRoot = ENGINE_ROOT;

  const chromeBin = await resolveChromeExecutable();
  checks.chrome = chromeBin ? `OK (${chromeBin})` : 'PLAYWRIGHT BUNDLED FALLBACK';
  const sofficeBin = await resolveSofficePath();
  checks.libreoffice = sofficeBin ? `OK (${sofficeBin})` : 'MISSING';
  const locator = process.platform === 'win32' ? 'where' : 'which';
  for (const bin of ['pdftoppm', 'magick', 'ffmpeg']) {
    try {
      const { stdout } = await execFileAsync(locator, [bin]);
      checks[bin] = `OK (${stdout.trim().split(/\r?\n/)[0].trim()})`;
    } catch {
      checks[bin] = 'MISSING';
    }
  }
  try {
    const { stdout } = await execFileAsync('fc-list', [':', 'family']);
    checks.fonts = {
      onest: /Onest/i.test(stdout),
      unbounded: /Unbounded/i.test(stdout),
      ptSerif: /PT Serif/i.test(stdout),
      ptMono: /PT Mono/i.test(stdout),
    };
  } catch {
    checks.fonts = 'fc-list unavailable';
  }

  const home = os.homedir() || process.env.HOME || process.env.USERPROFILE || '';
  checks.symlinks = {};
  if (process.platform === 'win32') {
    const cmdBin = path.join(home, '.local/bin/deckcraft.cmd');
    try {
      await fs.access(cmdBin);
      checks.symlinks[cmdBin] = `OK -> ${path.join(ENGINE_ROOT, 'engine/cli.mjs')}`;
    } catch {
      checks.symlinks[cmdBin] = 'MISSING';
    }
  } else {
    const posixBin = path.join(home, '.local/bin/deckcraft');
    try {
      const target = await fs.readlink(posixBin);
      checks.symlinks[posixBin] = `OK -> ${target}`;
    } catch {
      checks.symlinks[posixBin] = 'NOT LINKED';
    }
  }
  for (const p of [
    path.join(home, '.claude/skills/deckcraft'),
    path.join(home, '.codex/skills/deckcraft'),
    path.join(home, '.gemini/config/skills/deckcraft'),
    path.join(home, '.agents/skills/deckcraft'),
    path.join(home, '.config/opencode/skills/deckcraft'),
  ]) {
    try {
      const target = await fs.readlink(p);
      checks.symlinks[p] = `OK -> ${target}`;
    } catch {
      checks.symlinks[p] = 'NOT LINKED';
    }
  }

  console.log(JSON.stringify(checks, null, 2));
}

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0] || 'help';

  const printHelp = () => {
    console.log(`DeckCraft CLI v2.2.0
Usage:
  deckcraft init [dir] --pack <pack|abs-path> [--format 16x9|a4] [--reading present|hybrid|read] [--lang en|ru] [--variant <name>] [--register showcase|pitch|boardroom] [--track fast|flagship]
  deckcraft assets plan [--deck <dir>] [--json]
  deckcraft assets cutout <image-path> [--out <path>] [--trim]
  deckcraft assets sync [--deck <dir>] [--provider auto|openrouter]
  deckcraft fit [--deck <dir>] [--slides 1,2] [--scale auto] [--apply] [--json]
  deckcraft build [--deck <dir>] [--slides 1,2] [--target web,pdf,pptx] [--format 16x9|a4] [--reading present|hybrid|read] [--variant <name>] [--chrome-mode standard|az] [--auto-fit[=write|=off]] [--meta-profile blank|brand|profile] [--created-local <iso>] [--modified-local <iso>] [--qa] [--sheet] [--grid-overlay] [--verify-pptx] [--no-scrub]
  deckcraft qa [--deck <dir>]
  deckcraft doctor`);
  };

  if (flags.help || flags.h || cmd === 'help' || cmd === '-h' || cmd === '--help') {
    printHelp();
    return;
  }

  if (cmd === 'init') return cmdInit(positionals, flags);
  if (cmd === 'assets') return cmdAssets(positionals, flags);
  if (cmd === 'fit') return cmdFit(positionals, flags);
  if (cmd === 'build') return cmdBuild(positionals, flags);
  if (cmd === 'qa') return cmdQa(positionals, flags);
  if (cmd === 'doctor') return cmdDoctor();

  printHelp();
}

main().catch((err) => {
  console.error('DeckCraft error:', err.message || err);
  process.exit(1);
});
