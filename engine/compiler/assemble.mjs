import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';
import { injectBrandChrome, loadBrandForPack } from './brand-chrome.mjs';
import { loadVisualWorlds, resolveWorldForConfig } from './resolve-world.mjs';
import { resolveStageSpec } from './stage-spec.mjs';

export const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function dirToBaseHref(dirPath) {
  const href = pathToFileURL(path.resolve(dirPath)).href;
  return href.endsWith('/') ? href : `${href}/`;
}

export function fileUrlToDiskPath(rawUrl) {
  const clean = String(rawUrl || '').split(/[?#]/)[0];
  try {
    return fileURLToPath(clean);
  } catch {
    return decodeURIComponent(clean.replace(/^file:\/\//i, ''));
  }
}

export async function loadDeckConfig(deckDir) {
  const cfgPath = path.join(deckDir, 'deck.config.json');
  const raw = await fs.readFile(cfgPath, 'utf8');
  return JSON.parse(raw);
}

export async function loadPack(packId) {
  let packDir = path.join(ENGINE_ROOT, 'packs', packId);
  if (path.isAbsolute(packId) || String(packId).includes('/') || String(packId).includes('\\')) {
    const candidate = path.isAbsolute(packId) ? packId : path.resolve(ENGINE_ROOT, packId);
    try {
      await fs.access(path.join(candidate, 'world.tokens.json'));
      packDir = candidate;
    } catch {
      // Fall back to ENGINE_ROOT/packs/<packId>
    }
  }
  const tokensRaw = await fs.readFile(path.join(packDir, 'world.tokens.json'), 'utf8');
  const cssRaw = await fs.readFile(path.join(packDir, 'theme.css'), 'utf8');
  const brandInfo = await loadBrandForPack(packDir);
  let library = null;
  try {
    const libRaw = await fs.readFile(path.join(packDir, 'library', 'manifest.json'), 'utf8');
    library = JSON.parse(libRaw);
  } catch {
    library = null;
  }
  return {
    id: packId,
    packDir,
    tokens: JSON.parse(tokensRaw),
    css: cssRaw,
    brand: brandInfo ? brandInfo.brand : null,
    brandAssets: brandInfo ? brandInfo.brandAssets : new Map(),
    library,
  };
}

export async function discoverSlides(deckDir, config, slideFilter = null) {
  let files = Array.isArray(config.slides) && config.slides.length ? config.slides : null;
  if (!files) {
    const slidesDir = path.join(deckDir, 'slides');
    const entries = await fs.readdir(slidesDir);
    files = entries
      .filter((f) => f.endsWith('.html'))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map((f) => path.join('slides', f));
  }

  const all = [];
  for (let i = 0; i < files.length; i++) {
    const rel = files[i];
    const abs = path.resolve(deckDir, rel);
    const html = await fs.readFile(abs, 'utf8');
    all.push({ index: i + 1, rel, abs, html });
  }

  if (Array.isArray(slideFilter) && slideFilter.length > 0) {
    const allowed = new Set(slideFilter.map(Number));
    return all.filter((s) => allowed.has(s.index));
  }
  return all;
}

export async function bundleEngineJs(needs3d) {
  const entry = `
    import '${path.join(ENGINE_ROOT, 'engine/stage/runtime.js').replace(/\\/g, '/')}';
    import '${path.join(ENGINE_ROOT, 'engine/components/register.js').replace(/\\/g, '/')}';
  `;
  const stubPlugin = {
    name: 'conditional-three-stub',
    setup(build) {
      if (!needs3d) {
        build.onResolve({ filter: /stage3d\.js$/ }, () => ({
          path: path.join(ENGINE_ROOT, 'engine/webgl/stage3d-stub.js'),
        }));
      }
    },
  };
  const result = await esbuild.build({
    stdin: {
      contents: entry,
      resolveDir: ENGINE_ROOT,
      loader: 'js',
    },
    bundle: true,
    write: false,
    format: 'iife',
    minify: true,
    plugins: [stubPlugin],
  });
  return result.outputFiles[0].text;
}

export async function assembleCaptureHtml(deckDir, opts = {}) {
  const rawConfig = await loadDeckConfig(deckDir);
  const config = {
    ...rawConfig,
    ...(opts.format ? { format: opts.format } : {}),
    ...(opts.reading ? { readingMode: opts.reading } : {}),
    ...(opts.variant ? { variant: opts.variant } : {}),
  };
  if (opts.chromeMode) {
    config.chrome = { ...(config.chrome || {}), mode: opts.chromeMode };
  }

  const requestedWorld = opts.world || config.world || null;
  let packId = config.pack || null;
  if (!packId && requestedWorld) {
    const meta = await loadVisualWorlds();
    const matched = meta.worlds.find((w) => w.id === requestedWorld);
    packId = matched?.basePack || 'editorial-swiss';
  }
  packId = packId || 'editorial-swiss';
  const pack = await loadPack(packId);
  const worldResult = (!pack.brand && requestedWorld)
    ? await resolveWorldForConfig({ ...config, world: requestedWorld }, pack, { world: requestedWorld })
    : null;
  if (worldResult?.mergedTokens) {
    pack.tokens = worldResult.mergedTokens;
  }
  if (config.maxPptxSizeMb != null) {
    pack.tokens = { ...pack.tokens, maxPptxSizeMb: Number(config.maxPptxSizeMb) };
  }
  const stageSpec = resolveStageSpec(config);
  const rawSlides = await discoverSlides(deckDir, config, opts.slides);

  const chromeResult = injectBrandChrome(rawSlides, config, pack, stageSpec);
  const slides = chromeResult.slides.map((s) => ({
    ...s,
    chromeMasterKey: s.chromeMasterKey ?? s.masterKey ?? null,
  }));

  const combinedSlideHtml = slides.map((s) => s.compiledHtml ?? s.html).join('\n');
  const needs3d =
    /<fx-3d-stage\b/i.test(combinedSlideHtml) ||
    /<fx-ascii\b(?![^>]*\bmode=["'](?:image|field)["'])/i.test(combinedSlideHtml);

  const baseCss = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/base.css'), 'utf8');
  let densityCssRaw = '';
  try {
    densityCssRaw = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/density.css'), 'utf8');
  } catch {
    densityCssRaw = '';
  }
  const combinedDensityCss = [densityCssRaw, chromeResult.chromeCss].filter(Boolean).join('\n');

  let customCss = '';
  if (config.customCss) {
    try {
      customCss = await fs.readFile(path.resolve(deckDir, config.customCss), 'utf8');
    } catch {
      customCss = '';
    }
  }
  const runtimeJs = await bundleEngineJs(needs3d);

  const stageVarsCss = `:root { --dc-stage-w: ${stageSpec.widthPx}px; --dc-stage-h: ${stageSpec.heightPx}px; --dc-width: ${stageSpec.widthPx}px; --dc-height: ${stageSpec.heightPx}px; }
@page { size: ${stageSpec.widthIn}in ${stageSpec.heightIn}in; margin: 0; }`;

  const mainAttrs = [
    `class="dc-deck"`,
    `data-format="${escapeHtml(stageSpec.format)}"`,
    `data-stage="${escapeHtml(stageSpec.format)}"`,
    config.variant ? `data-variant="${escapeHtml(config.variant)}"` : '',
    config.readingMode ? `data-reading="${escapeHtml(config.readingMode)}"` : '',
    worldResult?.world ? `data-world="${escapeHtml(worldResult.world.id)}"` : '',
    worldResult?.world ? `data-chrome="${escapeHtml(worldResult.world.chromeGrammar)}"` : '',
    worldResult?.world ? `data-cover-sig="${escapeHtml(worldResult.world.coverSignature)}"` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const baseHref = dirToBaseHref(deckDir);
  const packLibraryPayload = pack.library
    ? {
        baseUrl: dirToBaseHref(pack.packDir),
        logos: pack.library.logos || {},
        icons: pack.library.icons || {},
      }
    : null;
  const html = `<!doctype html>
<html lang="${config.lang || 'ru'}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <base href="${baseHref}" />
  <title>${escapeHtml(config.title || 'Presentation')}</title>
  <style>${baseCss}</style>
  <style>${stageVarsCss}</style>
  <style>${pack.css}</style>
  ${worldResult?.worldCss ? `<style id="dc-world-tokens">${worldResult.worldCss}</style>` : ''}
  ${combinedDensityCss ? `<style>${combinedDensityCss}</style>` : ''}
  ${customCss ? `<style>${customCss}</style>` : ''}
</head>
<body>
  <main ${mainAttrs}>
    ${slides.map((s) => s.compiledHtml ?? s.html).join('\n')}
  </main>
  ${packLibraryPayload ? `<script>window.__DC_PACK_LIBRARY__ = ${JSON.stringify(packLibraryPayload)};</script>` : ''}
  <script>${runtimeJs}</script>
</body>
</html>`;

  const buildDir = path.join(deckDir, '.deckcraft', 'build');
  await fs.mkdir(buildDir, { recursive: true });
  const capturePath = path.join(buildDir, 'stage-capture.html');
  await fs.writeFile(capturePath, html, 'utf8');

  return {
    config,
    pack,
    world: worldResult?.world || null,
    stageSpec,
    slides,
    chromeLayouts: chromeResult.chromeLayouts,
    chromeCss: chromeResult.chromeCss,
    needs3d,
    baseCss,
    densityCss: combinedDensityCss,
    customCss,
    runtimeJs,
    capturePath,
  };
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
