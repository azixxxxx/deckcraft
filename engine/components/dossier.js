/**
 * DeckCraft V2 Dossier & Analytical Declarative Web Components
 * 8 native-DOM components (zero rasterization, full Scene IR -> PPTX editability):
 *  - <dc-kpi-strip>
 *  - <dc-findings-grid>
 *  - <dc-dossier-split>
 *  - <dc-card-matrix>
 *  - <dc-row-dossier>
 *  - <dc-proportion-bar>
 *  - <dc-scenario-range>
 *  - <dc-formula-chain>
 */
import { registerReady } from '../stage/runtime.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely escapes HTML and turns **bold** markers into <strong>bold</strong>.
 */
export function parseInlineBold(str) {
  const escaped = escapeHtml(str ?? '');
  return escaped.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
}

function readDirectJsonSpec(el) {
  let script = null;
  for (const ch of el.children) {
    if (ch.tagName === 'SCRIPT' && ch.getAttribute('type') === 'application/json') {
      script = ch;
      break;
    }
  }
  if (!script) {
    script = el.querySelector('script[type="application/json"]');
  }
  if (!script) return { spec: null, script: null };
  try {
    return { spec: JSON.parse(script.textContent), script };
  } catch (e) {
    return { spec: null, script, error: e.message };
  }
}

function flowAttrs(flow, lines) {
  const parts = [];
  if (flow) parts.push(`data-flow="${escapeHtml(flow)}"`);
  if (lines) parts.push(`data-lines="${escapeHtml(lines)}"`);
  return parts.length ? ' ' + parts.join(' ') : '';
}

const MONO_ICONS = {
  shield: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z"/>',
  chart: '<path d="M4 19h16M7 15v-4M12 15V7M17 15v-6"/>',
  cpu: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/>',
  layers: '<path d="M12 4l8 4-8 4-8-4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 2.5-5 6-5s6 2 6 5"/><circle cx="16.5" cy="9" r="2.2"/><path d="M16.5 14c2.4 0 4.5 1.5 4.5 4"/>',
  spark: '<path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
  compass: '<circle cx="12" cy="12" r="9"/><polygon points="15.5,8.5 13.2,13.2 8.5,15.5 10.8,10.8"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8.5 12.2l2.4 2.4 4.8-5.2"/>',
  trend: '<path d="M4 16l5-5 4 4 7-7"/><path d="M15 8h5v5"/>',
  briefcase: '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12h18"/>',
  code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
  database: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
  network: '<circle cx="12" cy="5" r="2.2"/><circle cx="5" cy="18" r="2.2"/><circle cx="19" cy="18" r="2.2"/><path d="M10.8 7L6.2 16M13.2 7l4.6 9M7.2 18h9.6"/>',
  scale: '<path d="M12 4v16M6 20h12M5 8h14M6 8l-2 6h4l-2-6zM18 8l-2 6h4l-2-6z"/>',
  eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M16 12h5v3h-5a1.5 1.5 0 0 1 0-3z"/>',
  building: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M10 21v-3h4v3"/>',
};

function renderIconMarkup(item) {
  if (item.iconSvg) {
    return `<div class="dc-cm-icon">${item.iconSvg}</div>`;
  }
  const key = (item.icon || 'layers').toLowerCase();
  const body = MONO_ICONS[key] || MONO_ICONS.layers;
  return `<div class="dc-cm-icon"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">${body}</svg></div>`;
}

/* ==========================================================================
   1. <dc-kpi-strip>
   ========================================================================== */
export class DcKpiStrip extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    const { spec, error } = readDirectJsonSpec(this);
    if (error) {
      this.innerHTML = `<div style="color:#ff4d4f">Invalid dc-kpi-strip JSON: ${escapeHtml(error)}</div>`;
      return;
    }
    if (!spec) return;
    const variant = this.getAttribute('variant') || spec.variant || 'hero-columns';

    if (variant === 'meta-strip') {
      const items = spec.items || [];
      const cols = Math.max(1, items.length);
      this.innerHTML = `<div class="dc-ks-meta" style="grid-template-columns:repeat(${cols}, minmax(0, 1fr));">
        ${items
          .map(
            (it) => `<div class="dc-ks-meta-slot">
              <div class="dc-rule" data-export="shape"></div>
              <div class="dc-ks-meta-label"${flowAttrs('kpi-label')}>${parseInlineBold(it.label || '')}</div>
              <div class="dc-ks-meta-val tabular"${flowAttrs('kpi-val')}>${escapeHtml(it.value ?? '')}</div>
              ${it.note ? `<div class="dc-ks-col-desc"${flowAttrs('kpi-note')}>${parseInlineBold(it.note)}</div>` : ''}
            </div>`
          )
          .join('')}
      </div>`;
      return;
    }

    if (variant === 'quadrant-glow') {
      const items = (spec.items || []).slice(0, 4);
      this.innerHTML = `<div class="dc-ks-quad" data-parity-group="quadrant">
        ${items
          .map(
            (it) => `<div class="dc-ks-quad-cell">
              <div class="dc-ks-col-val tabular" style="${it.accent ? 'color:var(--dc-accent);' : ''}">${escapeHtml(it.value ?? '')}</div>
              <div class="dc-ks-col-label"${flowAttrs('quad-label')}>${parseInlineBold(it.label || '')}</div>
              ${it.note || it.desc ? `<div class="dc-ks-col-desc"${flowAttrs('quad-desc')}>${parseInlineBold(it.note || it.desc)}</div>` : ''}
            </div>`
          )
          .join('')}
      </div>`;
      return;
    }

    // Default: 'hero-columns'
    const hero = spec.hero || {};
    const columns = spec.columns || spec.items || [];
    const colCount = Math.max(1, Math.min(4, columns.length || 1));

    const renderConf = (level) => {
      const n = Number(level);
      if (!n || n < 1) return '';
      const bars = [1, 2, 3]
        .map((i) => `<div class="dc-ks-conf-bar${i <= n ? ' is-on' : ''}" data-export="shape"></div>`)
        .join('');
      return `<div class="dc-ks-conf" aria-label="confidence ${n}/3">${bars}</div>`;
    };

    this.innerHTML = `<div class="dc-ks-hero-wrap">
      <div class="dc-ks-hero">
        <div class="dc-ks-hero-num dc-kpi-num tabular">${escapeHtml(hero.value ?? '')}</div>
        ${hero.caption ? `<div class="dc-ks-hero-cap"${flowAttrs('hero-caption')}>${parseInlineBold(hero.caption)}</div>` : ''}
        ${hero.mediaImg ? `<img class="dc-kpi-media" src="${escapeHtml(hero.mediaImg)}" alt="${escapeHtml(hero.mediaAlt || '')}" />` : ''}
      </div>
      <div class="dc-ks-cols" style="grid-template-columns:repeat(${colCount}, minmax(0, 1fr));">
        ${columns
          .map(
            (col) => `<div class="dc-ks-col">
              <div class="dc-rule" data-export="shape"></div>
              <div class="dc-ks-col-val tabular">${escapeHtml(col.value ?? '')}</div>
              ${col.label ? `<div class="dc-ks-col-label"${flowAttrs('kpi-label')}>${parseInlineBold(col.label)}</div>` : ''}
              ${col.desc || col.note ? `<div class="dc-ks-col-desc"${flowAttrs('kpi-desc')}>${parseInlineBold(col.desc || col.note)}</div>` : ''}
              ${col.confidence ? renderConf(col.confidence) : ''}
            </div>`
          )
          .join('')}
      </div>
    </div>`;
  }
}

/* ==========================================================================
   2. <dc-findings-grid>
   ========================================================================== */
export class DcFindingsGrid extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    const { spec, error } = readDirectJsonSpec(this);
    if (error) {
      this.innerHTML = `<div style="color:#ff4d4f">Invalid dc-findings-grid JSON: ${escapeHtml(error)}</div>`;
      return;
    }
    if (!spec) return;
    const variant = this.getAttribute('variant') || spec.variant || 'hairline-top';
    const items = spec.items || [];

    if (variant === 'dual-layer-2col') {
      const mid = Math.ceil(items.length / 2);
      const leftItems = Array.isArray(spec.left) ? spec.left : items.slice(0, mid);
      const rightItems = Array.isArray(spec.right) ? spec.right : items.slice(mid);

      const renderCol = (list, offset) =>
        list
          .map((it, idx) => {
            const num = it.num ?? (offset + idx + 1);
            const titleHtml = it.title ? `<span class="dc-fg-title">${parseInlineBold(it.title)}</span> ` : '';
            const bodyText = typeof it === 'string' ? it : (it.body || it.text || '');
            return `<div class="dc-fg-dual-item">
              <div class="dc-fg-dual-inner">
                <div class="dc-fg-num tabular">${escapeHtml(num)}</div>
                <div class="dc-fg-body"${flowAttrs('finding-body', it.lines)}>${titleHtml}${parseInlineBold(bodyText)}</div>
              </div>
              <div class="dc-rule" data-export="shape"></div>
            </div>`;
          })
          .join('');

      this.innerHTML = `<div class="dc-fg-dual" data-parity-group="findings">
        <div class="dc-fg-dual-col">${renderCol(leftItems, 0)}</div>
        <div class="dc-fg-dual-col">${renderCol(rightItems, leftItems.length)}</div>
      </div>`;
      return;
    }

    if (variant === 'numbered-rail') {
      this.innerHTML = `<div class="dc-fg-rail" data-parity-group="findings">
        ${items
          .map((it, idx) => {
            const num = it.num ?? String(idx + 1).padStart(2, '0');
            return `<div>
              ${idx > 0 ? '<div class="dc-rule" data-export="shape"></div>' : ''}
              <div class="dc-fg-rail-row">
                <div class="dc-fg-num tabular">${escapeHtml(num)}</div>
                <div class="dc-fg-item">
                  ${it.title ? `<div class="dc-fg-title"${flowAttrs('finding-title')}>${parseInlineBold(it.title)}</div>` : ''}
                  <div class="dc-fg-body"${flowAttrs('finding-body', it.lines)}>${parseInlineBold(it.body || it.text || '')}</div>
                </div>
              </div>
            </div>`;
          })
          .join('')}
      </div>`;
      return;
    }

    // Default: 'hairline-top'
    const cols = Number(this.getAttribute('cols') || spec.cols) || Math.min(4, Math.max(1, items.length));
    this.innerHTML = `<div class="dc-fg-top" data-parity-group="findings" style="grid-template-columns:repeat(${cols}, minmax(0, 1fr));">
      ${items
        .map((it, idx) => {
          const num = it.num ?? (spec.numbered ? String(idx + 1).padStart(2, '0') : '');
          return `<div class="dc-fg-item">
            <div class="dc-rule" data-export="shape"></div>
            ${num ? `<div class="dc-fg-num tabular">${escapeHtml(num)}</div>` : ''}
            ${it.title ? `<div class="dc-fg-title"${flowAttrs('finding-title')}>${parseInlineBold(it.title)}</div>` : ''}
            <div class="dc-fg-body"${flowAttrs('finding-body', it.lines)}>${parseInlineBold(it.body || it.text || '')}</div>
          </div>`;
        })
        .join('')}
    </div>`;
  }
}

/* ==========================================================================
   3. <dc-dossier-split>
   ========================================================================== */
export class DcDossierSplit extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    if (document.readyState === 'loading' && this.children.length === 0) {
      window.addEventListener('DOMContentLoaded', () => this._mount(), { once: true });
      return;
    }
    this._mount();
  }

  _mount() {
    if (this._init) return;
    this._init = true;

    // Extract direct JSON spec AND preserve all other light-DOM children BEFORE clearing innerHTML
    let specScript = null;
    let customRailSlot = null;
    const slottedChildren = [];

    for (const child of Array.from(this.children)) {
      if (!specScript && child.tagName === 'SCRIPT' && child.getAttribute('type') === 'application/json') {
        specScript = child;
      } else if (!customRailSlot && child.getAttribute('slot') === 'rail') {
        customRailSlot = child;
      } else {
        slottedChildren.push(child);
      }
    }

    let spec = {};
    if (specScript) {
      try {
        spec = JSON.parse(specScript.textContent);
      } catch (e) {
        this.innerHTML = `<div style="color:#ff4d4f">Invalid dc-dossier-split JSON: ${escapeHtml(e.message)}</div>`;
        return;
      }
    }

    const railWidth = this.getAttribute('rail') || spec.rail || '28%';
    const grid = document.createElement('div');
    grid.className = 'dc-dossier-split-grid';
    grid.style.gridTemplateColumns = `minmax(0, ${railWidth}) minmax(0, 1fr)`;

    const railEl = document.createElement('aside');
    railEl.className = 'dc-narrative-rail';
    railEl.setAttribute('data-export', 'shape');
    railEl.setAttribute('data-flow', 'rail');
    if (spec.railLines) railEl.setAttribute('data-lines', String(spec.railLines));

    if (customRailSlot) {
      while (customRailSlot.firstChild) {
        railEl.appendChild(customRailSlot.firstChild);
      }
    } else {
      let railHtml = '';
      if (spec.kicker) {
        railHtml += `<div class="dc-rail-kicker">${escapeHtml(spec.kicker)}</div>`;
      }
      if (spec.title) {
        railHtml += `<div class="dc-rail-title"${flowAttrs('rail-title')}>${parseInlineBold(spec.title)}</div>`;
      }
      if (Array.isArray(spec.paragraphs) && spec.paragraphs.length) {
        railHtml += `<div class="dc-rail-copy">${spec.paragraphs
          .map((p) => `<p${flowAttrs('rail-para')}>${parseInlineBold(p)}</p>`)
          .join('')}</div>`;
      } else if (typeof spec.body === 'string' && spec.body) {
        railHtml += `<div class="dc-rail-copy"><p${flowAttrs('rail-para')}>${parseInlineBold(spec.body)}</p></div>`;
      }
      if (Array.isArray(spec.bullets) && spec.bullets.length) {
        railHtml += `<ul class="dc-rail-list">${spec.bullets
          .map((b) => `<li${flowAttrs('rail-bullet')}>${parseInlineBold(b)}</li>`)
          .join('')}</ul>`;
      }
      const summary = spec.summary || spec.conclusion;
      if (summary) {
        railHtml += `<div class="dc-rail-summary-wrap">
          <div class="dc-rule" data-export="shape"></div>
          <div class="dc-rail-summary"${flowAttrs('rail-summary')}>${parseInlineBold(summary)}</div>
        </div>`;
      }
      railEl.innerHTML = railHtml;
    }

    const mainEl = document.createElement('div');
    mainEl.className = 'dc-dossier-main';
    for (const node of slottedChildren) {
      mainEl.appendChild(node);
    }

    this.innerHTML = '';
    grid.appendChild(railEl);
    grid.appendChild(mainEl);
    this.appendChild(grid);
  }
}

/* ==========================================================================
   4. <dc-card-matrix cols="3" rows="2" sync-footer="true">
   ========================================================================== */
export class DcCardMatrix extends HTMLElement {
  connectedCallback() {
    if (!this._init) {
      this._init = true;
      const { spec, error } = readDirectJsonSpec(this);
      if (error) {
        this.innerHTML = `<div style="color:#ff4d4f">Invalid dc-card-matrix JSON: ${escapeHtml(error)}</div>`;
        return;
      }
      if (!spec) return;
      this._spec = spec;
      this._render(spec);
    }
    if (this.getAttribute('sync-footer') !== 'false' && this._spec?.syncFooter !== false) {
      this._scheduleFooterSync();
    }
  }

  _render(spec) {
    const cols = Number(this.getAttribute('cols') || spec.cols) || 3;
    const rowsAttr = this.getAttribute('rows') || spec.rows;
    const items = spec.items || [];
    const rowStyle = rowsAttr && Number(rowsAttr) > 0
      ? `grid-template-rows:repeat(${Number(rowsAttr)}, minmax(0, 1fr));`
      : '';

    const cardsHtml = items
      .map((it) => {
        const bodyHtml = Array.isArray(it.body)
          ? it.body.map((p) => `<p>${parseInlineBold(p)}</p>`).join('')
          : parseInlineBold(it.body || '');
        const footerHtml = it.footer != null ? parseInlineBold(it.footer) : '';
        return `<article class="dc-dossier-card" data-export="shape">
          <div class="dc-cm-head">
            ${renderIconMarkup(it)}
            <div class="dc-cm-title" data-flow="card-title" data-lines="2" data-valign="middle">${parseInlineBold(it.title || '')}</div>
          </div>
          <div class="dc-cm-body" data-flow="card-body" data-lines="${escapeHtml(it.bodyLines || '6-8')}">${bodyHtml}</div>
          <div class="dc-sync-footer-rule" data-sync-line="footer" data-export="shape"></div>
          <div class="dc-cm-footer" data-flow="card-footer" data-lines="2">${footerHtml}</div>
        </article>`;
      })
      .join('');

    this.innerHTML = `<div class="dc-cm-grid" data-parity-group="card-matrix" style="grid-template-columns:repeat(${cols}, minmax(0, 1fr));${rowStyle}">${cardsHtml}</div>`;
  }

  _scheduleFooterSync() {
    registerReady(
      (async () => {
        if (document.fonts && document.fonts.ready) {
          try {
            await document.fonts.ready;
          } catch {
            // Ignore font readiness failures
          }
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        this.syncFooterLines();
        // Second rAF pass verifies sub-pixel layout convergence after min-height changes
        await new Promise((r) => requestAnimationFrame(r));
        this.syncFooterLines();
      })()
    );
  }

  syncFooterLines() {
    const cards = Array.from(this.querySelectorAll('.dc-dossier-card'));
    if (cards.length < 2) return;

    // Reset previous adjustments to measure natural heights cleanly
    for (const card of cards) {
      const head = card.querySelector('.dc-cm-head');
      const body = card.querySelector('.dc-cm-body');
      const footer = card.querySelector('.dc-cm-footer');
      if (head) head.style.minHeight = '';
      if (body) body.style.minHeight = '';
      if (footer) footer.style.minHeight = '';
    }

    // Group cards into visual rows (cards whose top is within 40px of row anchor)
    const rows = [];
    for (const card of cards) {
      const top = card.getBoundingClientRect().top;
      let group = rows.find((g) => Math.abs(g.top - top) < 40);
      if (!group) {
        group = { top, cards: [] };
        rows.push(group);
      }
      group.cards.push(card);
    }

    for (const row of rows) {
      if (row.cards.length < 2) continue;

      // 1. Align header heights & footer heights across the visual row
      let maxHeadH = 0;
      let maxFootH = 0;
      for (const card of row.cards) {
        const head = card.querySelector('.dc-cm-head');
        const foot = card.querySelector('.dc-cm-footer');
        if (head) maxHeadH = Math.max(maxHeadH, head.getBoundingClientRect().height);
        if (foot) maxFootH = Math.max(maxFootH, foot.getBoundingClientRect().height);
      }
      for (const card of row.cards) {
        const head = card.querySelector('.dc-cm-head');
        const foot = card.querySelector('.dc-cm-footer');
        if (head && maxHeadH > 0) head.style.minHeight = `${Math.ceil(maxHeadH)}px`;
        if (foot && maxFootH > 0) foot.style.minHeight = `${Math.ceil(maxFootH)}px`;
      }

      // 2. Measure the natural rule Y across the row and equalize body minHeight so all rules sit at the exact same Y
      const rulePositions = row.cards.map((card) => {
        const rule = card.querySelector('[data-sync-line="footer"]');
        const body = card.querySelector('.dc-cm-body');
        return {
          card,
          rule,
          body,
          ruleTop: rule ? rule.getBoundingClientRect().top : 0,
          bodyH: body ? body.getBoundingClientRect().height : 0,
        };
      });

      const targetRuleTop = Math.max(...rulePositions.map((p) => p.ruleTop));
      for (const p of rulePositions) {
        if (!p.body || !p.rule) continue;
        const delta = targetRuleTop - p.ruleTop;
        if (delta > 0.25) {
          p.body.style.minHeight = `${(p.bodyH + delta).toFixed(2)}px`;
        }
      }
    }
  }
}

/* ==========================================================================
   5. <dc-row-dossier>
   ========================================================================== */
export class DcRowDossier extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    const { spec, error } = readDirectJsonSpec(this);
    if (error) {
      this.innerHTML = `<div style="color:#ff4d4f">Invalid dc-row-dossier JSON: ${escapeHtml(error)}</div>`;
      return;
    }
    if (!spec) return;
    const items = spec.items || [];

    const rowsHtml = items
      .map((it, idx) => {
        const logoSlug = it.logoName || it.logo || null;
        const logoHtml = logoSlug
          ? `<dc-logo name="${escapeHtml(logoSlug)}" tone="${escapeHtml(it.logoTone || 'auto')}" height="${Number(
              it.logoHeight || 30
            )}" max-width="${Number(it.logoMaxWidth || 132)}"></dc-logo>`
          : it.logoImg
            ? `<img class="dc-rd-logo-img" src="${escapeHtml(it.logoImg)}" alt="${escapeHtml(it.logoText || '')}" />`
            : `<div class="dc-rd-logo-text" data-valign="middle">${escapeHtml(it.logoText || '')}</div>`;
        const badgeHtml = it.badgeText
          ? `<div class="dc-rd-badge" data-export="shape" data-valign="middle">${escapeHtml(it.badgeText)}</div>`
          : '';
        const bulletHtml = Array.isArray(it.bullet)
          ? it.bullet.map((b) => `<p>${parseInlineBold(b)}</p>`).join('')
          : parseInlineBold(it.bullet || '');

        return `${idx > 0 ? '<div class="dc-rule" data-export="shape"></div>' : ''}
        <div class="dc-rd-row">
          <div class="dc-rd-brand">${logoHtml}${badgeHtml}</div>
          <div class="dc-rd-pill${it.accent ? ' is-accent' : ''}" data-export="shape" data-valign="middle">${parseInlineBold(it.positionSummary || '')}</div>
          <div class="dc-rd-bullet" data-flow="row-bullet">${bulletHtml}</div>
        </div>`;
      })
      .join('');

    this.innerHTML = `<div class="dc-rd-list" data-parity-group="rows">
      <div class="dc-rule" data-export="shape"></div>
      ${rowsHtml}
      <div class="dc-rule" data-export="shape"></div>
    </div>`;
  }
}

/* ==========================================================================
   6. <dc-proportion-bar>
   ========================================================================== */
const PROP_COLORS = ['#1E5AA8', '#5B8FD9', '#FF0032', '#94A3B8', '#0891B2', '#D97706'];

export class DcProportionBar extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    const { spec, error } = readDirectJsonSpec(this);
    if (error) {
      this.innerHTML = `<div style="color:#ff4d4f">Invalid dc-proportion-bar JSON: ${escapeHtml(error)}</div>`;
      return;
    }
    if (!spec) return;

    const rawSegs = spec.segments || [];
    const sum = rawSegs.reduce((acc, s) => acc + Math.max(0, Number(s.share ?? s.value) || 0), 0) || 100;
    const segs = rawSegs.map((s, idx) => {
      const rawShare = Math.max(0, Number(s.share ?? s.value) || 0);
      const pct = (rawShare / sum) * 100;
      const color = s.color || (s.highlight ? 'var(--dc-accent)' : PROP_COLORS[idx % PROP_COLORS.length]);
      return { ...s, pct, color };
    });

    // Determine staggered tier for narrow segments (< 14%) to prevent horizontal label collisions
    let staggerToggle = false;
    const labelsHtml = segs
      .map((s) => {
        const isNarrow = s.pct < 14;
        const stagger = isNarrow ? (staggerToggle = !staggerToggle) : false;
        if (!isNarrow) staggerToggle = false;
        const shareStr = s.shareLabel || `${Math.round(s.pct)}%`;
        return `<div class="dc-pb-lbl-cell${stagger ? ' is-staggered' : ''}" style="flex:${s.pct.toFixed(3)} 1 0%;">
          ${stagger ? '<div class="dc-pb-leader" data-export="shape"></div>' : ''}
          <div class="dc-pb-lbl-share tabular">${escapeHtml(shareStr)}</div>
          <div class="dc-pb-lbl-name">${parseInlineBold(s.label || '')}</div>
          ${s.sub ? `<div class="dc-pb-lbl-sub">${parseInlineBold(s.sub)}</div>` : ''}
        </div>`;
      })
      .join('');

    const trackHtml = segs
      .map(
        (s) =>
          `<div class="dc-pb-seg" data-export="shape" style="flex:${s.pct.toFixed(3)} 1 0%;background:${escapeHtml(s.color)};"></div>`
      )
      .join('');

    const wrap = document.createElement('div');
    wrap.className = 'dc-pb-wrap';
    wrap.innerHTML = `<div class="dc-pb-top">
      <div class="dc-pb-summary">
        ${spec.totalLabel ? `<div class="dc-pb-total-label">${parseInlineBold(spec.totalLabel)}</div>` : ''}
        <div class="dc-pb-total-val tabular">${escapeHtml(spec.totalValue ?? '')}</div>
        ${spec.totalNote ? `<div class="dc-pb-total-note">${parseInlineBold(spec.totalNote)}</div>` : ''}
      </div>
      <div class="dc-pb-chart">
        <div class="dc-pb-track">${trackHtml}</div>
        <div class="dc-pb-labels">${labelsHtml}</div>
      </div>
    </div>`;

    if (spec.breakdown) {
      const bdHost = document.createElement('div');
      bdHost.className = 'dc-pb-breakdown';
      const tbl = document.createElement('dc-table');
      tbl.setAttribute('variant', 'editorial');
      const sc = document.createElement('script');
      sc.type = 'application/json';
      sc.textContent = JSON.stringify({ variant: 'editorial', ...spec.breakdown });
      tbl.appendChild(sc);
      bdHost.appendChild(tbl);
      wrap.appendChild(bdHost);
    }

    this.innerHTML = '';
    this.appendChild(wrap);
  }
}

/* ==========================================================================
   7. <dc-scenario-range>
   ========================================================================== */
export class DcScenarioRange extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    const { spec, error } = readDirectJsonSpec(this);
    if (error) {
      this.innerHTML = `<div style="color:#ff4d4f">Invalid dc-scenario-range JSON: ${escapeHtml(error)}</div>`;
      return;
    }
    if (!spec) return;

    const variant = this.getAttribute('variant') || spec.variant || 'hero';
    const items = Array.isArray(spec.items) && spec.items.length
      ? spec.items
      : [
          {
            label: spec.label || '',
            sub: spec.subtitle || '',
            low: spec.low,
            base: spec.base,
            high: spec.high,
            lowLabel: spec.lowLabel,
            baseLabel: spec.baseLabel,
            highLabel: spec.highLabel,
            accentColor: spec.accentColor,
          },
        ];

    const allNums = items.flatMap((it) =>
      [it.low, it.base, it.high].filter((v) => v != null && Number.isFinite(Number(v))).map(Number)
    );
    if (spec.zeroLine) allNums.push(0);
    const dataMin = Math.min(...allNums, 0);
    const dataMax = Math.max(...allNums, 1);
    const spanPad = (dataMax - dataMin) * 0.08 || 1;
    const min = spec.min != null ? Number(spec.min) : dataMin - spanPad;
    const max = spec.max != null ? Number(spec.max) : dataMax + spanPad;
    const range = max - min || 1;
    const toPct = (v) => Math.max(0, Math.min(100, ((Number(v) - min) / range) * 100));

    const clampTransform = (pct) => {
      if (pct < 10) return 'translateX(0%)';
      if (pct > 90) return 'translateX(-100%)';
      return 'translateX(-50%)';
    };

    const zeroHtml =
      spec.zeroLine && min < 0 && max > 0
        ? (() => {
            const zp = toPct(0);
            return `<div class="dc-sr-zero" data-export="shape" style="left:${zp.toFixed(2)}%;"></div>
              <div class="dc-sr-zero-lbl tabular" style="left:${zp.toFixed(2)}%;">0</div>`;
          })()
        : '';

    const rowsHtml = items
      .map((it, idx) => {
        const lowP = toPct(it.low);
        const highP = toPct(it.high);
        const leftP = Math.min(lowP, highP);
        const widthP = Math.max(1.5, Math.abs(highP - lowP));
        const hasBase = it.base != null && Number.isFinite(Number(it.base));
        const baseP = hasBase ? toPct(it.base) : null;
        const barCol = it.accentColor || spec.accentColor || 'var(--dc-accent)';

        const lowLbl = it.lowLabel ?? String(it.low ?? '');
        const highLbl = it.highLabel ?? String(it.high ?? '');
        const baseLbl = it.baseLabel ?? (hasBase ? String(it.base) : '');

        const metaHtml =
          it.label || it.sub
            ? `<div class="dc-sr-row-meta">
                ${it.label ? `<div class="dc-sr-row-label">${parseInlineBold(it.label)}</div>` : ''}
                ${it.sub ? `<div class="dc-sr-row-sub">${parseInlineBold(it.sub)}</div>` : ''}
              </div>`
            : '';

        return `${variant === 'table-list' && idx > 0 ? '<div class="dc-rule" data-export="shape"></div>' : ''}
        <div class="dc-sr-row">
          ${metaHtml}
          <div class="dc-sr-canvas">
            <div class="dc-sr-track" data-export="shape"></div>
            ${zeroHtml}
            <div class="dc-sr-bar" data-export="shape" style="left:${leftP.toFixed(2)}%;width:${widthP.toFixed(2)}%;background:${escapeHtml(barCol)};"></div>
            <div class="dc-sr-dot" data-export="shape" data-shape="ellipse" style="left:${lowP.toFixed(2)}%;background:${escapeHtml(barCol)};"></div>
            <div class="dc-sr-dot" data-export="shape" data-shape="ellipse" style="left:${highP.toFixed(2)}%;background:${escapeHtml(barCol)};"></div>
            ${hasBase ? `<div class="dc-sr-dot is-base" data-export="shape" data-shape="ellipse" style="left:${baseP.toFixed(2)}%;"></div>` : ''}
            <div class="dc-sr-lbl is-low tabular" style="left:${lowP.toFixed(2)}%;transform:${clampTransform(lowP)};">${escapeHtml(lowLbl)}</div>
            <div class="dc-sr-lbl is-high tabular" style="left:${highP.toFixed(2)}%;transform:${clampTransform(highP)};">${escapeHtml(highLbl)}</div>
            ${hasBase ? `<div class="dc-sr-lbl is-base tabular" style="left:${baseP.toFixed(2)}%;transform:${clampTransform(baseP)};">${escapeHtml(baseLbl)}</div>` : ''}
          </div>
        </div>`;
      })
      .join('');

    const headHtml =
      spec.title || spec.unit
        ? `<div class="dc-sr-head">
            <div class="dc-sr-title">${parseInlineBold(spec.title || '')}</div>
            ${spec.unit ? `<div class="dc-sr-unit">${escapeHtml(spec.unit)}</div>` : ''}
          </div>`
        : '';

    this.innerHTML = `<div class="dc-sr-wrap is-${escapeHtml(variant)}">${headHtml}${rowsHtml}</div>`;
  }
}

/* ==========================================================================
   8. <dc-formula-chain>
   ========================================================================== */
export class DcFormulaChain extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    const { spec, error } = readDirectJsonSpec(this);
    if (error) {
      this.innerHTML = `<div style="color:#ff4d4f">Invalid dc-formula-chain JSON: ${escapeHtml(error)}</div>`;
      return;
    }
    if (!spec) return;

    const rowSpec = Array.isArray(spec.rows) && spec.rows.length > 0 ? spec.rows[0] : null;
    const terms = spec.terms || rowSpec?.terms || [];
    const result = spec.result || rowSpec?.result || null;
    const subtitle = spec.subtitle ?? spec.sub ?? '';

    const renderBasis = (item) => {
      const text = item.basis || '';
      if (!text) return '';
      if (item.href) {
        return `<a href="${escapeHtml(item.href)}">${escapeHtml(text)}</a>`;
      }
      return parseInlineBold(text);
    };

    const headHtml =
      spec.title || subtitle
        ? `<div class="dc-fc-head">
            <div class="dc-fc-title">${parseInlineBold(spec.title || '')}</div>
            ${subtitle ? `<div class="dc-fc-sub">${parseInlineBold(subtitle)}</div>` : ''}
          </div>`
        : '';

    const termsHtml = terms
      .map(
        (t, idx) => `${idx > 0 ? '<div class="dc-rule" data-export="shape"></div>' : ''}
        <div class="dc-fc-row">
          <div class="dc-fc-op tabular" data-valign="middle">${escapeHtml(t.op || '')}</div>
          <div class="dc-fc-val tabular" data-valign="middle">${escapeHtml(t.val ?? '')}</div>
          <div class="dc-fc-label" data-valign="middle">${parseInlineBold(t.label || '')}</div>
          <div class="dc-fc-basis" data-valign="middle">${renderBasis(t)}</div>
        </div>`
      )
      .join('');

    const resultHtml = result
      ? `<div class="${result.accent !== false ? 'dc-fc-rule-accent' : 'dc-rule'}" data-export="shape"></div>
        <div class="dc-fc-row is-result${result.accent !== false ? ' is-accent' : ''}"${result.accent !== false ? ' data-export="shape"' : ''}>
          <div class="dc-fc-op tabular" data-valign="middle">${escapeHtml(result.op || '=')}</div>
          <div class="dc-fc-val tabular" data-valign="middle">${escapeHtml(result.val ?? '')}</div>
          <div class="dc-fc-label" data-valign="middle">${parseInlineBold(result.label || '')}</div>
          <div class="dc-fc-basis" data-valign="middle">${renderBasis(result)}</div>
        </div>`
      : '';

    this.innerHTML = `<div class="dc-fc-wrap">
      ${headHtml}
      <div class="dc-rule" data-export="shape"></div>
      ${termsHtml}
      ${resultHtml}
    </div>`;
  }
}

export function registerDossierComponents() {
  const defs = [
    ['dc-kpi-strip', DcKpiStrip],
    ['dc-findings-grid', DcFindingsGrid],
    ['dc-dossier-split', DcDossierSplit],
    ['dc-card-matrix', DcCardMatrix],
    ['dc-row-dossier', DcRowDossier],
    ['dc-proportion-bar', DcProportionBar],
    ['dc-scenario-range', DcScenarioRange],
    ['dc-formula-chain', DcFormulaChain],
  ];
  for (const [tag, cls] of defs) {
    if (!customElements.get(tag)) {
      customElements.define(tag, cls);
    }
  }
}
