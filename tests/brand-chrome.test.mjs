import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBrandForPack, injectBrandChrome } from '../engine/compiler/brand-chrome.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOVA_PACK_DIR = path.join(REPO_ROOT, 'tests/fixtures/nova-brand');
const SWISS_PACK_DIR = path.join(REPO_ROOT, 'packs/editorial-swiss');

function makeSampleSlides() {
  return [
    {
      index: 1,
      rel: 'slides/01-cover.html',
      html: `<section class="dc-slide" data-slide-kind="cover">
  <h1 class="dc-title">Presentation Cover</h1>
</section>`,
    },
    {
      index: 2,
      rel: 'slides/02-market.html',
      html: `<section class="dc-slide" data-slide-kind="content" data-section="Market">
  <h2 class="dc-title">Market Overview</h2>
</section>`,
    },
    {
      index: 3,
      rel: 'slides/03-product.html',
      html: `<section class="dc-slide" data-slide-kind="content" data-section="Product">
  <h2 class="dc-title">Product Architecture</h2>
</section>`,
    },
    {
      index: 4,
      rel: 'slides/04-finance.html',
      html: `<section class="dc-slide" data-slide-kind="content" data-section="Finance">
  <h2 class="dc-title">Unit Economics</h2>
</section>`,
    },
  ];
}

test('loadBrandForPack("tests/fixtures/nova-brand") loads brand.json and clean vector SVGs with zero <text> tags', async () => {
  const loaded = await loadBrandForPack('tests/fixtures/nova-brand');
  assert.ok(loaded, 'Expected brand fixture pack to load');
  assert.equal(loaded.brand.schemaVersion, 1);
  assert.equal(loaded.brand.brandId, 'nova');
  assert.equal(loaded.brand.allowOptOut, false);
  assert.equal(loaded.brand.defaultCoverFirst, true);
  assert.equal(loaded.brand.defaultMode, 'standard');

  const expectedAssets = [
    'assets/nova-logo-square.svg',
    'assets/nova-corner-a.svg',
    'assets/nova-corner-b.svg',
  ];
  assert.equal(loaded.brandAssets.size, 3);

  for (const rel of expectedAssets) {
    const asset = loaded.brandAssets.get(rel);
    assert.ok(asset, `Expected asset ${rel} to be loaded`);
    assert.ok(Buffer.isBuffer(asset.buffer), `Expected Buffer for ${rel}`);
    assert.ok(asset.svgText.includes('<svg'), `Expected <svg> root in ${rel}`);
    assert.equal(/<text\b/i.test(asset.svgText), false, `Expected zero <text> tags in ${rel}`);
    assert.ok(asset.absPath.replace(/\\/g, '/').endsWith(rel.replace(/\\/g, '/')));
  }

  const fakeRe = new RegExp(loaded.brand.lint.fakeLogoTextRegex);
  assert.equal(fakeRe.test('N O V A'), true);
  assert.equal(fakeRe.test('NOVA'), true);
  assert.equal(fakeRe.test('Revenue grew by 18%'), false);
});

test('loadBrandForPack returns null for non-brand pack (editorial-swiss)', async () => {
  const loaded = await loadBrandForPack(SWISS_PACK_DIR);
  assert.equal(loaded, null);
});

test('injectBrandChrome injects exact cover & content marks, slide numbers, and auto NEXT: running header', async () => {
  const loaded = await loadBrandForPack(NOVA_PACK_DIR);
  const pack = { packDir: NOVA_PACK_DIR, brand: loaded.brand, brandAssets: loaded.brandAssets };
  const result = injectBrandChrome(makeSampleSlides(), { pack: 'nova' }, pack, {
    format: '16x9',
    widthPx: 1920,
    heightPx: 1080,
  });

  assert.equal(result.slides.length, 4);
  assert.ok(result.chromeCss.includes('[data-dc-chrome="mark"]'));

  const s1 = result.slides[0];
  assert.equal(s1.slideKind, 'cover');
  assert.equal(s1.surface, 'brand');
  assert.equal(s1.masterKey, 'DC_CHROME_NOVA_COVER');
  assert.equal(s1.expectedMarks.length, 2);
  assert.deepEqual(
    s1.expectedMarks.map((m) => ({ id: m.id, rect: m.rect })),
    [
      { id: 'nova-cover-a', rect: { x: 30, y: 26, w: 96, h: 76 } },
      { id: 'nova-cover-b', rect: { x: 1804, y: 26, w: 84, h: 76 } },
    ]
  );
  assert.ok(s1.compiledHtml.includes('is-red'));
  assert.ok(s1.compiledHtml.includes('data-chrome-master="DC_CHROME_NOVA_COVER"'));
  assert.ok(s1.compiledHtml.includes('data-chrome-id="nova-cover-a"'));
  assert.ok(s1.compiledHtml.includes('data-chrome-id="nova-cover-b"'));
  assert.equal(s1.compiledHtml.includes('data-dc-chrome="slide-number"'), false);
  assert.equal(s1.compiledHtml.includes('data-dc-chrome="running-header"'), false);

  const s2 = result.slides[1];
  assert.equal(s2.slideKind, 'content');
  assert.equal(s2.masterKey, 'DC_CHROME_NOVA_CONTENT');
  assert.equal(s2.expectedMarks.length, 1);
  assert.deepEqual(s2.expectedMarks[0].rect, { x: 1798.72, y: 0, w: 121.28, h: 121.34 });
  assert.ok(
    s2.compiledHtml.includes('left:1798.72px;top:0px;width:121.28px;height:121.34px;')
  );
  assert.ok(s2.compiledHtml.includes('data-dc-chrome="slide-number"'));
  assert.ok(s2.compiledHtml.includes('>2</div>'));
  assert.ok(s2.compiledHtml.includes('data-dc-chrome="running-header"'));
  assert.ok(s2.compiledHtml.includes('>Market</div>'));
  assert.ok(s2.compiledHtml.includes('>NEXT: Product</div>'));
  assert.ok(s2.activeSafeZones.some((z) => z.id === 'logo-top-right'));
  assert.ok(s2.activeSafeZones.some((z) => z.id === 'running-header'));

  const s3 = result.slides[2];
  assert.equal(s3.nextSection, 'Finance');
  assert.ok(s3.compiledHtml.includes('>Product</div>'));
  assert.ok(s3.compiledHtml.includes('>NEXT: Finance</div>'));

  const s4 = result.slides[3];
  assert.equal(s4.nextSection, '');
  assert.ok(s4.compiledHtml.includes('>Finance</div>'));
  assert.equal(s4.compiledHtml.includes('NEXT:'), false);

  assert.ok(result.chromeLayouts.DC_CHROME_NOVA_COVER);
  assert.equal(result.chromeLayouts.DC_CHROME_NOVA_COVER.marks.length, 2);
  assert.ok(Buffer.isBuffer(result.chromeLayouts.DC_CHROME_NOVA_COVER.marks[0].svgBuf));
  assert.ok(result.chromeLayouts.DC_CHROME_NOVA_CONTENT);
  assert.equal(result.chromeLayouts.DC_CHROME_NOVA_CONTENT.marks.length, 1);
  assert.deepEqual(result.chromeLayouts.DC_CHROME_NOVA_CONTENT.marks[0].rectPx, {
    x: 1798.72,
    y: 0,
    w: 121.28,
    h: 121.34,
  });
});

test('injectBrandChrome in bottom-nav mode auto-computes links with data-slide-jump and zero "|" separators', async () => {
  const loaded = await loadBrandForPack(NOVA_PACK_DIR);
  const pack = { packDir: NOVA_PACK_DIR, brand: loaded.brand, brandAssets: loaded.brandAssets };
  const result = injectBrandChrome(
    makeSampleSlides(),
    { pack: 'nova', chrome: { mode: 'az' } },
    pack,
    { format: '16x9', widthPx: 1920, heightPx: 1080 }
  );

  assert.equal(result.slides[0].compiledHtml.includes('data-dc-chrome="bottom-nav"'), false);

  const s2 = result.slides[1];
  assert.equal(s2.chromeMode, 'az');
  assert.equal(s2.compiledHtml.includes('data-dc-chrome="running-header"'), false);
  assert.equal(s2.compiledHtml.includes('data-dc-chrome="slide-number"'), false);
  assert.ok(s2.compiledHtml.includes('data-dc-chrome="bottom-nav"'));

  const navMatch = s2.compiledHtml.match(/<nav\b[^>]*data-dc-chrome="bottom-nav"[\s\S]*?<\/nav>/);
  assert.ok(navMatch, 'Expected <nav data-dc-chrome="bottom-nav">');
  const navHtml = navMatch[0];

  assert.equal(navHtml.includes('|'), false, 'Bottom nav must contain ZERO "|" separators');
  assert.ok(navHtml.includes('href="#dc-slide-2" data-slide-jump="2" data-export-exact-width="true"'));
  assert.ok(navHtml.includes('href="#dc-slide-3" data-slide-jump="3" data-export-exact-width="true"'));
  assert.ok(navHtml.includes('href="#dc-slide-4" data-slide-jump="4" data-export-exact-width="true"'));
  assert.ok(navHtml.includes('class="dc-chrome-az-link is-active"'));
  assert.ok(navHtml.includes('>‹</a>'));
  assert.ok(navHtml.includes('>2</span>'));
  assert.ok(navHtml.includes('>›</a>'));
  assert.ok(s2.activeSafeZones.some((z) => z.id === 'az-bottom-nav'));
});

test('injectBrandChrome enforces allowOptOut: false across slide attributes and deck config', async () => {
  const loaded = await loadBrandForPack(NOVA_PACK_DIR);
  const pack = { packDir: NOVA_PACK_DIR, brand: loaded.brand, brandAssets: loaded.brandAssets };

  assert.throws(
    () =>
      injectBrandChrome(
        [{ index: 1, rel: 'slides/01.html', html: '<section class="dc-slide" data-chrome="none"><h1>Hi</h1></section>' }],
        {},
        pack
      ),
    /allowOptOut=false/
  );

  assert.throws(
    () =>
      injectBrandChrome(
        [{ index: 1, rel: 'slides/01.html', html: '<section class="dc-slide" data-no-chrome><h1>Hi</h1></section>' }],
        {},
        pack
      ),
    /allowOptOut=false/
  );

  assert.throws(
    () =>
      injectBrandChrome(
        [{ index: 1, rel: 'slides/01.html', html: '<section class="dc-slide" data-slide-kind="blank"><h1>Hi</h1></section>' }],
        {},
        pack
      ),
    /allowOptOut=false/
  );

  assert.throws(
    () =>
      injectBrandChrome(
        [{ index: 1, rel: 'slides/01.html', html: '<section class="dc-slide"><h1>Hi</h1></section>' }],
        { chrome: false },
        pack
      ),
    /allowOptOut=false/
  );
});

test('injectBrandChrome supports a4-portrait stage, variant overrides, and <dc-chrome> placeholder', async () => {
  const loaded = await loadBrandForPack(NOVA_PACK_DIR);
  const pack = { packDir: NOVA_PACK_DIR, brand: loaded.brand, brandAssets: loaded.brandAssets };

  const a4Res = injectBrandChrome(
    [{ index: 1, rel: 'slides/01-sheet.html', html: '<section class="dc-slide"><dc-chrome></dc-chrome><h1>One-pager</h1></section>' }],
    { variant: 'slate-ir' },
    pack,
    { format: 'a4-portrait', widthPx: 1191, heightPx: 1684 }
  );
  const sheet = a4Res.slides[0];
  assert.equal(sheet.slideKind, 'sheet');
  assert.deepEqual(sheet.expectedMarks[0].rect, { x: 1110, y: 0, w: 81, h: 81 });
  assert.equal(sheet.compiledHtml.includes('<dc-chrome'), false);

  const slateRes = injectBrandChrome(
    [
      { index: 1, rel: 'slides/01.html', html: '<section class="dc-slide" data-slide-kind="content" data-section="IR"><h2>KPI</h2></section>' },
    ],
    { variant: 'slate-ir' },
    pack
  );
  assert.equal(slateRes.slides[0].surface, 'slate');
  assert.ok(slateRes.slides[0].compiledHtml.includes('is-slate'));

  const glassRes = injectBrandChrome(
    [
      { index: 1, rel: 'slides/01.html', html: '<section class="dc-slide" data-slide-kind="content"><h2>Glass</h2></section>' },
    ],
    { variant: 'liquid-glass' },
    pack
  );
  assert.equal(glassRes.slides[0].surface, 'glass');
  assert.ok(glassRes.slides[0].compiledHtml.includes('is-glass-bg'));
});

test('injectBrandChrome leaves non-brand pack (editorial-swiss) untouched', async () => {
  const loaded = await loadBrandForPack(SWISS_PACK_DIR);
  assert.equal(loaded, null);

  const rawSlides = [
    { index: 1, rel: 'slides/01.html', html: '<section class="dc-slide"><h1>Swiss</h1></section>' },
  ];
  const res = injectBrandChrome(rawSlides, { pack: 'editorial-swiss' }, { packDir: SWISS_PACK_DIR, brand: null });

  assert.equal(res.chromeCss, '');
  assert.deepEqual(res.chromeLayouts, {});
  assert.equal(res.slides.length, 1);
  assert.deepEqual(res.slides[0].activeSafeZones, []);
  assert.deepEqual(res.slides[0].expectedMarks, []);
  assert.equal(res.slides[0].compiledHtml.includes('data-dc-chrome'), false);
  assert.ok(res.slides[0].compiledHtml.includes('<h1>Swiss</h1>'));
});

test('injectBrandChrome infers cover/divider/closing kinds, inherits sections, and supports explicit sections', async () => {
  const loaded = await loadBrandForPack(NOVA_PACK_DIR);
  const pack = { packDir: NOVA_PACK_DIR, brand: loaded.brand, brandAssets: loaded.brandAssets };

  const slides = [
    { index: 1, rel: 'slides/01.html', html: '<section class="dc-slide"><h1>Auto Cover</h1></section>' },
    { index: 2, rel: 'slides/02.html', html: '<section class="dc-slide" data-section="Market"><h2>S2</h2></section>' },
    { index: 3, rel: 'slides/03.html', html: '<section class="dc-slide"><h2>S3 inherits Market</h2></section>' },
    { index: 4, rel: 'slides/04.html', html: '<section class="dc-slide" data-topology="section-divider" data-section="Finance"><h2>Divider</h2></section>' },
    { index: 5, rel: 'slides/05.html', html: '<section class="dc-slide" data-topology="closing-summary"><h2>Contacts</h2></section>' },
  ];

  const res = injectBrandChrome(slides, { pack: 'nova' }, pack);
  assert.equal(res.slides[0].slideKind, 'cover');
  assert.equal(res.slides[1].slideKind, 'content');
  assert.equal(res.slides[2].slideKind, 'content');
  assert.equal(res.slides[2].section, 'Market');
  assert.equal(res.slides[2].nextSection, 'Finance');
  assert.equal(res.slides[3].slideKind, 'divider');
  assert.equal(res.slides[3].surface, 'slate');
  assert.equal(res.slides[3].masterKey, 'DC_CHROME_NOVA_DIVIDER');
  assert.equal(res.slides[4].slideKind, 'closing');
  assert.equal(res.slides[4].surface, 'slate');
  assert.equal(res.slides[4].masterKey, 'DC_CHROME_NOVA_CLOSING');
  assert.equal(res.slides[4].compiledHtml.includes('data-dc-chrome="running-header"'), false);

  const navCustom = injectBrandChrome(
    slides,
    {
      pack: 'nova',
      chrome: {
        mode: 'az',
        sections: [
          { label: 'Thesis', slide: 2 },
          { label: 'Finance', slide: 4 },
        ],
      },
    },
    pack
  );
  assert.ok(navCustom.slides[1].compiledHtml.includes('data-slide-jump="2"'));
  assert.ok(navCustom.slides[1].compiledHtml.includes('>Thesis</a>'));
  assert.ok(navCustom.slides[1].compiledHtml.includes('>Finance</a>'));
});
