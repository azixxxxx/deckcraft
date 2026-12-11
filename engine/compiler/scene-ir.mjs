/**
 * Scene IR Extractor: converts rendered Chromium slides into an ordered
 * Intermediate Representation (inches, 144 px/in => 1 CSS px = 0.5 pt) for Layered PPTX export.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { resolveStageSpec } from './stage-spec.mjs';

function rgbToHex(cssColor) {
  if (!cssColor || cssColor === 'transparent') return null;
  const m = cssColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!m) return null;
  const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
  if (a <= 0.01) return null;
  const hex = [m[1], m[2], m[3]]
    .map((v) => Math.max(0, Math.min(255, parseInt(v, 10))).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return { hex, alpha: a };
}

function pickDominantGradientRgb(cssGradient) {
  if (!cssGradient || typeof cssGradient !== 'string') return null;
  const re = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/gi;
  let best = null;
  let m;
  while ((m = re.exec(cssGradient)) !== null) {
    const cand = rgbToHex(m[0]);
    if (!cand) continue;
    if (cand.alpha >= 0.85) return cand;
    if (!best || cand.alpha > best.alpha) best = cand;
  }
  return best;
}

function mapGdiFont(fontFamilyRaw, fontWeightRaw, gdiMap = {}) {
  const firstFamily = (fontFamilyRaw || 'Arial')
    .split(',')[0]
    .replace(/["']/g, '')
    .trim();
  const weightNum = parseInt(fontWeightRaw, 10) || (fontWeightRaw === 'bold' ? 700 : 400);
  const weightKey = String(weightNum);

  const familyTable = gdiMap[firstFamily];
  if (familyTable) {
    if (familyTable[weightKey]) return familyTable[weightKey];
    const keys = Object.keys(familyTable)
      .map(Number)
      .sort((a, b) => Math.abs(a - weightNum) - Math.abs(b - weightNum));
    if (keys.length) return familyTable[String(keys[0])];
  }
  return { face: firstFamily, bold: weightNum >= 600 };
}

function parseInlineBoldRuns(textRaw, defaultBold = false, href = null, extra = {}) {
  const text = textRaw == null ? '' : String(textRaw);
  if (!text.includes('**')) {
    return [{ text, bold: Boolean(defaultBold), href: href || null, ...extra }];
  }
  const runs = [];
  const re = /\*\*([^*]+)\*\*/g;
  let lastIdx = 0;
  let match;
  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIdx) {
      runs.push({
        text: text.slice(lastIdx, match.index),
        bold: Boolean(defaultBold),
        href: href || null,
        ...extra,
      });
    }
    runs.push({
      text: match[1],
      bold: true,
      href: href || null,
      ...extra,
    });
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) {
    runs.push({
      text: text.slice(lastIdx),
      bold: Boolean(defaultBold),
      href: href || null,
      ...extra,
    });
  }
  return runs.length ? runs : [{ text, bold: Boolean(defaultBold), href: href || null, ...extra }];
}

function normalizeTableCellRuns(val, colBold = false, domRuns = null) {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    if (Array.isArray(val.runs)) {
      return val.runs.flatMap((seg) =>
        parseInlineBoldRuns(seg.text ?? '', seg.bold ?? colBold, seg.href ?? null, {
          italic: Boolean(seg.italic),
          color: seg.color || null,
          slideJump: Number.isFinite(Number(seg.slideJump)) && Number(seg.slideJump) >= 1 ? Math.round(Number(seg.slideJump)) : null,
        })
      );
    }
    return parseInlineBoldRuns(val.text ?? '', val.bold ?? colBold, val.href ?? null, {
      italic: Boolean(val.italic),
      color: val.color || null,
      slideJump: Number.isFinite(Number(val.slideJump)) && Number(val.slideJump) >= 1 ? Math.round(Number(val.slideJump)) : null,
    });
  }
  if (Array.isArray(val)) {
    return val.flatMap((seg) => {
      if (seg && typeof seg === 'object') {
        return parseInlineBoldRuns(seg.text ?? '', seg.bold ?? colBold, seg.href ?? null, {
          italic: Boolean(seg.italic),
          color: seg.color || null,
          slideJump: Number.isFinite(Number(seg.slideJump)) && Number(seg.slideJump) >= 1 ? Math.round(Number(seg.slideJump)) : null,
        });
      }
      return parseInlineBoldRuns(seg, colBold);
    });
  }
  if (Array.isArray(domRuns) && domRuns.length > 0 && (val == null || !String(val).includes('**'))) {
    const hasRichDom = domRuns.some((r) => r.bold || r.href || r.slideJump || r.italic);
    if (hasRichDom) {
      return domRuns.map((r) => ({
        text: r.text ?? '',
        bold: Boolean(r.bold || colBold),
        italic: Boolean(r.italic),
        href: r.href || null,
        color: r.color || null,
        slideJump: r.slideJump || null,
      }));
    }
  }
  return parseInlineBoldRuns(val, colBold);
}

function normalizeTableData(rawData, domMeta = null) {
  if (!rawData && !domMeta) return null;
  const base = rawData ? { ...rawData } : {};
  const cols = Array.isArray(base.columns) ? base.columns : domMeta?.columns || [];
  const rows = Array.isArray(base.rows) ? base.rows : domMeta?.rows || [];

  const highlightSet = new Set();
  const focusSet = new Set();

  if (Array.isArray(base.highlightRows)) {
    for (const idx of base.highlightRows) highlightSet.add(Number(idx));
  }
  if (base.highlightRowIndex !== undefined && base.highlightRowIndex !== null) {
    highlightSet.add(Number(base.highlightRowIndex));
  }
  if (Array.isArray(base.focusRows)) {
    for (const idx of base.focusRows) {
      focusSet.add(Number(idx));
      highlightSet.add(Number(idx));
    }
  }
  if (base.focusRowIndex !== undefined && base.focusRowIndex !== null) {
    focusSet.add(Number(base.focusRowIndex));
    highlightSet.add(Number(base.focusRowIndex));
  }
  if (Array.isArray(domMeta?.highlightRows)) {
    for (const idx of domMeta.highlightRows) highlightSet.add(Number(idx));
  }
  if (Array.isArray(domMeta?.focusRows)) {
    for (const idx of domMeta.focusRows) {
      focusSet.add(Number(idx));
      highlightSet.add(Number(idx));
    }
  }

  const variant = base.variant || domMeta?.variant || null;

  const parsedRows = rows.map((row, rIdx) => {
    const domRowRuns = domMeta?.domCellRuns?.[rIdx] || [];
    const rowObj = !Array.isArray(row) && row && typeof row === 'object' ? row : null;
    const isFocus = focusSet.has(rIdx) || rowObj?.isFocus === true || rowObj?.focus === true;
    const isHighlight =
      highlightSet.has(rIdx) || isFocus || rowObj?.isHighlight === true || rowObj?.highlight === true;
    if (isFocus) focusSet.add(rIdx);
    if (isHighlight) highlightSet.add(rIdx);

    const cells = cols.map((col, cIdx) => {
      const val = Array.isArray(row) ? row[cIdx] : row?.[col.key];
      const runs = normalizeTableCellRuns(val, Boolean(col.bold), domRowRuns[cIdx] || null);
      return { runs, raw: val };
    });
    return { isHighlight, isFocus, cells };
  });

  return {
    ...base,
    columns: cols,
    rows,
    variant,
    highlightRows: Array.from(highlightSet),
    focusRows: Array.from(focusSet),
    parsedRows,
    domColWPx: domMeta?.colWPx || null,
    domRowHPx: domMeta?.rowHPx || null,
    domTableRectPx: domMeta?.tableRectPx || null,
  };
}

async function resolveBrandAssetBuffer(pack, assetName) {
  if (!assetName) return null;
  const brandAssets = pack?.brandAssets;
  if (brandAssets) {
    let found = null;
    if (typeof brandAssets.get === 'function') {
      found = brandAssets.get(assetName) || brandAssets.get(path.basename(assetName));
    } else if (typeof brandAssets === 'object') {
      found = brandAssets[assetName] || brandAssets[path.basename(assetName)];
    }
    if (found) {
      if (Buffer.isBuffer(found)) return found;
      if (found instanceof Uint8Array) return Buffer.from(found);
      if (typeof found === 'string') return Buffer.from(found, 'utf8');
      if (found.buffer && Buffer.isBuffer(found.buffer)) return found.buffer;
    }
  }

  const candidates = [];
  if (path.isAbsolute(assetName)) {
    candidates.push(assetName);
  }
  if (pack?.packDir) {
    candidates.push(path.resolve(pack.packDir, assetName));
    candidates.push(path.resolve(pack.packDir, 'assets', assetName));
    candidates.push(path.resolve(pack.packDir, 'assets', path.basename(assetName)));
  }

  for (const p of candidates) {
    try {
      return await fs.readFile(p);
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function fitContainBox(xIn, yIn, wIn, hIn, natW, natH) {
  if (!natW || !natH || !wIn || !hIn) return { x: xIn, y: yIn, w: wIn, h: hIn };
  const imgAspect = natW / natH;
  const boxAspect = wIn / hIn;
  let x = xIn;
  let y = yIn;
  let w = wIn;
  let h = hIn;
  if (imgAspect > boxAspect) {
    const newH = wIn / imgAspect;
    y += (hIn - newH) * 0.5;
    h = newH;
  } else {
    const newW = hIn * imgAspect;
    x += (wIn - newW) * 0.5;
    w = newW;
  }
  return { x, y, w, h };
}

function transformLogoSvg(svgBuf, invertMode) {
  if (!invertMode) return svgBuf;
  let svg = svgBuf.toString('utf8');
  if (invertMode === 'to-white') {
    svg = svg
      .replace(/(fill|stroke)="(?:#000000|#000|#181a1d|#1d2023|#111111|#222222|#333333|black|currentColor)"/gi, '$1="#FFFFFF"')
      .replace(/(fill|stroke):(?:\s*)(?:#000000|#000|#181a1d|#1d2023|#111111|#222222|#333333|black|currentColor)\b/gi, '$1: #FFFFFF');
    if (!/<svg\b[^>]*\bfill=/i.test(svg)) {
      svg = svg.replace(/<svg\b/i, '<svg fill="#FFFFFF"');
    }
  } else if (invertMode === 'to-dark') {
    svg = svg
      .replace(/(fill|stroke)="(?:#ffffff|#fff|white|currentColor)"/gi, '$1="#1D2023"')
      .replace(/(fill|stroke):(?:\s*)(?:#ffffff|#fff|white|currentColor)\b/gi, '$1: #1D2023');
  }
  return Buffer.from(svg, 'utf8');
}

async function recolorMonochromePng(buf, invertMode) {
  if (!invertMode) return buf;
  const color = invertMode === 'to-white' ? { r: 255, g: 255, b: 255 } : { r: 29, g: 32, b: 35 };
  const ensured = sharp(buf).ensureAlpha();
  const meta = await ensured.metadata();
  const alpha = await ensured.extractChannel('alpha').toBuffer();
  return sharp({
    create: {
      width: meta.width,
      height: meta.height,
      channels: 3,
      background: color,
    },
  })
    .joinChannel(alpha)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function maskRoundedCorners(buf, radiusPx, cssW, cssH) {
  if (!radiusPx || radiusPx <= 0 || !cssW || !cssH) return buf;
  const meta = await sharp(buf).metadata();
  const w = meta.width;
  const h = meta.height;
  if (!w || !h) return buf;
  const rx = Math.max(1, Math.min(w / 2, radiusPx * (w / cssW)));
  const ry = Math.max(1, Math.min(h / 2, radiusPx * (h / cssH)));
  const maskSvg = Buffer.from(
    `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${w}" height="${h}" rx="${rx.toFixed(2)}" ry="${ry.toFixed(2)}" fill="#ffffff"/></svg>`
  );
  return sharp(buf)
    .ensureAlpha()
    .composite([{ input: maskSvg, blend: 'dest-in' }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function readLocalOrDataSvgBuffer(imgSrc) {
  if (!imgSrc) return null;
  if (imgSrc.startsWith('data:image/svg+xml;base64,')) {
    return Buffer.from(imgSrc.slice('data:image/svg+xml;base64,'.length), 'base64');
  }
  if (imgSrc.startsWith('file://')) {
    const diskPath = decodeURIComponent(imgSrc.replace('file://', '')).split(/[?#]/)[0];
    return fs.readFile(diskPath);
  }
  return null;
}

export async function extractSceneIR(page, assembled) {
  const { config = {}, pack = {} } = assembled || {};
  const stageSpec = assembled?.stageSpec || resolveStageSpec(config);
  const SLIDE_W_PX = stageSpec.widthPx;
  const SLIDE_H_PX = stageSpec.heightPx;
  const SLIDE_W_IN = stageSpec.widthIn;
  const SLIDE_H_IN = stageSpec.heightIn;
  const SCALE_X = SLIDE_W_IN / SLIDE_W_PX;
  const SCALE_Y = SLIDE_H_IN / SLIDE_H_PX;
  const PX_TO_PT = stageSpec.pxToPt;

  const tokens = pack.tokens || {};
  const gdiFonts = tokens.gdiFonts || {};
  const pptxPolicy = config.pptxPolicy || tokens.pptxPolicy || 'visual-rich';
  const brandCfg = pack.brand || tokens.brand || {};
  const pptxBrandCfg = brandCfg.pptx || {};
  const useIntegerFonts = pptxBrandCfg.integerFontSizes === true;
  const lockFootnoteMin = Boolean(pptxBrandCfg.integerFontSizes || pptxBrandCfg.lockFootnoteMinFontSize);
  const brandMinFontSizePt = pptxBrandCfg.minFontSizePt || 9;

  const mediaCache = new Map(); // sha256 -> { hash, ext, buffer, width, height }
  const svgBlipCache = new Map(); // sha256 -> { hash, ext: 'svg', buffer, width, height }
  const chromeLayouts = {}; // masterKey -> Array<{ id, asset, pngHash, svgHash, x, y, w, h }>

  const rawSlides = await page.evaluate(() => {
    const slides = Array.from(document.querySelectorAll('.dc-slide'));
    const results = [];
    let plateSeq = 0;
    let svgSeq = 0;

    function parseAlpha(cssColor) {
      if (!cssColor || cssColor === 'transparent' || cssColor === 'none') return 0;
      const m = cssColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!m) return 0;
      return m[4] !== undefined ? parseFloat(m[4]) : 1;
    }

    function resolveRadiusPx(cs, w, h) {
      const raw = cs.borderTopLeftRadius || cs.borderRadius || '0px';
      const token = String(raw).trim().split(/\s+/)[0] || '0';
      if (token.endsWith('%')) {
        return (parseFloat(token) / 100) * Math.min(w, h);
      }
      return parseFloat(token) || 0;
    }

    function resolveShapeType(el, w, h, radiusPx) {
      const attr = el.getAttribute('data-shape');
      if (attr === 'ellipse' || attr === 'circle') return 'ellipse';
      const minDim = Math.min(w, h);
      if (minDim > 0 && Math.abs(w - h) <= 4 && radiusPx >= minDim * 0.45) {
        return 'ellipse';
      }
      return radiusPx > 0 ? 'roundRect' : 'rect';
    }

    function isVisible(el) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.01) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0.5 && r.height > 0.5;
    }

    function hasBlockChildren(el) {
      for (const ch of el.children) {
        if (
          ch.hasAttribute('data-export-exact-width') ||
          ch.hasAttribute('data-export') ||
          ch.hasAttribute('data-valign') ||
          ch.hasAttribute('data-role') ||
          ch.hasAttribute('data-dc-chrome') ||
          ch.hasAttribute('data-shape')
        ) {
          return true;
        }
        const ccs = getComputedStyle(ch);
        const d = ccs.display;
        if (d === 'block' || d === 'flex' || d === 'grid' || d === 'table' || d === 'list-item') {
          return true;
        }
        if (
          (d === 'inline-block' || d === 'inline-flex') &&
          (parseAlpha(ccs.backgroundColor) > 0.08 || (parseFloat(ccs.borderTopWidth) || 0) >= 0.5)
        ) {
          return true;
        }
      }
      return false;
    }

    function hasDirectNonWsText(el) {
      for (const n of el.childNodes) {
        if (n.nodeType === Node.TEXT_NODE && n.nodeValue && n.nodeValue.trim().length > 0) return true;
      }
      return false;
    }

    function isBlockChildNode(node) {
      if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
      if (
        node.hasAttribute('data-export-exact-width') ||
        node.hasAttribute('data-export') ||
        node.hasAttribute('data-valign') ||
        node.hasAttribute('data-role') ||
        node.hasAttribute('data-dc-chrome') ||
        node.hasAttribute('data-shape')
      ) {
        return true;
      }
      if (
        ['DC-CHART', 'DC-TABLE', 'TABLE', 'SVG', 'IMG', 'CANVAS', 'FX-VECTOR', 'FX-3D-STAGE', 'FX-ASCII', 'FX-DITHER', 'FX-SHADER-BG'].includes((node.tagName || '').toUpperCase())
      ) {
        return true;
      }
      const ccs = getComputedStyle(node);
      const d = ccs.display;
      if (d === 'block' || d === 'flex' || d === 'grid' || d === 'table' || d === 'list-item') {
        return true;
      }
      if (
        (d === 'inline-block' || d === 'inline-flex') &&
        (parseAlpha(ccs.backgroundColor) > 0.08 || (parseFloat(ccs.borderTopWidth) || 0) >= 0.5)
      ) {
        return true;
      }
      return false;
    }

    function collectRunsFromRoot(root, runs) {
      if (!root) return;
      if (root.nodeType === Node.TEXT_NODE) {
        const rawText = root.nodeValue || '';
        const collapsed = rawText.replace(/\s+/g, ' ');
        if (!collapsed) return;
        const parentEl = root.parentElement;
        if (!parentEl) return;
        const cs = getComputedStyle(parentEl);
        const anchor = parentEl.closest('a[href], a[data-slide-jump]');
        const rawJump = anchor ? anchor.getAttribute('data-slide-jump') : null;
        const parsedJump = rawJump !== null && rawJump !== '' ? Number(rawJump) : null;
        runs.push({
          text: collapsed,
          fontFamily: cs.fontFamily,
          fontWeight: cs.fontWeight,
          fontStyle: cs.fontStyle,
          fontSize: parseFloat(cs.fontSize) || 20,
          color: cs.color,
          letterSpacing: parseFloat(cs.letterSpacing) || 0,
          textTransform: cs.textTransform,
          href: anchor ? anchor.getAttribute('href') : null,
          slideJump: Number.isFinite(parsedJump) && parsedJump >= 1 ? Math.round(parsedJump) : null,
        });
        return;
      }
      if (root.nodeType !== Node.ELEMENT_NODE) return;
      if (root.tagName === 'SCRIPT' || root.tagName === 'STYLE' || root.tagName === 'ASIDE') return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let node = walker.currentNode;
      while (node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.tagName === 'BR') {
            runs.push({ text: '\n', isBreak: true });
          }
        } else if (node.nodeType === Node.TEXT_NODE) {
          collectRunsFromRoot(node, runs);
        }
        node = walker.nextNode();
      }
    }

    function finalizeRuns(runs) {
      if (runs.length) {
        if (runs[0].text) runs[0].text = runs[0].text.replace(/^\s+/, '');
        if (runs[runs.length - 1].text) runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\s+$/, '');
      }
      return runs.filter((r) => r.isBreak || (r.text && r.text.length > 0));
    }

    function extractRichRuns(el) {
      const runs = [];
      collectRunsFromRoot(el, runs);
      return finalizeRuns(runs);
    }

    function extractDomTableMeta(el, sRect) {
      const tableEl = el.tagName === 'TABLE' ? el : el.querySelector('table');
      const variant =
        el.getAttribute('data-variant') ||
        el.getAttribute('variant') ||
        (el.classList.contains('is-editorial') || tableEl?.classList.contains('is-editorial') ? 'editorial' : null);

      const highlightRows = [];
      const focusRows = [];
      const domCellRuns = [];
      const columns = [];
      const rows = [];
      let colWPx = null;
      let rowHPx = null;
      let tableRectPx = null;

      if (tableEl) {
        if (sRect) {
          const tr = tableEl.getBoundingClientRect();
          if (tr.width > 1 && tr.height > 1) {
            tableRectPx = {
              x: tr.left - sRect.left,
              y: tr.top - sRect.top,
              w: tr.width,
              h: tr.height,
            };
          }
        }
        const ths = Array.from(tableEl.querySelectorAll('thead th'));
        ths.forEach((th, idx) => {
          columns.push({
            key: `col${idx}`,
            label: (th.textContent || '').trim(),
            align: getComputedStyle(th).textAlign || 'left',
          });
        });

        const headRow = tableEl.querySelector('thead tr');
        const trs = Array.from(tableEl.querySelectorAll('tbody tr'));
        const allTrs = [...(headRow ? [headRow] : []), ...trs];
        if (allTrs.length > 0) {
          rowHPx = allTrs.map((rowEl) => Math.max(12, rowEl.getBoundingClientRect().height));
        }
        const firstRowCells = ths.length > 0
          ? ths
          : trs[0]
            ? Array.from(trs[0].querySelectorAll('td'))
            : [];
        if (firstRowCells.length > 0) {
          colWPx = firstRowCells.map((cell) => Math.max(10, cell.getBoundingClientRect().width));
        }

        trs.forEach((tr, rIdx) => {
          const isFocus =
            tr.classList.contains('is-focus') ||
            tr.getAttribute('data-focus') === 'true';
          const isHighlight =
            isFocus ||
            tr.classList.contains('is-highlight') ||
            tr.getAttribute('data-highlight') === 'true';
          if (isHighlight) highlightRows.push(rIdx);
          if (isFocus) focusRows.push(rIdx);

          const tds = Array.from(tr.querySelectorAll('td'));
          const rowVals = [];
          const rowRuns = [];
          tds.forEach((td) => {
            rowVals.push((td.textContent || '').trim());
            const runs = extractRichRuns(td).map((r) => {
              const weightNum = parseInt(r.fontWeight, 10) || (r.fontWeight === 'bold' ? 700 : 400);
              return {
                text: r.text || '',
                bold: weightNum >= 500,
                italic: r.fontStyle === 'italic',
                href: r.href || null,
                slideJump: r.slideJump || null,
                color: null,
              };
            });
            rowRuns.push(runs);
          });
          rows.push(rowVals);
          domCellRuns.push(rowRuns);
        });
      }

      return { variant, highlightRows, focusRows, domCellRuns, columns, rows, colWPx, rowHPx, tableRectPx };
    }

    function emitSingleSidedBorders(el, cs, x, y, w, h, items) {
      const sides = [
        {
          w: parseFloat(cs.borderTopWidth) || 0,
          style: cs.borderTopStyle,
          color: cs.borderTopColor,
          rect: { x, y, w, h: parseFloat(cs.borderTopWidth) || 0 },
        },
        {
          w: parseFloat(cs.borderRightWidth) || 0,
          style: cs.borderRightStyle,
          color: cs.borderRightColor,
          rect: { x: x + w - (parseFloat(cs.borderRightWidth) || 0), y, w: parseFloat(cs.borderRightWidth) || 0, h },
        },
        {
          w: parseFloat(cs.borderBottomWidth) || 0,
          style: cs.borderBottomStyle,
          color: cs.borderBottomColor,
          rect: { x, y: y + h - (parseFloat(cs.borderBottomWidth) || 0), w, h: parseFloat(cs.borderBottomWidth) || 0 },
        },
        {
          w: parseFloat(cs.borderLeftWidth) || 0,
          style: cs.borderLeftStyle,
          color: cs.borderLeftColor,
          rect: { x, y, w: parseFloat(cs.borderLeftWidth) || 0, h },
        },
      ];

      let emitted = 0;
      for (const side of sides) {
        if (side.w < 0.5) continue;
        if (side.style === 'none' || side.style === 'hidden') continue;
        if (parseAlpha(side.color) < 0.05) continue;
        if (side.rect.w <= 0 || side.rect.h <= 0) continue;
        items.push({
          kind: 'shape',
          shapeType: 'rect',
          x: side.rect.x,
          y: side.rect.y,
          w: side.rect.w,
          h: side.rect.h,
          fill: side.color,
          borderColor: null,
          borderWidth: 0,
          borderRadius: 0,
        });
        emitted++;
      }
      return emitted;
    }

    slides.forEach((slideEl, sIdx) => {
      const sRect = slideEl.getBoundingClientRect();
      const sStyle = getComputedStyle(slideEl);
      const noteEl = slideEl.querySelector('aside[data-notes]');
      const titleEl = slideEl.querySelector('h1, h2');
      const chromeMasterKey = slideEl.getAttribute('data-chrome-master') || null;

      const items = [];

      function walk(el) {
        if (!isVisible(el)) return;
        if (el.tagName === 'ASIDE' && el.hasAttribute('data-notes')) return;
        if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;

        const rect = el.getBoundingClientRect();
        const x = rect.left - sRect.left;
        const y = rect.top - sRect.top;
        const w = rect.width;
        const h = rect.height;
        const cs = getComputedStyle(el);
        const exportHint = el.getAttribute('data-export');

        if (exportHint === 'none') return;

        if (el.tagName === 'DC-LOGO') {
          for (const ch of el.children) walk(ch);
          return;
        }

        // 0. Brand Chrome Mark (NEVER Playwright-screenshotted)
        if (el.getAttribute('data-dc-chrome') === 'mark') {
          items.push({
            kind: 'chrome-mark',
            id: el.getAttribute('data-chrome-id') || `mark-${items.length + 1}`,
            asset: el.getAttribute('data-chrome-asset') || '',
            masterKey: el.getAttribute('data-chrome-master') || chromeMasterKey || null,
            x,
            y,
            w,
            h,
          });
          return;
        }

        // 1. Typed Table
        if (el.tagName === 'DC-TABLE' || exportHint === 'table') {
          let data = typeof el.getDeckData === 'function' ? el.getDeckData() : null;
          if (!data) {
            const script = el.querySelector('script[type="application/json"]');
            if (script) {
              try {
                data = JSON.parse(script.textContent);
              } catch {
                data = null;
              }
            }
          }
          const domMeta = extractDomTableMeta(el, sRect);
          items.push({ kind: 'table', x, y, w, h, data, domMeta });
          return;
        }

        // 2. Typed Chart
        if (el.tagName === 'DC-CHART' || exportHint === 'chart') {
          let data = typeof el.getDeckData === 'function' ? el.getDeckData() : null;
          if (!data) {
            const script = el.querySelector('script[type="application/json"]');
            if (script) {
              try {
                data = JSON.parse(script.textContent);
              } catch {
                data = null;
              }
            }
          }
          const hdrEl = el.querySelector('.dc-chart-header');
          const svgEl = el.querySelector('.dc-chart-svg, svg');
          const relBox = (node) => {
            if (!node) return null;
            const rr = node.getBoundingClientRect();
            if (rr.width <= 0.5 || rr.height <= 0.5) return null;
            return { x: rr.left - sRect.left, y: rr.top - sRect.top, w: rr.width, h: rr.height };
          };
          items.push({
            kind: 'chart',
            x,
            y,
            w,
            h,
            data,
            chartLayoutPx: {
              header: relBox(hdrEl),
              plot: relBox(svgEl),
            },
          });
          return;
        }

        // 3. Vector SVG (checked BEFORE Plate so <img src="...svg" data-export="svg"> stays vector!)
        const tagUpper = (el.tagName || '').toUpperCase();
        if (exportHint === 'svg' || tagUpper === 'FX-VECTOR' || tagUpper === 'SVG') {
          const sid = `dc-svg-${++svgSeq}`;
          el.setAttribute('data-dc-svg-id', sid);
          if (tagUpper === 'IMG') {
            items.push({
              kind: 'svg',
              sid,
              x,
              y,
              w,
              h,
              imgSrc: el.currentSrc || el.getAttribute('src'),
              objectFit: cs.objectFit || 'contain',
              logoInvert: el.getAttribute('data-logo-invert') || '',
              svgMarkup: '',
            });
          } else {
            const svgNode = tagUpper === 'SVG' ? el : el.querySelector('svg');
            items.push({
              kind: 'svg',
              sid,
              x,
              y,
              w,
              h,
              svgMarkup: svgNode ? svgNode.outerHTML : '',
            });
          }
          return;
        }

        // 4. Visual Plate (canvas, img, or explicit plate)
        if (
          exportHint === 'plate' ||
          el.tagName === 'IMG' ||
          el.tagName === 'CANVAS' ||
          ['FX-3D-STAGE', 'FX-ASCII', 'FX-DITHER', 'FX-SHADER-BG'].includes(el.tagName)
        ) {
          // Background layer images are captured directly into <p:bg> when slide has data-export="bg-plate"
          if (el.hasAttribute('data-bg-layer') && slideEl.getAttribute('data-export') === 'bg-plate') {
            return;
          }

          const pid = `dc-plate-${++plateSeq}`;
          el.setAttribute('data-dc-plate-id', pid);

          let canvasDataUrl = null;
          const canvas = el.tagName === 'CANVAS' ? el : el.querySelector('canvas');
          if (canvas) {
            try {
              canvasDataUrl = canvas.toDataURL('image/png');
            } catch {
              canvasDataUrl = null;
            }
          }
          let imgSrc = null;
          let objectFit = 'contain';
          let logoInvert = '';
          if (el.tagName === 'IMG') {
            imgSrc = el.currentSrc || el.getAttribute('src');
            objectFit = cs.objectFit || 'contain';
            logoInvert = el.getAttribute('data-logo-invert') || '';
          }
          items.push({
            kind: 'plate',
            pid,
            tag: el.tagName,
            x,
            y,
            w,
            h,
            canvasDataUrl,
            imgSrc,
            objectFit,
            logoInvert,
            borderRadius: resolveRadiusPx(cs, w, h),
            isGlassPlane: el.classList.contains('dc-glass-plane'),
          });
          return;
        }

        // 5. Visual Shape / Container Box & Single-Sided Borders
        let bgCol = cs.backgroundColor;
        const hasGradient = cs.backgroundImage && cs.backgroundImage.includes('gradient');
        let hasBg = parseAlpha(bgCol) > 0.01;
        if (!hasBg && hasGradient) {
          const matches = cs.backgroundImage.match(/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)/gi) || [];
          let bestStop = null;
          let bestAlpha = 0;
          for (const m of matches) {
            const a = parseAlpha(m);
            if (a >= 0.85) {
              bestStop = m;
              bestAlpha = a;
              break;
            }
            if (a > bestAlpha) {
              bestStop = m;
              bestAlpha = a;
            }
          }
          if (bestStop && bestAlpha > 0.01) {
            bgCol = bestStop;
            hasBg = true;
          }
        }
        const borderTopW = cs.borderTopStyle !== 'none' && cs.borderTopStyle !== 'hidden' ? parseFloat(cs.borderTopWidth) || 0 : 0;
        const borderBottomW = cs.borderBottomStyle !== 'none' && cs.borderBottomStyle !== 'hidden' ? parseFloat(cs.borderBottomWidth) || 0 : 0;
        const borderLeftW = cs.borderLeftStyle !== 'none' && cs.borderLeftStyle !== 'hidden' ? parseFloat(cs.borderLeftWidth) || 0 : 0;
        const borderRightW = cs.borderRightStyle !== 'none' && cs.borderRightStyle !== 'hidden' ? parseFloat(cs.borderRightWidth) || 0 : 0;
        const hasUniformBorder =
          borderTopW >= 0.5 &&
          parseAlpha(cs.borderTopColor) >= 0.05 &&
          borderTopW === borderBottomW &&
          borderTopW === borderLeftW &&
          borderTopW === borderRightW &&
          cs.borderTopColor === cs.borderBottomColor &&
          cs.borderTopColor === cs.borderLeftColor &&
          cs.borderTopColor === cs.borderRightColor;
        const isHairlineRule = (h <= 3 && w > 20 && hasBg) || (w <= 3 && h > 20 && hasBg);
        const radiusPx = resolveRadiusPx(cs, w, h);
        const shapeType = resolveShapeType(el, w, h, radiusPx);

        if (isHairlineRule) {
          items.push({
            kind: 'shape',
            shapeType: 'rect',
            x,
            y,
            w,
            h,
            fill: bgCol,
            borderColor: null,
            borderWidth: 0,
            borderRadius: 0,
          });
          return;
        }

        let emittedBgShape = false;
        let emittedSingleBorders = false;
        const emitBordersOnce = () => {
          if (hasUniformBorder || emittedSingleBorders) return;
          emittedSingleBorders = true;
          emitSingleSidedBorders(el, cs, x, y, w, h, items);
        };
        const isLeafEmpty = el.children.length === 0 && !hasDirectNonWsText(el);

        if (exportHint === 'shape' || exportHint === 'shape-only' || ((hasBg || hasUniformBorder) && el.children.length > 0)) {
          if (hasBg || hasUniformBorder) {
            items.push({
              kind: 'shape',
              shapeType,
              x,
              y,
              w,
              h,
              fill: hasBg ? bgCol : null,
              hasGradient,
              borderColor: hasUniformBorder ? cs.borderTopColor : null,
              borderWidth: hasUniformBorder ? borderTopW : 0,
              borderRadius: radiusPx,
            });
            emittedBgShape = true;
          }
          emitBordersOnce();
          if (exportHint === 'shape-only') return;
        } else if (isLeafEmpty) {
          if (hasBg || hasUniformBorder) {
            items.push({
              kind: 'shape',
              shapeType,
              x,
              y,
              w,
              h,
              fill: hasBg ? bgCol : null,
              borderColor: hasUniformBorder ? cs.borderTopColor : null,
              borderWidth: hasUniformBorder ? borderTopW : 0,
              borderRadius: radiusPx,
            });
            emittedBgShape = true;
          }
          emitBordersOnce();
          return;
        }

        // 6. Rich Text Leaf / Text Block
        const isTextBlock =
          exportHint === 'text' ||
          (!hasBlockChildren(el) && (el.innerText || '').trim().length > 0);

        if (isTextBlock) {
          // Emit pill/card background if not already emitted above
          if (!emittedBgShape && (hasBg || hasUniformBorder)) {
            items.push({
              kind: 'shape',
              shapeType,
              x,
              y,
              w,
              h,
              fill: hasBg ? bgCol : null,
              borderColor: hasUniformBorder ? cs.borderTopColor : null,
              borderWidth: hasUniformBorder ? borderTopW : 0,
              borderRadius: radiusPx,
            });
            emittedBgShape = true;
          }
          emitBordersOnce();

          const runs = extractRichRuns(el);
          if (runs.length > 0) {
            const padL = parseFloat(cs.paddingLeft) || 0;
            const padR = parseFloat(cs.paddingRight) || 0;
            const padT = parseFloat(cs.paddingTop) || 0;
            const padB = parseFloat(cs.paddingBottom) || 0;
            const bL = borderLeftW;
            const bR = borderRightW;
            const bT = borderTopW;
            const bB = borderBottomW;
            const valignAttr = (el.getAttribute('data-valign') || '').trim().toLowerCase();
            const valign =
              valignAttr === 'middle' || valignAttr === 'center'
                ? 'middle'
                : valignAttr === 'bottom'
                  ? 'bottom'
                  : 'top';

            items.push({
              kind: 'text',
              x: x + bL + padL,
              y: y + bT + padT,
              w: Math.max(10, w - bL - bR - padL - padR),
              h: Math.max(10, h - bT - bB - padT - padB),
              textAlign: cs.textAlign || 'left',
              valign,
              lineHeight: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25,
              fontSize: parseFloat(cs.fontSize) || 20,
              marginBottom: parseFloat(cs.marginBottom) || 0,
              exactWidth: el.getAttribute('data-export-exact-width') === 'true',
              inGridZone: Boolean(el.closest('.dc-field, .dc-grid, .dc-zone')),
              role: el.getAttribute('data-role') || null,
              isListItem: el.tagName === 'LI',
              runs,
            });
          }
          return;
        }

        // Container without bg/uniform border may still have single-sided borders (e.g. border-left divider)
        if (!emittedBgShape) {
          emitBordersOnce();
        }

        // Otherwise recurse into children, preserving bare inline/text segments alongside block children
        if (hasDirectNonWsText(el)) {
          const inlineBuf = [];
          const flushInlineBuf = () => {
            if (inlineBuf.length === 0) return;
            const rawRuns = [];
            for (const n of inlineBuf) collectRunsFromRoot(n, rawRuns);
            const runs = finalizeRuns(rawRuns);
            if (runs.length === 0) {
              inlineBuf.length = 0;
              return;
            }
            const isMeaningfulNode = (n) => {
              if (n.nodeType === Node.TEXT_NODE) return Boolean(n.nodeValue && n.nodeValue.trim().length > 0);
              if (n.nodeType === Node.ELEMENT_NODE) {
                if (n.tagName === 'SCRIPT' || n.tagName === 'STYLE' || n.tagName === 'ASIDE') return false;
                return isVisible(n) && Boolean((n.innerText || n.textContent || '').trim().length > 0);
              }
              return false;
            };
            const meaningful = inlineBuf.filter(isMeaningfulNode);
            if (meaningful.length > 0) {
              const range = document.createRange();
              const first = meaningful[0];
              const last = meaningful[meaningful.length - 1];
              if (first.nodeType === Node.TEXT_NODE) {
                const lead = (first.nodeValue || '').match(/^\s*/);
                range.setStart(first, lead ? lead[0].length : 0);
              } else {
                range.setStartBefore(first);
              }
              if (last.nodeType === Node.TEXT_NODE) {
                const trail = (last.nodeValue || '').match(/\s*$/);
                const endOff = Math.max(0, (last.nodeValue || '').length - (trail ? trail[0].length : 0));
                range.setEnd(last, endOff);
              } else {
                range.setEndAfter(last);
              }
              const rr = range.getBoundingClientRect();
              if (rr.width > 0.5 && rr.height > 0.5) {
                const isRowFlex =
                  (cs.display === 'flex' || cs.display === 'inline-flex') &&
                  !String(cs.flexDirection || '').startsWith('column');
                const containerInnerX = x + borderLeftW + (parseFloat(cs.paddingLeft) || 0);
                const containerInnerW = Math.max(
                  10,
                  w - borderLeftW - borderRightW - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0),
                );
                const relX = rr.left - sRect.left;
                let tx = relX;
                let tw = Math.max(10, rr.width + 4);
                if (!isRowFlex) {
                  if (cs.textAlign === 'center' || cs.textAlign === 'right') {
                    tx = containerInnerX;
                    tw = containerInnerW;
                  } else {
                    const rightEdge = containerInnerX + containerInnerW;
                    tw = Math.max(10, rightEdge - relX);
                  }
                }
                items.push({
                  kind: 'text',
                  x: tx,
                  y: rr.top - sRect.top,
                  w: tw,
                  h: Math.max(10, rr.height),
                  textAlign: cs.textAlign || 'left',
                  valign: 'top',
                  lineHeight: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25,
                  fontSize: parseFloat(cs.fontSize) || 20,
                  marginBottom: 0,
                  exactWidth: false,
                  inGridZone: Boolean(el.closest('.dc-field, .dc-grid, .dc-zone')),
                  role: null,
                  isListItem: el.tagName === 'LI',
                  runs,
                });
              }
            }
            inlineBuf.length = 0;
          };

          for (const node of el.childNodes) {
            if (isBlockChildNode(node)) {
              flushInlineBuf();
              walk(node);
            } else {
              inlineBuf.push(node);
            }
          }
          flushInlineBuf();
        } else {
          for (const child of el.children) {
            walk(child);
          }
        }
      }

      for (const child of slideEl.children) {
        walk(child);
      }

      results.push({
        slideIndex: sIdx + 1,
        title: titleEl ? titleEl.textContent.trim() : `Slide ${sIdx + 1}`,
        bgColor: sStyle.backgroundColor,
        bgGradient: sStyle.backgroundImage,
        isExplicitBgPlate: slideEl.getAttribute('data-export') === 'bg-plate',
        allowLightBackdrop: slideEl.getAttribute('data-bg-surface') === 'allow',
        chromeMasterKey,
        notes: noteEl ? noteEl.textContent.trim() : '',
        items,
      });
    });

    return results;
  });

  async function registerMedia(buffer, ext, width, height) {
    const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
    if (!mediaCache.has(hash)) {
      mediaCache.set(hash, { hash, ext, buffer, width, height });
    }
    if (ext === 'svg' && !svgBlipCache.has(hash)) {
      svgBlipCache.set(hash, { hash, ext: 'svg', buffer, width, height });
    }
    return hash;
  }

  const irSlides = [];
  const defaultPackBg = (tokens?.palette?.bg || '#FFFFFF').replace('#', '').toUpperCase();

  for (const s of rawSlides) {
    let bgRgb = rgbToHex(s.bgColor);
    if (!bgRgb && s.bgGradient) {
      bgRgb = pickDominantGradientRgb(s.bgGradient);
    }
    if (!bgRgb) {
      bgRgb = { hex: defaultPackBg, alpha: 1 };
    }
    const isLightBg = parseInt(bgRgb.hex.slice(0, 2), 16) > 180;

    const assembledSlide = assembled?.slides?.[s.slideIndex - 1];
    let slideMasterKey = s.chromeMasterKey || assembledSlide?.chromeMasterKey || null;

    // Optional full-slide bg plate (banned on light slides in strict-corporate UNLESS allowlisted via data-bg-surface="allow")
    let bgPlateHash = null;
    if (s.isExplicitBgPlate && (!(pptxPolicy === 'strict-corporate' && isLightBg) || s.allowLightBackdrop)) {
      const slideLocator = page.locator('.dc-slide').nth(s.slideIndex - 1);
      await page.evaluate((idx) => {
        const slide = document.querySelectorAll('.dc-slide')[idx];
        const keepBgAncestors = new Set();
        slide.querySelectorAll('[data-bg-layer], fx-shader-bg').forEach((bgEl) => {
          let c = bgEl;
          while (c && c !== slide) {
            keepBgAncestors.add(c);
            c = c.parentElement;
          }
        });
        slide.querySelectorAll('*').forEach((el) => {
          if (el.closest('[data-bg-layer], fx-shader-bg')) return;
          if (keepBgAncestors.has(el)) return;
          if (!el.dataset || !el.style) return;
          el.dataset.prevVis = el.style.visibility;
          el.style.visibility = 'hidden';
        });
      }, s.slideIndex - 1);
      const rawShot = await slideLocator.screenshot({ type: 'jpeg', quality: 86 });
      await page.evaluate((idx) => {
        const slide = document.querySelectorAll('.dc-slide')[idx];
        slide.querySelectorAll('[data-prev-vis]').forEach((n) => {
          n.style.visibility = n.dataset.prevVis || '';
          delete n.dataset.prevVis;
        });
      }, s.slideIndex - 1);
      bgPlateHash = await registerMedia(rawShot, 'jpg', SLIDE_W_PX, SLIDE_H_PX);
    }

    const outItems = [];
    for (const item of s.items) {
      if (item.kind === 'chrome-mark') {
        const svgBuf = await resolveBrandAssetBuffer(pack, item.asset);
        if (!svgBuf) continue;

        const scale = 3;
        const targetW = Math.max(1, Math.round(item.w * scale));
        const targetH = Math.max(1, Math.round(item.h * scale));
        const pngBuf = await sharp(svgBuf, { density: 432 })
          .resize(targetW, targetH, { fit: 'fill' })
          .png({ compressionLevel: 9 })
          .toBuffer();

        const pngHash = await registerMedia(pngBuf, 'png', targetW, targetH);
        const svgHash = await registerMedia(
          svgBuf,
          'svg',
          Math.max(1, Math.round(item.w)),
          Math.max(1, Math.round(item.h))
        );

        const markEntry = {
          id: item.id,
          asset: item.asset,
          pngHash,
          svgHash,
          x: item.x * SCALE_X,
          y: item.y * SCALE_Y,
          w: item.w * SCALE_X,
          h: item.h * SCALE_Y,
        };

        const effectiveMasterKey = item.masterKey || slideMasterKey;
        if (effectiveMasterKey) {
          if (!slideMasterKey) slideMasterKey = effectiveMasterKey;
          if (!chromeLayouts[effectiveMasterKey]) {
            chromeLayouts[effectiveMasterKey] = [];
          }
          const alreadyExists = chromeLayouts[effectiveMasterKey].some(
            (m) =>
              m.id === markEntry.id &&
              Math.abs(m.x - markEntry.x) < 0.005 &&
              Math.abs(m.y - markEntry.y) < 0.005
          );
          if (!alreadyExists) {
            chromeLayouts[effectiveMasterKey].push(markEntry);
          }
        } else {
          outItems.push({
            kind: 'svg',
            pngHash,
            svgHash,
            x: markEntry.x,
            y: markEntry.y,
            w: markEntry.w,
            h: markEntry.h,
            altIdHint: `dc-chrome-${markEntry.id}`,
          });
        }
      } else if (item.kind === 'plate') {
        let buf = null;
        let ext = 'png';
        let imgW = Math.round(item.w * 2);
        let imgH = Math.round(item.h * 2);

        if (item.canvasDataUrl) {
          const m = item.canvasDataUrl.match(/^data:image\/png;base64,(.+)$/);
          if (m) buf = Buffer.from(m[1], 'base64');
        } else if (item.imgSrc && (item.imgSrc.startsWith('file://') || item.imgSrc.startsWith('data:'))) {
          try {
            let inputArg = null;
            if (item.imgSrc.startsWith('data:image/')) {
              const b64 = item.imgSrc.split(',')[1];
              if (b64) inputArg = Buffer.from(b64, 'base64');
            } else {
              inputArg = decodeURIComponent(item.imgSrc.replace('file://', '')).split(/[?#]/)[0];
            }
            if (inputArg) {
              const meta = await sharp(inputArg).metadata();
              const targetW = Math.min(meta.width || imgW, Math.max(400, imgW));
              const targetH = Math.min(meta.height || imgH, Math.max(400, imgH));
              const resized = await sharp(inputArg)
                .resize(targetW, targetH, { fit: 'inside', withoutEnlargement: true })
                .png({ compressionLevel: 9 })
                .toBuffer({ resolveWithObject: true });
              buf = resized.data;
              imgW = resized.info.width;
              imgH = resized.info.height;
              if (item.logoInvert) {
                buf = await recolorMonochromePng(buf, item.logoInvert);
              }
            }
          } catch {
            buf = null;
          }
        }

        if (!buf && item.isGlassPlane) {
          // Cropped-backdrop optical blur glass_panel: keep slide background, <fx-shader-bg>, and [data-bg-layer] visible!
          const elLoc = page.locator(`[data-dc-plate-id="${item.pid}"]`).first();
          await page.evaluate((pid) => {
            const plane = document.querySelector(`[data-dc-plate-id="${pid}"]`);
            const slide = plane?.closest('.dc-slide');
            if (!slide || !plane) return;
            const hostGlass = plane.closest('fx-glass') || plane.parentElement;
            const keepBgAncestors = new Set();
            slide.querySelectorAll('[data-bg-layer], fx-shader-bg').forEach((bgEl) => {
              let c = bgEl;
              while (c && c !== slide) {
                keepBgAncestors.add(c);
                c = c.parentElement;
              }
            });
            let c = plane;
            while (c && c !== slide) {
              keepBgAncestors.add(c);
              c = c.parentElement;
            }
            // Hide non-background sibling trees & chrome
            slide.querySelectorAll('*').forEach((el) => {
              if (el === plane || el.contains(plane)) return;
              if (el.closest('[data-bg-layer], fx-shader-bg')) return;
              if (keepBgAncestors.has(el)) return;
              // Hide everything else on the slide (chrome, other cards, glass children)
              el.dataset.prevGlassVis = el.style.visibility;
              el.style.visibility = 'hidden';
            });
            if (hostGlass) {
              Array.from(hostGlass.children).forEach((ch) => {
                if (ch !== plane) {
                  if (ch.dataset.prevGlassVis === undefined) {
                    ch.dataset.prevGlassVis = ch.style.visibility;
                  }
                  ch.style.visibility = 'hidden';
                }
              });
            }
          }, item.pid);
          try {
            const rawGlassBuf = await elLoc.screenshot({ omitBackground: false, type: 'png' });
            buf = await maskRoundedCorners(rawGlassBuf, item.borderRadius, item.w, item.h);
          } finally {
            await page.evaluate((pid) => {
              const plane = document.querySelector(`[data-dc-plate-id="${pid}"]`);
              const slide = plane?.closest('.dc-slide');
              if (slide) {
                slide.querySelectorAll('[data-prev-glass-vis]').forEach((ch) => {
                  ch.style.visibility = ch.dataset.prevGlassVis || '';
                  delete ch.dataset.prevGlassVis;
                });
              }
            }, item.pid);
          }
        } else if (!buf) {
          const elLoc = page.locator(`[data-dc-plate-id="${item.pid}"]`).first();
          await page.evaluate((pid) => {
            const el = document.querySelector(`[data-dc-plate-id="${pid}"]`);
            const slide = el?.closest('.dc-slide');
            if (slide && el) {
              slide.dataset.prevBg = slide.style.background;
              slide.style.setProperty('background', 'transparent', 'important');
              let cur = el;
              while (cur && cur !== slide) {
                const parent = cur.parentElement;
                if (!parent) break;
                Array.from(parent.children).forEach((sib) => {
                  if (sib !== cur) {
                    sib.dataset.prevDisp = sib.style.visibility;
                    sib.style.visibility = 'hidden';
                  }
                });
                cur = parent;
              }
            }
          }, item.pid);
          try {
            buf = await elLoc.screenshot({ omitBackground: true, type: 'png' });
          } finally {
            await page.evaluate((pid) => {
              const el = document.querySelector(`[data-dc-plate-id="${pid}"]`);
              const slide = el?.closest('.dc-slide');
              if (slide) {
                slide.style.background = slide.dataset.prevBg || '';
                delete slide.dataset.prevBg;
                slide.querySelectorAll('[data-prev-disp]').forEach((ch) => {
                  ch.style.visibility = ch.dataset.prevDisp || '';
                  delete ch.dataset.prevDisp;
                });
              }
            }, item.pid);
          }
        }

        if (buf) {
          const meta = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
          let hasAlpha = false;
          for (let i = 3; i < meta.data.length; i += 4) {
            if (meta.data[i] < 250) {
              hasAlpha = true;
              break;
            }
          }
          if (!hasAlpha && !item.isGlassPlane) {
            buf = await sharp(buf).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
            ext = 'jpg';
          }
          const mediaHash = await registerMedia(buf, ext, meta.info.width, meta.info.height);
          const rawX = item.x * SCALE_X;
          const rawY = item.y * SCALE_Y;
          const rawW = item.w * SCALE_X;
          const rawH = item.h * SCALE_Y;
          const box =
            item.imgSrc && item.objectFit === 'contain'
              ? fitContainBox(rawX, rawY, rawW, rawH, meta.info.width, meta.info.height)
              : { x: rawX, y: rawY, w: rawW, h: rawH };
          outItems.push({ kind: 'plate', mediaHash, ...box });
        }
      } else if (item.kind === 'svg') {
        if (item.imgSrc) {
          const rawSvgBuf = await readLocalOrDataSvgBuffer(item.imgSrc);
          if (rawSvgBuf) {
            const svgBuf = transformLogoSvg(rawSvgBuf, item.logoInvert);
            const renderedMeta = await sharp(svgBuf, { density: 432 }).metadata();
            const natW = renderedMeta.width || Math.max(1, Math.round(item.w));
            const natH = renderedMeta.height || Math.max(1, Math.round(item.h));
            const scale = 3;
            const boxPxW = Math.max(1, Math.round(item.w * scale));
            const boxPxH = Math.max(1, Math.round(item.h * scale));
            const pngRes = await sharp(svgBuf, { density: 432 })
              .resize(boxPxW, boxPxH, { fit: 'inside', withoutEnlargement: false })
              .png({ compressionLevel: 9 })
              .toBuffer({ resolveWithObject: true });
            const pngHash = await registerMedia(pngRes.data, 'png', pngRes.info.width, pngRes.info.height);
            const svgHash = await registerMedia(svgBuf, 'svg', Math.max(1, Math.round(item.w)), Math.max(1, Math.round(item.h)));
            const box = fitContainBox(
              item.x * SCALE_X,
              item.y * SCALE_Y,
              item.w * SCALE_X,
              item.h * SCALE_Y,
              pngRes.info.width || natW,
              pngRes.info.height || natH
            );
            outItems.push({ kind: 'svg', pngHash, svgHash, ...box });
          }
        } else {
          const elLoc = page.locator(`[data-dc-svg-id="${item.sid}"]`).first();
          const pngBuf = await elLoc.screenshot({ omitBackground: true, type: 'png' });
          const pngHash = await registerMedia(pngBuf, 'png', Math.round(item.w * 2), Math.round(item.h * 2));
          let svgHash = null;
          if (item.svgMarkup) {
            svgHash = await registerMedia(
              Buffer.from(item.svgMarkup, 'utf8'),
              'svg',
              Math.round(item.w),
              Math.round(item.h)
            );
          }
          outItems.push({
            kind: 'svg',
            pngHash,
            svgHash,
            x: item.x * SCALE_X,
            y: item.y * SCALE_Y,
            w: item.w * SCALE_X,
            h: item.h * SCALE_Y,
          });
        }
      } else if (item.kind === 'shape') {
        const fill = rgbToHex(item.fill);
        const border = rgbToHex(item.borderColor);
        if (!fill && !border) continue;
        outItems.push({
          kind: 'shape',
          shapeType: item.shapeType,
          x: item.x * SCALE_X,
          y: item.y * SCALE_Y,
          w: item.w * SCALE_X,
          h: item.h * SCALE_Y,
          fillHex: fill?.hex || null,
          fillAlpha: fill?.alpha ?? 1,
          borderHex: border?.hex || null,
          borderAlpha: border?.alpha ?? 1,
          borderPt: (item.borderWidth || 0) * PX_TO_PT,
          radiusIn: (item.borderRadius || 0) * SCALE_X,
        });
      } else if (item.kind === 'text') {
        const xIn = item.x * SCALE_X;
        const yIn = item.y * SCALE_Y;
        const rawW = item.w * SCALE_X;
        const wIn = item.exactWidth || item.inGridZone
          ? Math.min(SLIDE_W_IN - xIn - 0.02, rawW + 0.02)
          : Math.min(SLIDE_W_IN - xIn - 0.15, rawW * 1.05);
        const hIn = item.h * SCALE_Y;

        const mappedRuns = item.runs.map((r) => {
          if (r.isBreak) return { text: '\n', isBreak: true };
          let txt = r.text;
          if (r.textTransform === 'uppercase') txt = txt.toUpperCase();
          const col = rgbToHex(r.color) || { hex: '1D2023', alpha: 1 };
          const fontInfo = mapGdiFont(r.fontFamily, r.fontWeight, gdiFonts);
          const rawPt = r.fontSize * PX_TO_PT;
          let fontSizePt;
          if (useIntegerFonts) {
            fontSizePt = Math.max(brandMinFontSizePt, Math.round(rawPt));
          } else {
            const minFloor = item.role === 'footnote' && lockFootnoteMin ? brandMinFontSizePt : 8;
            fontSizePt = Math.max(minFloor, Number(rawPt.toFixed(1)));
          }
          return {
            text: txt,
            fontFace: fontInfo.face,
            bold: fontInfo.bold,
            italic: r.fontStyle === 'italic',
            fontSizePt,
            colorHex: col.hex,
            charSpacingPt: r.letterSpacing > 0 ? Number((r.letterSpacing * PX_TO_PT).toFixed(2)) : 0,
            href: r.href || null,
            slideJump: r.slideJump || null,
          };
        });

        const rawParaAfter = (item.marginBottom || 0) * PX_TO_PT;
        const paraSpaceAfterPt = rawParaAfter > 0.05 ? Number(rawParaAfter.toFixed(1)) : 0;

        outItems.push({
          kind: 'text',
          x: xIn,
          y: yIn,
          w: Math.max(0.2, wIn),
          h: Math.max(0.15, hIn * 1.06),
          align: item.textAlign === 'right' ? 'right' : item.textAlign === 'center' ? 'center' : 'left',
          valign: item.valign || 'top',
          wrap: item.exactWidth ? false : true,
          lineSpacingPt: Number((item.lineHeight * PX_TO_PT).toFixed(1)),
          paraSpaceAfterPt,
          role: item.role || null,
          isListItem: item.isListItem,
          runs: mappedRuns,
        });
      } else if (item.kind === 'table') {
        const normalizedTable = normalizeTableData(item.data, item.domMeta);
        if (normalizedTable) {
          if (normalizedTable.domTableRectPx) {
            const tr = normalizedTable.domTableRectPx;
            normalizedTable.tableRectIn = {
              x: tr.x * SCALE_X,
              y: tr.y * SCALE_Y,
              w: tr.w * SCALE_X,
              h: tr.h * SCALE_Y,
            };
          }
          if (Array.isArray(normalizedTable.domColWPx)) {
            normalizedTable.colWIn = normalizedTable.domColWPx.map((cw) => Number((cw * SCALE_X).toFixed(4)));
          }
          if (Array.isArray(normalizedTable.domRowHPx)) {
            normalizedTable.rowHIn = normalizedTable.domRowHPx.map((rh) => Number((rh * SCALE_Y).toFixed(4)));
          }
        }
        outItems.push({
          kind: 'table',
          x: item.x * SCALE_X,
          y: item.y * SCALE_Y,
          w: item.w * SCALE_X,
          h: item.h * SCALE_Y,
          data: normalizedTable,
          gdiFonts,
          minFontSizePt: useIntegerFonts ? brandMinFontSizePt : 9,
          integerFontSizes: useIntegerFonts,
        });
      } else if (item.kind === 'chart') {
        const toInBox = (box) =>
          box
            ? {
                x: box.x * SCALE_X,
                y: box.y * SCALE_Y,
                w: box.w * SCALE_X,
                h: box.h * SCALE_Y,
              }
            : null;
        outItems.push({
          kind: 'chart',
          x: item.x * SCALE_X,
          y: item.y * SCALE_Y,
          w: item.w * SCALE_X,
          h: item.h * SCALE_Y,
          chartLayout: item.chartLayoutPx
            ? {
                headerIn: toInBox(item.chartLayoutPx.header),
                plotIn: toInBox(item.chartLayoutPx.plot),
              }
            : null,
          data: item.data,
          gdiFonts,
          minFontSizePt: useIntegerFonts ? brandMinFontSizePt : 9,
          integerFontSizes: useIntegerFonts,
        });
      }
    }

    const expectedNativeTables = outItems.filter((it) => it.kind === 'table').length;
    const expectedNativeCharts = outItems.filter((it) => it.kind === 'chart').length;

    irSlides.push({
      slideIndex: s.slideIndex,
      title: s.title,
      bgHex: bgRgb.hex,
      bgPlateHash,
      allowLightBackdrop: Boolean(s.allowLightBackdrop),
      chromeMasterKey: slideMasterKey,
      expectedNativeTables,
      expectedNativeCharts,
      notes: s.notes,
      items: outItems,
    });
  }

  const mediaObj = Object.fromEntries(mediaCache);

  return {
    stageSpec,
    slideWidthIn: SLIDE_W_IN,
    slideHeightIn: SLIDE_H_IN,
    pptxPolicy,
    packTokens: tokens,
    packBrand: brandCfg,
    brandMetadata: brandCfg.metadata || null,
    media: mediaObj,
    assets: mediaObj,
    svgBlips: Object.fromEntries(svgBlipCache),
    chromeLayouts,
    slides: irSlides,
  };
}
