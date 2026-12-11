import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assembleCaptureHtml, loadPack } from '../engine/compiler/assemble.mjs';
import { withCapturePage } from '../engine/compiler/capture.mjs';
import { exportPptx } from '../engine/compiler/export-pptx.mjs';
import {
  apcaContrast,
  loadFontsRegistry,
  loadVisualWorlds,
  oklchDistance,
  resolveWorldForConfig,
} from '../engine/compiler/resolve-world.mjs';
import { extractSceneIR } from '../engine/compiler/scene-ir.mjs';
import { compilePatternSkeleton, computeDmi, runBlueprint } from '../engine/library/blueprint.mjs';
import { librarySearch, libraryStats, libraryVerify } from '../engine/library/catalog.mjs';
import { extractPptxThemePeek, sanitizeDistilledDna } from '../engine/library/ingest.mjs';
import { runInspire } from '../engine/library/inspire.mjs';
import { recordBuildHistory } from '../engine/library/store.mjs';
import { runVarietyLint } from '../engine/qa/variety-lint.mjs';

test('libraryVerify confirms all 24 visual worlds & 84 DGS-1 patterns pass EN/RU verification', async () => {
  const res = await libraryVerify({ worlds: true, blueprints: true, lang: 'en,ru' });
  assert.equal(res.ok, true, `Verification errors: ${res.errors.join('; ')}`);
  assert.equal(res.checkedWorlds, 24);
  assert.equal(res.checkedPatterns, 84);
  assert.equal(res.errors.length, 0);

  const stats = await libraryStats();
  assert.equal(stats.counts.worlds, 24);
  assert.equal(stats.counts.patterns, 84);
  assert.equal(stats.counts.rhythms, 12);
  assert.equal(stats.counts.chartRecipes, 20);
});

test('resolveWorldForConfig handles dna overrides, enforces guardrails, and rejects banned combinations', async () => {
  const swissPack = await loadPack('editorial-swiss');
  const resolved = await resolveWorldForConfig(
    {
      world: 'ft-salmon-ledger',
      lang: 'ru',
      dna: {
        typography: 'magazine-authority',
        chrome: 'razor-0',
        accentOverride: '#777777',
      },
    },
    swissPack
  );

  assert.equal(resolved.world.id, 'ft-salmon-ledger');
  assert.equal(resolved.world.fonts.display, 'Bona Nova');
  assert.equal(resolved.chromeSpec.chartBarRadius, 0);
  assert.ok(Math.abs(apcaContrast(resolved.world.palette.accent, resolved.world.palette.bg)) >= 48);
  assert.ok(resolved.worldCss.includes('--dc-chart-series-1:'));
  assert.ok(resolved.worldCss.includes('--dc-chart-bar-radius: 0;'));

  await assert.rejects(
    () =>
      resolveWorldForConfig(
        {
          world: 'nordic-ice-glass',
          lang: 'ru',
          dna: { typography: 'cinema-contrast', chrome: 'optical-pill' },
        },
        swissPack
      ),
    /Incompatible combination/
  );
});

test('runInspire produces orthogonal MMR directions, respects history recency, and supports brand-locked mode', async () => {
  const tmpHistDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dc-hist-'));
  const origHist = process.env.DECKCRAFT_HISTORY_FILE;
  const origNoHist = process.env.DECKCRAFT_NO_HISTORY;
  process.env.DECKCRAFT_HISTORY_FILE = path.join(tmpHistDir, 'history.jsonl');
  delete process.env.DECKCRAFT_NO_HISTORY;

  try {
    const first = await runInspire({
      brief: 'Financial equity analysis and macro credit outlook',
      reading: 'hybrid',
      register: 'boardroom',
      lang: 'ru',
      slides: 10,
      seed: 'test-seed-1',
    });
    assert.equal(first.mode, 'open');
    assert.equal(first.directions.length, 3);
    const chromes = new Set(first.directions.map((d) => d.chromeGrammar));
    assert.ok(chromes.size >= 2, 'Expected at least 2 distinct chrome grammars across 3 directions');
    const accentDist = oklchDistance(first.directions[0].palette.accent, first.directions[1].palette.accent);
    assert.ok(accentDist > 0.08, `Expected distinct accents, got ${accentDist}`);

    // Record all 3 into history and confirm next call marks them in historyExcluded
    for (const d of first.directions) {
      await recordBuildHistory({ deckSlug: 'prev', worldId: d.worldId });
    }
    const second = await runInspire({
      brief: 'Financial equity analysis and macro credit outlook',
      reading: 'hybrid',
      register: 'boardroom',
      lang: 'ru',
      slides: 10,
      seed: 'test-seed-2',
    });
    assert.ok(second.historyExcluded.length >= 3);
    const secondTopWorld = second.directions.find((d) => d.slot === 'A')?.worldId;
    assert.notEqual(secondTopWorld, first.directions[0].worldId);

    // Brand-locked mode preserves fixture brand colors while generating 3 cadence strategies
    const brandMode = await runInspire({
      brief: 'Quarterly product review',
      brand: path.resolve('tests/fixtures/nova-brand'),
      reading: 'read',
      lang: 'en',
    });
    assert.equal(brandMode.mode, 'brand-locked');
    assert.equal(brandMode.directions.length, 3);
    assert.ok(brandMode.palette.accent);
  } finally {
    if (origHist !== undefined) process.env.DECKCRAFT_HISTORY_FILE = origHist;
    else delete process.env.DECKCRAFT_HISTORY_FILE;
    if (origNoHist !== undefined) process.env.DECKCRAFT_NO_HISTORY = origNoHist;
    await fs.rm(tmpHistDir, { recursive: true, force: true });
  }
});

test('runBlueprint sequence solver generates low-DMI RU/EN plans without adjacent layout clones', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dc-plan-'));
  try {
    const planPath = path.join(tmpDir, 'deck.plan.json');
    const plan = {
      world: 'ft-salmon-ledger',
      slides: [
        { slide: 1, role: 'cover', densityTier: 'sculptural' },
        { slide: 2, role: 'thesis', densityTier: 'editorial' },
        { slide: 3, role: 'kpi', densityTier: 'editorial' },
        { slide: 4, role: 'evidence', densityTier: 'structured' },
        { slide: 5, role: 'comparison', densityTier: 'structured' },
        { slide: 6, role: 'architecture', densityTier: 'structured' },
        { slide: 7, role: 'dossier', densityTier: 'dossier' },
        { slide: 8, role: 'closing', densityTier: 'structured' },
      ],
    };
    await fs.writeFile(planPath, JSON.stringify(plan, null, 2), 'utf8');
    const solved = await runBlueprint({ plan: planPath, lang: 'ru' });
    assert.equal(solved.slideCount, 8);
    assert.ok(solved.cadence.dmi <= 35, `Expected low DMI <= 35, got ${solved.cadence.dmi}`);

    for (let i = 1; i < solved.slides.length; i++) {
      assert.notEqual(
        solved.slides[i].recommended.id,
        solved.slides[i - 1].recommended.id,
        'Adjacent slides must not reuse exact pattern ID'
      );
      assert.ok(solved.slides[i].recommended.skeleton.includes('class="dc-slide"'));
    }

    const searchRes = await librarySearch({ query: 'waterfall unit economics', lang: 'en' });
    assert.ok(searchRes.patterns.length > 0 || searchRes.charts.length > 0);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('World tokens flow through assembleCaptureHtml -> charts.js -> SceneIR -> PPTX and variety-lint catches clones', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dc-world-e2e-'));
  try {
    // 1. Cloned 3-content-slide deck under ft-salmon-ledger (0px bar radius!)
    const clonedDir = path.join(tmpDir, 'cloned');
    await fs.mkdir(path.join(clonedDir, 'slides'), { recursive: true });
    await fs.writeFile(
      path.join(clonedDir, 'deck.config.json'),
      JSON.stringify({ title: 'World Chart & Clone Test', world: 'ft-salmon-ledger', readingMode: 'hybrid', lang: 'ru' }),
      'utf8'
    );
    const makeSameSlide = (n) => `<section class="dc-slide" data-slide-kind="content" data-density="structured" data-scale="T3">
  <header class="dc-header"><h2 class="dc-title">Slide ${n} repeats identical 7:5 layout</h2></header>
  <div class="dc-field dc-field--full">
    <div data-span="7" data-stretch="chart" style="display:flex;flex-direction:column;min-height:0;">
      <dc-chart type="bar" style="width:100%;height:100%;"><script type="application/json">{"type":"bar","title":"Chart ${n}","categories":["A","B","C"],"series":[{"name":"S1","values":[10,20,30]},{"name":"S2","values":[14,22,28]}]}</script></dc-chart>
    </div>
    <div data-span="5" class="dc-hairline-stack"><div><strong>Point 1:</strong> Metric A.</div><div><strong>Point 2:</strong> Metric B.</div></div>
  </div>
</section>`;
    await fs.writeFile(path.join(clonedDir, 'slides', '01-a.html'), makeSameSlide(1), 'utf8');
    await fs.writeFile(path.join(clonedDir, 'slides', '02-b.html'), makeSameSlide(2), 'utf8');
    await fs.writeFile(path.join(clonedDir, 'slides', '03-c.html'), makeSameSlide(3), 'utf8');

    const assembled = await assembleCaptureHtml(clonedDir);
    assert.equal(assembled.world.id, 'ft-salmon-ledger');

    let ir = null;
    let varietyReport = null;
    let barRects = null;
    await withCapturePage(assembled, async (page) => {
      varietyReport = await runVarietyLint(page, assembled, { strict: false });
      ir = await extractSceneIR(page, assembled);
      barRects = await page.evaluate(() => {
        const dc = document.querySelector('dc-chart');
        const data = dc.getDeckData();
        const bg = getComputedStyle(document.querySelector('.dc-slide')).backgroundColor;
        return { style: data.style, bg };
      });
    });

    assert.ok(barRects.style.chartScale?.includes('#990F3D'), 'Expected ft-salmon-ledger chartScale injected into charts.js');
    assert.equal(barRects.style.barRadius, 0, 'Expected 0px chartBarRadius for editorial-hairline grammar');
    assert.equal(barRects.bg, 'rgb(255, 241, 229)', 'Expected salmon paper background #FFF1E5');
    assert.ok(
      varietyReport.errors.some((e) => e.includes('[layout-clone-adjacent]')),
      `Expected 3 consecutive identical layouts to fail variety-lint, got errors=${JSON.stringify(varietyReport.errors)}`
    );

    const pptxPath = path.join(tmpDir, 'out.pptx');
    await exportPptx(ir, pptxPath);
    const themePeek = await extractPptxThemePeek(pptxPath);
    assert.ok(themePeek && typeof themePeek === 'object');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('ingest sanitizer maps proprietary fonts, rejects embedded data:image URIs, and repairs low APCA contrast', async () => {
  const clean = await sanitizeDistilledDna({
    world: {
      id: 'Swiss Custom Deck',
      fonts: { display: 'Neue Haas Grotesk', body: 'Inter', mono: 'SF Mono' },
      palette: { bg: '#F4F4F0', fg: '#8A8A8A', muted: '#999999', accent: '#E0E0DC' },
    },
    blueprints: [
      { id: 'CUST01', grid: 'Ff', geometry: '7:chart[st]+5:stack(3)[v,h]', colSig: '7:5', topo: 'SPLIT-H', dom: 'CHART' },
    ],
  });
  assert.equal(clean.world.fonts.display, 'Golos Text');
  assert.equal(clean.world.fonts.body, 'Onest');
  assert.equal(clean.world.fonts.mono, 'JetBrains Mono');
  assert.ok(Math.abs(apcaContrast(clean.world.palette.fg, clean.world.palette.bg)) >= 80);
  assert.ok(Math.abs(apcaContrast(clean.world.palette.accent, clean.world.palette.bg)) >= 48);
  assert.equal(clean.patterns.length, 1);

  await assert.rejects(
    () =>
      sanitizeDistilledDna({
        world: { id: 'bad', dataUri: 'data:image/png;base64,AAAA' },
      }),
    /embedded data:image/
  );
});

test('inverted slide polarity repairs accent APCA contrast and donut items render SVG arcs', async () => {
  const ftWorld = await resolveWorldForConfig({ pack: 'editorial-swiss', world: 'ft-salmon-ledger' });
  const pbWorld = await resolveWorldForConfig({ pack: 'editorial-swiss', world: 'private-bank-emerald' });
  const extractInvAccent = (css, bgHex) => {
    const invSection = css.split('.dc-slide.is-inverted')[1] || '';
    const m = invSection.match(/--dc-accent:\s*(#[0-9A-Fa-f]{6})/);
    assert.ok(m, 'Expected --dc-accent override inside .dc-slide.is-inverted');
    return Math.abs(apcaContrast(m[1], bgHex));
  };
  assert.ok(extractInvAccent(ftWorld.worldCss, ftWorld.world.palette.fg) >= 55, 'ft-salmon-ledger inverted accent >= 55 Lc');
  assert.ok(extractInvAccent(pbWorld.worldCss, pbWorld.world.palette.fg) >= 55, 'private-bank-emerald inverted accent >= 55 Lc');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dc-donut-test-'));
  try {
    const slidesDir = path.join(tmpDir, 'slides');
    await fs.mkdir(slidesDir, { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'deck.config.json'),
      JSON.stringify({
        title: 'Donut Parity Test',
        pack: 'editorial-swiss',
        world: 'private-bank-emerald',
        lang: 'en',
        visualRegister: 'boardroom',
        readingMode: 'read',
        slides: ['slides/01-donut.html'],
      }),
      'utf8'
    );
    await fs.writeFile(
      path.join(slidesDir, '01-donut.html'),
      `<section class="dc-slide" data-slide-kind="content" data-pattern="EC05">
  <header class="dc-header">
    <div class="dc-kicker">Allocation</div>
    <h2 class="dc-title">Deployment mix across core sleeves</h2>
  </header>
  <div class="dc-field dc-field--full">
    <div data-span="5" data-stretch="chart" style="display:flex;flex-direction:column;min-height:0;">
      <dc-chart type="donut" style="width:100%;height:100%;"><script type="application/json">{
        "type": "donut",
        "centerValue": "EUR 600M",
        "centerLabel": "Fund III",
        "showLegend": false,
        "items": [
          { "label": "Logistics", "value": 42 },
          { "label": "Grid", "value": 26 },
          { "label": "Medical", "value": 17 },
          { "label": "Reserve", "value": 15 }
        ]
      }</script></dc-chart>
    </div>
    <div data-span="7"><p>Balanced defensive real assets portfolio.</p></div>
  </div>
</section>`,
      'utf8'
    );
    const assembled = await assembleCaptureHtml(tmpDir);
    let circleCount = 0;
    let firstStroke = null;
    await withCapturePage(assembled, async (page) => {
      const info = await page.evaluate(() => {
        const circles = [...document.querySelectorAll('dc-chart svg.dc-chart-svg circle')];
        return { count: circles.length, stroke: circles[0]?.getAttribute('stroke') || null };
      });
      circleCount = info.count;
      firstStroke = info.stroke;
    });
    assert.equal(circleCount, 4, 'Expected 4 donut SVG arc circles rendered from items[]');
    assert.equal(firstStroke?.toUpperCase(), '#E3B963', 'Expected donut first arc to use world accent #E3B963');
    const ir = await withCapturePage(assembled, (page) => extractSceneIR(page, assembled));
    const pptxPath = path.join(tmpDir, 'donut.pptx');
    await exportPptx(ir, pptxPath);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
