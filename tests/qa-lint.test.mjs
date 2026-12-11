import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { resolveChromeExecutable } from '../engine/compiler/capture.mjs';
import { renderPreviewsAndSheet, verifyPptxWithLibreOffice } from '../engine/qa/contact-sheet.mjs';
import { runCopyfit } from '../engine/qa/copyfit.mjs';
import {
  DENSITY_TIERS,
  EXEMPT_SPATIAL_TOPOLOGIES,
  resolveSlideDensityTier,
} from '../engine/qa/density-rules.mjs';
import { runDomLint } from '../engine/qa/dom-lint.mjs';
import { lintPdf, lintPptx } from '../engine/qa/ooxml-lint.mjs';

function repeatWords(seedWords, targetCount) {
  const out = [];
  for (let i = 0; i < targetCount; i++) {
    out.push(seedWords[i % seedWords.length]);
  }
  return out.join(' ');
}

function buildHtmlDoc(slidesHtml, { widthPx = 1920, heightPx = 1080, extraCss = '' } = {}) {
  return `<!doctype html>
<html class="dc-export" lang="ru">
<head>
<meta charset="utf-8" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #F2F4F8; color: #1D2023; font-family: "Helvetica Neue", Arial, sans-serif; }
  .dc-deck { width: ${widthPx}px; display: block; }
  .dc-slide {
    width: ${widthPx}px;
    height: ${heightPx}px;
    position: relative;
    overflow: hidden;
    background: #F2F4F8;
    color: #1D2023;
    padding: 56px 72px;
    display: flex;
    flex-direction: column;
  }
  h1, h2, h3, p { margin: 0; }
  aside[data-notes] { display: none !important; }
  ${extraCss}
</style>
</head>
<body>
  <main class="dc-deck">
    ${slidesHtml}
  </main>
</body>
</html>`;
}

async function buildMockPptxZip({
  slidesXml = [],
  layoutsXml = [],
  themeXml = null,
  coreXml = null,
  appXml = null,
  customXml = null,
  contentTypesXml = null,
} = {}) {
  const zip = new JSZip();
  const defaultCt =
    contentTypesXml ||
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
</Types>`;
  zip.file('[Content_Types].xml', defaultCt);

  const emptyCore = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"/>`;
  const emptyApp = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"/>`;

  zip.file('docProps/core.xml', coreXml ?? emptyCore);
  zip.file('docProps/app.xml', appXml ?? emptyApp);
  if (customXml) zip.file('docProps/custom.xml', customXml);

  if (themeXml) {
    zip.file('ppt/theme/theme1.xml', themeXml);
  }
  layoutsXml.forEach((xml, idx) => {
    zip.file(`ppt/slideLayouts/slideLayout${idx + 1}.xml`, xml);
  });
  slidesXml.forEach((xml, idx) => {
    zip.file(`ppt/slides/slide${idx + 1}.xml`, xml);
  });

  return await zip.generateAsync({ type: 'nodebuffer' });
}

describe('DeckCraft V2 QA Engine', () => {
  let browser;
  let tmpDir;

  before(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deckcraft-qa-test-'));
    const exePath = await resolveChromeExecutable();
    browser = await chromium.launch({
      ...(exePath ? { executablePath: exePath } : {}),
      headless: true,
      args: [
        '--headless=new',
        '--disable-dev-shm-usage',
        '--allow-file-access-from-files',
      ],
    });
  });

  after(async () => {
    if (browser) await browser.close();
    if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
  });

  async function withPage(html, { widthPx = 1920, heightPx = 1080 } = {}, fn) {
    const context = await browser.newContext({
      viewport: { width: widthPx, height: heightPx },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    try {
      await page.setContent(html, { waitUntil: 'load' });
      return await fn(page);
    } finally {
      await context.close();
    }
  }

  // =========================================================================
  // TEST 1: 550-word clipped overflow:hidden paragraph (36px visible)
  // =========================================================================
  it('1. 550-word clipped overflow:hidden paragraph (36px visible) FAILS text-visibility-clipping', async () => {
    const words = repeatWords(
      ['Телеком', 'инфраструктура', 'сегмент', 'выручка', 'аналитика', 'развитие', 'модель', 'рост'],
      550
    );
    const html = buildHtmlDoc(`
      <section class="dc-slide" data-topology="dossier">
        <h2 style="font-size: 36px; line-height: 1.2; margin-bottom: 24px;">Скрытое обрезание текста в узком контейнере</h2>
        <div class="clipped-box" style="height: 36px; overflow: hidden; font-size: 18px; line-height: 1.3;">
          <p style="font-size: 18px; line-height: 1.3;">${words}</p>
        </div>
      </section>
    `);

    const res = await withPage(html, {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );

    assert.ok(
      res.errors.some((e) => e.includes('text-visibility-clipping') && e.includes('overflow ancestor')),
      `Expected text-visibility-clipping overflow ancestor error, got:\n${res.errors.join('\n')}`
    );
  });

  // =========================================================================
  // TEST 2: 550-word unstructured prose wall (no grid / no anchors)
  // =========================================================================
  it('2. 550-word unstructured prose wall (no grid/anchors) FAILS prose-wall-and-anchors', async () => {
    const words = repeatWords(
      ['Оператор', 'внедряет', 'цифровые', 'сервисы', 'клиентский', 'опыт', 'сети', 'эффект'],
      550
    );
    const html = buildHtmlDoc(`
      <section class="dc-slide" data-topology="dossier">
        <h2 style="font-size: 34px; line-height: 1.2; margin-bottom: 20px;">Сплошной текст без структуры и якорей</h2>
        <p style="font-size: 18px; line-height: 1.25;">${words}</p>
      </section>
    `);

    const res = await withPage(html, {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );

    assert.ok(
      res.errors.some((e) => e.includes('prose-wall-and-anchors') && e.includes('Unstructured prose wall')),
      `Expected Unstructured prose wall error, got:\n${res.errors.join('\n')}`
    );
    assert.ok(
      res.errors.some((e) => e.includes('prose-wall-and-anchors') && e.includes('bold scan anchors')),
      `Expected missing dual-layer bold scan anchors error, got:\n${res.errors.join('\n')}`
    );
  });

  // =========================================================================
  // TEST 3: 550-word structured 3Q2026-04 dossier with bold anchors & synced footers
  // =========================================================================
  it('3. 550-word structured 3Q2026-04 dossier with bold anchors & synced footer lines PASSES (0 errors)', async () => {
    const cardBody = (idx) => `
      <div class="dossier-card" data-card style="background: #FFFFFF; border: 1px solid rgba(29,32,35,0.12); border-radius: 12px; padding: 20px 22px; display: flex; flex-direction: column; gap: 12px;">
        <h3 style="font-size: 20px; line-height: 1.25; color: #1D2023;">Направление ${idx}: ключевой драйвер квартала</h3>
        <p style="font-size: 18px; line-height: 1.48; color: #1D2023;">
          <strong>Рост базы +18,4% г/г</strong> обеспечен запуском пакетных решений для среднего бизнеса в шести макрорегионах.
          Подключения ускорились благодаря упрощённой миграции текущих контрактов, автоматизации биллинга и прозрачным SLA.
          Дополнительный вклад в маржу дали облачные шлюзы и сервисы киберзащиты, где удержание клиентов достигло девяноста шести процентов.
          Команда коммерческого блока сократила цикл сделки с сорока двух до двадцати семи календарных дней без роста стоимости привлечения.
        </p>
        <p style="font-size: 18px; line-height: 1.48; color: #1D2023;">
          <strong>Эффект на EBITDA +4,2 млрд руб.</strong> подтверждён фактическим закрытием третьего квартала и ростом средней выручки на клиента.
          Оптимизация опорной инфраструктуры снизила удельные операционные расходы и высвободила бюджет для приоритетных цифровых продуктов.
          Стандартизация витрин отчётности ускорила ежемесячное закрытие и повысила точность прогноза денежного потока до девяноста восьми процентов.
          В четвёртом квартале фокус смещается на масштабирование партнёрского канала, расширение кросс-продаж и повышение доли долгосрочных подписок.
        </p>
        <div data-sync-line="footer" style="margin-top: auto; padding-top: 10px; border-top: 1px solid rgba(29,32,35,0.12); font-size: 16px; color: #4A5260;">
          <strong>Итог блока ${idx}:</strong> план выполнен на 106%
        </div>
      </div>
    `;

    const html = buildHtmlDoc(`
      <section class="dc-slide" data-topology="dossier" data-density="dossier" style="padding: 40px 56px 36px 56px; gap: 20px;">
        <h2 style="font-size: 32px; line-height: 1.18; color: #1D2023;">3Q2026-04: операционные итоги и структурные драйверы роста выручки</h2>
        <div class="dc-card-matrix" style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 18px; flex: 1; min-height: 0; align-items: stretch;">
          ${cardBody(1)}
          ${cardBody(2)}
          ${cardBody(3)}
          ${cardBody(4)}
        </div>
        <footer class="dc-footer" style="margin-top: 22px; font-size: 16px; color: #4A5260;">
          Источник: управленческая отчётность 3Q 2026, данные без НДС.
        </footer>
      </section>
    `);

    const res = await withPage(html, {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );

    assert.equal(res.errors.length, 0, `Expected 0 errors on clean 550w dossier, got:\n${res.errors.join('\n')}`);
    assert.equal(res.slides.length, 1);
    assert.ok(res.slides[0].wordCount > 500, `Expected > 500 words, got ${res.slides[0].wordCount}`);
    assert.equal(res.slides[0].tier, 'dossier');
    assert.ok(res.slides[0].skimLine.includes('Рост базы +18,4% г/г'));
    assert.equal(typeof res.slides[0].maxEmptyRectRatio, 'number');
  });

  // =========================================================================
  // TEST 4: 5 lines vs 1 line stretched boxed cards -> FAILS sibling-parity-drift
  // =========================================================================
  it('4. 5 lines vs 1 line stretched boxed cards FAILS sibling-parity-drift (while gentle/free passes)', async () => {
    const html = buildHtmlDoc(`
      <section class="dc-slide" data-topology="card-matrix" style="gap: 24px;">
        <h2 style="font-size: 34px; line-height: 1.2;">Сравнение карточек с сильным дисбалансом контента</h2>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px; align-items: stretch;">
          <div style="background: #FFFFFF; border: 1px solid rgba(29,32,35,0.15); border-radius: 12px; padding: 24px;">
            <p style="font-size: 18px; line-height: 1.35;">
              Первая карточка содержит развёрнутое многострочное описание архитектуры решения,
              включая интеграцию с корпоративным хранилищем данных, механизмы репликации,
              требования к отказоустойчивости в двух географически распределённых дата-центрах,
              метрики времени отклика под пиковой нагрузкой и регламент круглосуточной поддержки
              со стороны дежурной инженерной смены.
            </p>
          </div>
          <div style="background: #FFFFFF; border: 1px solid rgba(29,32,35,0.15); border-radius: 12px; padding: 24px;">
            <p style="font-size: 18px; line-height: 1.35;">Короткий тезис.</p>
          </div>
        </div>
      </section>
    `);

    const res = await withPage(html, {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );

    assert.ok(
      res.errors.some((e) => e.includes('sibling-parity-drift')),
      `Expected sibling-parity-drift error, got:\n${res.errors.join('\n')}`
    );

    // Verify data-parity-group="free" exempts intentional asymmetry
    const freeHtml = buildHtmlDoc(`
      <section class="dc-slide" data-topology="card-matrix" style="gap: 24px;">
        <h2 style="font-size: 34px; line-height: 1.2;">Осознанно асимметричная раскладка</h2>
        <div data-parity-group="free" style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px; align-items: start;">
          <div style="background: #FFFFFF; border: 1px solid rgba(29,32,35,0.15); border-radius: 12px; padding: 24px;">
            <p style="font-size: 18px; line-height: 1.35;">
              Развёрнутое описание сценария с деталями внедрения, сроками пилота, параметрами контроля качества
              и распределением ролей в проектной команде на этапе промышленной эксплуатации.
            </p>
          </div>
          <div style="background: #FFFFFF; border: 1px solid rgba(29,32,35,0.15); border-radius: 12px; padding: 24px;">
            <p style="font-size: 18px; line-height: 1.35;">Короткий тезис.</p>
          </div>
        </div>
      </section>
    `);

    const freeRes = await withPage(freeHtml, {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.ok(
      !freeRes.errors.some((e) => e.includes('sibling-parity-drift')),
      `Did not expect sibling-parity-drift on data-parity-group="free", got:\n${freeRes.errors.join('\n')}`
    );
  });

  // =========================================================================
  // TEST 5: V1 layout failure modes (dead void, space-between trap,
  //         redundant table wrapper, -9px footer collision)
  // =========================================================================
  it('5. Empty void card (space-between), boxed table wrapper & -9px footer collision FAIL all 4 rules', async () => {
    const html = buildHtmlDoc(`
      <section class="dc-slide" data-topology="table-split" style="padding: 48px 64px; position: relative;">
        <h2 style="font-size: 34px; line-height: 1.2; margin-bottom: 24px;">Репродукция дефектов V1 вёрстки</h2>
        <div style="display: grid; grid-template-columns: 1fr 1.2fr; gap: 28px; height: 860px;">
          <!-- Empty void + space-between trap card -->
          <div style="background: #FFFFFF; border: 1px solid rgba(29,32,35,0.15); border-radius: 14px; padding: 24px; display: flex; flex-direction: column; justify-content: space-between; height: 860px;">
            <p style="font-size: 20px; line-height: 1.3;">Верхний заголовок карточки</p>
            <p style="font-size: 18px; line-height: 1.3;">Нижняя подпись внизу пустой карточки</p>
          </div>
          <!-- Redundant boxed wrapper around single dc-table extending into footer (-9px overlap) -->
          <div style="background: #FFFFFF; border: 1px solid rgba(29,32,35,0.15); border-radius: 14px; padding: 24px; height: 860px;">
            <dc-table style="display: block;">
              <table class="dc-table-el" style="width: 100%; border-collapse: collapse; font-size: 18px;">
                <thead><tr><th style="text-align:left; padding: 8px;">Регион</th><th style="text-align:right; padding: 8px;">Эффект</th></tr></thead>
                <tbody>
                  <tr><td style="padding: 8px;">Москва</td><td style="text-align:right; padding: 8px;">+14,2%</td></tr>
                  <tr><td style="padding: 8px;">Северо-Запад</td><td style="text-align:right; padding: 8px;">+11,8%</td></tr>
                </tbody>
              </table>
            </dc-table>
          </div>
        </div>
        <!-- Heuristic / explicit footer colliding by -9px (content bottom = 48+41+24+860 = 973, footer top = 964) -->
        <div style="position: absolute; left: 64px; right: 64px; top: 964px; font-size: 16px; color: #5C6470;">
          Источник: тестовый фикстур-отчёт 2026
        </div>
      </section>
    `);

    const res = await withPage(html, {}, (page) =>
      runDomLint(page, {
        config: { visualRegister: 'pitch', pptxPolicy: 'strict-corporate', pack: 'nova' },
        pack: { id: 'nova', tokens: { pptxPolicy: 'strict-corporate' } },
      })
    );

    assert.ok(
      res.errors.some((e) => e.includes('container-dead-void')),
      `Expected container-dead-void error, got:\n${res.errors.join('\n')}`
    );
    assert.ok(
      res.errors.some((e) => e.includes('space-between-void-trap')),
      `Expected space-between-void-trap error, got:\n${res.errors.join('\n')}`
    );
    assert.ok(
      res.errors.some((e) => e.includes('redundant-wrapper-card')),
      `Expected redundant-wrapper-card error, got:\n${res.errors.join('\n')}`
    );
    assert.ok(
      res.errors.some((e) => e.includes('footer-clearance')),
      `Expected footer-clearance error, got:\n${res.errors.join('\n')}`
    );
  });

  // =========================================================================
  // TEST 6: Per-slide OOXML native table check (Slide 2 missing <a:tbl> even when Slide 1 has one)
  // =========================================================================
  it('6. Per-slide OOXML check FAILS if Slide 2 loses its native <a:tbl> even when Slide 1 has a table', async () => {
    const slide1WithTable = `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree><p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr><a:tc/></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame></p:spTree></p:cSld>
</p:sld>`;
    const slide2NoTable = `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Таблица потерялась</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
</p:sld>`;

    const buf = await buildMockPptxZip({ slidesXml: [slide1WithTable, slide2NoTable] });
    const pptxPath = path.join(tmpDir, 'missing-slide2-table.pptx');
    await fs.writeFile(pptxPath, buf);

    const ir = {
      slides: [
        { slideIndex: 1, items: [{ kind: 'table' }] },
        { slideIndex: 2, items: [{ kind: 'table' }] },
      ],
    };

    const res = await lintPptx(pptxPath, ir, { metaProfile: 'blank' });
    assert.ok(
      res.errors.some((e) => e.includes('slide2.xml') && e.includes('<a:tbl>')),
      `Expected per-slide missing <a:tbl> error on slide2.xml, got:\n${res.errors.join('\n')}`
    );
    assert.equal(res.perSlide[0].actualTables, 1);
    assert.equal(res.perSlide[1].actualTables, 0);
  });

  // =========================================================================
  // TEST 7: density-rules.mjs & copyfit.mjs
  // =========================================================================
  it('7. density-rules resolves all 6 tiers & copyfit returns ok / trim / extend verdicts', async () => {
    assert.equal(Object.keys(DENSITY_TIERS).length, 6);
    assert.ok(EXEMPT_SPATIAL_TOPOLOGIES.has('cover'));
    assert.ok(EXEMPT_SPATIAL_TOPOLOGIES.has('closing'));
    assert.equal(resolveSlideDensityTier('custom', null, null, 'a4-portrait'), 'sheet');
    assert.equal(resolveSlideDensityTier('cover', null, 'dossier', '16x9'), 'sculptural');
    assert.equal(resolveSlideDensityTier('custom', 'deep-dossier', null, '16x9'), 'deep-dossier');
    assert.equal(resolveSlideDensityTier('card-matrix', null, null, '16x9'), 'structured');
    assert.equal(resolveSlideDensityTier('custom', null, 'dossier', '16x9'), 'dossier');

    const longText = repeatWords(['Слово', 'строка', 'текст', 'абзац', 'анализ'], 70);
    const html = buildHtmlDoc(`
      <section class="dc-slide" data-topology="dossier">
        <div style="width: 480px; display: flex; flex-direction: column; gap: 20px;">
          <p data-flow="lead" data-lines="2-3" style="font-size: 20px; line-height: 1.3;">
            Короткий выверенный абзац для проверки попадания точно в целевой диапазон строк на слайде.
          </p>
          <p data-flow="too-long" data-lines="2" style="font-size: 20px; line-height: 1.3;">
            ${longText}
          </p>
          <p data-flow="too-short" data-lines="4-5" style="font-size: 20px; line-height: 1.3;">
            Одна короткая строка.
          </p>
        </div>
      </section>
    `);

    const cf = await withPage(html, {}, (page) => runCopyfit(page, {}));
    assert.equal(cf.flowCount, 3);
    const byId = Object.fromEntries(cf.flows.map((f) => [f.id, f]));
    assert.equal(byId.lead.verdict, 'ok', `Expected ok, got ${byId.lead.verdict} (lines=${byId.lead.visualLines})`);
    assert.match(byId['too-long'].verdict, /^trim -\d+ words$/);
    assert.match(byId['too-short'].verdict, /^extend \+\d+ words$/);
  });

  // =========================================================================
  // TEST 8: brand-chrome-guard, sync-footer-baseline, typography & cadence
  // =========================================================================
  it('8. brand-chrome-guard, sync-footer-baseline, typography & cadence rules work accurately', async () => {
    const brand = {
      requireSvgPathsOnly: true,
      forbiddenSelectors: ['.nova-corner-mark'],
      chromeLayouts: {
        content: {
          marks: [{ id: 'nova-logo', x: 1760, y: 40, w: 96, h: 96 }],
          safeZones: [{ id: 'logo-zone', x: 1740, y: 20, w: 140, h: 140 }],
        },
      },
    };

    const html = buildHtmlDoc(`
      <section class="dc-slide" data-topology="card-matrix" data-slide-kind="content" style="padding: 40px 60px;">
        <!-- Chrome mark has forbidden <text> inside <svg> AND shifted by 20px -->
        <div data-dc-chrome="mark" data-chrome-id="nova-logo" style="position: absolute; left: 1780px; top: 40px; width: 96px; height: 96px;">
          <svg width="96" height="96"><rect width="96" height="96" fill="#FF0032"/><text x="10" y="50">NOVA</text></svg>
        </div>
        <!-- Forbidden legacy selector -->
        <div class="nova-corner-mark" style="position: absolute; left: 10px; top: 10px; width: 10px; height: 10px;"></div>
        <!-- Heading collides with logo safe zone AND uses m-dash + straight Cyrillic quotes + banned font -->
        <h2 style="font-family: Inter, sans-serif; font-size: 32px; width: 1780px;">Заголовок — "прямые кавычки"</h2>
        <!-- Misaligned synced footer lines (> 2.5px) -->
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 40px;">
          <div data-card style="padding: 16px;">
            <p style="font-size: 18px; line-height: 1.3;">Строка один.</p>
            <div data-sync-line="footer" style="margin-top: 10px; font-size: 16px;">Итог 1</div>
          </div>
          <div data-card style="padding: 16px;">
            <p style="font-size: 18px; line-height: 1.3;">Строка один.</p>
            <div data-sync-line="footer" style="margin-top: 30px; font-size: 16px;">Итог 2</div>
          </div>
        </div>
      </section>
    `);

    const res = await withPage(html, {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { brand, tokens: {} } })
    );

    assert.ok(res.errors.some((e) => e.includes('brand-chrome-guard') && e.includes('forbidden <text>')));
    assert.ok(res.errors.some((e) => e.includes('brand-chrome-guard') && e.includes('misaligned')));
    assert.ok(res.errors.some((e) => e.includes('brand-chrome-guard') && e.includes('.nova-corner-mark')));
    assert.ok(res.errors.some((e) => e.includes('brand-chrome-guard') && e.includes('safe zone')));
    assert.ok(res.errors.some((e) => e.includes('sync-footer-baseline')));
    assert.ok(res.errors.some((e) => e.includes('m-dash')));
    assert.ok(res.errors.some((e) => e.includes('Straight Cyrillic quotes')));
    assert.ok(res.errors.some((e) => e.includes('Banned default AI display font')));
  });

  // =========================================================================
  // TEST 9: OOXML V2 typography, metadata profiles ('blank'|'corporate'), brand-ooxml-guard & lintPdf
  // =========================================================================
  it('9. ooxml-lint enforces metaProfile (blank|corporate), <a:lnSpc>, theme fonts, integerFontSizes, zero faux-bold & brand-ooxml-guard', async () => {
    // 9a. Failing PPTX with corporate brand violations
    const badSlideXml = `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="2" name="BodyBox"/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="11000000" y="200000"/><a:ext cx="1000000" cy="800000"/></a:xfrm></p:spPr>
      <p:txBody>
        <a:p><a:r><a:rPr sz="950" b="1"/><a:t>Первая строка абзаца без lnSpc</a:t></a:r></a:p>
        <a:p><a:r><a:rPr sz="800"/><a:t>Вторая строка абзаца</a:t></a:r></a:p>
      </p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
</p:sld>`;
    const badThemeXml = `<?xml version="1.0" encoding="UTF-8"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <a:themeElements><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont></a:fontScheme></a:themeElements>
</a:theme>`;
    const badCoreXml = `<?xml version="1.0" encoding="UTF-8"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:creator>wrong@example.com</dc:creator>
  <dc:subject>Leak</dc:subject>
</cp:coreProperties>`;

    const badBuf = await buildMockPptxZip({
      slidesXml: [badSlideXml],
      themeXml: badThemeXml,
      coreXml: badCoreXml,
    });
    const badPptxPath = path.join(tmpDir, 'bad-brand.pptx');
    await fs.writeFile(badPptxPath, badBuf);

    const novaPack = {
      id: 'nova',
      tokens: { id: 'nova', bodyFont: 'Onest', fonts: { body: 'Onest', display: 'Onest Medium' } },
      brand: {
        metadata: { profileName: 'corporate', creator: 'brand@nova.example', author: 'brand@nova.example' },
        pptx: { integerFontSizes: true, minFontSizePt: 9, zeroFauxBold: true, noBoldFontPattern: 'Medium$' },
        chromeLayouts: {
          content: {
            marks: [{ id: 'nova-logo', xEmu: 11200000, yEmu: 254000, cxEmu: 609600, cyEmu: 609600 }],
            safeZones: [{ id: 'logo-safe', xEmu: 11100000, yEmu: 150000, cxEmu: 800000, cyEmu: 800000 }],
          },
        },
      },
    };

    const badRes = await lintPptx(
      badPptxPath,
      { slides: [{ slideIndex: 1, topology: 'dossier', items: [] }] },
      { metaProfile: 'corporate', pack: novaPack }
    );

    assert.ok(badRes.errors.some((e) => e.includes('brand@nova.example')));
    assert.ok(badRes.errors.some((e) => e.includes('<dc:subject>')));
    assert.ok(badRes.errors.some((e) => e.includes('Calibri')));
    assert.ok(badRes.errors.some((e) => e.includes('b="1"')));
    assert.ok(badRes.errors.some((e) => e.includes('non-integer sz="950"')));
    assert.ok(badRes.errors.some((e) => e.includes('missing <a:lnSpc>')));
    assert.ok(badRes.errors.some((e) => e.includes('Extension="svg"')));
    assert.ok(badRes.errors.some((e) => e.includes('brand-ooxml-guard') && e.includes('nova-logo')));
    assert.ok(badRes.errors.some((e) => e.includes('brand-ooxml-guard') && e.includes('collides with logo safe box')));

    // 9b. Passing Corporate PDF vs Blank PDF
    const pdfDoc = await PDFDocument.create();
    pdfDoc.addPage([600, 400]);
    pdfDoc.setCreator('brand@nova.example');
    pdfDoc.setTitle('');
    pdfDoc.setAuthor('');
    pdfDoc.setSubject('');
    pdfDoc.setKeywords([]);
    pdfDoc.setProducer('');
    const corpPdfPath = path.join(tmpDir, 'corp-meta.pdf');
    await fs.writeFile(corpPdfPath, await pdfDoc.save());

    const corpPdfRes = await lintPdf(corpPdfPath, { metaProfile: 'corporate', brandMetadata: novaPack.brand.metadata });
    assert.equal(corpPdfRes.errors.length, 0, `Unexpected corporate PDF errors: ${corpPdfRes.errors.join('\n')}`);

    const blankPdfRes = await lintPdf(corpPdfPath, { metaProfile: 'blank' });
    assert.ok(blankPdfRes.errors.some((e) => e.includes('Creator="brand@nova.example"')));

    // 9c. Clean V2 PPTX with dual blip+svgBlip at exact EMU, <a:lnSpc>, custom theme, integer sz, brand creator -> PASSES (0 errors)
    const cleanSlideXml = `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart">
  <p:cSld><p:spTree>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="2" name="BodyBox"/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="500000" y="500000"/><a:ext cx="8000000" cy="1200000"/></a:xfrm></p:spPr>
      <p:txBody>
        <a:p><a:pPr><a:lnSpc><a:spcPts val="1400"/></a:lnSpc></a:pPr><a:r><a:rPr sz="1000"/><a:t>Первая строка с корректным межстрочным интервалом</a:t></a:r></a:p>
        <a:p><a:pPr><a:lnSpc><a:spcPts val="1400"/></a:lnSpc></a:pPr><a:r><a:rPr sz="1000"/><a:t>Вторая строка абзаца</a:t></a:r></a:p>
      </p:txBody>
    </p:sp>
    <p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr><a:tc/></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>
    <p:graphicFrame><a:graphic><a:graphicData><c:chart r:id="rId2"/></a:graphicData></a:graphic></p:graphicFrame>
  </p:spTree></p:cSld>
</p:sld>`;
    const cleanLayoutXml = `<?xml version="1.0" encoding="UTF-8"?>
<p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld><p:spTree>
    <p:pic>
      <p:nvPicPr><p:cNvPr id="10" name="nova-logo" descr="nova-logo"/></p:nvPicPr>
      <p:blipFill><a:blip r:embed="rId1"><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip r:embed="rId2"/></a:ext></a:extLst></a:blip></p:blipFill>
      <p:spPr><a:xfrm><a:off x="11200400" y="254200"/><a:ext cx="609600" cy="609600"/></a:xfrm></p:spPr>
    </p:pic>
  </p:spTree></p:cSld>
</p:sldLayout>`;
    const cleanThemeXml = `<?xml version="1.0" encoding="UTF-8"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <a:themeElements><a:fontScheme name="Nova"><a:majorFont><a:latin typeface="Onest Medium"/></a:majorFont><a:minorFont><a:latin typeface="Onest"/></a:minorFont></a:fontScheme></a:themeElements>
</a:theme>`;
    const cleanCoreXml = `<?xml version="1.0" encoding="UTF-8"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:creator>brand@nova.example</dc:creator>
</cp:coreProperties>`;
    const cleanCtXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="svg" ContentType="image/svg+xml"/>
</Types>`;

    const cleanBuf = await buildMockPptxZip({
      slidesXml: [cleanSlideXml],
      layoutsXml: [cleanLayoutXml],
      themeXml: cleanThemeXml,
      coreXml: cleanCoreXml,
      contentTypesXml: cleanCtXml,
    });
    const cleanPptxPath = path.join(tmpDir, 'clean-brand.pptx');
    await fs.writeFile(cleanPptxPath, cleanBuf);

    const cleanRes = await lintPptx(
      cleanPptxPath,
      { slides: [{ slideIndex: 1, topology: 'dossier', items: [{ kind: 'table' }, { kind: 'chart' }] }] },
      { metaProfile: 'corporate', pack: novaPack }
    );
    assert.equal(cleanRes.errors.length, 0, `Expected 0 errors on clean brand PPTX, got:\n${cleanRes.errors.join('\n')}`);
  });

  // =========================================================================
  // TEST 11: Topology cadence downgrade (WARNING) & dossier series exemption
  // =========================================================================
  it('11. 3 consecutive non-dossier topologies emit WARNING (not ERROR); 3 consecutive dossier slides are exempt', async () => {
    const mkSlide = (topo) => `
      <section class="dc-slide" data-topology="${topo}" style="gap: 20px;">
        <h2 style="font-size: 32px;">Слайд формата ${topo}</h2>
        <div style="border-left: 2px solid #FF0032; padding-left: 20px; height: 400px;">
          <p style="font-size: 18px; line-height: 1.3;">Короткий текст в колонке с одиночной левой границей (не boxed surface).</p>
        </div>
      </section>
    `;
    const cmRes = await withPage(buildHtmlDoc(mkSlide('card-matrix').repeat(3)), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.equal(cmRes.errors.length, 0, `Unexpected errors: ${cmRes.errors.join('\n')}`);
    assert.ok(cmRes.warnings.some((w) => w.includes('3 consecutive slides')));

    const dosRes = await withPage(buildHtmlDoc(mkSlide('dossier').repeat(3)), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.equal(dosRes.errors.length, 0, `Unexpected errors: ${dosRes.errors.join('\n')}`);
    assert.ok(!dosRes.warnings.some((w) => w.includes('3 consecutive slides')));
  });

  // =========================================================================
  // TEST 10: contact-sheet.mjs dual sheets (320px + 1280px), dynamic A4 portrait & LO skip safety
  // =========================================================================
  it('10. contact-sheet renders both 320px and 1280px sheets with dynamic A4 aspect ratio & handles LO crash cleanly', async () => {
    const a4Spec = { widthPx: 1240, heightPx: 1754, format: 'a4-portrait' };
    const html = buildHtmlDoc(
      `<section class="dc-slide" data-topology="sheet">
        <h2 style="font-size: 36px;">Одностраничник A4 Portrait</h2>
        <p style="font-size: 20px; margin-top: 20px;">Проверка динамического соотношения сторон контакт-листа.</p>
      </section>`,
      a4Spec
    );

    const previewDir = path.join(tmpDir, 'preview');
    const out = await withPage(html, a4Spec, (page) =>
      renderPreviewsAndSheet(page, previewDir, a4Spec)
    );

    assert.equal(path.basename(out.squintSheetPath), 'contact-sheet-320.png');
    assert.equal(path.basename(out.sheetPath), 'contact-sheet.png');

    const squintMeta = await sharp(out.squintSheetPath).metadata();
    const detailMeta = await sharp(out.sheetPath).metadata();
    // Portrait aspect ratio => height > width on single-slide sheet
    assert.ok(squintMeta.height > squintMeta.width, `Expected portrait squint sheet, got ${squintMeta.width}x${squintMeta.height}`);
    assert.ok(detailMeta.height > detailMeta.width, `Expected portrait detail sheet, got ${detailMeta.width}x${detailMeta.height}`);
    assert.ok(detailMeta.width >= 1280, `Expected >= 1280px detail sheet width, got ${detailMeta.width}`);
    assert.ok(squintMeta.width < 420, `Expected ~344px squint sheet width, got ${squintMeta.width}`);

    // Verify LibreOffice failure returns clean { ok: false, skipped: true } without throwing
    const loRes = await verifyPptxWithLibreOffice(
      path.join(tmpDir, 'nonexistent.pptx'),
      path.join(previewDir, 'pptx-verify'),
      { sofficePath: path.join(tmpDir, 'nonexistent-soffice-binary') }
    );
    assert.equal(loRes.ok, false);
    assert.equal(loRes.skipped, true);
    assert.ok(typeof loRes.reason === 'string' && loRes.reason.length > 0);
  });

  // =========================================================================
  // TEST 12: V3 Anti-Void Guards (vertical-void-band, center-void-trap, slide-fill-coverage) & cjk-tofu
  // =========================================================================
  it('12. V3 spatial void guards catch 55%+ centered empty content slide & [cjk-tofu] catches CJK chars when brand.typography.banCjk is true', async () => {
    const voidHtml = buildHtmlDoc(`
      <section class="dc-slide" data-slide-kind="content" data-topology="custom" style="padding: 56px 72px; position: relative;">
        <header class="dc-header" style="margin-bottom: 24px;">
          <h2 style="font-size: 40px; line-height: 1.15;">Заголовок слайда с пустой серединой</h2>
        </header>
        <div class="dc-body dc-body--center" style="flex: 1; display: flex; flex-direction: column; justify-content: center;">
          <p style="max-width: 720px; font-size: 20px; line-height: 1.4;">Короткий текст в центре огромного пустого холста с двумя большими пустыми полосами сверху и снизу – плюс проверка иероглифа 支小宝 на ограниченном шрифте.</p>
        </div>
        <footer class="dc-footer" style="font-size: 16px;">Источник: проверка QA.</footer>
      </section>
    `);

    const res = await withPage(voidHtml, {}, (page) =>
      runDomLint(page, {
        config: { visualRegister: 'pitch', pack: 'nova' },
        pack: { id: 'nova', brand: { typography: { banCjk: true } }, tokens: { id: 'nova', visualRegister: 'pitch' } },
      })
    );

    assert.ok(
      res.errors.some((e) => e.includes('center-void-trap')),
      `Expected center-void-trap error, got:\n${res.errors.join('\n')}`
    );
    assert.ok(
      res.errors.some((e) => e.includes('bottom-canyon')),
      `Expected bottom-canyon error, got:\n${res.errors.join('\n')}`
    );
    assert.ok(
      res.errors.some((e) => e.includes('work-empty-rect')),
      `Expected work-empty-rect error, got:\n${res.errors.join('\n')}`
    );
    assert.ok(
      res.errors.some((e) => e.includes('cjk-tofu')),
      `Expected cjk-tofu error, got:\n${res.errors.join('\n')}`
    );
  });

  // =========================================================================
  // TEST 14: V4 bottom-canyon calibration (pass / warn / error / error)
  // =========================================================================
  it('14. V4 bottom-canyon enforces calibrated thresholds on workH (~800px): 40px pass, 60px warn, 110px error', async () => {
    const mkSlide = (contentH) => `
      <section class="dc-slide" data-slide-kind="content" data-topology="two-col" data-scale="T4" style="padding: 56px 64px;">
        <header class="dc-header" style="height: 80px; margin-bottom: 16px;">
          <h2 class="dc-title" style="font-size: 40px;">Заголовок проверки нижнего каньона</h2>
        </header>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 32px; height: ${contentH}px;">
          <p style="font-size: 24px; line-height: 1.35;">Левая колонка контента точно заданной высоты с выравненным низом по сетке.</p>
          <p style="font-size: 24px; line-height: 1.35;">Правая колонка контента идентичной высоты для точной калибровки порога.</p>
        </div>
        <footer class="dc-footer" style="margin-top: auto; height: 24px; font-size: 18px;">Источник: внутренний расчёт</footer>
      </section>
    `;

    // H = 1080 - 56(top) - 56(bot) - 80(hdr) - 16(hdrGap) - 24(ftr) - 20(ftrGap) = 828px.
    // Gap thresholds: warn >= max(48, 0.065*828=54) = 54px, err >= max(88, 0.115*828=95.2) = 96px.
    // Place blocks of height = H - gap
    const buildGapSlide = (gapPx) => `
      <section class="dc-slide" data-slide-kind="content" data-topology="two-col" data-scale="T4" style="padding: 56px 64px;">
        <header class="dc-header" style="height: 80px; margin-bottom: 16px;">
          <h2 style="font-size: 40px; line-height: 1.2;">Калибровка зазора ${gapPx}px</h2>
        </header>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 32px;">
          <div style="height: ${828 - gapPx}px; display: flex; flex-direction: column; justify-content: flex-end;">
            <p style="font-size: 24px; line-height: 1.35;">Якорь левой колонки на заданном уровне.</p>
          </div>
          <div style="height: ${828 - gapPx}px; display: flex; flex-direction: column; justify-content: flex-end;">
            <p style="font-size: 24px; line-height: 1.35;">Якорь правой колонки на том же уровне.</p>
          </div>
        </div>
        <footer class="dc-footer" style="position: absolute; left: 64px; right: 64px; bottom: 56px; height: 24px; font-size: 18px;">Источник: калибровка V4</footer>
      </section>
    `;

    const checkGap = async (gapPx) =>
      withPage(buildHtmlDoc(buildGapSlide(gapPx)), {}, (page) =>
        runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
      );

    const passRes = await checkGap(36);
    assert.ok(!passRes.errors.some((e) => e.includes('bottom-canyon')), `36px unexpectedly failed: ${passRes.errors.join('\n')}`);
    assert.ok(!passRes.warnings.some((w) => w.includes('bottom-canyon')), `36px unexpectedly warned: ${passRes.warnings.join('\n')}`);

    const warnRes = await checkGap(64);
    assert.ok(!warnRes.errors.some((e) => e.includes('bottom-canyon')), `64px unexpectedly errored: ${warnRes.errors.join('\n')}`);
    assert.ok(warnRes.warnings.some((w) => w.includes('bottom-canyon')), `64px expected warning, got: ${warnRes.warnings.join('\n')}`);

    const errRes = await checkGap(116);
    assert.ok(errRes.errors.some((e) => e.includes('bottom-canyon')), `116px expected error, got: ${errRes.errors.join('\n')}`);
  });

  // =========================================================================
  // TEST 15: V4 ragged-bottom (7:5 short right vs short left vs 2x2 stacked grid)
  // =========================================================================
  it('15. V4 ragged-bottom catches 200px short column on right or left while stacked 2x2 grid next to full column passes', async () => {
    const mkColSlide = (leftTopPad, rightTopPad, extraRightBottom = true) => `
      <section class="dc-slide" data-slide-kind="content" data-topology="two-col" data-scale="T4" style="padding: 56px 64px;">
        <header class="dc-header" style="height: 80px; margin-bottom: 16px;">
          <h2 style="font-size: 40px;">Баланс колонок 7:5</h2>
        </header>
        <div class="dc-field dc-field--full">
          <div data-span="7" style="display: flex; flex-direction: column; justify-content: space-between;">
            <p style="font-size: 24px; line-height: 1.35;">Верхний блок левой широкой колонки с ключевыми фактами и данными.</p>
            <p style="font-size: 24px; line-height: 1.35; margin-top: ${leftTopPad}px;">Нижний вывод левой колонки.</p>
          </div>
          <div data-span="5" style="display: flex; flex-direction: column;">
            <p style="font-size: 24px; line-height: 1.35;">Верхний блок правой колонки.</p>
            ${extraRightBottom ? `<p style="font-size: 24px; line-height: 1.35; margin-top: ${rightTopPad}px;">Нижний блок правой колонки.</p>` : ''}
          </div>
        </div>
        <footer class="dc-footer" style="margin-top: 20px; height: 24px; font-size: 18px;">Источник: V4 тест баланса</footer>
      </section>
    `;

    const baseFieldCss = `
      .dc-field { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); column-gap: 32px; flex: 1; min-height: 0; align-items: stretch; }
      .dc-field > [data-span="5"] { grid-column: span 5; min-width: 0; min-height: 0; }
      .dc-field > [data-span="7"] { grid-column: span 7; min-width: 0; min-height: 0; }
    `;

    // Right column ends cleanly high while left reaches bottom
    const shortRight = await withPage(buildHtmlDoc(mkColSlide(420, 40, false), { extraCss: baseFieldCss }), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.ok(
      shortRight.errors.some((e) => e.includes('ragged-bottom') && e.includes('right column')),
      `Expected ragged-bottom on right column, got:\n${shortRight.errors.join('\n')}`
    );

    // Mirrored: Left column short while right reaches bottom
    const shortLeftHtml = `
      <section class="dc-slide" data-slide-kind="content" data-topology="two-col" data-scale="T4" style="padding: 56px 64px;">
        <header class="dc-header" style="height: 80px; margin-bottom: 16px;">
          <h2 style="font-size: 40px;">Баланс колонок 5:7</h2>
        </header>
        <div class="dc-field dc-field--full">
          <div data-span="5">
            <p style="font-size: 24px; line-height: 1.35;">Короткий левый тезис.</p>
          </div>
          <div data-span="7" style="display: flex; flex-direction: column; justify-content: flex-end;">
            <p style="font-size: 24px; line-height: 1.35;">Длинная правая колонка до самого низа рабочей области.</p>
          </div>
        </div>
        <footer class="dc-footer" style="margin-top: 20px; height: 24px; font-size: 18px;">Источник: V4 тест</footer>
      </section>
    `;
    const shortLeft = await withPage(buildHtmlDoc(shortLeftHtml, { extraCss: baseFieldCss }), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.ok(
      shortLeft.errors.some((e) => e.includes('ragged-bottom') && e.includes('left column')),
      `Expected ragged-bottom on left column, got:\n${shortLeft.errors.join('\n')}`
    );

    // 4:8 grid with 1 tall left module and 2x2 stacked right modules reaching bottom -> ZERO ragged-bottom error
    const stackedOkHtml = `
      <section class="dc-slide" data-slide-kind="content" data-topology="custom" data-scale="T4" style="padding: 56px 64px;">
        <header class="dc-header" style="height: 76px; margin-bottom: 16px;">
          <h2 style="font-size: 40px;">Стек 4:8 (1 высокий модуль слева + 2 ряда справа)</h2>
        </header>
        <div class="dc-grid" data-cols="12" data-rows="8" style="flex:1; display:grid; grid-template-columns: repeat(12, minmax(0,1fr)); grid-template-rows: repeat(8, minmax(0,1fr)); column-gap: 32px; row-gap: 16px;">
          <div class="dc-zone" data-col="1" data-col-span="4" data-row="1" data-row-span="8" style="grid-column: 1 / span 4; grid-row: 1 / span 8; display:flex; flex-direction:column; justify-content:space-between;">
            <p style="font-size:22px; line-height:1.35;">Верх левой зоны</p>
            <p style="font-size:22px; line-height:1.35;">Середина левой зоны</p>
            <p style="font-size:22px; line-height:1.35;">Низ левой зоны</p>
          </div>
          <div class="dc-zone" data-col="5" data-col-span="8" data-row="1" data-row-span="4" style="grid-column: 5 / span 8; grid-row: 1 / span 4; display:flex; flex-direction:column; justify-content:space-between;">
            <p style="font-size:22px; line-height:1.35;">Верхний правый пояс — ключевые драйверы выручки и маржи.</p>
            <p style="font-size:22px; line-height:1.35;">Подпись верхнего пояса</p>
          </div>
          <div class="dc-zone" data-col="5" data-col-span="8" data-row="5" data-row-span="4" style="grid-column: 5 / span 8; grid-row: 5 / span 4; display:flex; flex-direction:column; justify-content:space-between;">
            <p style="font-size:22px; line-height:1.35;">Нижний правый пояс — сравнительная экономика направлений.</p>
            <p style="font-size:22px; line-height:1.35;">Нижняя строка правого пояса до самой рельсы.</p>
          </div>
        </div>
        <footer class="dc-footer" style="margin-top: 20px; height: 24px; font-size: 18px;">Источник: тест стека 4:8</footer>
      </section>
    `;
    const stackedRes = await withPage(buildHtmlDoc(stackedOkHtml), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.ok(
      !stackedRes.errors.some((e) => e.includes('ragged-bottom') || e.includes('gridline-drift')),
      `Expected stacked 2-row right column next to 8-row left column to PASS ragged-bottom, got:\n${stackedRes.errors.join('\n')}`
    );
  });

  // =========================================================================
  // TEST 16 & 17: interior-canyon, work-empty-rect & closing-board vs closing-message
  // =========================================================================
  it('16. interior-canyon, work-empty-rect, closing-board enforcement & editorial-pause work accurately', async () => {
    // 16a. margin-top:auto interior canyon + detached bottom rail
    const canyonHtml = `
      <section class="dc-slide" data-slide-kind="closing" data-topology="closing" data-closing-layout="message" data-scale="T3" style="padding: 56px 64px; display:flex; flex-direction:column;">
        <header class="dc-header" style="margin-bottom: 16px;">
          <h2 style="font-size: 40px;">Финальные условия пилота и решение ИК</h2>
        </header>
        <dc-table style="display:block;">
          <table style="width:100%; font-size: 20px;">
            <thead><tr><th>Критерий</th><th>Порог</th></tr></thead>
            <tbody><tr><td>Конверсия пилота</td><td>≥ 18%</td></tr></tbody>
          </table>
        </dc-table>
        <div style="margin-top: auto; border-top: 1px solid rgba(29,32,35,0.16); padding-top: 16px;">
          <p style="font-size: 22px;">Решение: выделить бюджет 5,0 млн ₽ двумя траншами при прохождении гейта Q2.</p>
        </div>
        <footer class="dc-footer" style="margin-top: 20px; font-size: 18px;">Источник: решение ИК</footer>
      </section>
    `;
    const canyonRes = await withPage(buildHtmlDoc(canyonHtml), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.ok(canyonRes.warnings.some((w) => w.includes('spatial-intent-conflict')), `Expected closing-layout conflict warning, got:\n${canyonRes.warnings.join('\n')}`);
    assert.ok(canyonRes.errors.some((e) => e.includes('interior-canyon') || e.includes('work-empty-rect')), `Expected interior-canyon/work-empty-rect on detached closing-board, got:\n${canyonRes.errors.join('\n')}`);

    // 16b. Sparse closing-message exempts cleanly (0 void errors)
    const msgClosingHtml = `
      <section class="dc-slide" data-slide-kind="closing" data-topology="closing" data-closing-layout="message" style="padding: 72px 64px; justify-content: center;">
        <h2 style="font-size: 56px;">Спасибо за внимание</h2>
        <p style="font-size: 24px; margin-top: 16px;">Core Architecture Team · 2026</p>
      </section>
    `;
    const msgRes = await withPage(buildHtmlDoc(msgClosingHtml), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.equal(msgRes.errors.length, 0, `Sparse closing-message should pass cleanly, got:\n${msgRes.errors.join('\n')}`);

    // 16c. Declared editorial pause exempts only its declared zone
    const rightPara = repeatWords(['Анализ', 'подтверждает', 'устойчивый', 'рост', 'выручки', 'сегмента', 'корпоративных', 'сервисов', 'за', 'счёт', 'платформы', 'и', 'канала'], 38);
    const pauseHtml = `
      <section class="dc-slide" data-slide-kind="content" data-topology="custom" data-scale="T5" style="padding: 56px 64px;">
        <header class="dc-header" style="height: 80px; margin-bottom: 16px;">
          <h2 style="font-size: 40px;">Манифест с осознанной паузой слева</h2>
        </header>
        <div class="dc-field dc-field--full">
          <div data-span="5" data-editorial-pause data-pause-reason="architectural margin balance around hero claim" style="height: 820px;"></div>
          <div data-span="7" style="display:grid; grid-template-rows: repeat(3, minmax(0, 1fr)); gap: 20px;">
            <div style="border-top: 1px solid rgba(29,32,35,0.2); padding-top: 14px;">
              <p style="font-size: 26px; line-height: 36px;"><strong>Ключевой тезис:</strong> ${rightPara}</p>
            </div>
            <div style="border-top: 1px solid rgba(29,32,35,0.2); padding-top: 14px;">
              <p style="font-size: 26px; line-height: 36px;"><strong>Второй драйвер:</strong> ${rightPara}</p>
            </div>
            <div style="border-top: 1px solid rgba(29,32,35,0.2); padding-top: 14px;">
              <p style="font-size: 26px; line-height: 36px;"><strong>Вывод мандата:</strong> ${rightPara}</p>
            </div>
          </div>
        </div>
        <footer class="dc-footer" style="margin-top: 20px; font-size: 18px;">Источник: журнал 2026</footer>
      </section>
    `;
    const pauseRes = await withPage(buildHtmlDoc(pauseHtml, { extraCss: `
      .dc-field { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); column-gap: 32px; flex: 1; min-height: 0; }
      .dc-field > [data-span="5"] { grid-column: span 5; min-width: 0; }
      .dc-field > [data-span="7"] { grid-column: span 7; min-width: 0; }
    ` }), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.ok(!pauseRes.errors.some((e) => e.includes('work-empty-rect') || e.includes('ragged-bottom')), `Editorial pause should not error, got:\n${pauseRes.errors.join('\n')}`);
  });

  // =========================================================================
  // TEST 17: gridline-drift, type-scale-underfill & boxed-slop anti-slop gate
  // =========================================================================
  it('17. gridline-drift, type-scale-underfill & boxed-slop (Swiss >6 full-bordered boxes) FAIL strictly', async () => {
    const slopCards = Array.from({ length: 8 }, (_, i) => `
      <div style="border: 1.5px solid #1D2023; background: #FFFFFF; padding: 14px;">
        <p style="font-size: 18px; line-height: 1.25;">Плитка ${i + 1}: шаблонный швейцарский блок.</p>
      </div>
    `).join('');

    const html = `
      <section class="dc-slide" data-slide-kind="content" data-topology="card-matrix" style="padding: 56px 64px;">
        <header class="dc-header" style="height: 76px; margin-bottom: 16px;">
          <h2 style="font-size: 36px;">Тест сетки, недомасштаба и boxed-slop</h2>
        </header>
        <div class="dc-grid" data-cols="12" data-rows="8" style="flex:1; display:grid; grid-template-columns: repeat(12, minmax(0,1fr)); grid-template-rows: repeat(8, minmax(0,1fr)); column-gap: 32px; row-gap: 16px;">
          <div class="dc-zone" data-col="1" data-col-span="12" data-row="1" data-row-span="4" style="grid-column: 1 / span 12; grid-row: 1 / span 4; margin-left: 12px; display:grid; grid-template-columns: repeat(4, 1fr); gap: 16px;">
            ${slopCards}
          </div>
        </div>
        <footer class="dc-footer" style="margin-top: 20px; font-size: 18px;">Источник: анти-слоп тест</footer>
      </section>
    `;

    const res = await withPage(buildHtmlDoc(html), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.ok(res.errors.some((e) => e.includes('gridline-drift')), `Expected gridline-drift error, got:\n${res.errors.join('\n')}`);
    assert.ok(res.errors.some((e) => e.includes('type-scale-underfill')), `Expected type-scale-underfill error, got:\n${res.errors.join('\n')}`);
    assert.ok(res.errors.some((e) => e.includes('boxed-slop')), `Expected boxed-slop error, got:\n${res.errors.join('\n')}`);
  });

  // =========================================================================
  // TEST 18: V4 copyfit layoutSuggestions measures concrete optical scale gain & stops before overflow
  // =========================================================================
  it('18. V4 copyfit recommends data-scale upgrade with positive measuredGainPx without overflow', async () => {
    const html = `
      <section class="dc-slide" data-slide-kind="content" data-topology="two-col" data-scale="T1" style="padding: 56px 64px;">
        <header class="dc-header" style="height: 76px; margin-bottom: 16px;">
          <h2 class="dc-title" style="font-size: 34px;">Короткий аналитический слайд на 18px</h2>
        </header>
        <div class="dc-field dc-field--full">
          <div data-span="6">
            <p style="font-size: 18px; line-height: 24px;">Первый короткий аналитический абзац с конкретными фактами о росте выручки сегмента B2B на 18,4% год к году за счёт новых пакетных подключений и снижения оттока корпоративных заказчиков в ключевых макрорегионах.</p>
          </div>
          <div data-span="6">
            <p style="font-size: 18px; line-height: 24px;">Второй короткий абзац поясняет влияние оптимизации капитальных затрат на операционную маржу и свободный денежный поток компании по итогам отчётного периода.</p>
          </div>
        </div>
        <footer class="dc-footer" style="margin-top: 20px; font-size: 18px;">Источник: отчёт компании</footer>
      </section>
    `;
    const cf = await withPage(buildHtmlDoc(html, { extraCss: `
      .dc-slide[data-scale="T2"] p { font-size: 20px !important; line-height: 28px !important; }
      .dc-slide[data-scale="T3"] p { font-size: 22px !important; line-height: 30px !important; }
      .dc-slide[data-scale="T4"] p { font-size: 24px !important; line-height: 32px !important; }
      .dc-slide[data-scale="T5"] p { font-size: 26px !important; line-height: 36px !important; }
      .dc-slide[data-scale="T6"] p { font-size: 28px !important; line-height: 38px !important; }
      .dc-field { display: grid; grid-template-columns: repeat(12, minmax(0,1fr)); column-gap: 32px; flex: 1; min-height: 0; }
      .dc-field > [data-span="6"] { grid-column: span 6; min-width: 0; }
    ` }), {}, (page) => runCopyfit(page, {}));

    assert.ok(Array.isArray(cf.layoutSuggestions) && cf.layoutSuggestions.length >= 1, 'Expected V4 layoutSuggestions');
    const sug = cf.layoutSuggestions[0];
    assert.equal(sug.kind, 'type-scale');
    assert.ok(sug.measuredGainPx > 20, `Expected positive scale gain > 20px, got ${sug.measuredGainPx}`);
    assert.ok(['T3', 'T4', 'T5', 'T6'].includes(sug.recommendedScale), `Expected T3+, got ${sug.recommendedScale}`);
  });

  // =========================================================================
  // TEST 13: V3 OOXML <p:bg> regex does NOT false-positive on foreground <p:pic>, and allowLightBackdrop bypasses
  // =========================================================================
  it('13. V3 OOXML allowLightBackdrop permits light-slide bg blipFill & <p:bg> regex ignores foreground <p:pic>', async () => {
    const fgPicLightSlide = `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="F7F8FA"/></a:solidFill></p:bgPr></p:bg>
    <p:spTree>
      <p:pic><p:nvPicPr><p:cNvPr id="5" name="fg-logo"/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill></p:pic>
    </p:spTree>
  </p:cSld>
</p:sld>`;

    const bgPicLightSlide = `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:bg><p:bgPr><a:blipFill><a:blip r:embed="rId3"/></a:blipFill></p:bgPr></p:bg>
    <p:spTree/>
  </p:cSld>
</p:sld>`;

    const buf = await buildMockPptxZip({ slidesXml: [fgPicLightSlide, bgPicLightSlide] });
    const pptxPath = path.join(tmpDir, 'light-bg-allowlist.pptx');
    await fs.writeFile(pptxPath, buf);

    const resAllowed = await lintPptx(
      pptxPath,
      {
        pptxPolicy: 'strict-corporate',
        slides: [
          { slideIndex: 1, bgHex: 'F7F8FA', allowLightBackdrop: false, items: [] },
          { slideIndex: 2, bgHex: 'E8EEF9', allowLightBackdrop: true, items: [] },
        ],
      },
      { metaProfile: 'blank', pack: { tokens: { pptxPolicy: 'strict-corporate', forbidBgBlipOnLight: true } } }
    );
    assert.equal(
      resAllowed.errors.length,
      0,
      `Expected 0 errors with solid bg+fg pic and allowLightBackdrop=true, got:\n${resAllowed.errors.join('\n')}`
    );

    const resDisallowed = await lintPptx(
      pptxPath,
      {
        pptxPolicy: 'strict-corporate',
        slides: [
          { slideIndex: 1, bgHex: 'F7F8FA', allowLightBackdrop: false, items: [] },
          { slideIndex: 2, bgHex: 'E8EEF9', allowLightBackdrop: false, items: [] },
        ],
      },
      { metaProfile: 'blank', pack: { tokens: { pptxPolicy: 'strict-corporate', forbidBgBlipOnLight: true } } }
    );
    assert.ok(
      resDisallowed.errors.some((e) => e.includes('slide2.xml') && e.includes('forbid') || e.includes('Forbidden <p:bg>')),
      `Expected Forbidden <p:bg> error on slide 2 when allowLightBackdrop=false, got:\n${resDisallowed.errors.join('\n')}`
    );
  });

  // =========================================================================
  // TEST 19: [accent-stripe-slop] catches attached side/top accent stripes & passes uniform cards
  // =========================================================================
  it('19. [accent-stripe-slop] catches curved border-left/top and table border-left stripes, passes clean borders', async () => {
    const dirtyHtml = `
      <section class="dc-slide" data-slide-kind="content" data-topology="two-col" style="padding: 56px 64px; gap: 20px;">
        <header class="dc-header" style="height: 76px;">
          <h2 style="font-size: 36px;">Тест присосок к шейпу</h2>
        </header>
        <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap: 20px;">
          <div style="background:#FFFFFF; border-radius:18px; border-left: 3px solid #FF5C77; padding: 18px;">
            <p style="font-size: 20px; line-height: 1.35;">Кривая красная присоска слева на скруглённой карточке.</p>
          </div>
          <div style="background:#FFF0F3; border-radius:18px; border-top: 2px solid #FF0032; padding: 18px;">
            <p style="font-size: 20px; line-height: 1.35;">Красная полоса сверху на скруглённой карточке.</p>
          </div>
          <div style="background:#FFFFFF; border-radius:18px; padding: 18px;">
            <table style="width:100%; border-collapse:separate; border-spacing:0;">
              <tr>
                <td style="border-left: 3px solid #FF0032; padding: 10px; font-size: 18px;">Ячейка с полосой</td>
                <td style="padding: 10px; font-size: 18px;">100</td>
              </tr>
            </table>
          </div>
        </div>
        <footer class="dc-footer" style="margin-top:auto; font-size:18px;">Источник: тест анти-слопа</footer>
      </section>
    `;

    const dirtyRes = await withPage(buildHtmlDoc(dirtyHtml), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    const accentErrors = dirtyRes.errors.filter((e) => e.includes('[accent-stripe-slop]'));
    assert.ok(accentErrors.length >= 3, `Expected >= 3 [accent-stripe-slop] errors, got ${accentErrors.length}:\n${dirtyRes.errors.join('\n')}`);

    const cleanHtml = `
      <section class="dc-slide" data-slide-kind="content" data-topology="two-col" style="padding: 56px 64px; gap: 20px;">
        <header class="dc-header" style="height: 76px;">
          <h2 style="font-size: 36px;">Чистые периметральные карточки и тонкие линии</h2>
        </header>
        <div style="display:grid; grid-template-columns: repeat(2, 1fr); gap: 24px; flex:1;">
          <div style="background:#FFFFFF; border: 1px solid rgba(255,0,50,0.35); border-radius:18px; padding: 24px;">
            <p style="font-size: 22px; line-height: 1.38;">${repeatWords(['Аккуратная', 'равномерная', 'рамка', 'вокруг', 'всей', 'карточки', 'и', 'плотный', 'текст'], 28)}</p>
            <div style="margin-top: 16px; border-bottom: 1px solid rgba(29,32,35,0.16); padding-bottom: 10px; font-size: 20px;">Разделитель 1px</div>
          </div>
          <div style="background:#FFFFFF; border: 1px solid rgba(29,32,35,0.12); border-radius:18px; padding: 24px;">
            <p style="font-size: 22px; line-height: 1.38;">${repeatWords(['Вторая', 'симметричная', 'карточка', 'с', 'одинаковой', 'высотой', 'и', 'ясным', 'ритмом'], 28)}</p>
          </div>
        </div>
        <footer class="dc-footer" style="margin-top:auto; font-size:18px;">Источник: чистый эталон</footer>
      </section>
    `;
    const cleanRes = await withPage(buildHtmlDoc(cleanHtml), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.equal(
      cleanRes.errors.filter((e) => e.includes('[accent-stripe-slop]')).length,
      0,
      `Clean slide should trigger 0 [accent-stripe-slop] errors, got:\n${cleanRes.errors.join('\n')}`
    );
  });

  // =========================================================================
  // TEST 20: [shape-overlap] catches grid row overflow occlusion & overlapping shapes
  // =========================================================================
  it('20. [shape-overlap] catches overflowing grid child behind sibling bar and overlapping cards', async () => {
    const collideHtml = `
      <section class="dc-slide" data-slide-kind="content" data-topology="broadsheet" style="padding: 56px 64px;">
        <header class="dc-header" style="height: 76px; margin-bottom: 16px;">
          <h2 style="font-size: 36px;">Тест наезда контента на нижнюю плашку</h2>
        </header>
        <div style="display:grid; grid-template-rows: 220px auto; gap: 16px; flex:1; min-height:0;">
          <div style="display:grid; grid-template-columns: repeat(2, 1fr); gap: 20px; min-height:0;">
            <div>
              <p style="font-size: 24px; line-height: 1.4;">${repeatWords(['Длинная', 'строка', 'текста', 'вылезает', 'за', 'нижнюю', 'границу', 'строки', 'сетки'], 45)}</p>
              <div style="font-size: 22px; line-height: 1.3;">Нижний подзаголовок, который наползает под плашку</div>
            </div>
            <div>
              <p style="font-size: 24px; line-height: 1.4;">Короткая колонка.</p>
            </div>
          </div>
          <div style="background:#FFFFFF; border: 1px solid #D0D7E2; border-radius: 18px; padding: 18px 22px; z-index:2; position:relative;">
            <div style="font-size: 20px;">Нижняя белая плашка перекрывает переполненный текст сверху.</div>
          </div>
        </div>
        <div style="position:relative; height: 120px; margin-top: 12px;">
          <div style="position:absolute; left:0; top:0; width: 420px; height: 90px; background:#FFFFFF; border:1px solid #CCC; border-radius:16px; padding:12px;">Карточка А</div>
          <div style="position:absolute; left:280px; top:20px; width: 420px; height: 90px; background:#FDF3F6; border:1px solid #FF0032; border-radius:16px; padding:12px;">Карточка Б поверх А</div>
        </div>
        <footer class="dc-footer" style="margin-top:auto; font-size:18px;">Источник: тест коллизий</footer>
      </section>
    `;

    const collideRes = await withPage(buildHtmlDoc(collideHtml), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    const overlapErrors = collideRes.errors.filter((e) => e.includes('[shape-overlap]'));
    assert.ok(overlapErrors.length >= 2, `Expected >= 2 [shape-overlap] errors, got:\n${collideRes.errors.join('\n')}`);

    // Tight 4px card-on-card collision (e.g. stacked card overflowing grid track) must also fail
    const microOverlapHtml = `
      <section class="dc-slide" data-slide-kind="content" data-topology="two-col" style="padding: 56px 64px;">
        <header class="dc-header" style="height: 76px; margin-bottom: 16px;">
          <h2 style="font-size: 36px;">Микронаезд 4px между карточками</h2>
        </header>
        <div style="display:grid; grid-template-rows: 140px 140px; gap: 10px; width: 600px;">
          <div style="background:#FFFFFF; border:1px solid #CCC; border-radius:16px; padding:18px; min-height: 154px;">Карточка 1 наезжает на 4px вниз</div>
          <div style="background:#FDF3F6; border:1px solid #FF0032; border-radius:16px; padding:18px;">Карточка 2 под краем Карточки 1</div>
        </div>
        <footer class="dc-footer" style="margin-top:auto; font-size:18px;">Источник: микротест коллизии</footer>
      </section>
    `;
    const microRes = await withPage(buildHtmlDoc(microOverlapHtml), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.ok(
      microRes.errors.some((e) => e.includes('[shape-overlap]')),
      `Expected 4px micro-overlap to FAIL [shape-overlap], got:\n${microRes.errors.join('\n')}`
    );
  });

  // =========================================================================
  // TEST 21: [radius-language-drift] catches mixed corners/square panels in rounded deck, passes uniform decks
  // =========================================================================
  it('21. [radius-language-drift] catches half-rounded & square intrusions inside rounded deck, allows all-square decks', async () => {
    const mixedHtml = `
      <section class="dc-slide" data-slide-kind="content" data-topology="card-matrix" style="padding: 56px 64px; gap: 18px;">
        <header class="dc-header" style="height: 76px;">
          <h2 style="font-size: 36px;">Тест смешения скруглённой и квадратной геометрии</h2>
        </header>
        <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap: 16px;">
          <div style="background:#FFFFFF; border-radius: 18px; padding: 18px; height: 120px;">Округлый 1</div>
          <div style="background:#FFFFFF; border-radius: 18px; padding: 18px; height: 120px;">Округлый 2</div>
          <div style="background:#FFFFFF; border-radius: 18px; padding: 18px; height: 120px;">Округлый 3</div>
          <div style="background:#FFFFFF; border-radius: 18px; padding: 18px; height: 120px;">Округлый 4</div>
        </div>
        <div style="display:grid; grid-template-columns: repeat(2, 1fr); gap: 18px;">
          <div style="background:#FFFFFF; border-radius: 0 16px 16px 0; padding: 18px; height: 100px;">Полукруглый мутант</div>
          <div style="background:#FFFFFF; border-radius: 0px; padding: 18px; height: 100px;">Квадратный блок в округлой презе</div>
        </div>
        <table class="dc-table-el" style="width:100%; border-collapse:separate; border-spacing:0;">
          <tr class="is-highlight">
            <td style="background:#FDF3F6; border-radius: 0px; padding: 10px 14px; font-size: 18px;">Квадратная строка выделения</td>
            <td style="background:#FDF3F6; border-radius: 0px; padding: 10px 14px; font-size: 18px;">100</td>
          </tr>
        </table>
        <footer class="dc-footer" style="margin-top:auto; font-size:18px;">Источник: тест геометрии</footer>
      </section>
    `;

    const mixedRes = await withPage(buildHtmlDoc(mixedHtml), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    const radiusErrors = mixedRes.errors.filter((e) => e.includes('[radius-language-drift]'));
    assert.ok(radiusErrors.length >= 3, `Expected >= 3 [radius-language-drift] errors, got:\n${mixedRes.errors.join('\n')}`);

    const allSquareSwissHtml = `
      <section class="dc-slide" data-slide-kind="content" data-topology="two-col" style="padding: 56px 64px; gap: 18px;">
        <header class="dc-header" style="height: 76px;">
          <h2 style="font-size: 36px;">Чистый квадратный швейцарский слайд</h2>
        </header>
        <div style="display:grid; grid-template-columns: repeat(2, 1fr); gap: 20px; flex:1;">
          <div style="background:#FFFFFF; border: 1px solid #D0D7E2; border-radius: 0px; padding: 22px;">
            <p style="font-size: 22px; line-height: 1.38;">${repeatWords(['Строгий', 'прямоугольный', 'модуль', 'без', 'круглых', 'соседей', 'полностью', 'последователен'], 24)}</p>
          </div>
          <div style="background:#FFFFFF; border: 1px solid #D0D7E2; border-radius: 0px; padding: 22px;">
            <p style="font-size: 22px; line-height: 1.38;">${repeatWords(['Второй', 'прямоугольный', 'модуль', 'выровнен', 'в', 'той', 'же', 'геометрии'], 24)}</p>
          </div>
        </div>
        <footer class="dc-footer" style="margin-top:auto; font-size:18px;">Источник: швейцарский тест</footer>
      </section>
    `;
    const squareRes = await withPage(buildHtmlDoc(allSquareSwissHtml), {}, (page) =>
      runDomLint(page, { config: { visualRegister: 'pitch' }, pack: { tokens: {} } })
    );
    assert.equal(
      squareRes.errors.filter((e) => e.includes('[radius-language-drift]')).length,
      0,
      `All-square Swiss deck should have 0 [radius-language-drift] errors, got:\n${squareRes.errors.join('\n')}`
    );
  });
});
