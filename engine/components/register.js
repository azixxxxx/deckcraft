/**
 * DeckCraft Declarative Web Components
 * Keeps slide authoring clean (20-40 lines per slide) while guaranteeing
 * deterministic capture, typed data for native PPTX charts/tables, and zero context leaks.
 */
import { isCapture, registerReady, mulberry32 } from '../stage/runtime.js';
import { renderShaderToCanvas } from '../webgl/gl2.js';
import { render3DToCanvas } from '../webgl/stage3d.js';
import { renderAsciiToCanvas } from '../fx/ascii-engine.js';
import { renderDitherToCanvas } from '../fx/dither-engine.js';
import { DcChart } from './charts.js';
import { registerDossierComponents, parseInlineBold, escapeHtml } from './dossier.js';

function getCssVar(el, name, fallback) {
  const val = getComputedStyle(el).getPropertyValue(name).trim();
  return val || fallback;
}

function sizeCanvasToBox(canvas, el, dpr = 2) {
  const rect = el.getBoundingClientRect();
  const w = Math.max(100, Math.round((rect.width || parseFloat(el.getAttribute('width')) || 640) * dpr));
  const h = Math.max(100, Math.round((rect.height || parseFloat(el.getAttribute('height')) || 480) * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { w, h };
}

class FxShaderBg extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    if (!this.hasAttribute('data-export')) this.setAttribute('data-export', 'plate');
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'width:100%;height:100%;display:block;';
    this.appendChild(canvas);

    const renderOnce = (tOffset = 0) => {
      sizeCanvasToBox(canvas, this, 1.5);
      const rawColors = this.getAttribute('colors');
      const colors = rawColors
        ? rawColors.split(',').map((s) => s.trim())
        : [
            getCssVar(this, '--dc-bg', '#07080B'),
            getCssVar(this, '--dc-surface-solid', '#101826'),
            getCssVar(this, '--dc-accent', '#00E5A0'),
            getCssVar(this, '--dc-accent-2', '#FFB020'),
          ];
      renderShaderToCanvas(canvas, {
        preset: this.getAttribute('preset') || 'mesh-aurora',
        colors,
        seed: Number(this.getAttribute('seed') || 42),
        t: Number(this.getAttribute('t') || 0.4) + tOffset,
      });
    };

    registerReady(
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          renderOnce(0);
          resolve();
        });
      })
    );
  }
}

class Fx3dStage extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    if (!this.hasAttribute('data-export')) this.setAttribute('data-export', 'plate');
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'width:100%;height:100%;display:block;';
    this.appendChild(canvas);

    const draw = async (tOffset = 0) => {
      sizeCanvasToBox(canvas, this, 2);
      const preset = this.getAttribute('preset') || 'torus-knot';
      const material = this.getAttribute('material') || 'glass';
      const accent = this.getAttribute('accent') || getCssVar(this, '--dc-accent', '#00E5A0');
      const fg = this.getAttribute('fg') || getCssVar(this, '--dc-fg', '#F3F1EA');
      const bg = this.getAttribute('bg') || 'transparent';
      const seed = Number(this.getAttribute('seed') || 42);
      const t = Number(this.getAttribute('t') || 0.4) + tOffset;
      const post = this.getAttribute('post') || 'none';

      if (post === 'ascii') {
        await renderAsciiToCanvas(canvas, {
          mode: '3d',
          preset,
          charset: this.getAttribute('charset') || 'edge',
          cell: Number(this.getAttribute('cell') || 18),
          fg,
          accent,
          bg,
          seed,
          t,
        });
      } else {
        render3DToCanvas(canvas, { preset, material, accent, bg, seed, t });
      }
    };

    registerReady(
      new Promise((resolve) => {
        requestAnimationFrame(async () => {
          await draw(0);
          resolve();
        });
      })
    );

    if (!isCapture && this.getAttribute('animate') === 'true') {
      let start = performance.now();
      const tick = (now) => {
        const slide = this.closest('.dc-slide');
        if (!slide || slide.classList.contains('is-active')) {
          draw((now - start) * 0.0005);
        }
        this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    }
  }
  disconnectedCallback() {
    if (this._raf) cancelAnimationFrame(this._raf);
  }
}

class FxAscii extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    if (!this.hasAttribute('data-export')) this.setAttribute('data-export', 'plate');
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'width:100%;height:100%;display:block;';
    this.appendChild(canvas);

    const draw = async (tOffset = 0) => {
      sizeCanvasToBox(canvas, this, 2);
      await renderAsciiToCanvas(canvas, {
        mode: this.getAttribute('mode') || '3d',
        preset: this.getAttribute('preset') || 'torus-knot',
        src: this.getAttribute('src') || '',
        charset: this.getAttribute('charset') || 'edge',
        cell: Number(this.getAttribute('cell') || 22),
        fg: this.getAttribute('fg') || getCssVar(this, '--dc-fg', '#F3F1EA'),
        accent: this.getAttribute('accent') || getCssVar(this, '--dc-accent', '#00E5A0'),
        bg: this.getAttribute('bg') || 'transparent',
        edgeThreshold: Number(this.getAttribute('edge-threshold') || 0.22),
        glow: this.getAttribute('glow') !== 'false',
        seed: Number(this.getAttribute('seed') || 42),
        t: Number(this.getAttribute('t') || 0.35) + tOffset,
      });
    };

    registerReady(
      new Promise((resolve) => {
        requestAnimationFrame(async () => {
          await draw(0);
          resolve();
        });
      })
    );

    if (!isCapture && this.getAttribute('animate') === 'true') {
      let last = 0;
      const start = performance.now();
      const tick = (now) => {
        if (now - last > 50) {
          last = now;
          const slide = this.closest('.dc-slide');
          if (!slide || slide.classList.contains('is-active')) {
            draw((now - start) * 0.0004);
          }
        }
        this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    }
  }
  disconnectedCallback() {
    if (this._raf) cancelAnimationFrame(this._raf);
  }
}

class FxDither extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    if (!this.hasAttribute('data-export')) this.setAttribute('data-export', 'plate');
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'width:100%;height:100%;display:block;';
    this.appendChild(canvas);

    registerReady(
      new Promise((resolve) => {
        requestAnimationFrame(async () => {
          sizeCanvasToBox(canvas, this, 2);
          await renderDitherToCanvas(canvas, {
            src: this.getAttribute('src') || '',
            algo: this.getAttribute('algo') || 'bayer8',
            fg: this.getAttribute('fg') || getCssVar(this, '--dc-fg', '#F3F1EA'),
            bg: this.getAttribute('bg') || 'transparent',
            accent: this.getAttribute('accent') || getCssVar(this, '--dc-accent', '#00E5A0'),
            scale: Number(this.getAttribute('scale') || 5),
            seed: Number(this.getAttribute('seed') || 42),
          });
          resolve();
        });
      })
    );
  }
}

class FxGlass extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    // Keep children editable! Only the background plane exports as a shape/plate.
    const variant = this.getAttribute('variant') || 'frosted';
    const toneAttr = (this.getAttribute('tone') || '').trim().toLowerCase();
    const isLight =
      toneAttr === 'light' ||
      (!toneAttr && !this.closest('.is-slate, .is-dark, .is-red, [data-surface="dark"], [data-surface="slate"]'));
    const isSlate = toneAttr === 'slate' || (!toneAttr && Boolean(this.closest('.is-slate')));
    const computed = getComputedStyle(this);
    if (computed.position === 'static') this.style.position = 'relative';
    this.style.isolation = 'isolate';
    if (!this.style.borderRadius && computed.borderRadius === '0px') {
      this.style.borderRadius = '24px';
    }

    const defaultBg = isLight
      ? 'linear-gradient(145deg, rgba(255,255,255,0.78) 0%, rgba(244,247,254,0.58) 100%)'
      : isSlate
        ? 'linear-gradient(145deg, rgba(255,255,255,0.12) 0%, rgba(218,219,226,0.06) 100%)'
        : 'linear-gradient(145deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.03) 100%)';
    const defaultBorder = isLight
      ? '1.5px solid rgba(255,255,255,0.94)'
      : isSlate
        ? '1px solid rgba(255,255,255,0.16)'
        : '1.2px solid rgba(255,255,255,0.20)';

    const bgPlane = document.createElement('div');
    bgPlane.className = 'dc-glass-plane';
    bgPlane.setAttribute('data-export', this.getAttribute('native-shape') === 'true' ? 'shape' : 'plate');
    bgPlane.style.cssText = `
      position: absolute;
      inset: 0;
      border-radius: inherit;
      pointer-events: none;
      z-index: -1;
      backdrop-filter: blur(22px) saturate(145%);
      -webkit-backdrop-filter: blur(22px) saturate(145%);
      background: var(--dc-glass-bg, ${defaultBg});
      border: var(--dc-glass-border, ${defaultBorder});
      box-shadow: ${
        variant === 'prism'
          ? 'inset 0 1px 0 rgba(255,255,255,0.52), 0 24px 56px rgba(15,23,42,0.14)'
          : 'inset 0 1px 0 rgba(255,255,255,0.28), 0 14px 36px rgba(15,23,42,0.10)'
      };
    `;
    this.prepend(bgPlane);
  }
}

function resolveLibraryAssetSrc(relPath) {
  if (!relPath) return null;
  const lib = window.__DC_PACK_LIBRARY__;
  if (lib?.resolved?.[relPath]) return lib.resolved[relPath];
  if (lib?.baseUrl) return lib.baseUrl.replace(/\/$/, '') + '/' + relPath.replace(/^\//, '');
  return relPath;
}

class DcLogo extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    const rawName = (this.getAttribute('name') || '').trim().toLowerCase();
    const toneAttr = (this.getAttribute('tone') || 'auto').trim().toLowerCase();
    const h = Math.max(14, Number(this.getAttribute('height') || 32) || 32);
    const maxW = Math.max(40, Number(this.getAttribute('max-width') || 156) || 156);

    const onDark = Boolean(
      this.closest('.is-slate, .is-dark, .is-red, [data-surface="dark"], [data-surface="slate"], [data-surface="brand"]')
    );
    const wantDark = toneAttr === 'dark' || (toneAttr === 'auto' && onDark);

    const lib = window.__DC_PACK_LIBRARY__;
    const entry = lib?.logos?.[rawName] || null;
    if (!entry) {
      this.style.display = 'inline-flex';
      this.style.alignItems = 'center';
      this.innerHTML = `<span class="dc-logo-fallback" style="font-weight:500;font-size:18px;color:var(--dc-fg);">${escapeHtml(
        this.getAttribute('label') || rawName
      )}</span>`;
      return;
    }

    let relPath = null;
    let invertMode = '';
    if (wantDark) {
      if (entry.dark) {
        relPath = entry.dark;
      } else if (entry.light) {
        relPath = entry.light;
        invertMode = 'to-white';
      }
    } else {
      if (entry.light) {
        relPath = entry.light;
        if (entry.invertOnLight) invertMode = 'to-dark';
      } else if (entry.dark) {
        relPath = entry.dark;
        invertMode = 'to-dark';
      }
    }

    const src = resolveLibraryAssetSrc(relPath);
    const isSvg = Boolean(relPath && relPath.toLowerCase().endsWith('.svg'));
    const filterCss =
      invertMode === 'to-white'
        ? 'filter: brightness(0) invert(1);'
        : invertMode === 'to-dark'
          ? 'filter: brightness(0);'
          : '';

    this.style.display = 'inline-flex';
    this.style.alignItems = 'center';
    this.style.flexShrink = '0';
    this.innerHTML = `<img class="dc-logo-img" src="${escapeHtml(src)}" alt="${escapeHtml(
      entry.label || rawName
    )}" data-export="${isSvg ? 'svg' : 'plate'}"${
      invertMode ? ` data-logo-invert="${invertMode}"` : ''
    } style="height:${h}px;max-width:${maxW}px;width:auto;object-fit:contain;display:block;${filterCss}" />`;
  }
}

class FxVector extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    if (!this.hasAttribute('data-export')) this.setAttribute('data-export', 'svg');
    const preset = this.getAttribute('preset') || 'reticle';
    const stroke = this.getAttribute('color') || getCssVar(this, '--dc-fg', '#F3F1EA');
    const accent = this.getAttribute('accent') || getCssVar(this, '--dc-accent', '#00E5A0');
    const seed = Number(this.getAttribute('seed') || 42);
    const rand = mulberry32(seed);

    let inner = '';
    if (preset === 'iso-grid') {
      const lines = [];
      for (let i = -6; i <= 16; i++) {
        const y = i * 40;
        lines.push(`<line x1="0" y1="${y}" x2="400" y2="${y + 200}" stroke="${stroke}" stroke-opacity="0.16" stroke-width="1"/>`);
        lines.push(`<line x1="400" y1="${y}" x2="0" y2="${y + 200}" stroke="${stroke}" stroke-opacity="0.16" stroke-width="1"/>`);
      }
      inner = `<svg viewBox="0 0 400 400" xmlns="http://www.w3.org/2000/svg">${lines.join('')}</svg>`;
    } else if (preset === 'orbit') {
      inner = `<svg viewBox="0 0 400 400" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="200" cy="200" r="165" stroke="${stroke}" stroke-opacity="0.22" stroke-width="1.2" stroke-dasharray="4 6"/>
        <ellipse cx="200" cy="200" rx="170" ry="64" transform="rotate(-24 200 200)" stroke="${stroke}" stroke-opacity="0.45" stroke-width="1.5"/>
        <ellipse cx="200" cy="200" rx="140" ry="52" transform="rotate(34 200 200)" stroke="${accent}" stroke-opacity="0.85" stroke-width="1.8"/>
        <circle cx="200" cy="200" r="18" fill="${accent}"/>
      </svg>`;
    } else if (preset === 'waves') {
      const paths = [];
      for (let i = 0; i < 8; i++) {
        const yBase = 60 + i * 36;
        const amp = 18 + rand() * 14;
        const col = i === 4 ? accent : stroke;
        const op = i === 4 ? 0.9 : 0.25;
        paths.push(`<path d="M 0 ${yBase} Q 100 ${yBase - amp}, 200 ${yBase} T 400 ${yBase}" fill="none" stroke="${col}" stroke-opacity="${op}" stroke-width="${i === 4 ? 2.4 : 1.2}"/>`);
      }
      inner = `<svg viewBox="0 0 400 400" xmlns="http://www.w3.org/2000/svg">${paths.join('')}</svg>`;
    } else {
      // 'reticle'
      inner = `<svg viewBox="0 0 400 400" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="200" cy="200" r="150" stroke="${stroke}" stroke-opacity="0.25" stroke-width="1.2"/>
        <circle cx="200" cy="200" r="95" stroke="${stroke}" stroke-opacity="0.4" stroke-width="1.2" stroke-dasharray="3 5"/>
        <line x1="200" y1="16" x2="200" y2="384" stroke="${stroke}" stroke-opacity="0.28" stroke-width="1"/>
        <line x1="16" y1="200" x2="384" y2="200" stroke="${stroke}" stroke-opacity="0.28" stroke-width="1"/>
        <circle cx="200" cy="200" r="8" fill="${accent}"/>
      </svg>`;
    }
    this.innerHTML = inner;
  }
}

function renderTableCellRun(run) {
  if (run == null) return '';
  if (typeof run === 'string' || typeof run === 'number' || typeof run === 'boolean') {
    return parseInlineBold(String(run));
  }
  if (typeof run === 'object') {
    const innerRaw = run.text != null ? String(run.text) : '';
    let html = parseInlineBold(innerRaw);
    if (run.bold) {
      html = `<strong>${escapeHtml(innerRaw)}</strong>`;
    }
    if (run.href) {
      html = `<a href="${escapeHtml(run.href)}">${html}</a>`;
    }
    if (run.muted || run.accent) {
      const col = run.accent ? 'var(--dc-accent)' : 'var(--dc-muted)';
      html = `<span style="color:${col}">${html}</span>`;
    }
    return html;
  }
  return '';
}

function populateTableCell(td, val) {
  if (val == null) {
    td.textContent = '';
    return;
  }
  if (Array.isArray(val)) {
    td.innerHTML = val.map((r) => renderTableCellRun(r)).join('');
    return;
  }
  if (typeof val === 'object') {
    if (val.align) td.style.textAlign = val.align;
    td.innerHTML = renderTableCellRun(val);
    return;
  }
  const str = String(val);
  if (str.includes('**')) {
    td.innerHTML = parseInlineBold(str);
  } else {
    td.textContent = str;
  }
}

class DcTable extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    this.setAttribute('data-export', 'table');
    const script = this.querySelector('script[type="application/json"]');
    if (!script) return;
    let spec;
    try {
      spec = JSON.parse(script.textContent);
    } catch (e) {
      this.innerHTML = `<div style="color:#ff4d4f">Invalid table JSON: ${escapeHtml(e.message)}</div>`;
      return;
    }
    const variant = this.getAttribute('variant') || spec.variant || 'default';
    this._spec = { ...spec, variant };
    const cols = spec.columns || [];
    const rows = spec.rows || [];
    const highlights = new Set(spec.highlightRows || []);
    const focusRows = new Set(spec.focusRows || (typeof spec.focusRow === 'number' ? [spec.focusRow] : []));

    const table = document.createElement('table');
    table.className = variant === 'editorial' ? 'dc-table-el is-editorial' : 'dc-table-el';

    const thead = document.createElement('thead');
    const trHead = document.createElement('tr');
    for (const col of cols) {
      const th = document.createElement('th');
      th.textContent = col.label ?? col.key;
      if (col.width) th.style.width = col.width;
      if (col.align) th.style.textAlign = col.align;
      trHead.appendChild(th);
    }
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    rows.forEach((row, rIdx) => {
      const tr = document.createElement('tr');
      const isHighlight =
        highlights.has(rIdx) ||
        (!Array.isArray(row) && (row?.highlight === true || row?.isHighlight === true));
      const isFocus =
        focusRows.has(rIdx) ||
        (!Array.isArray(row) && (row?.focus === true || row?.isFocus === true));
      if (isHighlight) tr.classList.add('is-highlight');
      if (isFocus) tr.classList.add('is-focus');
      for (const col of cols) {
        const td = document.createElement('td');
        const val = Array.isArray(row) ? row[cols.indexOf(col)] : row[col.key];
        populateTableCell(td, val);
        if (col.align) td.style.textAlign = col.align;
        if (col.bold) td.style.fontWeight = '500';
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    this.innerHTML = '';
    if (spec.title) {
      const cap = document.createElement('div');
      cap.className = 'dc-table-title';
      cap.textContent = spec.title;
      this.appendChild(cap);
    }
    this.appendChild(table);
  }

  getDeckData() {
    if (!this._spec) return null;
    const cs = getComputedStyle(this);
    const th = this.querySelector('th');
    const td = this.querySelector('td');
    const focusRow = this.querySelector('tbody tr.is-focus, tbody tr.is-highlight');
    const focusTd = focusRow ? focusRow.querySelector('td') : null;
    const thStyle = th ? getComputedStyle(th) : cs;
    const tdStyle = td ? getComputedStyle(td) : cs;
    const focusTdStyle = focusTd ? getComputedStyle(focusTd) : null;
    return {
      ...this._spec,
      style: {
        fontFamily: tdStyle.fontFamily,
        fontSizePx: parseFloat(tdStyle.fontSize) || 18,
        headerFontSizePx: parseFloat(thStyle.fontSize) || 18,
        textColor: tdStyle.color,
        headerColor: thStyle.color,
        headerBg: thStyle.backgroundColor,
        borderColor: tdStyle.borderBottomColor || 'rgba(0,0,0,0.12)',
        headerBorderColor: thStyle.borderBottomColor || null,
        focusBg: focusTdStyle ? focusTdStyle.backgroundColor : null,
        focusBorderColor: focusTdStyle ? focusTdStyle.borderLeftColor : null,
      },
    };
  }
}

export function registerComponents() {
  const defs = [
    ['fx-shader-bg', FxShaderBg],
    ['fx-3d-stage', Fx3dStage],
    ['fx-ascii', FxAscii],
    ['fx-dither', FxDither],
    ['fx-glass', FxGlass],
    ['fx-vector', FxVector],
    ['dc-logo', DcLogo],
    ['dc-table', DcTable],
    ['dc-chart', DcChart],
  ];
  for (const [tag, cls] of defs) {
    if (!customElements.get(tag)) {
      customElements.define(tag, cls);
    }
  }
  registerDossierComponents();
}

registerComponents();
