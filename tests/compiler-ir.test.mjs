import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import { PDFDocument, PDFName } from 'pdf-lib';

import { STAGE_SPECS, resolveStageSpec } from '../engine/compiler/stage-spec.mjs';
import { ENGINE_ROOT, loadPack, bundleEngineJs } from '../engine/compiler/assemble.mjs';
import { withCapturePage } from '../engine/compiler/capture.mjs';
import { extractSceneIR } from '../engine/compiler/scene-ir.mjs';
import { exportPptx } from '../engine/compiler/export-pptx.mjs';
import { exportPdf } from '../engine/compiler/export-pdf.mjs';
import { exportWeb } from '../engine/compiler/export-web.mjs';
import { resolveSofficePath } from '../engine/qa/contact-sheet.mjs';
import { lintPdf, lintPptx } from '../engine/qa/ooxml-lint.mjs';

const execFileAsync = promisify(execFile);

test('stage-spec.mjs resolves exact 16x9 EMU and a4-portrait geometry', () => {
  const widescreen = STAGE_SPECS['16x9'];
  assert.equal(widescreen.format, '16x9');
  assert.equal(widescreen.widthPx, 1920);
  assert.equal(widescreen.heightPx, 1080);
  assert.equal(widescreen.pxPerInch, 144);
  assert.equal(widescreen.pxToPt, 0.5);
  assert.equal(Math.round(widescreen.widthIn * 914400), 12192000);
  assert.equal(Math.round(widescreen.heightIn * 914400), 6858000);

  const a4 = STAGE_SPECS['a4-portrait'];
  assert.equal(a4.format, 'a4-portrait');
  assert.equal(a4.widthPx, 1191);
  assert.equal(a4.heightPx, 1684);
  assert.equal(a4.widthIn, 1191 / 144);
  assert.equal(a4.heightIn, 1684 / 144);
  assert.equal(a4.pxPerInch, 144);
  assert.equal(a4.pxToPt, 0.5);

  assert.deepEqual(resolveStageSpec(), widescreen);
  assert.deepEqual(resolveStageSpec({}), widescreen);
  assert.deepEqual(resolveStageSpec({ format: '16x9' }), widescreen);
  assert.deepEqual(resolveStageSpec('a4'), a4);
  assert.deepEqual(resolveStageSpec('a4-portrait'), a4);
  assert.deepEqual(resolveStageSpec('sheet'), a4);
  assert.deepEqual(resolveStageSpec({ format: 'a4' }), a4);
  assert.deepEqual(resolveStageSpec({ format: 'a4-portrait' }), a4);
  assert.deepEqual(resolveStageSpec({ format: 'sheet' }), a4);
});

test('end-to-end Scene IR, PPTX, PDF, and Web compiler pipeline', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deckcraft-v2-ir-'));
  try {
    const baseCss = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/base.css'), 'utf8');
    const pack = await loadPack('tests/fixtures/nova-brand');
    const novaPack = {
      ...pack,
      id: 'nova',
      brand: {
        ...pack.brand,
        pptx: {
          integerFontSizes: true,
          minFontSizePt: 9,
          noBoldFontPattern: 'Medium$',
        },
      },
    };
    const runtimeJs = await bundleEngineJs(false);

    // Copy an SVG asset into tmpDir for Web inline test
    const logoSrc = path.join(ENGINE_ROOT, 'tests/fixtures/nova-brand/assets/nova-logo-square.svg');
    const localLogoPath = path.join(tmpDir, 'logo.svg');
    await fs.copyFile(logoSrc, localLogoPath);

    const slide1Html = `
      <section class="dc-slide" data-slide-index="1" data-chrome-master="nova-content" style="padding: 64px; background: #F2F4F8; color: #1D2023;">
        <div data-dc-chrome="mark" data-chrome-id="nova-logo" data-chrome-asset="nova-logo-square.svg" data-chrome-master="nova-content" style="position:absolute; top:36px; right:48px; width:56px; height:56px;">
          <img src="logo.svg" style="width:100%; height:100%; display:block;" />
        </div>
        <h1 style="font-family: 'Onest', sans-serif; font-size: 45px; line-height: 54px; margin-bottom: 20px;">Заголовок слайда</h1>
        <div style="display:flex; gap:32px; align-items:flex-start;">
          <div id="left-border-box" style="border-left: 4px solid #FF0032; padding-left: 24px; width: 640px;">
            <p data-valign="middle" style="font-size: 24px; line-height: 36px; margin-bottom: 12px;">
              Ключевой тезис с переходом <a href="#slide-2" data-slide-jump="2" style="color:#FF0032;">к графику</a>.
            </p>
          </div>
          <div id="top-border-box" style="border-top: 2px solid #1E5AA8; padding-top: 16px; width: 420px;">
            <span data-export-exact-width="true" style="display:inline-block; font-size: 20px; line-height: 28px;">Точная ширина</span>
          </div>
          <div data-shape="ellipse" style="width: 48px; height: 48px; border-radius: 50%; background: #FF0032;"></div>
        </div>
        <div style="margin-top: 24px; width: 1100px;">
          <dc-table data-variant="editorial">
            <script type="application/json">
              {
                "variant": "editorial",
                "highlightRowIndex": 1,
                "columns": [
                  { "key": "metric", "label": "Показатель", "width": "45%" },
                  { "key": "value", "label": "Значение", "width": "25%", "align": "right" },
                  { "key": "source", "label": "Источник", "width": "30%" }
                ],
                "rows": [
                  ["**Выручка** B2B", "142,5 млн ₽", { "text": "Отчёт Q4", "href": "https://nova.example" }],
                  ["Фокусный сегмент", "38,2%", { "text": "**Лидер** роста", "bold": false }]
                ]
              }
            </script>
          </dc-table>
        </div>
        <p data-role="footnote" style="position:absolute; bottom:24px; left:64px; font-size: 14px; line-height: 18px; color: #5C6470;">
          Примечание: проверка минимального кегля 9pt.
        </p>
        <aside data-notes>Заметки спикера к слайду 1.</aside>
      </section>
    `;

    const slide2Html = `
      <section class="dc-slide" data-slide-index="2" data-chrome-master="nova-content" style="padding: 56px; background: #FFFFFF; color: #1D2023;">
        <div data-dc-chrome="mark" data-chrome-id="nova-logo" data-chrome-asset="nova-logo-square.svg" data-chrome-master="nova-content" style="position:absolute; top:36px; right:48px; width:56px; height:56px;">
          <img src="logo.svg" style="width:100%; height:100%; display:block;" />
        </div>
        <h2 style="font-family: 'Onest', sans-serif; font-size: 36px; line-height: 44px; margin-bottom: 24px;">Расширенные графики</h2>
        <div style="display:grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; gap: 24px; height: 780px;">
          <dc-chart style="width:100%; height:100%;">
            <script type="application/json">
              {
                "type": "waterfall",
                "title": "Мост EBITDA",
                "unit": "млн ₽",
                "ruLocale": true,
                "categories": ["База", "Рост", "Оптимизация", "Итого"],
                "series": [{ "name": "Мост", "values": [100, 35, -15, 120], "types": ["total", "positive", "negative", "total"] }]
              }
            </script>
          </dc-chart>
          <dc-chart style="width:100%; height:100%;">
            <script type="application/json">
              {
                "type": "donut",
                "title": "Структура доходов",
                "categories": ["Связь", "Облако", "IoT"],
                "series": [{ "name": "Доля", "values": [52, 31, 17] }]
              }
            </script>
          </dc-chart>
          <dc-chart style="width:100%; height:100%;">
            <script type="application/json">
              {
                "type": "stacked-100",
                "title": "Микс каналов",
                "categories": ["2025", "2026"],
                "series": [
                  { "name": "Прямые", "values": [60, 72] },
                  { "name": "Партнёры", "values": [40, 28] }
                ]
              }
            </script>
          </dc-chart>
          <dc-chart style="width:100%; height:100%;">
            <script type="application/json">
              {
                "type": "bar-horizontal",
                "title": "Горизонтальный рейтинг",
                "categories": ["Регион А", "Регион Б"],
                "series": [{ "name": "Доля", "values": [42.5, 29.0] }],
                "highlightIndices": [0],
                "highlightColor": "#FF0032"
              }
            </script>
          </dc-chart>
        </div>
      </section>
    `;

    const slide3Html = `
      <section class="dc-slide" data-slide-index="3" data-export="bg-plate" data-chrome-master="nova-dark" style="padding: 64px; background: #1D2023; color: #FFFFFF;">
        <div data-dc-chrome="mark" data-chrome-id="nova-logo-dark" data-chrome-asset="nova-logo-square.svg" data-chrome-master="nova-dark" style="position:absolute; top:36px; right:48px; width:56px; height:56px;">
          <img src="logo.svg" style="width:100%; height:100%; display:block;" />
        </div>
        <h1 style="font-family: 'Onest', sans-serif; font-size: 48px; line-height: 58px; color: #FFFFFF;">Тёмный слайд с bg-plate</h1>
      </section>
    `;

    const captureHtml = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <base href="${pathToFileURL(tmpDir).href.replace(/\/$/, '')}/" />
  <style>${baseCss}</style>
  <style>${novaPack.css}</style>
</head>
<body>
  <main class="dc-deck">
    ${slide1Html}
    ${slide2Html}
    ${slide3Html}
  </main>
  <script>${runtimeJs}</script>
</body>
</html>`;

    const capturePath = path.join(tmpDir, 'stage-capture.html');
    await fs.writeFile(capturePath, captureHtml, 'utf8');

    const assembled = {
      config: { title: 'Test Deck', pack: 'nova', format: '16x9', lang: 'ru' },
      pack: novaPack,
      slides: [
        { index: 1, html: '<section class="dc-slide">raw</section>', compiledHtml: slide1Html, chromeMasterKey: 'nova-content' },
        { index: 2, html: '<section class="dc-slide">raw</section>', compiledHtml: slide2Html, chromeMasterKey: 'nova-content' },
        { index: 3, html: '<section class="dc-slide">raw</section>', compiledHtml: slide3Html, chromeMasterKey: 'nova-dark' },
      ],
      baseCss,
      densityCss: '.dc-density-check { --dc-density: compact; }',
      customCss: '',
      runtimeJs,
      capturePath,
    };

    const pdfBlankPath = path.join(tmpDir, 'out-blank.pdf');
    const pdfCorpPath = path.join(tmpDir, 'out-corp.pdf');
    let ir;

    await withCapturePage(capturePath, { config: assembled.config }, async (page, { errors }) => {
      assert.equal(errors.length, 0, `Unexpected browser errors: ${errors.join('; ')}`);
      await exportPdf(page, pdfBlankPath, { config: assembled.config });
      await exportPdf(page, pdfCorpPath, {
        config: assembled.config,
        metaProfile: 'corporate',
        brandMetadata: novaPack.brand.metadata,
        createdIso: '2026-12-10T10:00:00Z',
        modifiedIso: '2026-12-10T10:05:00Z',
      });
      ir = await extractSceneIR(page, assembled);
    });

    // --- Verify Scene IR ---
    assert.equal(ir.stageSpec.format, '16x9');
    assert.equal(ir.slides.length, 3);
    assert.equal(ir.slides[0].chromeMasterKey, 'nova-content');
    assert.equal(ir.slides[1].chromeMasterKey, 'nova-content');
    assert.equal(ir.slides[2].chromeMasterKey, 'nova-dark');
    assert.ok(ir.slides[2].bgPlateHash, 'Dark bg-plate captured on slide 3');
    assert.equal(ir.chromeLayouts['nova-content'].length, 1, 'Unique chrome mark deduplicated across slides');
    assert.equal(ir.chromeLayouts['nova-content'][0].id, 'nova-logo');
    assert.ok(ir.svgBlips[ir.chromeLayouts['nova-content'][0].svgHash], 'Chrome SVG stored in svgBlips');

    // Single-sided borders emitted in Scene IR (4px left red + 2px top blue)
    const shapes1 = ir.slides[0].items.filter((i) => i.kind === 'shape');
    const leftRedBorder = shapes1.find((s) => s.shapeType === 'rect' && s.fillHex === 'FF0032' && s.w < 0.05 && s.h > 0.1);
    const topBlueBorder = shapes1.find((s) => s.shapeType === 'rect' && s.fillHex === '1E5AA8' && s.h < 0.05 && s.w > 1);
    const ellipseShape = shapes1.find((s) => s.shapeType === 'ellipse' && s.fillHex === 'FF0032');
    assert.ok(leftRedBorder, 'Single-sided border-left emitted as native rect shape');
    assert.ok(topBlueBorder, 'Single-sided border-top emitted as native rect shape');
    assert.ok(ellipseShape, 'Ellipse shape emitted in Scene IR');

    // Typography, integer font sizes, footnote floor, valign, exact-width, slideJump
    const texts1 = ir.slides[0].items.filter((i) => i.kind === 'text');
    for (const t of texts1) {
      for (const r of t.runs) {
        if (r.isBreak) continue;
        assert.equal(Number.isInteger(r.fontSizePt), true, `Expected integer fontSizePt, got ${r.fontSizePt}`);
        assert.ok(r.fontSizePt >= 9, `Expected >= 9pt for strict corporate brand, got ${r.fontSizePt}`);
      }
    }
    const footnoteItem = texts1.find((t) => t.role === 'footnote');
    assert.ok(footnoteItem, 'Footnote text item extracted');
    assert.equal(footnoteItem.runs[0].fontSizePt, 9, '14px (7pt) footnote clamped to 9pt on strict brand');

    const jumpItem = texts1.find((t) => t.runs.some((r) => r.slideJump === 2));
    assert.ok(jumpItem, 'data-slide-jump extracted on run');
    assert.equal(jumpItem.valign, 'middle');
    assert.ok(jumpItem.paraSpaceAfterPt > 0, 'paraSpaceAfterPt extracted from margin-bottom');

    const exactWidthItem = texts1.find((t) => t.wrap === false);
    assert.ok(exactWidthItem, 'data-export-exact-width sets wrap=false');

    // Table & chart per-slide expectations
    assert.equal(ir.slides[0].expectedNativeTables, 1);
    assert.equal(ir.slides[0].expectedNativeCharts, 0);
    assert.equal(ir.slides[1].expectedNativeTables, 0);
    assert.equal(ir.slides[1].expectedNativeCharts, 4);

    const tableItem = ir.slides[0].items.find((i) => i.kind === 'table');
    assert.equal(tableItem.data.variant, 'editorial');
    assert.ok(tableItem.data.highlightRows.includes(1));
    assert.equal(tableItem.data.parsedRows[0].cells[0].runs[0].bold, true);
    assert.equal(tableItem.data.parsedRows[0].cells[2].runs[0].href, 'https://nova.example');

    // --- Export PPTX (blank & corporate profiles) ---
    const pptxBlankPath = path.join(tmpDir, 'out-blank.pptx');
    const pptxCorpPath = path.join(tmpDir, 'out-corp.pptx');
    await exportPptx(ir, pptxBlankPath);
    await exportPptx(ir, pptxCorpPath, {
      metaProfile: 'corporate',
      brandMetadata: novaPack.brand.metadata,
      createdIso: '2026-12-10T10:00:00Z',
      modifiedIso: '2026-12-10T10:05:00Z',
    });

    const zipBlank = await JSZip.loadAsync(await fs.readFile(pptxBlankPath));
    const presXml = await zipBlank.file('ppt/presentation.xml').async('string');
    assert.ok(presXml.includes('cx="12192000" cy="6858000"'), '16x9 sldSz EMU exact');

    // theme1.xml has zero Calibri and custom pack fonts + patched hyperlink color
    const themeXml = await zipBlank.file('ppt/theme/theme1.xml').async('string');
    assert.equal(/Calibri/i.test(themeXml), false, 'theme1.xml contains zero Calibri');
    assert.ok(themeXml.includes('typeface="Onest Medium"'), 'theme1.xml majorFont is Onest Medium');
    assert.ok(themeXml.includes('typeface="Onest"'), 'theme1.xml minorFont is Onest');
    assert.ok(themeXml.includes('<a:hlink><a:srgbClr val="1D2023"/></a:hlink>'), 'theme1.xml hlink patched');

    // slide1.xml checks
    const s1Xml = await zipBlank.file('ppt/slides/slide1.xml').async('string');
    assert.ok(s1Xml.includes('<a:lnSpc>'), 'slide1.xml contains <a:lnSpc>');
    assert.ok(s1Xml.includes('<a:spcAft>'), 'slide1.xml contains <a:spcAft>');
    assert.ok(s1Xml.includes('anchor="ctr"'), 'slide1.xml preserves valign middle');
    assert.ok(s1Xml.includes('wrap="none"'), 'slide1.xml preserves exact-width wrap=none');
    assert.ok(s1Xml.includes('ppaction://hlinksldjump'), 'slide1.xml contains slideJump hyperlink');
    assert.ok(s1Xml.includes('prst="ellipse"'), 'slide1.xml contains native ellipse shape');
    assert.ok(s1Xml.includes('<a:srgbClr val="FF0032"/>'), 'slide1.xml contains left border red shape');
    assert.ok(s1Xml.includes('<a:srgbClr val="1E5AA8"/>'), 'slide1.xml contains top border blue shape');
    assert.ok(s1Xml.includes('<a:tbl>'), 'slide1.xml contains native <a:tbl>');
    assert.ok(s1Xml.includes('w="19050"'), 'editorial table header has 1.5pt bottom hairline');
    const tblXml = s1Xml.match(/<a:tbl>[\s\S]*?<\/a:tbl>/)?.[0] || '';
    const tblTcPrs = tblXml.match(/<a:tcPr[^>]*>[\s\S]*?<\/a:tcPr>/g) || [];
    assert.ok(tblTcPrs.length > 0, 'editorial table has <a:tcPr> blocks');
    assert.ok(
      tblTcPrs.some((tc) => tc.includes('<a:noFill/></a:tcPr>')),
      'transparent editorial table cells explicitly emit <a:noFill/>'
    );
    assert.equal(
      /typeface="Onest Medium"[^>]*\bb="1"|\bb="1"[^>]*typeface="Onest Medium"/.test(s1Xml),
      false,
      'zero faux-bold on Onest Medium fonts'
    );

    // slideLayout chrome svgBlip + Content_Types
    const ctXml = await zipBlank.file('[Content_Types].xml').async('string');
    assert.ok(ctXml.includes('Extension="svg"'), '[Content_Types].xml declares svg');
    const layoutFiles = Object.keys(zipBlank.files).filter((f) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(f));
    let foundChromeSvgLayout = false;
    for (const lf of layoutFiles) {
      const lXml = await zipBlank.file(lf).async('string');
      if (lXml.includes('descr="dc-chrome-nova-logo"') && lXml.includes('asvg:svgBlip')) {
        foundChromeSvgLayout = true;
        assert.equal(/<a:spLocks\b|<p:spLocks\b/.test(lXml), false, 'slideLayout has zero spLocks');
      }
    }
    assert.equal(foundChromeSvgLayout, true, 'Brand chrome svgBlip patched onto slideLayout');

    // Extended native charts (waterfall, donut, stacked-100, bar-horizontal)
    const chartFiles = Object.keys(zipBlank.files)
      .filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f))
      .sort();
    assert.equal(chartFiles.length, 4, '4 native chart XML parts generated');
    const chartXmls = await Promise.all(chartFiles.map((f) => zipBlank.file(f).async('string')));
    const combinedCharts = chartXmls.join('\n');
    assert.ok(combinedCharts.includes('<c:doughnutChart>'), 'donut generates native <c:doughnutChart>');
    assert.ok(combinedCharts.includes('<c:grouping val="percentStacked"/>'), 'stacked-100 generates percentStacked');
    assert.ok(combinedCharts.includes('<c:barDir val="bar"/>'), 'bar-horizontal generates horizontal barDir');
    assert.ok(combinedCharts.includes('<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>'), 'waterfall base series has native <a:noFill/>');
    assert.equal(/# ##0,0/.test(combinedCharts), false, 'chart numFmt never uses broken comma decimal placeholder');
    assert.ok(combinedCharts.includes('#,##0.0'), 'canonical OOXML decimal format present in chart');

    // Slide 3 dark bgPlateHash goes into <p:bg><p:bgPr><a:blipFill>, NOT overlaid <p:pic>
    const s3Xml = await zipBlank.file('ppt/slides/slide3.xml').async('string');
    assert.ok(/<p:bg>[\s\S]*?<a:blipFill/.test(s3Xml), 'Dark bgPlateHash placed in <p:bg> under slideLayout chrome');
    assert.equal(s3Xml.includes('<p:pic>'), false, 'Dark bgPlateHash not added as foreground <p:pic>');

    // Verify dark slate editorial table gets <a:noFill/> on regular cells and blended slate fill on focus row
    const darkIr = {
      ...ir,
      slides: [
        {
          slideIndex: 1,
          bgHex: '383B54',
          items: [
            {
              ...ir.slides[0].items.find((i) => i.kind === 'table'),
              data: {
                ...ir.slides[0].items.find((i) => i.kind === 'table').data,
                style: {
                  ...ir.slides[0].items.find((i) => i.kind === 'table').data.style,
                  textColor: 'rgb(255, 255, 255)',
                  headerColor: 'rgb(183, 188, 211)',
                  borderColor: 'rgba(255, 255, 255, 0.16)',
                  headerBorderColor: 'rgba(255, 255, 255, 0.24)',
                  focusBg: 'rgba(255, 0, 50, 0.16)',
                },
              },
            },
          ],
        },
      ],
    };
    const darkPptxPath = path.join(tmpDir, 'out-dark-tbl.pptx');
    await exportPptx(darkIr, darkPptxPath);
    const zipDark = await JSZip.loadAsync(await fs.readFile(darkPptxPath));
    const darkS1 = await zipDark.file('ppt/slides/slide1.xml').async('string');
    const darkTbl = darkS1.match(/<a:tbl>[\s\S]*?<\/a:tbl>/)?.[0] || '';
    assert.ok(darkTbl.includes('<a:noFill/></a:tcPr>'), 'dark editorial table regular cells get <a:noFill/>');
    assert.ok(darkTbl.includes('<a:srgbClr val="58324F"/>'), 'dark editorial focus row blends rgba(255,0,50,0.16) over #383B54');

    // OOXML & PDF linter parity check
    const pptxLint = await lintPptx(pptxBlankPath, ir, { metaProfile: 'blank', pack: novaPack, packTokens: novaPack.tokens });
    assert.deepEqual(pptxLint.errors, [], `lintPptx errors: ${pptxLint.errors.join('; ')}`);
    const pdfLint = await lintPdf(pdfBlankPath);
    assert.deepEqual(pdfLint.errors, [], `lintPdf errors: ${pdfLint.errors.join('; ')}`);

    // Default blank metadata check (PPTX)
    const blankCore = await zipBlank.file('docProps/core.xml').async('string');
    const blankApp = await zipBlank.file('docProps/app.xml').async('string');
    assert.equal(/<(?:dc:creator|cp:lastModifiedBy|dc:title|dc:subject|cp:keywords)>[^<]+</.test(blankCore), false);
    assert.equal(/<(?:Company|Manager|Application)>[^<]+</.test(blankApp), false);
    assert.equal(zipBlank.file('docProps/custom.xml'), null);

    // Brand corporate metadata check (PPTX)
    const zipCorp = await JSZip.loadAsync(await fs.readFile(pptxCorpPath));
    const corpCore = await zipCorp.file('docProps/core.xml').async('string');
    assert.ok(corpCore.includes('<dc:creator>brand@nova.example</dc:creator>'));
    assert.ok(corpCore.includes('2026-12-10T10:00:00Z'));
    assert.equal(zipCorp.file('docProps/custom.xml'), null);

    // Default blank metadata check (PDF)
    const pdfBlankDoc = await PDFDocument.load(await fs.readFile(pdfBlankPath), { updateMetadata: false });
    assert.equal(pdfBlankDoc.getPageCount(), 3);
    for (const val of [
      pdfBlankDoc.getTitle(),
      pdfBlankDoc.getAuthor(),
      pdfBlankDoc.getSubject(),
      pdfBlankDoc.getKeywords(),
      pdfBlankDoc.getCreator(),
      pdfBlankDoc.getProducer(),
    ]) {
      assert.ok(!val || String(val).trim() === '', `Expected empty PDF metadata, got "${val}"`);
    }
    assert.equal(pdfBlankDoc.catalog.has(PDFName.of('Metadata')), false, 'No XMP Metadata stream in blank PDF');

    // Brand corporate metadata check (PDF)
    const pdfCorpDoc = await PDFDocument.load(await fs.readFile(pdfCorpPath), { updateMetadata: false });
    assert.equal(pdfCorpDoc.getAuthor(), 'brand@nova.example');
    assert.equal(pdfCorpDoc.catalog.has(PDFName.of('Metadata')), false, 'No XMP Metadata stream in brand PDF');

    // --- Export Web ---
    const webPath = path.join(tmpDir, 'out.html');
    await exportWeb(assembled, tmpDir, webPath);
    const webHtml = await fs.readFile(webPath, 'utf8');
    assert.ok(webHtml.includes('data:image/svg+xml;base64,'), 'SVG assets kept vector as data:image/svg+xml in Web HTML');
    assert.ok(webHtml.includes('data-dc-chrome="mark"'), 'Web HTML uses compiledHtml with brand chrome');
    assert.ok(webHtml.includes('.dc-density-check'), 'Web HTML injects densityCss');
    assert.ok(webHtml.includes('--dc-stage-w: 1920px; --dc-stage-h: 1080px;'), 'Web HTML sets stage CSS variables');

    // --- LibreOffice compatibility check for slideLayout svgBlip ---
    const sofficePath = await resolveSofficePath();
    if (sofficePath) {
      const loOutDir = path.join(tmpDir, 'lo-verify');
      await fs.mkdir(loOutDir, { recursive: true });
      await execFileAsync(sofficePath, [
        '--headless',
        '--convert-to',
        'pdf',
        '--outdir',
        loOutDir,
        pptxBlankPath,
      ]);
      const loPdfBytes = await fs.readFile(path.join(loOutDir, 'out-blank.pdf'));
      const loDoc = await PDFDocument.load(loPdfBytes, { updateMetadata: false });
      assert.equal(loDoc.getPageCount(), 3, 'LibreOffice cleanly converts PPTX with slideLayout svgBlip');
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('a4-portrait stage spec exports exact A4 PDF and PPTX dimensions', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deckcraft-v2-a4-'));
  try {
    const baseCss = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/base.css'), 'utf8');
    const pack = await loadPack('tests/fixtures/nova-brand');
    const runtimeJs = await bundleEngineJs(false);
    const spec = resolveStageSpec({ format: 'a4' });

    const slideHtml = `
      <section class="dc-slide" style="width:${spec.widthPx}px; height:${spec.heightPx}px; padding:48px; background:#FFFFFF; color:#1D2023;">
        <h1 style="font-size:36px; line-height:44px;">A4 One-Pager</h1>
        <p style="font-size:20px; line-height:28px;">Тестовый одностраничник формата A4.</p>
      </section>
    `;

    const captureHtml = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <style>${baseCss}</style>
  <style>html.dc-export, html.dc-export body, html.dc-export .dc-deck { width: ${spec.widthPx}px; }</style>
  <style>${pack.css}</style>
</head>
<body>
  <main class="dc-deck">${slideHtml}</main>
  <script>${runtimeJs}</script>
</body>
</html>`;

    const capturePath = path.join(tmpDir, 'stage-capture.html');
    await fs.writeFile(capturePath, captureHtml, 'utf8');

    const assembled = {
      config: { title: 'A4 Sheet', pack: 'nova', format: 'a4' },
      pack,
      slides: [{ index: 1, html: slideHtml }],
      baseCss,
      runtimeJs,
      capturePath,
    };

    const pdfPath = path.join(tmpDir, 'a4.pdf');
    let ir;
    await withCapturePage(assembled, async (page) => {
      await exportPdf(page, pdfPath, { config: assembled.config });
      ir = await extractSceneIR(page, assembled);
    });

    const pdfDoc = await PDFDocument.load(await fs.readFile(pdfPath), { updateMetadata: false });
    assert.equal(pdfDoc.getPageCount(), 1);
    const { width, height } = pdfDoc.getPage(0).getSize();
    assert.ok(Math.abs(width - spec.widthIn * 72) < 1.5, `Expected A4 PDF width ~595.5pt, got ${width}`);
    assert.ok(Math.abs(height - spec.heightIn * 72) < 1.5, `Expected A4 PDF height ~842pt, got ${height}`);

    const pptxPath = path.join(tmpDir, 'a4.pptx');
    await exportPptx(ir, pptxPath);
    const zip = await JSZip.loadAsync(await fs.readFile(pptxPath));
    const presXml = await zip.file('ppt/presentation.xml').async('string');
    const expectedCx = Math.round(spec.widthIn * 914400);
    const expectedCy = Math.round(spec.heightIn * 914400);
    assert.ok(
      presXml.includes(`cx="${expectedCx}" cy="${expectedCy}"`),
      `Expected A4 sldSz cx="${expectedCx}" cy="${expectedCy}", got ${presXml.match(/<p:sldSz[^>]+\/>/)?.[0]}`
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Brand library & glass export: <dc-logo> exports vector svgBlip + <fx-glass> captures rounded transparent plate over allowlisted backdrop', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deckcraft-v3-logo-glass-'));
  try {
    const baseCss = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/base.css'), 'utf8');
    const pack = await loadPack('tests/fixtures/nova-brand');
    const runtimeJs = await bundleEngineJs(false);

    const surfaceFileUrl = pathToFileURL(path.join(pack.packDir, 'library', 'surfaces', 'ambient-light.png')).href;
    const libPayload = pack.library
      ? { baseUrl: `${pathToFileURL(pack.packDir).href.replace(/\/$/, '')}/`, logos: pack.library.logos }
      : null;

    const slideHtml = `
      <section class="dc-slide is-light" data-slide-index="1" data-bg-surface="allow" data-export="bg-plate" style="padding: 56px 72px; background: linear-gradient(135deg, #E4EAF8 0%, #CFDDF4 100%);">
        <img data-bg-layer src="${surfaceFileUrl}" style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover; z-index:0;" />
        <h2 style="position:relative; z-index:2; font-family:'Onest', sans-serif; font-size:36px;">Тест логотипов и оптического стекла</h2>
        <div style="position:relative; z-index:2; margin-top:24px; display:flex; gap:24px; align-items:center;">
          <dc-logo name="helix" tone="light" height="36"></dc-logo>
          <dc-logo name="orbit" tone="light" height="36"></dc-logo>
        </div>
        <fx-glass tone="light" style="position:relative; z-index:2; margin-top:24px; padding:24px; border-radius:28px; width:820px; height:220px;">
          <p style="font-size:22px; line-height:1.35; color:#1D2023;">Текст поверх реального матового стекла.</p>
        </fx-glass>
      </section>
    `;

    const captureHtml = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <style>${baseCss}</style>
  <style>${pack.css}</style>
</head>
<body>
  <main class="dc-deck">${slideHtml}</main>
  <script>window.__DC_PACK_LIBRARY__ = ${JSON.stringify(libPayload)};</script>
  <script>${runtimeJs}</script>
</body>
</html>`;

    const capturePath = path.join(tmpDir, 'stage-capture.html');
    await fs.writeFile(capturePath, captureHtml, 'utf8');

    const assembled = {
      config: { title: 'Logo & Glass Test', pack: 'nova', format: '16x9' },
      pack,
      slides: [{ index: 1, html: slideHtml, compiledHtml: slideHtml }],
      capturePath,
    };

    let ir;
    await withCapturePage(assembled, async (page, { errors }) => {
      assert.equal(errors.length, 0, `Unexpected browser errors: ${errors.join('; ')}`);
      ir = await extractSceneIR(page, assembled);
    });

    assert.equal(ir.slides[0].allowLightBackdrop, true);
    assert.ok(ir.slides[0].bgPlateHash, 'Light backdrop allowed via data-bg-surface="allow" captured into bgPlateHash');

    // Helix SVG logo exported as vector svg item with valid svgBlip
    const svgItems = ir.slides[0].items.filter((i) => i.kind === 'svg');
    assert.ok(svgItems.length >= 1, 'Expected SVG item from <dc-logo name="helix">');
    assert.ok(ir.svgBlips[svgItems[0].svgHash], 'Helix SVG stored in ir.svgBlips');

    // Glass plane + Orbit inverted raster logo exported as plate (without duplicating data-bg-layer)
    const plateItems = ir.slides[0].items.filter((i) => i.kind === 'plate');
    assert.equal(plateItems.length, 2, 'Expected 2 plate items (orbit dark-inverted PNG + cropped fx-glass panel), zero bg-layer duplicate');

    const pptxPath = path.join(tmpDir, 'v3-test.pptx');
    await exportPptx(ir, pptxPath);
    const zip = await JSZip.loadAsync(await fs.readFile(pptxPath));
    const s1Xml = await zip.file('ppt/slides/slide1.xml').async('string');
    assert.ok(s1Xml.includes('asvg:svgBlip'), 'Slide XML wires native <asvg:svgBlip> for <dc-logo>');
    assert.ok(/<p:bg>[\s\S]*?<a:blipFill\b/.test(s1Xml), 'Slide XML includes light backdrop in <p:bg>');

    const lintRes = await lintPptx(pptxPath, ir, {
      metaProfile: 'blank',
      pack: { id: 'nova', tokens: pack.tokens },
    });
    assert.equal(lintRes.errors.length, 0, `lintPptx errors: ${lintRes.errors.join('\n')}`);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Grid & Parity: single-sided hairline deduplication, exact grid zone width, stretched table rowH & stretched chart bounds', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deckcraft-v4-parity-'));
  try {
    const baseCss = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/base.css'), 'utf8');
    const densityCss = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/density.css'), 'utf8');
    const pack = await loadPack('tests/fixtures/nova-brand');
    const runtimeJs = await bundleEngineJs(false);

    const slideHtml = `
      <section class="dc-slide is-light" data-slide-index="1" data-scale="T3" style="padding: 56px 64px; background: #F7F8FA;">
        <header class="dc-header" style="margin-bottom: 16px;">
          <h2 class="dc-title">Проверка координат V4 сетки в PPTX</h2>
        </header>
        <div class="dc-field dc-field--full">
          <div data-span="6" class="dc-guide-v" data-export="shape" style="border-left: 2px solid #FF0032; padding-left: 24px; display:flex; flex-direction:column; gap:16px;">
            <p style="font-size: 22px; line-height: 30px;">Абзац в 6-колонной зоне с точным измерением ширины без 5% раздувания.</p>
            <div data-stretch="rows" style="flex:1; min-height:0;">
              <dc-table data-variant="editorial" data-stretch="rows">
                <script type="application/json">
                  {
                    "variant": "editorial",
                    "columns": [
                      { "key": "k", "label": "Показатель", "width": "60%" },
                      { "key": "v", "label": "Значение", "width": "40%", "align": "right" }
                    ],
                    "rows": [
                      ["Выручка 2027", "11,5 млн ₽"],
                      ["Выручка 2029", "64,0 млн ₽"],
                      ["Выручка 2031", "147,0 млн ₽"]
                    ]
                  }
                </script>
              </dc-table>
            </div>
          </div>
          <div data-span="6" data-stretch="chart" style="display:flex; flex-direction:column; min-height:0;">
            <dc-chart>
              <script type="application/json">
                {
                  "type": "bar",
                  "unit": "млн ₽ без НДС",
                  "categories": ["2027", "2028", "2029"],
                  "series": [{ "name": "EBIT", "values": [1.0, 5.1, 11.5] }]
                }
              </script>
            </dc-chart>
          </div>
        </div>
      </section>
    `;

    const captureHtml = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <style>${baseCss}</style>
  <style>${pack.css}</style>
  <style>${densityCss}</style>
</head>
<body>
  <main class="dc-deck">${slideHtml}</main>
  <script>${runtimeJs}</script>
</body>
</html>`;

    const capturePath = path.join(tmpDir, 'stage-capture.html');
    await fs.writeFile(capturePath, captureHtml, 'utf8');

    const assembled = {
      config: { title: 'Grid Parity Test', pack: 'nova', format: '16x9' },
      pack: { ...pack, brand: { pptx: { integerFontSizes: true, minFontSizePt: 9 } } },
      slides: [{ index: 1, html: slideHtml, compiledHtml: slideHtml }],
      capturePath,
    };

    let ir;
    await withCapturePage(assembled, async (page, { errors }) => {
      assert.equal(errors.length, 0, `Browser errors: ${errors.join('; ')}`);
      ir = await extractSceneIR(page, assembled);
    });

    const items = ir.slides[0].items;
    // 1. Strictly ONE shape emitted for the 2px left hairline border (no duplicate!)
    const leftHairlines = items.filter((it) => it.kind === 'shape' && it.w <= 0.03 && it.h > 2 && it.fillHex === 'FF0032');
    assert.equal(leftHairlines.length, 1, `Expected strictly 1 left hairline shape, got ${leftHairlines.length}`);

    // 2. Grid-zone text width stays exact (6 cols = 6*120 + 5*32 = 880px; minus 2px border & 24px pad = 854px = 5.9306in; rawW + 0.02 = ~5.95in, NOT 6.23in)
    const paraText = items.find((it) => it.kind === 'text' && it.runs.some((r) => r.text.includes('Абзац в 6-колонной')));
    assert.ok(paraText, 'Expected grid-zone paragraph text item');
    assert.ok(paraText.w < 6.05, `Expected exact grid width (~5.95in) without 1.05x inflation, got ${paraText.w}`);

    // 3. Table has DOM-measured colWIn & rowHIn summing cleanly to stretched height
    const tbl = items.find((it) => it.kind === 'table');
    assert.ok(tbl && Array.isArray(tbl.data.rowHIn) && tbl.data.rowHIn.length === 4, 'Expected 4 measured rowHIn entries (1 thead + 3 tbody)');
    const sumRowH = tbl.data.rowHIn.reduce((a, b) => a + b, 0);
    assert.ok(sumRowH > 3.0, `Expected stretched table rows summing > 3.0in, got ${sumRowH}`);

    // 4. Chart captures measured headerIn + stretched plotIn (unit without title)
    const ch = items.find((it) => it.kind === 'chart');
    assert.ok(ch && ch.chartLayout?.headerIn && ch.chartLayout?.plotIn, 'Expected measured chartLayout headerIn and plotIn');
    assert.ok(ch.chartLayout.plotIn.h > 4.5, `Expected stretched chart plot height > 4.5in, got ${ch.chartLayout.plotIn.h}`);

    const pptxPath = path.join(tmpDir, 'v4-parity.pptx');
    await exportPptx(ir, pptxPath, { scrub: true, metaProfile: 'blank' });
    const zip = await JSZip.loadAsync(await fs.readFile(pptxPath));
    const s1Xml = await zip.file('ppt/slides/slide1.xml').async('string');
    assert.ok(s1Xml.includes('<a:tbl>'), 'Expected native <a:tbl>');
    assert.ok(s1Xml.includes('c:chart'), 'Expected native <c:chart>');
    assert.ok(s1Xml.includes('млн ₽ без НДС'), 'Expected unit-only chart header in PPTX XML');

    const lintRes = await lintPptx(pptxPath, ir, {
      metaProfile: 'blank',
      pack: { id: 'nova', tokens: pack.tokens },
    });
    assert.equal(lintRes.errors.length, 0, `lintPptx errors: ${lintRes.errors.join('\n')}`);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Regression: gradient bg prefers opaque stops, styled inline chips emit fills, and stacked-bar/line palettes + int formats align 1:1 in SVG & PPTX', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deckcraft-parity-reg-'));
  try {
    const baseCss = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/base.css'), 'utf8');
    const pack = await loadPack('editorial-swiss');
    const runtimeJs = await bundleEngineJs(false);

    const slideHtml = `
      <section class="dc-slide is-light" data-slide-index="1" style="padding:54px 64px; background: radial-gradient(circle at 20% 20%, rgba(37, 99, 235, 0.16), transparent 60%), linear-gradient(135deg, #E5ECF8 0%, #F4F7FD 100%);">
        <header class="dc-header">
          <div><span style="display:inline-block; background:#D9381E; color:#FFFFFF; padding:4px 10px; font-size:16px;">SECTION 01</span></div>
          <h2 class="dc-title">Chart &amp; Chip Parity</h2>
        </header>
        <div class="dc-field dc-field--full">
          <div data-span="6" style="height:480px;">
            <dc-chart type="stacked-bar" style="width:100%; height:100%;">
              <script type="application/json">
                {
                  "type": "stacked-bar",
                  "title": "Revenue Stack",
                  "categories": ["Q1", "Q2", "Q3"],
                  "series": [
                    { "name": "Floor", "values": [48, 52, 38] },
                    { "name": "Nodal Arbitrage Trading Desk", "values": [32, 35, 44] },
                    { "name": "Ancillary", "values": [20, 23, 28] }
                  ]
                }
              </script>
            </dc-chart>
          </div>
          <div data-span="6" style="height:480px;">
            <dc-chart type="line" style="width:100%; height:100%;">
              <script type="application/json">
                {
                  "type": "line",
                  "title": "P99 Trajectory",
                  "categories": ["T1", "T2", "T3"],
                  "series": [
                    { "name": "Kestrel", "values": [190, 140, 110] },
                    { "name": "Userspace TCP", "values": [410, 460, 520] },
                    { "name": "POSIX epoll", "values": [820, 910, 990] }
                  ]
                }
              </script>
            </dc-chart>
          </div>
        </div>
      </section>
    `;

    const captureHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8" /><style>${baseCss}</style><style>${pack.css}</style></head><body><main class="dc-deck">${slideHtml}</main><script>${runtimeJs}</script></body></html>`;
    const capturePath = path.join(tmpDir, 'stage-capture.html');
    await fs.writeFile(capturePath, captureHtml, 'utf8');

    const assembled = {
      config: { title: 'Parity Reg', pack: 'editorial-swiss', format: '16x9', lang: 'en' },
      pack,
      slides: [{ index: 1, html: slideHtml, compiledHtml: slideHtml }],
      capturePath,
    };

    let ir;
    let svgDebug;
    await withCapturePage(assembled, async (page, { errors }) => {
      assert.equal(errors.length, 0, `Unexpected errors: ${errors.join('; ')}`);
      svgDebug = await page.evaluate(() => {
        const lineSvg = document.querySelectorAll('dc-chart svg')[1];
        const stackedSvg = document.querySelectorAll('dc-chart svg')[0];
        return {
          stackedLegendFills: Array.from(stackedSvg.querySelectorAll('rect[width="12"]')).map((r) => r.getAttribute('fill')),
          lineLegendFills: Array.from(lineSvg.querySelectorAll('rect[width="12"]')).map((r) => r.getAttribute('fill')),
          lineStrokeColors: Array.from(lineSvg.querySelectorAll('path[fill="none"]')).map((p) => p.getAttribute('stroke')),
        };
      });
      ir = await extractSceneIR(page, assembled);
    });

    // 1. Slide background must extract opaque #E5ECF8, NOT transparent radial glow #2563EB
    assert.equal(ir.slides[0].bgHex, 'E5ECF8', `Expected opaque gradient stop E5ECF8, got ${ir.slides[0].bgHex}`);

    // 2. Styled inline-block badge inside <header> emits its red fill shape
    const chipShape = ir.slides[0].items.find((it) => it.kind === 'shape' && it.fillHex === 'D9381E');
    assert.ok(chipShape, 'Expected inline-block pill inside header to emit D9381E shape');

    // 3. Line SVG legend and stroke colors match deterministically (accent, accent2, barDefault)
    assert.deepEqual(svgDebug.lineLegendFills, svgDebug.lineStrokeColors, 'Expected line chart legend and strokes to match 1:1');

    // 4. PPTX OOXML chart colors match stacked & line SVG palettes + pure integers get #,##0 (no .0)
    const pptxPath = path.join(tmpDir, 'reg.pptx');
    await exportPptx(ir, pptxPath, { scrub: true, metaProfile: 'blank' });
    const zip = await JSZip.loadAsync(await fs.readFile(pptxPath));
    const chartFiles = Object.keys(zip.files)
      .filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f))
      .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
    assert.equal(chartFiles.length, 2, `Expected 2 charts in ZIP, got ${chartFiles.length}`);
    const c1Xml = await zip.file(chartFiles[0]).async('string');
    const c2Xml = await zip.file(chartFiles[1]).async('string');
    const serColorHexes = (xml) =>
      [...xml.matchAll(/<c:ser>[\s\S]*?<c:spPr><a:solidFill><a:srgbClr val="([0-9A-F]{6})"/g)].map((m) => `#${m[1]}`);
    const cleanHexes = (arr) => arr.map((c) => c.toUpperCase());

    assert.deepEqual(serColorHexes(c1Xml), cleanHexes(svgDebug.stackedLegendFills), 'Stacked bar PPTX series colors must match SVG legend');
    assert.deepEqual(serColorHexes(c2Xml), cleanHexes(svgDebug.lineLegendFills), 'Line PPTX series colors must match SVG legend');
    assert.ok(c1Xml.includes('formatCode="#,##0"'), 'Integer stacked-bar values should default to #,##0 formatCode');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('cli build --help and -h print usage without running build', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dc-cli-help-'));
  try {
    const cliPath = path.join(ENGINE_ROOT, 'engine', 'cli.mjs');
    for (const args of [
      ['build', '--help', '--cwd', tmpDir],
      ['build', '-h', '--cwd', tmpDir],
      ['-h'],
    ]) {
      const { stdout } = await execFileAsync(process.execPath, [cliPath, ...args]);
      assert.match(stdout, /DeckCraft CLI/);
      assert.match(stdout, /Usage:/);
    }
    const leftover = await fs.readdir(tmpDir);
    assert.deepEqual(leftover, [], 'Help invocation must not generate any files');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('scene-ir preserves bare TEXT_NODE alongside block children without duplication', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dc-mixed-text-'));
  try {
    const pack = await loadPack('editorial-swiss');
    const baseCss = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/base.css'), 'utf8');
    const slideHtml = `
      <section class="dc-slide" data-slide-index="1" data-slide-kind="content">
        <style>
          .release-gate { border-top: 1px solid #333; padding-top: 14px; width: 520px; font-size: 20px; }
          .release-gate strong { display: block; margin-bottom: 6px; }
        </style>
        <div class="release-gate"><strong>Release condition</strong>Four-jurisdiction permit path, two anchor contracts, and <span style="color:#ff0032;">independent</span> HCF design review.</div>
      </section>
    `;
    const captureHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8" /><style>${baseCss}</style><style>${pack.css}</style></head><body><main class="dc-deck">${slideHtml}</main></body></html>`;
    const capturePath = path.join(tmpDir, 'stage-capture.html');
    await fs.writeFile(capturePath, captureHtml, 'utf8');

    const assembled = {
      config: { title: 'Mixed Text', pack: 'editorial-swiss', format: '16x9', lang: 'en' },
      pack,
      slides: [{ index: 1, html: slideHtml, compiledHtml: slideHtml }],
      capturePath,
    };

    let ir;
    await withCapturePage(assembled, async (page) => {
      ir = await extractSceneIR(page, assembled);
    });

    const textItems = ir.slides[0].items.filter((it) => it.kind === 'text');
    const texts = textItems.map((it) => it.runs.map((r) => r.text).join(''));
    const headings = textItems.filter((it) => it.runs.some((r) => r.text.includes('Release condition')));
    const bodies = textItems.filter((it) => it.runs.some((r) => r.text.includes('Four-jurisdiction permit path')));
    assert.equal(headings.length, 1, `Expected 1 heading item, got ${JSON.stringify(texts)}`);
    assert.equal(bodies.length, 1, `Expected 1 bare text item, got ${JSON.stringify(texts)}`);
    assert.ok(bodies[0].y > headings[0].y, 'Bare text must appear cleanly below block <strong>');
    assert.ok(bodies[0].runs.some((r) => r.text.includes('independent')), 'Inline span inside bare flow preserved');

    const pptxPath = path.join(tmpDir, 'mixed.pptx');
    await exportPptx(ir, pptxPath, { scrub: true, metaProfile: 'blank' });
    const zip = await JSZip.loadAsync(await fs.readFile(pptxPath));
    const slideXml = await zip.file('ppt/slides/slide1.xml').async('string');
    assert.ok(slideXml.includes('Release condition'));
    assert.ok(slideXml.includes('Four-jurisdiction permit path'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('scene-ir extracts inline lowercase <svg> without data-export="svg" as vector svgBlip in PPTX', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dc-inline-svg-'));
  try {
    const pack = await loadPack('spatial-dark-3d');
    const baseCss = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/base.css'), 'utf8');
    const slideHtml = `
      <section class="dc-slide" data-slide-index="1" data-slide-kind="cover">
        <div style="width: 320px; height: 320px;">
          <svg viewBox="0 0 200 200" width="200" height="200" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="100" cy="100" r="80" stroke="#4F8CFF" stroke-width="4" />
            <circle cx="100" cy="100" r="40" stroke="#A78BFA" stroke-width="4" />
          </svg>
        </div>
      </section>
    `;
    const captureHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8" /><style>${baseCss}</style><style>${pack.css}</style></head><body><main class="dc-deck">${slideHtml}</main></body></html>`;
    const capturePath = path.join(tmpDir, 'stage-capture.html');
    await fs.writeFile(capturePath, captureHtml, 'utf8');

    const assembled = {
      config: { title: 'Inline SVG', pack: 'spatial-dark-3d', format: '16x9', lang: 'en' },
      pack,
      slides: [{ index: 1, html: slideHtml, compiledHtml: slideHtml }],
      capturePath,
    };

    let ir;
    await withCapturePage(assembled, async (page) => {
      ir = await extractSceneIR(page, assembled);
    });

    const svgItem = ir.slides[0].items.find((it) => it.kind === 'svg');
    assert.ok(svgItem && svgItem.svgHash && svgItem.pngHash, 'Expected inline <svg> without data-export="svg" to extract as kind="svg" with svgHash and pngHash');

    const pptxPath = path.join(tmpDir, 'inline-svg.pptx');
    await exportPptx(ir, pptxPath, { scrub: true, metaProfile: 'blank' });
    const zip = await JSZip.loadAsync(await fs.readFile(pptxPath));
    const slideXml = await zip.file('ppt/slides/slide1.xml').async('string');
    const svgMedia = Object.keys(zip.files).filter((f) => f.startsWith('ppt/media/') && f.endsWith('.svg'));
    assert.ok(svgMedia.length >= 1, 'Expected embedded vector .svg in ppt/media/');
    assert.ok(slideXml.includes('svgBlip'), 'Expected vector <asvg:svgBlip> on slide1.xml');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
