/**
 * Preview Renderer & Dual Contact Sheet Generator (320px squint + 1280px detail)
 * + Dynamic Stage Aspect Ratio + Safe LibreOffice PPTX Verification & Side-by-Side Diff.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);
export const SOFFICE_PATH =
  process.platform === 'win32'
    ? 'C:\\Program Files\\LibreOffice\\program\\soffice.exe'
    : '/Applications/LibreOffice.app/Contents/MacOS/soffice';

export async function resolveSofficePath() {
  const candidates = [
    process.env.DECKCRAFT_SOFFICE,
    SOFFICE_PATH,
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    '/Applications/LibreOffice.app/Contents/MacOS/soffice',
    '/opt/homebrew/bin/soffice',
    '/usr/local/bin/soffice',
    '/usr/bin/soffice',
    '/usr/bin/libreoffice',
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      await fs.access(p);
      return p;
    } catch {
      // Try next
    }
  }
  const locator = process.platform === 'win32' ? 'where' : 'which';
  for (const cmd of ['soffice', 'libreoffice']) {
    try {
      const { stdout } = await execFileAsync(locator, [cmd]);
      const found = stdout.trim().split(/\r?\n/)[0]?.trim();
      if (found) return found;
    } catch {
      // Not in PATH
    }
  }
  return null;
}

async function resolveAspectRatio(pngPaths, stageSpec = null) {
  if (stageSpec?.widthPx && stageSpec?.heightPx) {
    return stageSpec.widthPx / stageSpec.heightPx;
  }
  if (pngPaths.length > 0) {
    try {
      const meta = await sharp(pngPaths[0]).metadata();
      if (meta.width && meta.height) {
        return meta.width / meta.height;
      }
    } catch {
      // Fallback to 16:9
    }
  }
  return 16 / 9;
}

export async function stitchContactSheet(pngPaths, outPath, colsOrOpts = 3) {
  if (!pngPaths.length) return null;

  const opts =
    typeof colsOrOpts === 'number'
      ? { cols: colsOrOpts, tileWidth: 1280, stageSpec: null }
      : {
          cols: colsOrOpts?.cols ?? 3,
          tileWidth: colsOrOpts?.tileWidth ?? 1280,
          stageSpec: colsOrOpts?.stageSpec ?? null,
        };

  const aspect = await resolveAspectRatio(pngPaths, opts.stageSpec);
  const thumbW = Math.max(160, Math.round(opts.tileWidth));
  const thumbH = Math.max(90, Math.round(thumbW / aspect));
  const isCompact = thumbW <= 420;
  const pad = isCompact ? 12 : 28;
  const labelH = isCompact ? 20 : 34;
  const fontSize = isCompact ? 11 : 18;
  const actualCols = Math.min(opts.cols, pngPaths.length);
  const rows = Math.ceil(pngPaths.length / actualCols);

  const sheetW = pad + actualCols * (thumbW + pad);
  const sheetH = pad + rows * (thumbH + labelH + pad);

  const composites = [];
  for (let i = 0; i < pngPaths.length; i++) {
    const col = i % actualCols;
    const row = Math.floor(i / actualCols);
    const left = pad + col * (thumbW + pad);
    const top = pad + row * (thumbH + labelH + pad);

    const resized = await sharp(pngPaths[i])
      .resize(thumbW, thumbH, {
        fit: 'contain',
        background: { r: 13, g: 15, b: 20, alpha: 1 },
      })
      .png()
      .toBuffer();

    const labelText = `Slide ${String(i + 1).padStart(2, '0')} · ${path.basename(pngPaths[i])}`;
    const labelSvg = Buffer.from(
      `<svg width="${thumbW}" height="${labelH}" xmlns="http://www.w3.org/2000/svg">
        <text x="4" y="${Math.round(labelH * 0.72)}" fill="#cbd5e1" font-family="Menlo, monospace" font-size="${fontSize}">${labelText.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>
      </svg>`
    );

    composites.push({ input: resized, left, top });
    composites.push({ input: labelSvg, left, top: top + thumbH + 2 });
  }

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await sharp({
    create: {
      width: sheetW,
      height: sheetH,
      channels: 4,
      background: { r: 13, g: 15, b: 20, alpha: 1 },
    },
  })
    .composite(composites)
    .png({ compressionLevel: 9 })
    .toFile(outPath);

  return outPath;
}

async function stitchChromeVsPptxDiff(chromePngs, pptxPngs, outPath, stageSpec = null) {
  const pairCount = Math.min(chromePngs.length, pptxPngs.length);
  if (pairCount === 0) return null;

  const aspect = await resolveAspectRatio(chromePngs, stageSpec);
  const tileW = 640;
  const tileH = Math.max(120, Math.round(tileW / aspect));
  const pad = 20;
  const labelH = 26;
  const colGap = 16;

  const sheetW = pad * 2 + tileW * 2 + colGap;
  const sheetH = pad + pairCount * (tileH + labelH + pad);

  const composites = [];
  for (let i = 0; i < pairCount; i++) {
    const rowTop = pad + i * (tileH + labelH + pad);
    const leftX = pad;
    const rightX = pad + tileW + colGap;

    const [chromeBuf, pptxBuf] = await Promise.all([
      sharp(chromePngs[i])
        .resize(tileW, tileH, { fit: 'contain', background: { r: 13, g: 15, b: 20, alpha: 1 } })
        .png()
        .toBuffer(),
      sharp(pptxPngs[i])
        .resize(tileW, tileH, { fit: 'contain', background: { r: 13, g: 15, b: 20, alpha: 1 } })
        .png()
        .toBuffer(),
    ]);

    const num = String(i + 1).padStart(2, '0');
    const leftLabel = Buffer.from(
      `<svg width="${tileW}" height="${labelH}" xmlns="http://www.w3.org/2000/svg">
        <text x="4" y="18" fill="#93c5fd" font-family="Menlo, monospace" font-size="14">Slide ${num} · Chrome Reference</text>
      </svg>`
    );
    const rightLabel = Buffer.from(
      `<svg width="${tileW}" height="${labelH}" xmlns="http://www.w3.org/2000/svg">
        <text x="4" y="18" fill="#fca5a5" font-family="Menlo, monospace" font-size="14">Slide ${num} · LibreOffice PPTX</text>
      </svg>`
    );

    composites.push({ input: leftLabel, left: leftX, top: rowTop });
    composites.push({ input: rightLabel, left: rightX, top: rowTop });
    composites.push({ input: chromeBuf, left: leftX, top: rowTop + labelH });
    composites.push({ input: pptxBuf, left: rightX, top: rowTop + labelH });
  }

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await sharp({
    create: {
      width: sheetW,
      height: sheetH,
      channels: 4,
      background: { r: 13, g: 15, b: 20, alpha: 1 },
    },
  })
    .composite(composites)
    .png({ compressionLevel: 9 })
    .toFile(outPath);

  return outPath;
}

export async function renderPreviewsAndSheet(page, previewDir, stageSpecOrOpts = null) {
  const stageSpec = stageSpecOrOpts?.stageSpec || stageSpecOrOpts || null;
  await fs.mkdir(previewDir, { recursive: true });
  const slides = page.locator('.dc-slide');
  const count = await slides.count();
  const slidePngs = [];

  for (let i = 0; i < count; i++) {
    const outPng = path.join(previewDir, `slide-${String(i + 1).padStart(2, '0')}.png`);
    await slides.nth(i).screenshot({ path: outPng, type: 'png' });
    slidePngs.push(outPng);
  }

  // Render BOTH: 320px/tile squint test AND 1280px/tile detailed contact sheet
  const squintSheetPath = path.join(previewDir, 'contact-sheet-320.png');
  const sheetPath = path.join(previewDir, 'contact-sheet.png');

  await Promise.all([
    stitchContactSheet(slidePngs, squintSheetPath, {
      cols: Math.min(4, Math.max(1, count)),
      tileWidth: 320,
      stageSpec,
    }),
    stitchContactSheet(slidePngs, sheetPath, {
      cols: Math.min(3, Math.max(1, count)),
      tileWidth: 1280,
      stageSpec,
    }),
  ]);

  return { slidePngs, sheetPath, squintSheetPath };
}

export async function renderGridOverlaySheet(slidePngs, domReport, outPath, stageSpec = null) {
  if (!slidePngs || slidePngs.length === 0) return null;
  const stageW = stageSpec?.widthPx || 1920;
  const stageH = stageSpec?.heightPx || 1080;
  const isA4 = stageW < 1400;
  const marginX = isA4 ? 52 : 64;
  const colGap = isA4 ? 16 : 32;
  const colsCount = 12;
  const workW = stageW - marginX * 2;
  const colW = (workW - (colsCount - 1) * colGap) / colsCount;

  const annotatedPngs = [];
  const tmpDir = path.dirname(outPath);
  const overlayDir = path.join(tmpDir, '.grid-overlay-frames');
  await fs.mkdir(overlayDir, { recursive: true });

  try {
    for (let i = 0; i < slidePngs.length; i++) {
      const meta = await sharp(slidePngs[i]).metadata();
      const pngW = meta.width || stageW;
      const pngH = meta.height || stageH;
      const sx = pngW / stageW;
      const sy = pngH / stageH;

      const tel = domReport?.slides?.[i] || {};
      const wr = tel.workRect || { left: marginX, top: 170, right: stageW - marginX, bottom: stageH - 96, width: workW, height: stageH - 266 };

      let colSvg = '';
      for (let c = 0; c < colsCount; c++) {
        const x = (marginX + c * (colW + colGap)) * sx;
        const w = colW * sx;
        colSvg += `<rect x="${x.toFixed(1)}" y="${(wr.top * sy).toFixed(1)}" width="${w.toFixed(1)}" height="${(wr.height * sy).toFixed(1)}" fill="rgba(0, 212, 255, 0.08)" stroke="rgba(0, 212, 255, 0.35)" stroke-width="1"/>`;
      }

      // 38% and 62% horizontal rhythm lines inside workRect
      const y38 = (wr.top + wr.height * 0.38) * sy;
      const y62 = (wr.top + wr.height * 0.62) * sy;
      const wrL = (wr.left * sx).toFixed(1);
      const wrR = (wr.right * sx).toFixed(1);
      const wrT = (wr.top * sy).toFixed(1);
      const wrB = (wr.bottom * sy).toFixed(1);

      let voidSvg = '';
      for (const vb of tel.voidBoxes || []) {
        if (!vb || vb.w <= 2 || vb.h <= 2) continue;
        const vx = (vb.x * sx).toFixed(1);
        const vy = (vb.y * sy).toFixed(1);
        const vw = (vb.w * sx).toFixed(1);
        const vh = (vb.h * sy).toFixed(1);
        voidSvg += `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="rgba(255, 0, 50, 0.22)" stroke="#FF0032" stroke-width="2" stroke-dasharray="6 4"/>`;
        voidSvg += `<text x="${Number(vx) + 8}" y="${Number(vy) + 22}" fill="#FFFFFF" font-family="Menlo, monospace" font-size="${Math.round(14 * sy)}" font-weight="700">${String(vb.kind || 'void').replace(/&/g, '&amp;')}: ${vb.w}x${vb.h}px</text>`;
      }

      const badgeTxt = `S${String(i + 1).padStart(2, '0')} | ${tel.scaleToken || 'auto'} | botGap=${tel.bottomGapPx ?? '?'}px | rag=${tel.raggedBottomPx ?? 0}px | empty=${Math.round((tel.workEmptyRatio || 0) * 100)}%`;
      const svgOverlay = Buffer.from(
        `<svg width="${pngW}" height="${pngH}" xmlns="http://www.w3.org/2000/svg">
          ${colSvg}
          <rect x="${wrL}" y="${wrT}" width="${((wr.right - wr.left) * sx).toFixed(1)}" height="${(wr.height * sy).toFixed(1)}" fill="none" stroke="rgba(16, 185, 129, 0.75)" stroke-width="2"/>
          <line x1="${wrL}" y1="${y38.toFixed(1)}" x2="${wrR}" y2="${y38.toFixed(1)}" stroke="rgba(251, 191, 36, 0.65)" stroke-width="1.5" stroke-dasharray="8 6"/>
          <line x1="${wrL}" y1="${y62.toFixed(1)}" x2="${wrR}" y2="${y62.toFixed(1)}" stroke="rgba(251, 191, 36, 0.65)" stroke-width="1.5" stroke-dasharray="8 6"/>
          ${voidSvg}
          <rect x="${wrL}" y="${Math.max(4, Number(wrT) - 26)}" width="${Math.round(520 * sx)}" height="${Math.round(24 * sy)}" rx="4" fill="rgba(13, 15, 20, 0.85)"/>
          <text x="${Number(wrL) + 8}" y="${Math.max(20, Number(wrT) - 8)}" fill="#E2E8F0" font-family="Menlo, monospace" font-size="${Math.round(13 * sy)}">${badgeTxt.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>
        </svg>`
      );

      const frameOut = path.join(overlayDir, `grid-${String(i + 1).padStart(2, '0')}.png`);
      await sharp(slidePngs[i])
        .composite([{ input: svgOverlay, left: 0, top: 0 }])
        .png({ compressionLevel: 6 })
        .toFile(frameOut);
      annotatedPngs.push(frameOut);
    }

    await stitchContactSheet(annotatedPngs, outPath, {
      cols: Math.min(3, Math.max(1, annotatedPngs.length)),
      tileWidth: 1280,
      stageSpec,
    });
    return outPath;
  } finally {
    await fs.rm(overlayDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function runSofficeConvert(pptxPath, outDir, sofficePath) {
  const tmpProfile = await fs.mkdtemp(path.join(os.tmpdir(), 'dc-lo-'));
  try {
    await execFileAsync(
      sofficePath,
      [
        `-env:UserInstallation=${pathToFileURL(tmpProfile).href}`,
        '--headless',
        '--norestore',
        '--nofirststartwizard',
        '--convert-to',
        'pdf',
        '--outdir',
        outDir,
        pptxPath,
      ],
      {
        timeout: 60000,
        env: {
          ...process.env,
          HOME: tmpProfile,
          USERPROFILE: tmpProfile,
          TMPDIR: tmpProfile,
          TEMP: tmpProfile,
          TMP: tmpProfile,
        },
      }
    );
  } finally {
    await fs.rm(tmpProfile, { recursive: true, force: true }).catch(() => {});
  }
}

export async function verifyPptxWithLibreOffice(pptxPath, outDir, opts = {}) {
  const sofficePath = opts.sofficePath || (await resolveSofficePath()) || SOFFICE_PATH;
  const stageSpec = opts.stageSpec || null;
  await fs.mkdir(outDir, { recursive: true });
  const baseName = path.basename(pptxPath, path.extname(pptxPath));
  const pdfPath = path.join(outDir, `${baseName}.pdf`);

  // Attempt once, retry once with fresh isolated HOME/UserInstallation on macOS SIGABRT or error
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await runSofficeConvert(pptxPath, outDir, sofficePath);
      await fs.access(pdfPath);
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (lastErr) {
    const signal = lastErr.signal ? ` (${lastErr.signal})` : '';
    const reason = `LibreOffice conversion skipped after retry${signal}: ${lastErr.message || String(lastErr)}`;
    return {
      ok: false,
      skipped: true,
      reason,
      pdfPath: null,
      slidePngs: [],
      sheetPath: null,
      diffSheetPath: null,
    };
  }

  try {
    const prefix = path.join(outDir, 'pptx-slide');
    await execFileAsync('pdftoppm', ['-png', '-r', '150', pdfPath, prefix], { timeout: 30000 });

    const entries = (await fs.readdir(outDir))
      .filter((f) => f.startsWith('pptx-slide-') && f.endsWith('.png'))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map((f) => path.join(outDir, f));

    const sheetPath = path.join(outDir, 'pptx-contact-sheet.png');
    await stitchContactSheet(entries, sheetPath, {
      cols: Math.min(3, Math.max(1, entries.length)),
      tileWidth: 640,
      stageSpec,
    });

    // Discover Chrome reference slide PNGs if provided or present in parent preview directory
    let chromeSlidePngs = Array.isArray(opts.chromeSlidePngs) ? opts.chromeSlidePngs : [];
    if (chromeSlidePngs.length === 0) {
      const candidateDir = opts.previewDir || path.dirname(outDir);
      try {
        const dirEntries = await fs.readdir(candidateDir);
        chromeSlidePngs = dirEntries
          .filter((f) => /^slide-\d+\.png$/.test(f))
          .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
          .map((f) => path.join(candidateDir, f));
      } catch {
        chromeSlidePngs = [];
      }
    }

    let diffSheetPath = null;
    if (chromeSlidePngs.length > 0 && entries.length > 0) {
      diffSheetPath = path.join(outDir, 'chrome-vs-pptx-diff.png');
      await stitchChromeVsPptxDiff(chromeSlidePngs, entries, diffSheetPath, stageSpec);
    }

    return {
      ok: true,
      skipped: false,
      pdfPath,
      slidePngs: entries,
      sheetPath,
      diffSheetPath,
    };
  } catch (err) {
    return {
      ok: false,
      skipped: true,
      reason: `LibreOffice post-render failed: ${err.message || String(err)}`,
      pdfPath,
      slidePngs: [],
      sheetPath: null,
      diffSheetPath: null,
    };
  }
}
