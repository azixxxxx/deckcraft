/**
 * Layered DOM-to-PPTX Compiler (Scene IR -> PptxGenJS + JSZip OOXML Post-Pass).
 * Generates native editable text boxes, native <a:tbl> tables, native <c:chart> charts,
 * native shapes (rect/roundRect/ellipse), Slide Master brand chrome, SVG (<asvg:svgBlip> + PNG fallback),
 * theme font/hyperlink patching, speaker notes, and metadata profile scrubbing.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';

function cleanColorHex(cssHex, fallback = '1D2023') {
  if (!cssHex) return fallback;
  const m = String(cssHex).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (m) {
    return [m[1], m[2], m[3]]
      .map((v) => Math.max(0, Math.min(255, parseInt(v, 10))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }
  const clean = String(cssHex).replace('#', '').trim();
  if (clean.length === 3) {
    return (clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]).toUpperCase();
  }
  if (clean.length >= 6) return clean.slice(0, 6).toUpperCase();
  return fallback;
}

function parseColorWithAlpha(cssColor) {
  if (!cssColor) return null;
  const s = String(cssColor).trim();
  if (!s || s === 'transparent' || s === 'none') return null;
  const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (m) {
    return {
      r: Math.max(0, Math.min(255, parseInt(m[1], 10))),
      g: Math.max(0, Math.min(255, parseInt(m[2], 10))),
      b: Math.max(0, Math.min(255, parseInt(m[3], 10))),
      a: m[4] !== undefined ? Math.max(0, Math.min(1, parseFloat(m[4]))) : 1,
    };
  }
  const clean = s.replace('#', '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
      a: 1,
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
      a: 1,
    };
  }
  return null;
}

function blendRgbaOverHex(cssColor, bgHex, fallbackHex) {
  const fg = parseColorWithAlpha(cssColor);
  if (!fg || fg.a <= 0.01) return fallbackHex;
  if (fg.a >= 0.995) {
    return [fg.r, fg.g, fg.b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  const bg = parseColorWithAlpha(bgHex) || { r: 255, g: 255, b: 255, a: 1 };
  const r = Math.round(fg.r * fg.a + bg.r * (1 - fg.a));
  const g = Math.round(fg.g * fg.a + bg.g * (1 - fg.a));
  const b = Math.round(fg.b * fg.a + bg.b * (1 - fg.a));
  return [r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function isDarkHex(hex) {
  const c = parseColorWithAlpha(hex);
  if (!c) return false;
  const lum = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
  return lum < 0.35;
}

function escapeXmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function mapSimpleGdi(familyRaw, weightNum, gdiMap = {}) {
  const first = (familyRaw || 'Arial').split(',')[0].replace(/["']/g, '').trim();
  const table = gdiMap[first];
  if (table) {
    const key = String(weightNum || 400);
    if (table[key]) return table[key];
    const keys = Object.keys(table)
      .map(Number)
      .sort((a, b) => Math.abs(a - weightNum) - Math.abs(b - weightNum));
    if (keys.length) return table[String(keys[0])];
  }
  return { face: first, bold: weightNum >= 600 };
}

function parseCellRunsFallback(val, defaultBold = false) {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    if (Array.isArray(val.runs)) return val.runs;
    return parseCellRunsFallback(val.text ?? '', val.bold ?? defaultBold).map((r) => ({
      ...r,
      href: r.href || val.href || null,
      slideJump: r.slideJump || val.slideJump || null,
      color: r.color || val.color || null,
      italic: r.italic || Boolean(val.italic),
    }));
  }
  const text = val != null ? String(val) : '';
  if (!text.includes('**')) {
    return [{ text, bold: Boolean(defaultBold), href: null }];
  }
  const runs = [];
  const re = /\*\*([^*]+)\*\*/g;
  let lastIdx = 0;
  let match;
  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIdx) {
      runs.push({ text: text.slice(lastIdx, match.index), bold: Boolean(defaultBold), href: null });
    }
    runs.push({ text: match[1], bold: true, href: null });
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) {
    runs.push({ text: text.slice(lastIdx), bold: Boolean(defaultBold), href: null });
  }
  return runs.length ? runs : [{ text, bold: Boolean(defaultBold), href: null }];
}

function addTypedTable(slide, item, pptx, packTokens = {}, slideBgHex = 'FFFFFF') {
  const data = item.data;
  if (!data || !data.columns || !data.rows) return;
  const cols = data.columns;
  const variant = data.variant || 'default';
  const isEditorial = variant === 'editorial';
  const darkSurface = isDarkHex(slideBgHex);
  const highlights = new Set(data.highlightRows || []);
  const focusRows = new Set(data.focusRows || []);
  const st = data.style || {};
  const palette = packTokens.palette || {};
  const fallbackFont = packTokens.bodyFont || packTokens.fonts?.body || 'Arial';
  const fontFamily = st.fontFamily || fallbackFont;
  const baseFont = mapSimpleGdi(fontFamily, 400, item.gdiFonts);
  const boldFont = mapSimpleGdi(fontFamily, 500, item.gdiFonts);
  const minPt = Math.max(9, item.minFontSizePt || 9);
  const useInt = Boolean(item.integerFontSizes || isEditorial);

  const rawBodyPt = (st.fontSizePx || 18) * 0.5;
  const rawHeadPt = (st.headerFontSizePx || 18) * 0.5;
  const bodySizePt = useInt
    ? Math.max(minPt, Math.round(rawBodyPt))
    : Math.max(minPt, Number(rawBodyPt.toFixed(1)));
  const headSizePt = useInt
    ? Math.max(minPt, Math.round(rawHeadPt))
    : Math.max(minPt, Number(rawHeadPt.toFixed(1)));

  const txtHex = cleanColorHex(
    st.textColor || (darkSurface ? 'FFFFFF' : palette.fg),
    darkSurface ? 'FFFFFF' : '1D2023'
  );
  const mutedHex = cleanColorHex(palette.muted, darkSurface ? 'B7BCD3' : '5C6470');
  const accentHex = cleanColorHex(st.focusBorderColor || palette.accent, 'FF0032');
  const headHex = cleanColorHex(
    st.headerColor,
    isEditorial ? (darkSurface ? 'B7BCD3' : mutedHex) : darkSurface ? 'FFFFFF' : '1D2023'
  );
  const headBgHex = cleanColorHex(st.headerBg, 'E8EFF8');
  const borderHex = blendRgbaOverHex(
    st.borderColor,
    slideBgHex,
    darkSurface ? '53566E' : 'D8DEE6'
  );
  const headBorderHex = blendRgbaOverHex(
    st.headerBorderColor || (isEditorial ? null : palette.fg),
    slideBgHex,
    darkSurface ? '7A7D94' : '8C95A3'
  );
  const focusFillHex = blendRgbaOverHex(
    st.focusBg || st.highlightBg,
    slideBgHex,
    darkSurface ? '52324E' : 'FBF2F4'
  );

  const noBorder = { type: 'none' };

  function buildCellText(runs, colBold, defaultColor) {
    if (!Array.isArray(runs) || runs.length === 0) return '';
    const hasRich =
      runs.length > 1 ||
      runs.some((r) => r.href || r.slideJump || r.italic || r.color || (r.bold && !colBold));
    if (!hasRich) {
      return runs[0].text != null ? String(runs[0].text) : '';
    }
    return runs.map((r) => {
      const isBold = Boolean(r.bold || colBold);
      const f = isBold ? boldFont : baseFont;
      const resolvedColor = r.color
        ? cleanColorHex(r.color, defaultColor)
        : r.href && darkSurface
          ? 'C8C3F6'
          : defaultColor;
      const runOpts = {
        fontFace: f.face,
        bold: f.bold,
        italic: Boolean(r.italic),
        fontSize: bodySizePt,
        color: resolvedColor,
      };
      if (Number.isFinite(r.slideJump) && r.slideJump >= 1) {
        runOpts.hyperlink = { slide: Math.round(r.slideJump) };
      } else if (r.href) {
        runOpts.hyperlink = { url: r.href, tooltip: r.href };
      }
      return { text: r.text != null ? String(r.text) : '', options: runOpts };
    });
  }

  const tableRows = [];

  if (isEditorial) {
    // Editorial header row: transparent fill (<a:noFill/> enforced in post-pass), muted text, 1.5 pt bottom hairline
    tableRows.push(
      cols.map((col) => ({
        text: col.label ?? col.key,
        options: {
          fontFace: boldFont.face,
          bold: boldFont.bold,
          fontSize: headSizePt,
          color: headHex,
          fill: { type: 'none' },
          align: col.align || 'left',
          valign: 'middle',
          margin: [0.05, 0.08, 0.07, 0.08],
          border: [noBorder, noBorder, { type: 'solid', pt: 1.5, color: headBorderHex }, noBorder],
        },
      }))
    );

    // Editorial body rows: transparent cells (except focus/highlight alpha-blended tint + left accent border), 0.75 pt bottom hairline
    data.rows.forEach((row, rIdx) => {
      const parsedRow = data.parsedRows?.[rIdx];
      const isFocus = focusRows.has(rIdx) || highlights.has(rIdx) || Boolean(parsedRow?.isFocus || parsedRow?.isHighlight);
      tableRows.push(
        cols.map((col, cIdx) => {
          const val = Array.isArray(row) ? row[cIdx] : row?.[col.key];
          const runs = parsedRow?.cells?.[cIdx]?.runs || parseCellRunsFallback(val, Boolean(col.bold));
          const useBold = Boolean(col.bold || (isFocus && cIdx === 0));
          const f = useBold ? boldFont : baseFont;
          const cellText = buildCellText(runs, useBold, txtHex);
          return {
            text: cellText,
            options: {
              fontFace: f.face,
              bold: f.bold,
              fontSize: bodySizePt,
              color: txtHex,
              fill: isFocus ? { color: focusFillHex } : { type: 'none' },
              align: col.align || 'left',
              valign: 'top',
              margin: [0.06, 0.08, 0.06, 0.08],
              border: [noBorder, noBorder, isFocus ? noBorder : { type: 'solid', pt: 0.75, color: borderHex }, noBorder],
            },
          };
        })
      );
    });
  } else {
    // Legacy styling preserved intact
    tableRows.push(
      cols.map((col) => ({
        text: col.label ?? col.key,
        options: {
          fontFace: boldFont.face,
          bold: boldFont.bold,
          fontSize: headSizePt,
          color: headHex,
          fill: { color: headBgHex },
          align: col.align || 'left',
          valign: 'middle',
          margin: [0.06, 0.08, 0.06, 0.08],
        },
      }))
    );

    data.rows.forEach((row, rIdx) => {
      const parsedRow = data.parsedRows?.[rIdx];
      const isHi = highlights.has(rIdx) || Boolean(parsedRow?.isHighlight);
      const fillHex = isHi ? 'FDF1F3' : 'FFFFFF';
      tableRows.push(
        cols.map((col, cIdx) => {
          const val = Array.isArray(row) ? row[cIdx] : row?.[col.key];
          const runs = parsedRow?.cells?.[cIdx]?.runs || parseCellRunsFallback(val, Boolean(col.bold));
          const useBold = Boolean(col.bold);
          const f = useBold ? boldFont : baseFont;
          const cellText = buildCellText(runs, useBold, txtHex);
          return {
            text: cellText,
            options: {
              fontFace: f.face,
              bold: f.bold,
              fontSize: bodySizePt,
              color: txtHex,
              fill: { color: fillHex },
              align: col.align || 'left',
              valign: 'top',
              margin: [0.06, 0.08, 0.06, 0.08],
            },
          };
        })
      );
    });
  }

  const hasDomCols = Array.isArray(data.colWIn) && data.colWIn.length === cols.length;
  const tblRect = data.tableRectIn || null;
  const tblX = tblRect?.x ?? item.x;
  const tblY = tblRect?.y ?? item.y;
  const tblW = tblRect?.w ?? item.w;

  const colW = hasDomCols
    ? data.colWIn
    : cols.map((col) => {
        if (col.width && typeof col.width === 'string' && col.width.endsWith('%')) {
          return (parseFloat(col.width) / 100) * tblW;
        }
        return tblW / cols.length;
      });

  const tableOpts = {
    x: tblX,
    y: tblY,
    w: tblW,
    colW,
    autoPage: false,
  };
  if (Array.isArray(data.rowHIn) && data.rowHIn.length === tableRows.length) {
    tableOpts.rowH = data.rowHIn;
  }
  if (!isEditorial) {
    tableOpts.border = { type: 'solid', pt: 0.75, color: 'E0E5EC' };
  }

  slide.addTable(tableRows, tableOpts);
}

function buildWaterfallSeries(data, colors) {
  const { posHex, negHex, totalHex } = colors;
  let categories = Array.isArray(data.categories) ? data.categories.slice() : [];
  let rawValues = [];
  let types = [];

  if (Array.isArray(data.items) && data.items.length > 0) {
    categories = data.items.map((it) => String(it.label ?? it.name ?? ''));
    rawValues = data.items.map((it) => (it.value != null ? Number(it.value) : null));
    types = data.items.map((it) => it.type || (it.isTotal ? 'total' : null));
  } else if (Array.isArray(data.steps) && data.steps.length > 0) {
    categories = data.steps.map((it) => String(it.label ?? it.name ?? ''));
    rawValues = data.steps.map((it) => (it.value != null ? Number(it.value) : null));
    types = data.steps.map((it) => it.type || (it.isTotal ? 'total' : null));
  } else if (Array.isArray(data.series) && data.series.length > 0) {
    rawValues = (data.series[0].values || []).map((v) => (v != null ? Number(v) : null));
    types = Array.isArray(data.series[0].types)
      ? data.series[0].types
      : Array.isArray(data.stepTypes)
        ? data.stepTypes
        : Array.isArray(data.types)
          ? data.types
          : [];
  } else if (Array.isArray(data.values)) {
    rawValues = data.values.map((v) => (v != null ? Number(v) : null));
    types = Array.isArray(data.stepTypes)
      ? data.stepTypes
      : Array.isArray(data.types)
        ? data.types
        : [];
  }

  const n = Math.max(categories.length, rawValues.length);
  const rawTotals = Array.isArray(data.totalIndices)
    ? data.totalIndices
    : Array.isArray(data.totals)
      ? data.totals
      : Array.isArray(data.series?.[0]?.totals)
        ? data.series[0].totals
        : [];
  const totalSet = new Set(rawTotals.map(Number));
  const explicitTotals = totalSet.size > 0 || types.some((t) => t === 'total' || t === 'subtotal');

  const baseVals = [];
  const posVals = [];
  const negVals = [];
  const totVals = [];

  let running = 0;
  for (let i = 0; i < n; i++) {
    const raw = rawValues[i];
    const v = raw != null && Number.isFinite(raw) ? raw : 0;
    const isLastClosingTotal = !explicitTotals && i === n - 1 && i > 0 && Math.abs(running - v) < 1e-6;
    const isFirstTotal = !explicitTotals && i === 0;
    const isTot =
      totalSet.has(i) ||
      types[i] === 'total' ||
      types[i] === 'subtotal' ||
      isLastClosingTotal ||
      isFirstTotal;

    if (isTot) {
      const totVal = raw != null && Number.isFinite(raw) ? v : running;
      baseVals.push(0);
      posVals.push(0);
      negVals.push(0);
      totVals.push(Math.max(0, totVal));
      running = totVal;
    } else if (v >= 0) {
      baseVals.push(Math.max(0, running));
      posVals.push(v);
      negVals.push(0);
      totVals.push(0);
      running += v;
    } else {
      const nextRunning = running + v;
      baseVals.push(Math.max(0, nextRunning));
      posVals.push(0);
      negVals.push(Math.abs(v));
      totVals.push(0);
      running = nextRunning;
    }
  }

  return {
    categories,
    chartData: [
      { name: 'Base', labels: categories, values: baseVals },
      { name: data.positiveLabel || '+', labels: categories, values: posVals },
      { name: data.negativeLabel || '-', labels: categories, values: negVals },
      { name: data.totalLabel || 'Total', labels: categories, values: totVals },
    ],
    chartColors: ['FFFFFF', posHex, negHex, totalHex],
  };
}

function addTypedChart(slide, item, pptx, chartOverrides = [], nextChartIdxRef, packTokens = {}, slideBgHex = 'FFFFFF') {
  const data = item.data;
  if (!data) return;
  const chartKind = String(data.type || 'bar').trim().toLowerCase();
  const isDonut = chartKind === 'donut' || chartKind === 'doughnut';
  const isWaterfall = chartKind === 'waterfall';
  const isHorizontal = chartKind === 'bar-horizontal' || chartKind === 'horizontal-bar';
  const isStacked = chartKind === 'stacked-bar' || chartKind === 'stacked';
  const isStacked100 = chartKind === 'stacked-100' || chartKind === 'percent-stacked';
  const isLine = chartKind === 'line';

  if (!isWaterfall && !isDonut && (!data.categories || !data.series)) return;

  const darkSurface = isDarkHex(slideBgHex);
  const st = data.style || {};
  const palette = packTokens.palette || {};
  const fallbackFont = packTokens.bodyFont || packTokens.fonts?.body || 'Arial';
  const fontFamily = st.fontFamily || fallbackFont;
  const labelFont = mapSimpleGdi(fontFamily, 500, item.gdiFonts);
  const bodyFont = mapSimpleGdi(fontFamily, 400, item.gdiFonts);
  const minFontPt = Math.max(9, Math.round(item.minFontSizePt || 9));

  const fgHex = cleanColorHex(
    st.fg || (darkSurface ? 'FFFFFF' : palette.fg),
    darkSurface ? 'FFFFFF' : '1D2023'
  );
  const mutedHex = cleanColorHex(
    st.muted || (darkSurface ? 'B7BCD3' : palette.muted),
    darkSurface ? 'B7BCD3' : '5C6470'
  );
  const accentHex = cleanColorHex(st.accent || palette.accent, 'FF0032');
  const accent2Hex = cleanColorHex(st.accent2 || palette.accent2, '1E5AA8');
  const baseHex = cleanColorHex(st.baseBar || data.barColor, darkSurface ? 'C8C3F6' : '7FA7E5');
  const rawThemeScale = Array.isArray(st.chartScale) && st.chartScale.length
    ? st.chartScale
    : Array.isArray(packTokens.chartScale) && packTokens.chartScale.length
      ? packTokens.chartScale
      : null;
  const themeScaleHex = rawThemeScale ? rawThemeScale.map((c) => cleanColorHex(c, baseHex)) : null;

  // OOXML <c:numFmt> requires canonical '.' as decimal placeholder (localized by PowerPoint/Calc);
  // using literal ',' in formatCode mis-scales values (e.g. 25.2 -> 25, 1.0 -> 01).
  const allNumericVals = [
    ...(data.series || []).flatMap((s) => s.values || []),
    ...(data.items || []).map((it) => it.value),
    ...(data.segments || []).map((it) => it.value),
  ]
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v));
  const allIntegers = allNumericVals.length > 0 && allNumericVals.every((v) => Number.isInteger(v));
  const decDigits =
    typeof data.decimals === 'number'
      ? Math.max(0, Math.min(4, Math.round(data.decimals)))
      : allIntegers
        ? 0
        : 1;
  const decSuffix = decDigits > 0 ? `.${'0'.repeat(decDigits)}` : '';
  const defaultNumFmt = (() => {
    if (data.formatCode) return String(data.formatCode).replace(/(\d),(\d+)/g, '$1.$2');
    if (isStacked100 || data.format === 'percent' || data.format === 'pct') {
      return typeof data.decimals === 'number' && decDigits > 0 ? `0.${'0'.repeat(decDigits)}%` : '0%';
    }
    if (data.format === 'int' || data.decimals === 0) return '#,##0';
    return `#,##0${decSuffix}`;
  })();

  // Header box above chart area (integer >= minFontPt, supports unit without title & DOM-measured plot bounds)
  const measuredHdr = item.chartLayout?.headerIn || null;
  const measuredPlot = item.chartLayout?.plotIn || null;
  let chartX = measuredPlot?.x ?? item.x;
  let chartW = measuredPlot?.w ?? item.w;
  let chartY = measuredPlot?.y ?? item.y;
  let chartH = measuredPlot?.h ?? item.h;

  if (data.title || data.unit) {
    const hdrRuns = [];
    if (data.title) {
      hdrRuns.push({
        text: data.title,
        options: {
          fontFace: labelFont.face,
          bold: labelFont.bold,
          fontSize: Math.max(minFontPt, 11),
          color: fgHex,
        },
      });
    }
    if (data.unit) {
      hdrRuns.push({
        text: data.title ? `   ${data.unit}` : data.unit,
        options: {
          fontFace: bodyFont.face,
          bold: false,
          fontSize: minFontPt,
          color: mutedHex,
        },
      });
    }
    const hdrX = measuredHdr?.x ?? item.x;
    const hdrY = measuredHdr?.y ?? item.y;
    const hdrW = measuredHdr?.w ?? item.w;
    const hdrH = Math.max(0.24, measuredHdr?.h ?? 0.34);
    slide.addText(hdrRuns, {
      x: hdrX,
      y: hdrY,
      w: hdrW,
      h: hdrH,
      margin: 0,
      align: data.title ? 'left' : 'right',
      valign: 'top',
    });
    if (!measuredPlot) {
      chartY += 0.34;
      chartH = Math.max(1.2, item.h - 0.34);
    }
  }

  const chartIdx = ++nextChartIdxRef.count;

  // 1. Donut / Doughnut chart
  if (isDonut) {
    let labels = Array.isArray(data.categories)
      ? data.categories
      : Array.isArray(data.labels)
        ? data.labels
        : [];
    let values = [];
    let sliceColors = Array.isArray(data.colors)
      ? data.colors.map((c) => cleanColorHex(c, baseHex))
      : Array.isArray(data.palette)
        ? data.palette.map((c) => cleanColorHex(c, baseHex))
        : null;
    let seriesName = 'Share';

    const donutItems = Array.isArray(data.items) && data.items.length > 0
      ? data.items
      : Array.isArray(data.segments) && data.segments.length > 0
        ? data.segments
        : null;

    if (donutItems) {
      labels = donutItems.map((it) => String(it.label ?? it.name ?? ''));
      values = donutItems.map((it) => Number(it.value) || 0);
      if (!sliceColors) {
        const defaultPalette = themeScaleHex
          ? [accentHex, ...themeScaleHex.filter((c) => c !== accentHex)]
          : [accentHex, baseHex, accent2Hex, mutedHex, '8B95A5', 'D0D7E2'];
        sliceColors = donutItems.map((it, i) =>
          it.color ? cleanColorHex(it.color, defaultPalette[i % defaultPalette.length]) : defaultPalette[i % defaultPalette.length]
        );
      }
    } else if (Array.isArray(data.series) && data.series.length > 0) {
      seriesName = data.series[0].name || 'Share';
      values = (data.series[0].values || []).map((v) => Number(v) || 0);
      if (!sliceColors && Array.isArray(data.series[0].colors)) {
        sliceColors = data.series[0].colors.map((c) => cleanColorHex(c, baseHex));
      }
    }

    if (!sliceColors || sliceColors.length === 0) {
      const defaultPalette = themeScaleHex
        ? [accentHex, ...themeScaleHex.filter((c) => c !== accentHex)]
        : [accentHex, baseHex, accent2Hex, mutedHex, '8B95A5', 'D0D7E2'];
      sliceColors = values.map((_, i) => defaultPalette[i % defaultPalette.length]);
    }

    slide.addChart(
      pptx.ChartType.doughnut,
      [{ name: seriesName, labels, values }],
      {
        x: chartX,
        y: chartY,
        w: chartW,
        h: chartH,
        holeSize: data.holeSize || 55,
        chartColors: sliceColors,
        showLegend: data.showLegend !== false,
        legendPos: data.legendPos || (chartW / chartH < 1.7 ? 'b' : 'r'),
        legendFontFace: bodyFont.face,
        legendFontSize: minFontPt,
        legendColor: mutedHex,
        showTitle: false,
        showPercent: data.showPercent !== false,
        showValue: data.showValue === true,
        dataLabelFontFace: labelFont.face,
        dataLabelFontSize: minFontPt,
        dataLabelColor: fgHex,
        dataLabelFormatCode: data.formatCode || (data.showValue === true ? defaultNumFmt : '0%'),
      }
    );
    return;
  }

  // 2. Waterfall chart (native stacked bar with transparent floating base series)
  if (isWaterfall) {
    const posHex = cleanColorHex(data.positiveColor, '16A34A');
    const negHex = cleanColorHex(data.negativeColor || accentHex, accentHex);
    const totalHex = cleanColorHex(data.totalColor || accent2Hex, accent2Hex);
    const wf = buildWaterfallSeries(data, { posHex, negHex, totalHex });
    const wfNumFmt = data.formatCode
      ? String(data.formatCode).replace(/(\d),(\d+)/g, '$1.$2')
      : data.format === 'int' || data.decimals === 0
        ? '#,##0;-#,##0;""'
        : `#,##0${decSuffix};-#,##0${decSuffix};""`;

    chartOverrides.push({
      chartIdx,
      waterfallBaseSeriesIdx: 0,
      waterfallPosSeriesIdx: 1,
      waterfallNegSeriesIdx: 2,
      seriesHighlights: [],
    });

    slide.addChart(pptx.ChartType.bar, wf.chartData, {
      x: chartX,
      y: chartY,
      w: chartW,
      h: chartH,
      barDir: 'col',
      barGrouping: 'stacked',
      overlap: 100,
      barGapWidthPct: 55,
      chartColors: wf.chartColors,
      showLegend: false,
      showTitle: false,
      showValue: true,
      dataLabelPosition: 'ctr',
      dataLabelFontFace: labelFont.face,
      dataLabelFontSize: minFontPt,
      dataLabelColor: 'FFFFFF',
      dataLabelFormatCode: wfNumFmt,
      catAxisLabelFontFace: bodyFont.face,
      catAxisLabelFontSize: minFontPt,
      catAxisLabelColor: mutedHex,
      catAxisLineShow: true,
      catGridLine: { style: 'none' },
      valAxisHidden: true,
      valAxisLabelFontFace: bodyFont.face,
      valAxisLabelFontSize: minFontPt,
      valGridLine: { style: 'none' },
    });
    return;
  }

  // 3. Bar, Bar-Horizontal, Line, Stacked-Bar, Stacked-100
  const chartType = isLine ? pptx.ChartType.line : pptx.ChartType.bar;
  const chartData = data.series.map((s) => ({
    name: s.name || 'Series',
    labels: data.categories,
    values: (s.values || []).map((v) => Number(v) || 0),
  }));

  const lineStartHex = cleanColorHex(data.lineColor, accentHex);
  const defaultSeriesPalette = isLine
    ? [lineStartHex, accent2Hex, baseHex, ...(themeScaleHex && themeScaleHex.length > 3 ? themeScaleHex.slice(3) : [mutedHex, '8B95A5'])]
    : themeScaleHex && themeScaleHex.length >= 3
      ? themeScaleHex
      : [baseHex, accent2Hex, accentHex, mutedHex, '8B95A5'];
  const chartColors = data.series.map((s, idx) => {
    if (s.color) return cleanColorHex(s.color, baseHex);
    return defaultSeriesPalette[idx % defaultSeriesPalette.length];
  });

  // Per-point highlight overrides (supports both per-series and top-level highlightIndices/highlightColor)
  const seriesHighlights = data.series.map((s, sIdx) => {
    const indices = Array.isArray(s.highlightIndices)
      ? s.highlightIndices
      : sIdx === 0 && Array.isArray(data.highlightIndices)
        ? data.highlightIndices
        : [];
    const colorHex = cleanColorHex(
      s.highlightColor || data.highlightColor || st.accent,
      accentHex
    );
    return { indices, colorHex };
  });
  if (seriesHighlights.some((h) => h.indices.length > 0)) {
    chartOverrides.push({ chartIdx, seriesHighlights });
  }

  const barDir = isHorizontal ? 'bar' : data.barDir === 'bar' ? 'bar' : 'col';
  const barGrouping = isStacked100
    ? 'percentStacked'
    : isStacked
      ? 'stacked'
      : 'clustered';

  const chartOpts = {
    x: chartX,
    y: chartY,
    w: chartW,
    h: chartH,
    barDir,
    ...(barDir === 'bar' ? { catAxisOrientation: 'maxMin' } : {}),
    barGrouping,
    barGapWidthPct: 65,
    chartColors,
    showLegend: data.showLegend !== undefined ? Boolean(data.showLegend) : data.series.length > 1,
    legendPos: data.legendPos || 't',
    legendFontFace: bodyFont.face,
    legendFontSize: minFontPt,
    legendColor: mutedHex,
    showTitle: false,
    showValue: data.showValue !== false,
    dataLabelPosition: isLine
      ? 't'
      : isStacked || isStacked100
        ? 'ctr'
        : 'outEnd',
    dataLabelFontFace: labelFont.face,
    dataLabelFontSize: minFontPt,
    dataLabelColor: isStacked || isStacked100 ? 'FFFFFF' : fgHex,
    dataLabelFormatCode: defaultNumFmt,
    catAxisLabelFontFace: bodyFont.face,
    catAxisLabelFontSize: minFontPt,
    catAxisLabelColor: mutedHex,
    catAxisLineShow: true,
    catGridLine: { style: 'none' },
    valAxisHidden: true,
    valAxisLabelFontFace: bodyFont.face,
    valAxisLabelFontSize: minFontPt,
    valGridLine: { style: 'none' },
    lineDataSymbol: 'circle',
    lineDataSymbolSize: 6,
    lineSize: 2.5,
  };

  if (isStacked || isStacked100) {
    chartOpts.overlap = 100;
  }

  slide.addChart(chartType, chartData, chartOpts);
}

async function patchSvgBlipsInPart(zip, partXmlPath, relsXmlPath, embeds) {
  if (!embeds || embeds.length === 0) return false;
  if (!zip.file(partXmlPath) || !zip.file(relsXmlPath)) return false;

  let partXml = await zip.file(partXmlPath).async('string');
  let relsXml = await zip.file(relsXmlPath).async('string');
  let patched = false;

  const idMatches = [...relsXml.matchAll(/Id="rId(\d+)"/g)].map((m) => parseInt(m[1], 10));
  let nextId = (idMatches.length ? Math.max(...idMatches) : 0) + 1;

  for (const emb of embeds) {
    const marker = `descr="${emb.altId}"`;
    const markerPos = partXml.indexOf(marker);
    if (markerPos === -1) continue;
    const picEnd = partXml.indexOf('</p:pic>', markerPos);
    if (picEnd === -1) continue;
    const picSlice = partXml.slice(markerPos, picEnd);
    const blipMatch = picSlice.match(/<a:blip\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:blip>)/);
    if (!blipMatch) continue;
    if (picSlice.includes('asvg:svgBlip')) continue;

    const rId = `rId${nextId++}`;
    zip.file(`ppt/media/${emb.svgName}`, emb.svgBuffer);
    relsXml = relsXml.replace(
      '</Relationships>',
      `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${emb.svgName}"/></Relationships>`
    );

    const extBlock = `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${rId}"/></a:ext></a:extLst>`;
    const newBlip =
      blipMatch[2] !== undefined
        ? `<a:blip${blipMatch[1]}>${blipMatch[2]}${extBlock}</a:blip>`
        : `<a:blip${blipMatch[1]}>${extBlock}</a:blip>`;

    const updatedPic = picSlice.replace(blipMatch[0], newBlip);
    partXml = partXml.slice(0, markerPos) + updatedPic + partXml.slice(picEnd);
    patched = true;
  }

  if (patched) {
    zip.file(partXmlPath, partXml);
    zip.file(relsXmlPath, relsXml);
  }
  return patched;
}

async function patchThemeXml(zip, packTokens = {}) {
  const themePath = 'ppt/theme/theme1.xml';
  if (!zip.file(themePath)) return;

  const gdiFonts = packTokens.gdiFonts || {};
  const rawDisplay = packTokens.displayFont || packTokens.fonts?.display || null;
  const rawBody = packTokens.bodyFont || packTokens.fonts?.body || null;
  const displayWeight = packTokens.brand?.pptx?.displayWeight || 500;

  const majorFace = rawDisplay ? mapSimpleGdi(rawDisplay, displayWeight, gdiFonts).face : null;
  const minorFace = rawBody ? mapSimpleGdi(rawBody, 400, gdiFonts).face : null;
  const hlinkHex = cleanColorHex(packTokens.palette?.fg, '1D2023');

  let xml = await zip.file(themePath).async('string');

  if (majorFace) {
    const safeMajor = escapeXmlAttr(majorFace);
    xml = xml.replace(/<a:majorFont>([\s\S]*?)<\/a:majorFont>/, (_, inner) => {
      let updated = inner
        .replace(/<a:latin\b[^>]*\/>/, `<a:latin typeface="${safeMajor}"/>`)
        .replace(/<a:ea\b[^>]*\/>/, `<a:ea typeface="${safeMajor}"/>`)
        .replace(/<a:cs\b[^>]*\/>/, `<a:cs typeface="${safeMajor}"/>`);
      updated = updated.replace(/typeface="(?:Calibri Light|Calibri|Arial)"/g, `typeface="${safeMajor}"`);
      return `<a:majorFont>${updated}</a:majorFont>`;
    });
  }

  if (minorFace) {
    const safeMinor = escapeXmlAttr(minorFace);
    xml = xml.replace(/<a:minorFont>([\s\S]*?)<\/a:minorFont>/, (_, inner) => {
      let updated = inner
        .replace(/<a:latin\b[^>]*\/>/, `<a:latin typeface="${safeMinor}"/>`)
        .replace(/<a:ea\b[^>]*\/>/, `<a:ea typeface="${safeMinor}"/>`)
        .replace(/<a:cs\b[^>]*\/>/, `<a:cs typeface="${safeMinor}"/>`);
      updated = updated.replace(/typeface="(?:Calibri Light|Calibri|Arial)"/g, `typeface="${safeMinor}"`);
      return `<a:minorFont>${updated}</a:minorFont>`;
    });
  }

  // Patch hyperlink & followed hyperlink colors so links don't render ugly Office blue
  xml = xml.replace(
    /<a:hlink>[\s\S]*?<\/a:hlink>/,
    `<a:hlink><a:srgbClr val="${hlinkHex}"/></a:hlink>`
  );
  xml = xml.replace(
    /<a:folHlink>[\s\S]*?<\/a:folHlink>/,
    `<a:folHlink><a:srgbClr val="${hlinkHex}"/></a:folHlink>`
  );

  zip.file(themePath, xml);
}

async function scrubAndPatchPptx(
  rawBuffer,
  svgEmbeds = [],
  layoutSvgEmbeds = [],
  chartOverrides = [],
  opts = {}
) {
  const {
    scrub = true,
    metaProfile = 'blank',
    brandMetadata = null,
    createdIso = null,
    modifiedIso = null,
    packTokens = {},
  } = opts;
  const zip = await JSZip.loadAsync(rawBuffer);

  // 1. Apply chart overrides: per-point highlight colors (<c:dPt>) and waterfall transparent base series (<a:noFill/>)
  const chartPaths = Object.keys(zip.files)
    .filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f))
    .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
  for (const ov of chartOverrides) {
    const chartPath = chartPaths[ov.chartIdx - 1] || `ppt/charts/chart${ov.chartIdx}.xml`;
    if (!zip.file(chartPath)) continue;
    let xml = await zip.file(chartPath).async('string');
    let serIdx = 0;
    xml = xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (serBlock) => {
      const currentIdx = serIdx++;
      let out = serBlock;

      if (ov.waterfallBaseSeriesIdx === currentIdx) {
        out = out.replace(
          /<c:spPr>[\s\S]*?<\/c:spPr>/,
          '<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>'
        );
        out = out.replace(
          /<c:dLbls>[\s\S]*?<\/c:dLbls>/,
          '<c:dLbls><c:delete val="1"/></c:dLbls>'
        );
      } else if (ov.waterfallNegSeriesIdx === currentIdx) {
        out = out.replace(
          /(<c:dLbls>[\s\S]*?<c:numFmt\b[^>]*\bformatCode=")([^"]*)(")/,
          (_, pre, code, post) => {
            const firstPart = code.split(';')[0] || '#,##0.0';
            const negCode = `-${firstPart};-${firstPart};&quot;&quot;`;
            return `${pre}${negCode}${post}`;
          }
        );
      } else if (ov.waterfallPosSeriesIdx === currentIdx) {
        out = out.replace(
          /(<c:dLbls>[\s\S]*?<c:numFmt\b[^>]*\bformatCode=")([^"]*)(")/,
          (_, pre, code, post) => {
            const firstPart = code.split(';')[0] || '#,##0.0';
            const posCode = `+${firstPart};-${firstPart};&quot;&quot;`;
            return `${pre}${posCode}${post}`;
          }
        );
      }

      const h = ov.seriesHighlights?.[currentIdx];
      if (h && h.indices && h.indices.length > 0) {
        const dPts = h.indices
          .map(
            (ptIdx) =>
              `<c:dPt><c:idx val="${ptIdx}"/><c:invertIfNegative val="0"/><c:spPr><a:solidFill><a:srgbClr val="${h.colorHex}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:dPt>`
          )
          .join('');
        if (out.includes('<c:invertIfNegative val="0"/>')) {
          out = out.replace('<c:invertIfNegative val="0"/>', `<c:invertIfNegative val="0"/>${dPts}`);
        } else {
          out = out.replace('<c:cat>', `${dPts}<c:cat>`);
        }
      }
      return out;
    });
    zip.file(chartPath, xml);
  }

  // 2. Wire <asvg:svgBlip> pairs for both slides and slideLayouts while preserving PNG fallbacks
  const hasAnySvg = svgEmbeds.length > 0 || layoutSvgEmbeds.length > 0;
  if (hasAnySvg) {
    let ctXml = await zip.file('[Content_Types].xml').async('string');
    if (!ctXml.includes('Extension="svg"')) {
      ctXml = ctXml.replace(
        '</Types>',
        '<Default Extension="svg" ContentType="image/svg+xml"/></Types>'
      );
      zip.file('[Content_Types].xml', ctXml);
    }

    // Slide SVG embeds
    const bySlide = new Map();
    for (const emb of svgEmbeds) {
      if (!bySlide.has(emb.slideNum)) bySlide.set(emb.slideNum, []);
      bySlide.get(emb.slideNum).push(emb);
    }
    for (const [slideNum, embeds] of bySlide.entries()) {
      await patchSvgBlipsInPart(
        zip,
        `ppt/slides/slide${slideNum}.xml`,
        `ppt/slides/_rels/slide${slideNum}.xml.rels`,
        embeds
      );
    }

    // SlideLayout SVG embeds (brand chrome marks on masters)
    if (layoutSvgEmbeds.length > 0) {
      const layoutFiles = Object.keys(zip.files).filter((f) =>
        /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(f)
      );
      for (const lf of layoutFiles) {
        const layoutXml = await zip.file(lf).async('string');
        const matching = layoutSvgEmbeds.filter((emb) => {
          const matchesMaster = !emb.masterKey || layoutXml.includes(`name="${emb.masterKey}"`);
          return matchesMaster && layoutXml.includes(`descr="${emb.altId}"`);
        });
        if (matching.length > 0) {
          const baseName = path.basename(lf);
          const relsFile = `ppt/slideLayouts/_rels/${baseName}.rels`;
          await patchSvgBlipsInPart(zip, lf, relsFile, matching);
        }
      }
    }
  }

  // 3. Patch theme1.xml (major/minor fonts + hyperlink colors)
  await patchThemeXml(zip, packTokens);

  // 3a. Patch any fallback Arial/Calibri in native chart XMLs with mapped body GDI face
  const rawChartBody = packTokens.bodyFont || packTokens.fonts?.body || null;
  const chartFace = rawChartBody ? mapSimpleGdi(rawChartBody, 400, packTokens.gdiFonts || {}).face : null;
  if (chartFace && chartFace !== 'Arial') {
    const safeChartFace = escapeXmlAttr(chartFace);
    const chartPartNames = Object.keys(zip.files).filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f));
    for (const cName of chartPartNames) {
      const cXml = await zip.file(cName).async('string');
      const nextXml = cXml.replace(/typeface="(?:Arial|Calibri|Calibri Light)"/g, `typeface="${safeChartFace}"`);
      if (nextXml !== cXml) {
        zip.file(cName, nextXml);
      }
    }
  }

  // 3b. Ensure borderless <p:spPr> explicitly emits <a:ln><a:noFill/></a:ln> and transparent <a:tbl> cells emit <a:noFill/>
  const slidePartNames = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
  for (const sName of slidePartNames) {
    let slideXml = await zip.file(sName).async('string');
    let changed = false;

    if (slideXml.includes('<a:ln></a:ln>') || slideXml.includes('<a:ln/>')) {
      slideXml = slideXml.replace(/<a:ln><\/a:ln>|<a:ln\/>/g, () => {
        changed = true;
        return '<a:ln><a:noFill/></a:ln>';
      });
    }

    if (slideXml.includes('<a:tbl>')) {
      slideXml = slideXml.replace(/<a:tbl>[\s\S]*?<\/a:tbl>/g, (tblBlock) => {
        let nextTbl = tblBlock.replace(/<a:tableStyleId>[\s\S]*?<\/a:tableStyleId>/g, () => {
          changed = true;
          return '';
        });
        nextTbl = nextTbl.replace(/<a:tcPr([^>]*)>([\s\S]*?)<\/a:tcPr>/g, (full, attrs, inner) => {
          const sansBorders = inner
            .replace(/<a:ln(?:L|R|T|B|TlToBr|BlToTr)\b[^>]*>[\s\S]*?<\/a:ln(?:L|R|T|B|TlToBr|BlToTr)>/g, '')
            .replace(/<a:ln(?:L|R|T|B|TlToBr|BlToTr)\b[^>]*\/>/g, '');
          if (/<a:(?:solidFill|gradFill|pattFill|blipFill|grpFill|noFill)\b/.test(sansBorders)) {
            return full;
          }
          changed = true;
          return `<a:tcPr${attrs}>${inner}<a:noFill/></a:tcPr>`;
        });
        return nextTbl;
      });
    }
    if (changed) {
      zip.file(sName, slideXml);
    }
  }

  // 4. Scrub metadata or apply declarative brandMetadata profile
  if (scrub) {
    let coreXml;
    const brandCreator = brandMetadata?.creator || brandMetadata?.author || '';
    if (metaProfile && metaProfile !== 'blank' && brandCreator) {
      const safeCreator = escapeXmlAttr(brandCreator);
      const createdTag = createdIso
        ? `<dcterms:created xsi:type="dcterms:W3CDTF">${escapeXmlAttr(createdIso)}</dcterms:created>`
        : '';
      const modifiedTag = modifiedIso
        ? `<dcterms:modified xsi:type="dcterms:W3CDTF">${escapeXmlAttr(modifiedIso)}</dcterms:modified>`
        : '';
      coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>${safeCreator}</dc:creator><cp:lastModifiedBy>${safeCreator}</cp:lastModifiedBy>${createdTag}${modifiedTag}</cp:coreProperties>`;
    } else {
      coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"/>`;
    }

    const emptyApp = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"/>`;

    zip.file('docProps/core.xml', coreXml);
    zip.file('docProps/app.xml', emptyApp);
    zip.remove('docProps/custom.xml');
    zip.remove('docProps/thumbnail.jpeg');
    zip.remove('docProps/thumbnail.png');

    // Strip any embedded docProps/custom or xmp entries while preserving the 'docProps/' directory entry
    for (const fileName of Object.keys(zip.files)) {
      const entry = zip.files[fileName];
      if (!entry.dir && fileName.startsWith('docProps/') && !['docProps/core.xml', 'docProps/app.xml'].includes(fileName)) {
        zip.remove(fileName);
      }
    }
  }

  // Normalize ZIP timestamps for deterministic builds and metadata hygiene
  const epoch = new Date('1980-01-01T00:00:00Z');
  for (const file of Object.values(zip.files)) {
    file.date = epoch;
  }

  return await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

export async function exportPptx(ir, outPptxPath, opts = {}) {
  const {
    scrub = true,
    metaProfile = 'blank',
    createdIso = null,
    modifiedIso = null,
  } = opts;

  const stageSpec = ir.stageSpec || {
    format: '16x9',
    widthIn: ir.slideWidthIn || 1920 / 144,
    heightIn: ir.slideHeightIn || 1080 / 144,
  };

  const pptx = new PptxGenJS();
  pptx.defineLayout({
    name: 'DC_STAGE',
    width: stageSpec.widthIn,
    height: stageSpec.heightIn,
  });
  pptx.layout = 'DC_STAGE';

  const mediaDataCache = new Map();
  function getMediaDataUri(hash) {
    if (!hash) return null;
    if (mediaDataCache.has(hash)) return mediaDataCache.get(hash);
    const m = ir.media?.[hash] || ir.assets?.[hash];
    if (!m) return null;
    const mime = m.ext === 'jpg' ? 'image/jpeg' : m.ext === 'svg' ? 'image/svg+xml' : 'image/png';
    const uri = `data:${mime};base64,${m.buffer.toString('base64')}`;
    mediaDataCache.set(hash, uri);
    return uri;
  }

  // Register Slide Masters for brand chrome layouts
  const chromeLayouts = ir.chromeLayouts || {};
  const registeredMasters = new Set();
  const layoutSvgEmbeds = [];

  for (const [masterKey, marks] of Object.entries(chromeLayouts)) {
    if (!Array.isArray(marks) || marks.length === 0) continue;
    const objects = [];
    for (const mark of marks) {
      const pngUri = getMediaDataUri(mark.pngHash);
      if (!pngUri) continue;
      const altId = `dc-chrome-${mark.id}`;
      objects.push({
        image: {
          data: pngUri,
          x: mark.x,
          y: mark.y,
          w: mark.w,
          h: mark.h,
          altText: altId,
        },
      });
      const svgMedia = mark.svgHash ? (ir.svgBlips?.[mark.svgHash] || ir.media?.[mark.svgHash]) : null;
      if (svgMedia) {
        layoutSvgEmbeds.push({
          masterKey,
          altId,
          svgName: `dc_${mark.svgHash}.svg`,
          svgBuffer: svgMedia.buffer,
        });
      }
    }
    if (objects.length > 0) {
      pptx.defineSlideMaster({
        title: masterKey,
        objects,
      });
      registeredMasters.add(masterKey);
    }
  }

  const svgEmbeds = [];
  const chartOverrides = [];
  const nextChartIdxRef = { count: 0 };
  const packTokens = ir.packTokens || {};
  let slideNum = 0;

  for (const s of ir.slides) {
    slideNum++;
    const slideOpts =
      s.chromeMasterKey && registeredMasters.has(s.chromeMasterKey)
        ? { masterName: s.chromeMasterKey }
        : undefined;
    const slide = slideOpts ? pptx.addSlide(slideOpts) : pptx.addSlide();

    if (s.bgPlateHash) {
      const uri = getMediaDataUri(s.bgPlateHash);
      if (uri) {
        slide.background = { data: uri };
      } else {
        slide.background = { color: s.bgHex || 'FFFFFF' };
      }
    } else {
      slide.background = { color: s.bgHex || 'FFFFFF' };
    }

    for (const item of s.items) {
      if (item.kind === 'shape') {
        const shapeOpts = {
          x: item.x,
          y: item.y,
          w: item.w,
          h: item.h,
        };
        if (item.fillHex) {
          shapeOpts.fill = {
            color: item.fillHex,
            transparency: Math.round((1 - (item.fillAlpha ?? 1)) * 100),
          };
        } else {
          shapeOpts.fill = { type: 'none' };
        }
        if (item.borderHex && item.borderPt > 0) {
          let lineHex = item.borderHex;
          if ((item.borderAlpha ?? 1) < 0.995) {
            const c = parseColorWithAlpha(item.borderHex);
            if (c) {
              lineHex = blendRgbaOverHex(
                `rgba(${c.r}, ${c.g}, ${c.b}, ${item.borderAlpha})`,
                s.bgHex || 'FFFFFF',
                item.borderHex
              );
            }
          }
          shapeOpts.line = { color: lineHex, pt: item.borderPt };
        } else {
          shapeOpts.line = { type: 'none' };
        }
        const shapeName =
          item.shapeType === 'ellipse'
            ? pptx.ShapeType.ellipse
            : item.shapeType === 'roundRect'
              ? pptx.ShapeType.roundRect
              : pptx.ShapeType.rect;
        if (item.shapeType === 'roundRect' && item.radiusIn > 0) {
          const minDim = Math.max(0.05, Math.min(item.w, item.h));
          shapeOpts.rectRadius = Math.min(0.45, item.radiusIn / minDim);
        }
        slide.addShape(shapeName, shapeOpts);
      } else if (item.kind === 'plate') {
        const uri = getMediaDataUri(item.mediaHash);
        if (uri) {
          slide.addImage({
            data: uri,
            x: item.x,
            y: item.y,
            w: item.w,
            h: item.h,
          });
        }
      } else if (item.kind === 'svg') {
        const altId = item.altIdHint || `dc-svg-${slideNum}-${svgEmbeds.length + 1}`;
        const pngUri = getMediaDataUri(item.pngHash);
        if (pngUri) {
          slide.addImage({
            data: pngUri,
            x: item.x,
            y: item.y,
            w: item.w,
            h: item.h,
            altText: altId,
          });
        }
        const svgMedia = item.svgHash ? (ir.svgBlips?.[item.svgHash] || ir.media?.[item.svgHash]) : null;
        if (svgMedia) {
          svgEmbeds.push({
            slideNum,
            altId,
            svgName: `dc_${item.svgHash}.svg`,
            svgBuffer: svgMedia.buffer,
          });
        }
      } else if (item.kind === 'text') {
        const maxRunPt = Math.max(
          8,
          ...item.runs
            .filter((r) => !r.isBreak && Number.isFinite(r.fontSizePt))
            .map((r) => r.fontSizePt)
        );
        const safeLineSpacing =
          typeof item.lineSpacingPt === 'number' &&
          Number.isFinite(item.lineSpacingPt) &&
          item.lineSpacingPt > 0
            ? Math.max(maxRunPt, item.lineSpacingPt)
            : Number((maxRunPt * 1.2).toFixed(1));

        const textRuns = item.runs.map((r) => {
          if (r.isBreak) {
            return { text: '', options: { breakLine: true } };
          }
          const runOpts = {
            fontFace: r.fontFace,
            bold: r.bold,
            italic: r.italic,
            fontSize: r.fontSizePt,
            color: r.colorHex,
          };
          if (r.charSpacingPt > 0) runOpts.charSpacing = r.charSpacingPt;
          if (Number.isFinite(r.slideJump) && r.slideJump >= 1) {
            runOpts.hyperlink = { slide: Math.round(r.slideJump) };
            runOpts.color = r.colorHex;
          } else if (r.href) {
            runOpts.hyperlink = { url: r.href, tooltip: r.href };
            runOpts.color = r.colorHex;
          }
          return { text: r.text, options: runOpts };
        });

        const textBoxOpts = {
          x: item.x,
          y: item.y,
          w: item.w,
          h: item.h,
          margin: 0,
          align: item.align || 'left',
          valign: ['top', 'middle', 'bottom'].includes(item.valign) ? item.valign : 'top',
          wrap: item.wrap === false ? false : true,
          lineSpacing: safeLineSpacing,
          bullet: item.isListItem ? { indent: 12 } : false,
        };
        if (
          typeof item.paraSpaceAfterPt === 'number' &&
          Number.isFinite(item.paraSpaceAfterPt) &&
          item.paraSpaceAfterPt > 0
        ) {
          textBoxOpts.paraSpaceAfter = item.paraSpaceAfterPt;
        }

        slide.addText(textRuns, textBoxOpts);
      } else if (item.kind === 'table') {
        addTypedTable(slide, item, pptx, packTokens, s.bgHex || 'FFFFFF');
      } else if (item.kind === 'chart') {
        addTypedChart(slide, item, pptx, chartOverrides, nextChartIdxRef, packTokens, s.bgHex || 'FFFFFF');
      }
    }

    if (s.notes) {
      slide.addNotes(s.notes);
    }
  }

  const brandMetadata = opts.brandMetadata || ir.brandMetadata || ir.packBrand?.metadata || null;
  const rawBuf = await pptx.write({ outputType: 'nodebuffer' });
  const finalBuf = await scrubAndPatchPptx(rawBuf, svgEmbeds, layoutSvgEmbeds, chartOverrides, {
    scrub,
    metaProfile,
    brandMetadata,
    createdIso,
    modifiedIso,
    packTokens,
  });
  await fs.mkdir(path.dirname(outPptxPath), { recursive: true });
  await fs.writeFile(outPptxPath, finalBuf);

  return {
    outPptxPath,
    bytes: finalBuf.length,
    slideCount: ir.slides.length,
    scrubbed: scrub,
    metaProfile: scrub ? metaProfile : 'raw',
  };
}
