/**
 * DeckCraft Chart Web Component (<dc-chart>)
 * Crisp, zero-raster SVG rendering for analytical decks & native PPTX data export.
 * Supported types:
 *  - 'bar' (vertical / grouped bars, highlightIndices, highlightColor)
 *  - 'bar-horizontal' (ranked horizontal bars + optional target reference line)
 *  - 'line' (multi-series polyline + dots + optional area fill)
 *  - 'stacked-bar' & 'stacked-100' (stacked vertical / 100% normalized columns)
 *  - 'waterfall' (EBIT / value bridge with positive/negative/total bars & connectors)
 *  - 'donut' (ring chart + centered total KPI readout + legend)
 */
import { registerReady } from '../stage/runtime.js';

const DEFAULT_PALETTE = [
  '#7FA7E5',
  '#1E5AA8',
  '#FF0032',
  '#16A34A',
  '#D97706',
  '#7C3AED',
  '#0891B2',
  '#64748B',
];

function getCssVar(el, name, fallback) {
  const val = getComputedStyle(el).getPropertyValue(name).trim();
  return val || fallback;
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatChartNumber(val, spec, opts = {}) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '';
  const docLang =
    typeof document !== 'undefined' && document.documentElement?.lang
      ? document.documentElement.lang.toLowerCase()
      : 'ru';
  const ru = spec.ruLocale !== undefined ? Boolean(spec.ruLocale) : docLang.startsWith('ru');
  const fmt = opts.format || spec.format || 'auto';
  const showSign = Boolean(opts.showSign);
  const abs = Math.abs(num);

  let core = '';
  if (fmt === 'int') {
    core = String(Math.round(abs));
  } else if (fmt === 'pct') {
    const dec = typeof spec.decimals === 'number' ? spec.decimals : (Number.isInteger(abs) ? 0 : 1);
    core = abs.toFixed(dec);
  } else if (typeof spec.decimals === 'number') {
    core = abs.toFixed(spec.decimals);
  } else if (fmt === 'decimal' || !Number.isInteger(abs)) {
    core = abs.toFixed(1);
  } else {
    // Keep backward compatibility: legacy bar/line specs without decimals showed ",0" if format !== 'int'
    core = opts.compactInt ? String(Math.round(abs)) : `${Math.round(abs)}.0`;
  }

  // Group thousands cleanly for numbers >= 10000 (or >= 1000 when ruLocale)
  const parts = core.split('.');
  if (parts[0].length >= 4) {
    const sep = ru ? '\u00A0' : ',';
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  }
  const joined = parts.length > 1 ? `${parts[0]}${ru ? ',' : '.'}${parts[1]}` : parts[0];

  const sign = num < 0 ? '−' : (showSign && num > 0 ? '+' : '');
  const prefix = opts.prefix ?? spec.prefix ?? '';
  const suffix = opts.suffix ?? (fmt === 'pct' ? '%' : (spec.suffix ?? ''));
  return `${sign}${prefix}${joined}${suffix}`;
}

export class DcChart extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    this.setAttribute('data-export', 'chart');
    if (!this.style.display) {
      this.style.display = 'flex';
      this.style.flexDirection = 'column';
    }
    const script = this.querySelector('script[type="application/json"]');
    if (!script) return;
    let spec;
    try {
      spec = JSON.parse(script.textContent);
    } catch (e) {
      this.innerHTML = `<div style="color:#ff4d4f">Invalid chart JSON: ${escapeXml(e.message)}</div>`;
      return;
    }
    if (!spec.type && this.getAttribute('type')) {
      spec.type = this.getAttribute('type');
    }
    this._spec = spec;
    const readyFonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    registerReady(
      readyFonts.then(
        () =>
          new Promise((resolve) => {
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                this.renderSvg();
                this._attachResizeObserver();
                resolve();
              });
            });
          })
      )
    );
  }

  disconnectedCallback() {
    if (this._ro) {
      this._ro.disconnect();
      this._ro = null;
    }
    if (this._roRaf) {
      cancelAnimationFrame(this._roRaf);
      this._roRaf = null;
    }
  }

  _attachResizeObserver() {
    if (this._ro || typeof ResizeObserver === 'undefined') return;
    this._ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.round(entry.contentRect.width || 0);
      const h = Math.round(entry.contentRect.height || 0);
      if (w < 100 || h < 80) return;
      if (Math.abs(w - (this._lastW || 0)) < 2 && Math.abs(h - (this._lastH || 0)) < 2) return;
      if (this._roRaf) cancelAnimationFrame(this._roRaf);
      this._roRaf = requestAnimationFrame(() => {
        this._roRaf = null;
        this.renderSvg();
      });
    });
    this._ro.observe(this);
  }

  renderSvg() {
    const spec = this._spec;
    if (!spec) return;
    const type = (spec.type || this.getAttribute('type') || 'bar').toLowerCase();
    const fg = getCssVar(this, '--dc-fg', '#1D2023');
    const muted = getCssVar(this, '--dc-muted', '#5C6470');
    const accent = getCssVar(this, '--dc-accent', '#FF0032');
    const accent2 = getCssVar(this, '--dc-accent-2', '#1E5AA8');
    const border = getCssVar(this, '--dc-border', 'rgba(29,32,35,0.14)');
    const barDefault = spec.barColor || getCssVar(this, '--dc-chart-base', '#7FA7E5');
    const lineColor = spec.lineColor || accent;

    const themeSeries = [];
    for (let i = 1; i <= 6; i++) {
      const sv = getCssVar(this, `--dc-chart-series-${i}`, '');
      if (sv) themeSeries.push(sv);
    }
    const rawBarRad = getCssVar(this, '--dc-chart-bar-radius', '');
    const barRadiusCap = rawBarRad !== '' && Number.isFinite(Number(rawBarRad))
      ? Math.max(0, Number(rawBarRad))
      : null;
    const gridStyle = getCssVar(this, '--dc-chart-grid-style', 'solid');

    const palette = Array.isArray(spec.palette) && spec.palette.length
      ? spec.palette
      : type === 'line'
        ? [
            lineColor,
            accent2,
            barDefault,
            ...(themeSeries.length > 3 ? themeSeries.slice(3) : DEFAULT_PALETTE.slice(3)),
          ]
        : type === 'donut' && themeSeries.length >= 2
          ? [accent, ...themeSeries.filter((c) => c.toLowerCase() !== accent.toLowerCase()), ...DEFAULT_PALETTE]
          : themeSeries.length >= 2
            ? [...themeSeries, ...DEFAULT_PALETTE.slice(themeSeries.length)]
            : [barDefault, accent2, accent, ...DEFAULT_PALETTE.slice(3)];

    const rect = this.getBoundingClientRect();
    const W = Math.max(460, Math.round(rect.width || 720));
    const H = Math.max(240, Math.round(rect.height || 360));
    if (this._lastW === W && this._lastH === H && this.querySelector('svg.dc-chart-svg')) return;
    this._lastW = W;
    this._lastH = H;

    let headerHtml = '';
    if (spec.title || spec.unit) {
      headerHtml = `<div class="dc-chart-header" style="display:flex;justify-content:space-between;align-items:baseline;gap:14px;margin-bottom:8px;flex:0 0 auto;">
        <span class="dc-chart-title" style="font-weight:500;font-size:20px;line-height:1.2;color:${fg}">${escapeXml(spec.title || '')}</span>
        ${spec.unit ? `<span class="dc-chart-unit" style="font-size:15px;color:${muted};white-space:nowrap;">${escapeXml(spec.unit)}</span>` : ''}
      </div>`;
    }

    const svgH = spec.title || spec.unit ? Math.max(200, H - 36) : H;
    const ctx = { spec, W, H: svgH, fg, muted, accent, accent2, border, barDefault, lineColor, palette, barRadiusCap, gridStyle };

    let svgBody = '';
    if (type === 'bar-horizontal') {
      svgBody = this._renderBarHorizontal(ctx);
    } else if (type === 'line') {
      svgBody = this._renderLine(ctx);
    } else if (type === 'stacked-bar' || type === 'stacked-100') {
      svgBody = this._renderStacked(ctx, type === 'stacked-100');
    } else if (type === 'waterfall') {
      svgBody = this._renderWaterfall(ctx);
    } else if (type === 'donut') {
      svgBody = this._renderDonut(ctx);
    } else {
      svgBody = this._renderBar(ctx);
    }

    this.innerHTML = `<div class="dc-chart-wrap" style="width:100%;height:100%;min-height:0;display:flex;flex-direction:column;"><!-- header -->${headerHtml}<svg class="dc-chart-svg" style="width:100%;flex:1 1 auto;min-height:0;display:block;" viewBox="0 0 ${W} ${svgH}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${svgBody}</svg></div>`;
  }

  _renderLegend(series, palette, W, y, fg, barRadiusCap = null) {
    if (series.length <= 1) return '';
    const swatchRx = barRadiusCap != null ? Math.min(3, barRadiusCap) : 3;
    let out = '';
    let cursorX = 16;
    let curY = y;
    series.forEach((s, i) => {
      const col = s.color || palette[i % palette.length];
      const name = escapeXml(s.name || `Series ${i + 1}`);
      const itemW = Math.ceil(name.length * 8.8 + 42);
      if (cursorX > 16 && cursorX + itemW > W - 16) {
        cursorX = 16;
        curY += 22;
      }
      out += `<rect x="${cursorX}" y="${curY - 10}" width="12" height="12" rx="${swatchRx}" fill="${col}"/>`;
      out += `<text x="${cursorX + 18}" y="${curY}" font-size="14" font-weight="500" fill="${fg}">${name}</text>`;
      cursorX += itemW;
    });
    return out;
  }

  _renderBar({ spec, W, H, fg, muted, accent, barDefault, palette, barRadiusCap }) {
    const categories = spec.categories || [];
    const series = spec.series || [];
    const hasLegend = series.length > 1 && spec.showLegend !== false;
    const padL = 16;
    const padR = 16;
    const padT = hasLegend ? 50 : 32;
    const allVals = series.flatMap((s) => (s.values || []).map((v) => Number(v) || 0));
    const maxVal = Math.max(1e-6, ...allVals);
    const minVal = Math.min(0, ...allVals);
    const padB = minVal < 0 ? 64 : 42;
    const plotW = W - padL - padR;
    const plotH = Math.max(90, H - padT - padB);
    const range = maxVal - minVal || 1;
    const yZero = padT + (maxVal / range) * plotH;

    let svg = '';
    if (hasLegend) svg += this._renderLegend(series, palette, W, 18, fg, barRadiusCap);

    // Zero baseline
    svg += `<line x1="${padL}" y1="${yZero.toFixed(1)}" x2="${W - padR}" y2="${yZero.toFixed(1)}" stroke="${fg}" stroke-opacity="0.18" stroke-width="1.5"/>`;

    const nCat = Math.max(1, categories.length);
    const slotW = plotW / nCat;
    const nSer = Math.max(1, series.length);
    const groupPad = slotW * 0.24;
    const groupW = Math.max(12, slotW - groupPad);
    const gap = nSer > 1 ? 6 : 0;
    const barW = Math.max(8, Math.min(82, (groupW - (nSer - 1) * gap) / nSer));

    const specHighlights = Array.isArray(spec.highlightIndices) ? spec.highlightIndices : null;

    categories.forEach((cat, cIdx) => {
      const gxCenter = padL + slotW * (cIdx + 0.5);
      const totalGroupSpan = nSer * barW + (nSer - 1) * gap;

      series.forEach((s, sIdx) => {
        const val = Number((s.values || [])[cIdx]) || 0;
        const hiList = Array.isArray(s.highlightIndices) ? s.highlightIndices : specHighlights;
        const isHi = Array.isArray(hiList)
          ? hiList.includes(cIdx)
          : (cIdx === nCat - 1 && nSer === 1 && spec.highlightLast !== false);
        const hiCol = s.highlightColor || spec.highlightColor || accent;
        const fill = isHi ? hiCol : (s.color || (sIdx === 0 ? barDefault : palette[sIdx % palette.length]));

        const bx = gxCenter - totalGroupSpan * 0.5 + sIdx * (barW + gap);
        const hPx = Math.max(3, (Math.abs(val) / range) * plotH);
        const by = val >= 0 ? yZero - hPx : yZero;
        const maxR = barRadiusCap != null ? barRadiusCap : 8;
        const r = Math.min(maxR, barW * 0.16, hPx * 0.45);

        const path = val >= 0
          ? `M ${bx.toFixed(1)},${(by + r).toFixed(1)} Q ${bx.toFixed(1)},${by.toFixed(1)} ${(bx + r).toFixed(1)},${by.toFixed(1)} L ${(bx + barW - r).toFixed(1)},${by.toFixed(1)} Q ${(bx + barW).toFixed(1)},${by.toFixed(1)} ${(bx + barW).toFixed(1)},${(by + r).toFixed(1)} L ${(bx + barW).toFixed(1)},${yZero.toFixed(1)} L ${bx.toFixed(1)},${yZero.toFixed(1)} Z`
          : `M ${bx.toFixed(1)},${yZero.toFixed(1)} L ${(bx + barW).toFixed(1)},${yZero.toFixed(1)} L ${(bx + barW).toFixed(1)},${(by + hPx - r).toFixed(1)} Q ${(bx + barW).toFixed(1)},${(by + hPx).toFixed(1)} ${(bx + barW - r).toFixed(1)},${(by + hPx).toFixed(1)} L ${(bx + r).toFixed(1)},${(by + hPx).toFixed(1)} Q ${bx.toFixed(1)},${(by + hPx).toFixed(1)} ${bx.toFixed(1)},${(by + hPx - r).toFixed(1)} Z`;

        svg += `<path d="${path}" fill="${fill}"/>`;
        const lblY = val >= 0 ? by - 9 : by + hPx + 19;
        svg += `<text x="${(bx + barW * 0.5).toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="middle" font-size="16" font-weight="${isHi ? 700 : 500}" fill="${isHi ? hiCol : fg}" class="tabular">${escapeXml(formatChartNumber(val, spec))}</text>`;
      });

      svg += `<text x="${gxCenter.toFixed(1)}" y="${(H - 12).toFixed(1)}" text-anchor="middle" font-size="15" font-weight="500" fill="${muted}" class="tabular">${escapeXml(cat)}</text>`;
    });

    return svg;
  }

  _renderBarHorizontal({ spec, W, H, fg, muted, accent, barDefault, barRadiusCap }) {
    const categories = spec.categories || (spec.items || []).map((it) => it.label);
    const firstSeries = (spec.series && spec.series[0]) || {
      values: (spec.items || []).map((it) => it.value),
    };
    const values = (firstSeries.values || []).map((v) => Number(v) || 0);
    const n = Math.max(1, categories.length);
    const target = spec.target ?? spec.targetValue ?? null;

    const maxLabelChars = Math.max(8, ...categories.map((c) => String(c).length));
    const padL = Math.min(Math.round(W * 0.36), Math.max(110, Math.round(maxLabelChars * 9.5 + 16)));
    const padR = 84;
    const padT = target != null ? 30 : 14;
    const padB = 16;
    const plotW = Math.max(120, W - padL - padR);
    const plotH = Math.max(80, H - padT - padB);

    const maxVal = Math.max(1e-6, ...values.map(Math.abs), target != null ? Math.abs(Number(target)) : 0);
    const rowH = plotH / n;
    const barH = Math.max(10, Math.min(34, rowH * 0.58));
    const hiList = Array.isArray(firstSeries.highlightIndices)
      ? firstSeries.highlightIndices
      : (Array.isArray(spec.highlightIndices) ? spec.highlightIndices : [0]);
    const hiCol = firstSeries.highlightColor || spec.highlightColor || accent;

    let svg = '';
    // Left axis spine
    svg += `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${H - padB}" stroke="${fg}" stroke-opacity="0.18" stroke-width="1.2"/>`;

    categories.forEach((cat, idx) => {
      const val = values[idx] || 0;
      const cy = padT + rowH * (idx + 0.5);
      const by = cy - barH * 0.5;
      const bw = Math.max(3, (Math.max(0, val) / maxVal) * plotW);
      const isHi = hiList.includes(idx);
      const itemColor = spec.items?.[idx]?.color;
      const fill = itemColor || (isHi ? hiCol : (firstSeries.color || barDefault));
      const maxR = barRadiusCap != null ? barRadiusCap : 6;
      const r = Math.min(maxR, barH * 0.22, bw * 0.4);

      const path = `M ${padL},${by.toFixed(1)} L ${(padL + bw - r).toFixed(1)},${by.toFixed(1)} Q ${(padL + bw).toFixed(1)},${by.toFixed(1)} ${(padL + bw).toFixed(1)},${(by + r).toFixed(1)} L ${(padL + bw).toFixed(1)},${(by + barH - r).toFixed(1)} Q ${(padL + bw).toFixed(1)},${(by + barH).toFixed(1)} ${(padL + bw - r).toFixed(1)},${(by + barH).toFixed(1)} L ${padL},${(by + barH).toFixed(1)} Z`;
      svg += `<path d="${path}" fill="${fill}"/>`;

      svg += `<text x="${padL - 12}" y="${(cy + 5).toFixed(1)}" text-anchor="end" font-size="15" font-weight="${isHi ? 600 : 400}" fill="${isHi ? fg : muted}">${escapeXml(cat)}</text>`;
      svg += `<text x="${(padL + bw + 10).toFixed(1)}" y="${(cy + 5).toFixed(1)}" text-anchor="start" font-size="16" font-weight="${isHi ? 700 : 500}" fill="${isHi ? hiCol : fg}" class="tabular">${escapeXml(formatChartNumber(val, spec, { compactInt: true }))}</text>`;
    });

    if (target != null && Number.isFinite(Number(target))) {
      const tx = padL + (Math.max(0, Number(target)) / maxVal) * plotW;
      const isRu = typeof document !== 'undefined' && document.documentElement?.lang?.toLowerCase().startsWith('ru');
      const targetPrefix = isRu ? 'Цель' : 'Target';
      const tLabel = spec.targetLabel || `${targetPrefix}: ${formatChartNumber(target, spec, { compactInt: true })}`;
      svg += `<line x1="${tx.toFixed(1)}" y1="${padT - 6}" x2="${tx.toFixed(1)}" y2="${H - padB}" stroke="${accent}" stroke-width="1.8" stroke-dasharray="5 4"/>`;
      svg += `<text x="${tx.toFixed(1)}" y="${padT - 12}" text-anchor="middle" font-size="14" font-weight="600" fill="${accent}" class="tabular">${escapeXml(tLabel)}</text>`;
    }

    return svg;
  }

  _renderLine({ spec, W, H, fg, muted, palette, barRadiusCap, gridStyle }) {
    const categories = spec.categories || [];
    const series = spec.series || [];
    const hasLegend = series.length > 1 && spec.showLegend !== false;
    const padL = 24;
    const padR = 24;
    const padT = hasLegend ? 54 : 36;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = Math.max(90, H - padT - padB);

    const allVals = series.flatMap((s) => (s.values || []).map((v) => Number(v) || 0));
    const maxVal = Math.max(1e-6, ...allVals);
    const minVal = spec.baselineZero === false ? Math.min(...allVals) : Math.min(0, ...allVals);
    const range = maxVal - minVal || 1;
    const yBottom = padT + plotH;
    const yZero = minVal < 0 ? padT + (maxVal / range) * plotH : yBottom;

    let svg = '';
    if (hasLegend) svg += this._renderLegend(series, palette, W, 18, fg, barRadiusCap);

    // Subtle horizontal guide lines
    if (gridStyle !== 'none') {
      const dashAttr = gridStyle === 'dashed' ? ' stroke-dasharray="4 4"' : '';
      for (let g = 1; g <= 2; g++) {
        const gy = padT + (plotH * g) / 3;
        svg += `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" stroke="${fg}" stroke-opacity="0.08" stroke-width="1"${dashAttr}/>`;
      }
    }
    svg += `<line x1="${padL}" y1="${yZero.toFixed(1)}" x2="${W - padR}" y2="${yZero.toFixed(1)}" stroke="${fg}" stroke-opacity="0.2" stroke-width="1.5"/>`;

    const nCat = Math.max(1, categories.length);
    const slotW = plotW / nCat;

    series.forEach((s, sIdx) => {
      const col = s.color || palette[sIdx % palette.length];
      const pts = (s.values || []).map((val, i) => {
        const num = Number(val) || 0;
        const x = padL + slotW * (i + 0.5);
        const y = padT + ((maxVal - num) / range) * plotH;
        return { x, y, val: num };
      });
      if (!pts.length) return;

      const linePath = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
      if (s.area || spec.area) {
        const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${yZero.toFixed(1)} L ${pts[0].x.toFixed(1)} ${yZero.toFixed(1)} Z`;
        svg += `<path d="${areaPath}" fill="${col}" fill-opacity="${s.areaOpacity ?? 0.14}"/>`;
      }
      svg += `<path d="${linePath}" fill="none" stroke="${col}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`;

      pts.forEach((p, idx) => {
        const isLast = idx === pts.length - 1;
        svg += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isLast ? 5.5 : 4}" fill="${col}"/>`;
        const lblOffset = sIdx % 2 === 0 ? -13 : 21;
        svg += `<text x="${p.x.toFixed(1)}" y="${(p.y + lblOffset).toFixed(1)}" text-anchor="middle" font-size="15" font-weight="${isLast ? 700 : 500}" fill="${isLast ? col : fg}" class="tabular">${escapeXml(formatChartNumber(p.val, spec))}</text>`;
      });
    });

    categories.forEach((cat, cIdx) => {
      const cx = padL + slotW * (cIdx + 0.5);
      svg += `<text x="${cx.toFixed(1)}" y="${(H - 12).toFixed(1)}" text-anchor="middle" font-size="15" font-weight="500" fill="${muted}" class="tabular">${escapeXml(cat)}</text>`;
    });

    return svg;
  }

  _renderStacked({ spec, W, H, fg, muted, palette, barRadiusCap }, is100) {
    const categories = spec.categories || [];
    const series = spec.series || [];
    const padL = 16;
    const padR = 16;
    const padT = 62;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = Math.max(90, H - padT - padB);
    const yBase = padT + plotH;

    const totals = categories.map((_, cIdx) =>
      series.reduce((sum, s) => sum + Math.max(0, Number((s.values || [])[cIdx]) || 0), 0)
    );
    const maxTotal = is100 ? 100 : Math.max(1e-6, ...totals);

    let svg = this._renderLegend(series, palette, W, 18, fg, barRadiusCap);
    svg += `<line x1="${padL}" y1="${yBase.toFixed(1)}" x2="${W - padR}" y2="${yBase.toFixed(1)}" stroke="${fg}" stroke-opacity="0.18" stroke-width="1.5"/>`;

    const nCat = Math.max(1, categories.length);
    const slotW = plotW / nCat;
    const barW = Math.max(18, Math.min(84, slotW * 0.58));

    categories.forEach((cat, cIdx) => {
      const cx = padL + slotW * (cIdx + 0.5);
      const bx = cx - barW * 0.5;
      const colTotal = totals[cIdx] || 1;
      let curY = yBase;

      series.forEach((s, sIdx) => {
        const raw = Math.max(0, Number((s.values || [])[cIdx]) || 0);
        const val = is100 ? (raw / colTotal) * 100 : raw;
        const segH = (val / maxTotal) * plotH;
        if (segH < 0.5) return;
        const sy = curY - segH;
        const col = s.color || palette[sIdx % palette.length];
        const isTop = sIdx === series.length - 1;
        const maxR = barRadiusCap != null ? barRadiusCap : 6;
        const r = isTop ? Math.min(maxR, barW * 0.14, segH * 0.4) : 0;

        if (r > 0) {
          const p = `M ${bx.toFixed(1)},${(sy + r).toFixed(1)} Q ${bx.toFixed(1)},${sy.toFixed(1)} ${(bx + r).toFixed(1)},${sy.toFixed(1)} L ${(bx + barW - r).toFixed(1)},${sy.toFixed(1)} Q ${(bx + barW).toFixed(1)},${sy.toFixed(1)} ${(bx + barW).toFixed(1)},${(sy + r).toFixed(1)} L ${(bx + barW).toFixed(1)},${curY.toFixed(1)} L ${bx.toFixed(1)},${curY.toFixed(1)} Z`;
          svg += `<path d="${p}" fill="${col}"/>`;
        } else {
          svg += `<rect x="${bx.toFixed(1)}" y="${sy.toFixed(1)}" width="${barW.toFixed(1)}" height="${segH.toFixed(1)}" fill="${col}"/>`;
        }

        if (segH >= 24) {
          const segLbl = is100
            ? `${Math.round(val)}%`
            : formatChartNumber(raw, spec, { compactInt: true });
          svg += `<text x="${cx.toFixed(1)}" y="${(sy + segH * 0.5 + 5).toFixed(1)}" text-anchor="middle" font-size="14" font-weight="600" fill="#FFFFFF" class="tabular">${escapeXml(segLbl)}</text>`;
        }
        curY = sy;
      });

      if (!is100) {
        svg += `<text x="${cx.toFixed(1)}" y="${(curY - 8).toFixed(1)}" text-anchor="middle" font-size="16" font-weight="600" fill="${fg}" class="tabular">${escapeXml(formatChartNumber(totals[cIdx], spec, { compactInt: true }))}</text>`;
      }
      svg += `<text x="${cx.toFixed(1)}" y="${(H - 12).toFixed(1)}" text-anchor="middle" font-size="15" font-weight="500" fill="${muted}" class="tabular">${escapeXml(cat)}</text>`;
    });

    return svg;
  }

  _renderWaterfall({ spec, W, H, fg, muted, accent, accent2, barRadiusCap }) {
    // Support both items:[{label, value, type}] and categories + series[0].values
    let steps = [];
    if (Array.isArray(spec.items) && spec.items.length) {
      steps = spec.items.map((it, idx) => ({
        label: it.label ?? `Step ${idx + 1}`,
        value: Number(it.value) || 0,
        type: it.type || (idx === 0 ? 'total' : 'delta'),
        color: it.color || null,
      }));
    } else {
      const cats = spec.categories || [];
      const vals = (spec.series?.[0]?.values || []).map((v) => Number(v) || 0);
      const totalsSet = new Set(spec.totals || [0, cats.length - 1]);
      steps = cats.map((c, idx) => ({
        label: c,
        value: vals[idx] || 0,
        type: spec.stepTypes?.[idx] || (totalsSet.has(idx) ? 'total' : 'delta'),
        color: null,
      }));
    }

    const posColor = spec.positiveColor || '#16A34A';
    const negColor = spec.negativeColor || accent;
    const totColor = spec.totalColor || accent2;

    // Compute running cumulative intervals
    let running = 0;
    const bars = steps.map((st, idx) => {
      const isTotal = st.type === 'total' || st.type === 'subtotal' || st.type === 'start' || st.type === 'end';
      if (isTotal) {
        const endVal = st.value !== 0 || idx === 0 ? st.value : running;
        running = endVal;
        return { ...st, isTotal: true, start: 0, end: endVal, displayVal: endVal };
      }
      const start = running;
      const end = running + st.value;
      running = end;
      return { ...st, isTotal: false, start, end, displayVal: st.value };
    });

    const padL = 16;
    const padR = 16;
    const padT = 36;
    const padB = 46;
    const plotW = W - padL - padR;
    const plotH = Math.max(90, H - padT - padB);

    const extrema = [0, ...bars.flatMap((b) => [b.start, b.end])];
    const maxVal = Math.max(1e-6, ...extrema);
    const minVal = Math.min(0, ...extrema);
    const range = maxVal - minVal || 1;
    const valToY = (v) => padT + ((maxVal - v) / range) * plotH;
    const yZero = valToY(0);

    let svg = '';
    svg += `<line x1="${padL}" y1="${yZero.toFixed(1)}" x2="${W - padR}" y2="${yZero.toFixed(1)}" stroke="${fg}" stroke-opacity="0.2" stroke-width="1.5"/>`;

    const n = Math.max(1, bars.length);
    const slotW = plotW / n;
    const barW = Math.max(20, Math.min(84, slotW * 0.56));

    bars.forEach((b, idx) => {
      const cx = padL + slotW * (idx + 0.5);
      const bx = cx - barW * 0.5;
      const yTop = valToY(Math.max(b.start, b.end));
      const yBot = valToY(Math.min(b.start, b.end));
      const bh = Math.max(3, yBot - yTop);
      const isNeg = !b.isTotal && b.displayVal < 0;
      const fill = b.color || (b.isTotal ? totColor : (isNeg ? negColor : posColor));
      const maxR = barRadiusCap != null ? barRadiusCap : 6;
      const r = Math.min(maxR, barW * 0.14, bh * 0.4);

      // Transparent base spacer conceptually; draw visible bar rect cleanly
      svg += `<rect x="${bx.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="${r.toFixed(1)}" fill="${fill}" class="dc-wf-bar"/>`;

      // Connector hairline to next step
      if (idx < bars.length - 1) {
        const nextCx = padL + slotW * (idx + 1.5);
        const nextBx = nextCx - barW * 0.5;
        const connY = valToY(b.end);
        svg += `<line x1="${(bx + barW).toFixed(1)}" y1="${connY.toFixed(1)}" x2="${nextBx.toFixed(1)}" y2="${connY.toFixed(1)}" stroke="${fg}" stroke-opacity="0.32" stroke-width="1.2" stroke-dasharray="3 3" class="dc-wf-connector"/>`;
      }

      // Data label above positive/total bars, below negative bars
      const lbl = formatChartNumber(b.displayVal, spec, {
        showSign: !b.isTotal,
        compactInt: true,
      });
      const lblY = isNeg ? yBot + 19 : yTop - 9;
      svg += `<text x="${cx.toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="middle" font-size="16" font-weight="${b.isTotal ? 700 : 600}" fill="${b.isTotal ? totColor : (isNeg ? negColor : fg)}" class="tabular">${escapeXml(lbl)}</text>`;

      // Category label
      svg += `<text x="${cx.toFixed(1)}" y="${(H - 12).toFixed(1)}" text-anchor="middle" font-size="15" font-weight="500" fill="${muted}">${escapeXml(b.label)}</text>`;
    });

    return svg;
  }

  _renderDonut({ spec, W, H, fg, muted, palette, barRadiusCap }) {
    let segs = [];
    const itemSegs = Array.isArray(spec.segments) && spec.segments.length
      ? spec.segments
      : Array.isArray(spec.items) && spec.items.length
        ? spec.items
        : null;
    if (itemSegs) {
      segs = itemSegs.map((s, i) => ({
        label: s.label || s.name || `Segment ${i + 1}`,
        value: Math.max(0, Number(s.value) || 0),
        color: s.color || palette[i % palette.length],
      }));
    } else {
      const cats = spec.categories || spec.labels || [];
      const vals = spec.series?.[0]?.values || [];
      segs = cats.map((c, i) => ({
        label: c,
        value: Math.max(0, Number(vals[i]) || 0),
        color: palette[i % palette.length],
      }));
    }

    const total = segs.reduce((a, b) => a + b.value, 0) || 1;
    const showLegend = spec.showLegend !== false;
    const radius = Math.max(54, Math.min(H * 0.42, (showLegend ? W * 0.25 : W * 0.42)));
    const thickness = Math.max(18, Math.round(radius * (spec.thicknessRatio || 0.32)));
    const cx = showLegend ? Math.round(radius + 32) : Math.round(W * 0.5);
    const cy = Math.round(H * 0.5);
    const rMid = radius - thickness * 0.5;
    const circ = 2 * Math.PI * rMid;

    let svg = '';
    let accPct = 0;
    const gapPx = segs.length > 1 ? 2.5 : 0;

    segs.forEach((seg) => {
      const pct = seg.value / total;
      const dashLen = Math.max(1, pct * circ - gapPx);
      const offset = -accPct * circ;
      svg += `<circle cx="${cx}" cy="${cy}" r="${rMid.toFixed(1)}" fill="none" stroke="${seg.color}" stroke-width="${thickness}" stroke-dasharray="${dashLen.toFixed(2)} ${(circ - dashLen).toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"/>`;
      accPct += pct;
    });

    // Center total KPI readout
    const centerVal = spec.centerValue ?? formatChartNumber(total, spec, { compactInt: true });
    const centerLbl = spec.centerLabel || '';
    svg += `<text x="${cx}" y="${(cy + (centerLbl ? -2 : 8)).toFixed(1)}" text-anchor="middle" font-size="${Math.round(Math.min(34, radius * 0.34))}" font-weight="600" fill="${fg}" class="tabular">${escapeXml(centerVal)}</text>`;
    if (centerLbl) {
      svg += `<text x="${cx}" y="${(cy + 20).toFixed(1)}" text-anchor="middle" font-size="14" font-weight="500" fill="${muted}">${escapeXml(centerLbl)}</text>`;
    }

    // Crisp right-side legend
    if (showLegend) {
      const lx = Math.round(cx + radius + 38);
      const rowStep = Math.min(36, Math.max(24, (H - 32) / Math.max(1, segs.length)));
      const startY = Math.round(cy - ((segs.length - 1) * rowStep) * 0.5);
      const swatchRx = barRadiusCap != null ? Math.min(3, barRadiusCap) : 3;
      segs.forEach((seg, idx) => {
        const ly = startY + idx * rowStep;
        const pctStr = `${Math.round((seg.value / total) * 100)}%`;
        svg += `<rect x="${lx}" y="${ly - 10}" width="12" height="12" rx="${swatchRx}" fill="${seg.color}"/>`;
        svg += `<text x="${lx + 20}" y="${ly + 1}" font-size="16" font-weight="500" fill="${fg}">${escapeXml(seg.label)}</text>`;
        svg += `<text x="${W - 14}" y="${ly + 1}" text-anchor="end" font-size="16" font-weight="600" fill="${muted}" class="tabular">${escapeXml(pctStr)}</text>`;
      });
    }

    return svg;
  }

  getDeckData() {
    if (!this._spec) return null;
    const cs = getComputedStyle(this);
    const chartScale = [];
    for (let i = 1; i <= 6; i++) {
      const sv = getCssVar(this, `--dc-chart-series-${i}`, '');
      if (sv) chartScale.push(sv);
    }
    const rawBarRad = getCssVar(this, '--dc-chart-bar-radius', '');
    const barRadius = rawBarRad !== '' && Number.isFinite(Number(rawBarRad)) ? Math.max(0, Number(rawBarRad)) : null;
    return {
      ...this._spec,
      type: this._spec.type || this.getAttribute('type') || 'bar',
      style: {
        fontFamily: cs.fontFamily,
        fg: getCssVar(this, '--dc-fg', '#1D2023'),
        muted: getCssVar(this, '--dc-muted', '#5C6470'),
        accent: getCssVar(this, '--dc-accent', '#FF0032'),
        accent2: getCssVar(this, '--dc-accent-2', '#1E5AA8'),
        baseBar: this._spec.barColor || getCssVar(this, '--dc-chart-base', '#7FA7E5'),
        ...(chartScale.length ? { chartScale } : {}),
        ...(barRadius != null ? { barRadius } : {}),
      },
    };
  }
}
