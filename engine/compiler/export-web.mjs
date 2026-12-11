/**
 * Offline Single-File Web Bundle Exporter.
 * Resolves all local images (SVG kept vector as data:image/svg+xml; raster converted to compact WebP)
 * and local @font-face TTF/WOFF2 files into inline data URIs so the output .html has ZERO CDN dependencies.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { escapeHtml } from './assemble.mjs';
import { resolveStageSpec } from './stage-spec.mjs';

async function inlineLocalFonts(cssText) {
  const fontUrlRe = /url\(["']?(file:\/\/[^"')]+)["']?\)/g;
  const matches = [...cssText.matchAll(fontUrlRe)];
  let out = cssText;
  const seen = new Map();
  for (const m of matches) {
    const fileUrl = m[1];
    if (seen.has(fileUrl)) continue;
    const diskPath = decodeURIComponent(fileUrl.replace('file://', ''));
    try {
      const buf = await fs.readFile(diskPath);
      const ext = path.extname(diskPath).toLowerCase();
      const mime = ext === '.woff2' ? 'font/woff2' : 'font/ttf';
      seen.set(fileUrl, `data:${mime};base64,${buf.toString('base64')}`);
    } catch {
      seen.set(fileUrl, fileUrl);
    }
  }
  for (const [orig, dataUri] of seen.entries()) {
    out = out.split(orig).join(dataUri);
  }
  return out;
}

async function buildInlineDataUri(absPath) {
  const cleanPath = absPath.split(/[?#]/)[0];
  if (cleanPath.toLowerCase().endsWith('.svg')) {
    const svgBuf = await fs.readFile(cleanPath);
    return `data:image/svg+xml;base64,${svgBuf.toString('base64')}`;
  }
  const webpBuf = await sharp(cleanPath)
    .resize(1920, 1920, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 88, alphaQuality: 95 })
    .toBuffer();
  return `data:image/webp;base64,${webpBuf.toString('base64')}`;
}

async function inlineSlideAssets(htmlText, deckDir) {
  // Match src="..." or src='...' on <img>, <fx-ascii>, <fx-dither>, chrome marks, etc.
  const attrRe = /\bsrc=(["'])([^"']+)\1/g;
  const cssUrlRe = /url\((["']?)([^"')]+)\1\)/g;
  const matches = [...htmlText.matchAll(attrRe), ...htmlText.matchAll(cssUrlRe)];
  let out = htmlText;
  const cache = new Map();

  for (const m of matches) {
    const relOrUrl = m[2];
    if (!relOrUrl || relOrUrl.startsWith('data:') || relOrUrl.startsWith('http://') || relOrUrl.startsWith('https://') || relOrUrl.startsWith('#')) {
      continue;
    }
    if (cache.has(relOrUrl)) continue;
    const absPath = relOrUrl.startsWith('file://')
      ? decodeURIComponent(relOrUrl.replace('file://', ''))
      : path.resolve(deckDir, relOrUrl);
    try {
      cache.set(relOrUrl, await buildInlineDataUri(absPath));
    } catch {
      // Keep as-is if unreadable
    }
  }
  for (const [orig, dataUri] of cache.entries()) {
    out = out
      .split(`"${orig}"`)
      .join(`"${dataUri}"`)
      .split(`'${orig}'`)
      .join(`'${dataUri}'`)
      .split(`(${orig})`)
      .join(`(${dataUri})`);
  }
  return out;
}

async function buildWebLibraryPayload(slides, pack) {
  if (!pack?.library?.logos || !pack?.packDir) return null;
  const usedSlugs = new Set();
  const combined = slides.map((s) => s.compiledHtml ?? s.html).join('\n');
  for (const m of combined.matchAll(/<dc-logo\b[^>]*\bname=["']([^"']+)["']/gi)) {
    usedSlugs.add(m[1].trim().toLowerCase());
  }
  for (const m of combined.matchAll(/"logoName"\s*:\s*"([^"]+)"/gi)) {
    usedSlugs.add(m[1].trim().toLowerCase());
  }
  if (usedSlugs.size === 0) return null;

  const logosOut = {};
  const resolved = {};
  for (const slug of usedSlugs) {
    const entry = pack.library.logos[slug];
    if (!entry) continue;
    logosOut[slug] = entry;
    for (const rel of [entry.light, entry.dark]) {
      if (!rel || resolved[rel]) continue;
      try {
        resolved[rel] = await buildInlineDataUri(path.resolve(pack.packDir, rel));
      } catch {
        // Ignore missing optional tone file
      }
    }
  }
  return Object.keys(logosOut).length ? { logos: logosOut, resolved } : null;
}

export async function exportWeb(assembled, deckDir, outHtmlPath) {
  const { config = {}, pack, slides, baseCss, densityCss, customCss, runtimeJs } = assembled;
  const stageSpec = assembled.stageSpec || resolveStageSpec(config);
  const stageVarsCss = `:root { --dc-stage-w: ${stageSpec.widthPx}px; --dc-stage-h: ${stageSpec.heightPx}px; --dc-width: ${stageSpec.widthPx}px; --dc-height: ${stageSpec.heightPx}px; }`;

  const inlinedPackCss = await inlineLocalFonts(pack.css || '');
  const inlinedCustomCss = customCss ? await inlineLocalFonts(customCss) : '';

  const slideFragments = [];
  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    const sourceHtml = s.compiledHtml ?? s.html;
    const inlinedHtml = await inlineSlideAssets(sourceHtml, deckDir);
    const trimmed = inlinedHtml.trim();
    if (/^<(section|div)\b[^>]*class=["'][^"']*\bdc-slide\b/i.test(trimmed)) {
      slideFragments.push(trimmed);
    } else {
      slideFragments.push(`<section class="dc-slide" data-slide-index="${i + 1}">${trimmed}</section>`);
    }
  }

  const webLibrary = await buildWebLibraryPayload(slides, pack);

  const finalHtml = `<!doctype html>
<html lang="${config.lang || 'ru'}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(config.title || 'Presentation')}</title>
  <style>${baseCss}</style>
  <style>${stageVarsCss}</style>
  <style>${inlinedPackCss}</style>
  ${densityCss ? `<style>${densityCss}</style>` : ''}
  ${inlinedCustomCss ? `<style>${inlinedCustomCss}</style>` : ''}
</head>
<body>
  <main class="dc-deck">
    ${slideFragments.join('\n')}
  </main>
  ${webLibrary ? `<script>window.__DC_PACK_LIBRARY__ = ${JSON.stringify(webLibrary)};</script>` : ''}
  <script>${runtimeJs}</script>
</body>
</html>`;

  await fs.mkdir(path.dirname(outHtmlPath), { recursive: true });
  await fs.writeFile(outHtmlPath, finalHtml, 'utf8');
  return { outHtmlPath, bytes: Buffer.byteLength(finalHtml, 'utf8'), stageSpec };
}
