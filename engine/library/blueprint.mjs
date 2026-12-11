import fs from 'node:fs/promises';
import { loadKnowledgeStore } from './store.mjs';

const DENSITY_WEIGHT = {
  sculptural: 1,
  editorial: 2,
  structured: 3,
  dossier: 4,
  'deep-dossier': 5,
  sheet: 4,
};

function parseFTrack(trackRaw, isRu) {
  const m = String(trackRaw).match(/^(\d+):([^[\]]+)(?:\[([^\]]+)\])?$/);
  if (!m) return null;
  const span = Number(m[1]);
  const slotName = m[2];
  const mods = m[3] ? m[3].split(',').map((s) => s.trim()) : [];
  return { span, slotName, mods, isRu };
}

function expandFBand(bandRaw, isRu) {
  const trimmed = String(bandRaw).trim();
  const rep = trimmed.match(/^(\d+)x\((.+)\)$/);
  if (rep) {
    const count = Number(rep[1]);
    const inner = parseFTrack(rep[2], isRu);
    if (!inner) return [];
    return Array.from({ length: count }, (_, idx) => ({ ...inner, repIndex: idx + 1 }));
  }
  const tracks = [];
  for (const part of trimmed.split(/\+(?=\d+:|\d+x\()/)) {
    const p = parseFTrack(part.trim(), isRu);
    if (p) tracks.push(p);
  }
  return tracks;
}

function renderSlotContent(slotName, mods, isRu, idx = 1) {
  const s = slotName.toLowerCase();
  if (s.includes('rail') && !s.includes('rows')) {
    return isRu
      ? `<strong>Вывод / решение:</strong> зафиксируйте конкретный управленческий шаг или ориентир с измеримым эффектом.`
      : `<strong>Decision / takeaway:</strong> state one crisp action item or verified target backed by slide numbers.`;
  }
  if (s.includes('chart') || s.includes('waterfall') || s.includes('propbar')) {
    if (s.includes('propbar')) {
      return `<dc-proportion-bar data-stretch="rows"><script type="application/json">{"totalLabel":"100% Mix","segments":[{"label":"Core","value":52},{"label":"Growth","value":31},{"label":"New","value":17}]}</script></dc-proportion-bar>`;
    }
    const cType = s.includes('waterfall') ? 'waterfall' : 'bar';
    return `<dc-chart type="${cType}" data-stretch="chart" style="width:100%; height:100%;"><script type="application/json">{"type":"${cType}","title":"{{chart_title_${idx}}}","unit":"${isRu ? 'млн ₽' : '$M'}","categories":["Q1","Q2","Q3","Q4"],"series":[{"name":"Core","values":[12,18,27,41]}],"highlightIndices":[3]}</script></dc-chart>`;
  }
  if (s.includes('table') || s.includes('matrix') || s.includes('qarows') || s.includes('actiontable')) {
    return `<dc-table data-stretch="rows"><script type="application/json">{"columns":["${isRu ? 'Показатель' : 'Metric'}","2025","2026","${isRu ? 'Эффект' : 'Impact'}"],"rows":[["${isRu ? 'Сегмент А' : 'Segment A'}","140","215","+54%"],["${isRu ? 'Сегмент Б' : 'Segment B'}","88","132","+50%"]]}</script></dc-table>`;
  }
  if (s.includes('findings')) {
    return `<dc-findings-grid data-autofit-stretch="findings"><script type="application/json">{"cols":1,"items":[{"title":"0${idx}. ${isRu ? 'Якорный тезис' : 'Key takeaway'}","body":"${isRu ? 'Конкретный факт с цифрой и причинно-следственной связью.' : 'Concrete metric-backed conclusion with causal proof.'}"}]}</script></dc-findings-grid>`;
  }
  if (s.includes('formula')) {
    return `<dc-formula-chain data-stretch="rows"><script type="application/json">{"nodes":[{"label":"TAM","value":"100"},{"op":"×","label":"SAM","value":"40%"},{"op":"=","label":"SOM","value":"40","accent":true}]}</script></dc-formula-chain>`;
  }
  if (s.includes('quad')) {
    return `<div class="dc-quad-xy"><div><strong>Q2</strong><p>{{quad_q2}}</p></div><div><strong>Q1 ★</strong><p>{{quad_q1}}</p></div><div><strong>Q3</strong><p>{{quad_q3}}</p></div><div><strong>Q4</strong><p>{{quad_q4}}</p></div></div>`;
  }
  if (s.includes('funnel')) {
    return `<div class="dc-funnel"><div class="dc-funnel-step" style="width:100%"><span>Step 1</span><strong>100%</strong></div><div class="dc-funnel-step" style="width:74%"><span>Step 2</span><strong>48%</strong></div><div class="dc-funnel-step" style="width:52%"><span>Step 3</span><strong>21%</strong></div></div>`;
  }
  if (s.includes('swimlane')) {
    return `<div class="dc-swimlane"><strong>Stream A</strong><div>Q1</div><div>Q2</div><div>Q3</div><div>Q4</div></div>`;
  }
  if (s.includes('code')) {
    return `<div class="dc-code-panel">POST /v2/deploy { region: "eu-central", zeroCopy: true }</div>`;
  }
  if (s.includes('desktopframe') || s.includes('phone') || s.includes('screen')) {
    return `<div class="dc-device-frame"><strong>UI Preview</strong><p class="dc-muted">{{ui_callout_${idx}}}</p></div>`;
  }
  if (s.includes('kpi') || s.includes('heronum') || s.includes('score') || s.includes('northstar') || s.includes('bignum') || s.includes('askhero')) {
    return `<div class="dc-kpi-num">${s.includes('bignum') ? '01' : '+42%'}</div><p><strong>${isRu ? 'Ключевой драйвер:' : 'Core driver:'}</strong> {{kpi_note_${idx}}}</p>`;
  }
  if (s.includes('stack') || s.includes('rows') || s.includes('list') || s.includes('steps') || s.includes('layers') || s.includes('legend')) {
    return `<div class="dc-hairline-stack"><div><strong>${isRu ? 'Пункт 1:' : 'Point 1:'}</strong> {{item_${idx}_a}}</div><div><strong>${isRu ? 'Пункт 2:' : 'Point 2:'}</strong> {{item_${idx}_b}}</div><div><strong>${isRu ? 'Пункт 3:' : 'Point 3:'}</strong> {{item_${idx}_c}}</div></div>`;
  }
  return `<h3>{{block_title_${idx}}}</h3><p>{{body_${idx}}}</p>`;
}

export function compilePatternSkeleton(pattern, lang = 'en') {
  const isRu = String(lang).toLowerCase().startsWith('ru');
  const density = (pattern.densities && pattern.densities[0]) || 'structured';
  const scale = String(pattern.scaleRange || 'T3').split('-')[0];
  const isCover = pattern.category === 'cover';
  const isDivider = pattern.category === 'divider';
  const isClosing = pattern.id === 'CL05' || pattern.id === 'CL06' || pattern.id === 'CL07';
  const slideKind = isCover ? 'cover' : isDivider ? 'divider' : isClosing ? 'closing' : 'content';

  const headerHtml = isCover || isDivider
    ? ''
    : `  <header class="dc-header">\n    <div class="dc-eyebrow">{{section_eyebrow}}</div>\n    <h2 class="dc-title">${isRu ? '{{Вердикт заголовка: факт + цифра}}' : '{{Action headline verdict with key metric}}'}</h2>\n  </header>\n`;

  const footerHtml = isCover || isDivider
    ? ''
    : `  <footer class="dc-footer" data-role="footnote">${isRu ? 'Источник: расчёт / модель, 2026 г.' : 'Source: Internal analysis, 2026.'}</footer>\n`;

  let bodyHtml = '';
  if (pattern.grid === 'G8' || pattern.grid === 'G12') {
    const rows = pattern.grid === 'G12' ? 12 : 8;
    const zones = pattern.geometry.split(/\+(?=\d+:\d+,\d+:\d+=)/).map((z, idx) => {
      const m = z.trim().match(/^(\d+):(\d+),(\d+):(\d+)=([^[\]]+)(?:\[([^\]]+)\])?$/);
      if (!m) return '';
      const [, c, cs, r, rs, slot, modsRaw] = m;
      const mods = modsRaw ? modsRaw.split(',') : [];
      const cls = ['dc-zone'];
      if (mods.includes('sf')) cls.push('dc-dossier-card');
      if (mods.includes('inv')) cls.push('is-accent-zone');
      if (mods.includes('ps')) cls.push('dc-editorial-pause');
      const inner = mods.includes('ps') ? '' : renderSlotContent(slot, mods, isRu, idx + 1);
      return `    <div class="${cls.join(' ')}" data-col="${c}" data-col-span="${cs}" data-row="${r}" data-row-span="${rs}">${inner}</div>`;
    });
    bodyHtml = `  <div class="dc-body">\n    <div class="dc-grid" data-cols="12" data-rows="${rows}">\n${zones.filter(Boolean).join('\n')}\n    </div>\n  </div>\n`;
  } else {
    const fieldMod =
      pattern.grid === 'Ff' ? ' dc-field--full' :
      pattern.grid === 'F2' ? ' dc-field--rows-2' :
      pattern.grid === 'F62' ? ' dc-field--62-38' :
      pattern.grid === 'F68' ? ' dc-field--68-32' :
      pattern.grid === 'F32' ? ' dc-field--32-68' :
      pattern.grid === 'Faf' ? ' dc-field--auto-fill' :
      pattern.grid === 'Fafa' ? ' dc-field--auto-fill-auto' : '';
    const bands = pattern.geometry.split('/');
    const bandBlocks = [];
    let slotCounter = 1;
    for (const band of bands) {
      const tracks = expandFBand(band, isRu);
      for (const tr of tracks) {
        if (tr.span === 12 && tr.slotName === 'rail') {
          bandBlocks.push(`    <div class="dc-rail-bottom">${renderSlotContent('rail', tr.mods, isRu, slotCounter++)}</div>`);
          continue;
        }
        const cls = [];
        if (tr.mods.includes('sf')) cls.push('dc-narrative-rail');
        if (tr.mods.includes('inv')) cls.push('is-accent-zone');
        if (tr.mods.includes('v')) cls.push('dc-guide-v');
        if (tr.mods.includes('t')) cls.push('dc-guide-top');
        if (tr.mods.includes('b')) cls.push('dc-guide-bottom');
        if (tr.mods.includes('h')) cls.push('dc-hairline-stack');
        const attrs = [`data-span="${tr.span}"`];
        if (tr.mods.includes('st') && tr.slotName.includes('chart')) attrs.push('data-stretch="chart"');
        else if (tr.mods.includes('st')) attrs.push('data-stretch="rows"');
        if (cls.length) attrs.push(`class="${cls.join(' ')}"`);
        bandBlocks.push(`    <div ${attrs.join(' ')}>${renderSlotContent(tr.slotName, tr.mods, isRu, slotCounter++)}</div>`);
      }
    }
    bodyHtml = `  <div class="dc-field${fieldMod}">\n${bandBlocks.join('\n')}\n  </div>\n`;
  }

  return `<section class="dc-slide" data-slide-kind="${slideKind}" data-topology="${pattern.topo.toLowerCase()}" data-pattern="${pattern.id}" data-density="${density}" data-scale="${scale}">\n${headerHtml}${bodyHtml}${footerHtml}  <aside data-notes>${isRu ? 'Тезисы спикера и ключевые цифры слайда.' : 'Speaker notes and supporting evidence.'}</aside>\n</section>`;
}

export function computeDmi(slidesMeta = []) {
  const N = slidesMeta.length;
  if (N < 2) {
    return {
      dmi: 0,
      status: 'PASS',
      components: { pAdj: 0, pReuse: 0, pDens: 0, pPole: 0, pDom: 0 },
      normalizedEntropy: 1,
    };
  }

  let sameId = 0;
  let sameTopo = 0;
  let sameColSig = 0;
  for (let i = 1; i < N; i++) {
    const cur = slidesMeta[i];
    const prev = slidesMeta[i - 1];
    if (cur.id && prev.id && cur.id === prev.id) sameId++;
    if (cur.topo && prev.topo && cur.topo === prev.topo) sameTopo++;
    if (cur.colSig && prev.colSig && cur.colSig === prev.colSig && cur.colSig !== '12') sameColSig++;
  }
  const pAdj = Math.min(1, (1.0 * sameId + 0.7 * sameTopo + 0.5 * sameColSig) / (N - 1));

  const content = slidesMeta.filter((s) => s.category !== 'cover' && s.category !== 'divider');
  const Nc = Math.max(1, content.length);
  const uniqueIds = new Set(content.map((s) => s.id || s.geomSig || s.topo)).size;
  const pReuse = Math.max(0, 1 - uniqueIds / Math.min(Nc, 14));

  // Shannon normalized entropy across signatures/topologies
  const sigCounts = new Map();
  for (const s of content) {
    const key = s.geomSig || `${s.topo}|${s.colSig}|${s.dom}`;
    sigCounts.set(key, (sigCounts.get(key) || 0) + 1);
  }
  let h = 0;
  for (const cnt of sigCounts.values()) {
    const p = cnt / Nc;
    if (p > 0) h -= p * Math.log2(p);
  }
  const normalizedEntropy = Nc > 1 ? h / Math.log2(Nc) : 1;

  // Density variance + heavy runs
  const weights = content.map((s) => Number(s.weight) || DENSITY_WEIGHT[s.density] || 3);
  const meanW = weights.reduce((a, b) => a + b, 0) / weights.length;
  const stdW = Math.sqrt(weights.reduce((a, w) => a + (w - meanW) ** 2, 0) / weights.length);
  let heavyRuns = 0;
  let run = 0;
  for (const w of weights) {
    if (w >= 4) {
      run++;
      if (run === 3) heavyRuns++;
    } else {
      run = 0;
    }
  }
  const pDens = N < 4 ? 0 : Math.min(1, 0.5 * (heavyRuns / Math.max(1, N / 4)) + 0.5 * Math.max(0, (0.8 - stdW) / 0.8));

  // Polarity variety
  const poles = slidesMeta.map((s) => s.pole || 'L');
  const uniquePoles = new Set(poles).size;
  let overflowPoleSlides = 0;
  let pRun = 1;
  for (let i = 1; i < poles.length; i++) {
    if (poles[i] === poles[i - 1]) {
      pRun++;
      if (pRun > 5) overflowPoleSlides++;
    } else {
      pRun = 1;
    }
  }
  const pPole = Math.min(1, overflowPoleSlides / N + (uniquePoles === 1 && N >= 5 ? 0.4 : 0));

  // Dominant media skew
  const domCounts = new Map();
  let tripleDomRuns = 0;
  for (let i = 0; i < content.length; i++) {
    const d = content[i].dom || 'TEXT';
    domCounts.set(d, (domCounts.get(d) || 0) + 1);
    if (i >= 2 && content[i].dom === content[i - 1].dom && content[i].dom === content[i - 2].dom) {
      tripleDomRuns++;
    }
  }
  const maxDomShare = Math.max(...domCounts.values(), 0) / Nc;
  const pDom = Math.min(1, Math.max(0, (maxDomShare - 0.45) / 0.35) + 0.25 * tripleDomRuns);

  const dmi = Math.round(100 * (0.3 * pAdj + 0.2 * pReuse + 0.2 * pDens + 0.15 * pPole + 0.15 * pDom));
  const status = dmi <= 35 ? 'PASS' : dmi <= 50 ? 'WARN' : 'ERROR';

  return {
    dmi,
    status,
    normalizedEntropy: Number(normalizedEntropy.toFixed(3)),
    stdDensityWeight: Number(stdW.toFixed(2)),
    components: {
      pAdj: Number(pAdj.toFixed(3)),
      pReuse: Number(pReuse.toFixed(3)),
      pDens: Number(pDens.toFixed(3)),
      pPole: Number(pPole.toFixed(3)),
      pDom: Number(pDom.toFixed(3)),
    },
  };
}

function normalizeRoleToCategory(roleRaw) {
  const r = String(roleRaw || '').toLowerCase();
  if (/cover|title|opener|agenda/.test(r)) return 'cover';
  if (/divider|break|chapter/.test(r)) return 'divider';
  if (/statement|manifesto|quote|thesis/.test(r)) return 'statement';
  if (/kpi|metric|north/.test(r)) return 'kpi';
  if (/data|chart|evidence|traction|waterfall|market/.test(r)) return 'evidence';
  if (/compar|versus|scenario|before|pros|risk/.test(r)) return 'comparison';
  if (/process|time|road|funnel|phase|gantt|swim/.test(r)) return 'timeline';
  if (/arch|system|eco|flywheel|flow|api|code/.test(r)) return 'architecture';
  if (/matrix|quad|2x2|heat|venn|tam|pillar/.test(r)) return 'matrix';
  if (/dossier|memo|find|longread|objection|qa/.test(r)) return 'dossier';
  if (/show|product|device|bento|ui|demo/.test(r)) return 'showcase';
  if (/econ|pric|pnl|tier|fund|sens|monet/.test(r)) return 'economics';
  if (/team|logo|case|clos|ask|sign/.test(r)) return 'closing';
  return null;
}

export async function runBlueprint(opts = {}) {
  const store = await loadKnowledgeStore();
  const lang = String(opts.lang || 'en').toLowerCase();
  const isRu = lang.startsWith('ru');
  const k = Math.max(1, Math.min(5, Number(opts.k || 2)));
  const avoidSigs = new Set(
    String(opts.avoidSigs || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

  // Plan-wide mode (--plan path/to/deck.plan.json)
  if (opts.plan) {
    const planJson = JSON.parse(await fs.readFile(opts.plan, 'utf8'));
    const slideSpecs = Array.isArray(planJson.slides) ? planJson.slides : planJson;
    const assigned = [];
    const sequenceMeta = [];

    for (let i = 0; i < slideSpecs.length; i++) {
      const spec = slideSpecs[i] || {};
      const cat = normalizeRoleToCategory(spec.role || spec.category);
      const targetDensity = spec.densityTier || spec.density || (i === 0 ? 'sculptural' : 'structured');

      let pool = store.patterns.filter((p) => {
        if (isRu && p.ruSafe === false) return false;
        if (avoidSigs.has(p.topo) || avoidSigs.has(p.id)) return false;
        return true;
      });

      const prev1 = sequenceMeta[i - 1] || null;
      const prev2 = sequenceMeta[i - 2] || null;
      const recentIds = new Set(sequenceMeta.slice(-4).map((m) => m.id));

      const ranked = pool
        .map((p) => {
          let score = 0;
          if (cat && p.category === cat) score += 40;
          if ((p.densities || []).includes(targetDensity)) score += 18;
          if (recentIds.has(p.id)) score -= 80;
          if (prev1 && p.topo === prev1.topo) score -= 50;
          if (prev1 && p.colSig === prev1.colSig && p.colSig !== '12') score -= 35;
          if (prev1 && prev2 && p.dom === prev1.dom && p.dom === prev2.dom) score -= 45;
          if (spec.dom && p.dom === spec.dom) score += 20;
          // Density breathing: encourage sculptural/editorial after two heavy dossier slides
          const w1 = prev1 ? DENSITY_WEIGHT[prev1.density] || 3 : 2;
          const w2 = prev2 ? DENSITY_WEIGHT[prev2.density] || 3 : 2;
          const curW = DENSITY_WEIGHT[p.densities?.[0] || 'structured'] || 3;
          if (w1 >= 4 && w2 >= 4 && curW <= 2) score += 28;
          return { p, score };
        })
        .sort((a, b) => b.score - a.score);

      const primary = ranked[0]?.p || store.patterns[0];
      const alt = ranked.find((r) => r.p.id !== primary.id && r.p.topo !== primary.topo)?.p || ranked[1]?.p || primary;

      const pole = spec.pole || ((primary.poles && primary.poles[0]) || 'L');
      const densUsed = primary.densities?.[0] || targetDensity;
      sequenceMeta.push({
        id: primary.id,
        category: primary.category,
        topo: primary.topo,
        colSig: primary.colSig,
        dom: primary.dom,
        density: densUsed,
        weight: DENSITY_WEIGHT[densUsed] || 3,
        pole,
      });

      assigned.push({
        slide: spec.slide || i + 1,
        role: spec.role || primary.category,
        recommended: {
          id: primary.id,
          name: primary.name,
          dgs: primary.dgs,
          topo: primary.topo,
          colSig: primary.colSig,
          dom: primary.dom,
          wordBudget: isRu ? primary.ruWords : primary.enWords,
          asciiMap: primary.asciiMap,
          skeleton: compilePatternSkeleton(primary, lang),
        },
        alternative: {
          id: alt.id,
          name: alt.name,
          dgs: alt.dgs,
          topo: alt.topo,
          colSig: alt.colSig,
          asciiMap: alt.asciiMap,
        },
      });
    }

    const cadence = computeDmi(sequenceMeta);
    return {
      mode: 'plan',
      lang,
      world: opts.world || planJson.world || null,
      slideCount: assigned.length,
      cadence,
      slides: assigned,
    };
  }

  // Single-slide lookup mode
  const cat = normalizeRoleToCategory(opts.role || '');
  const density = opts.density || null;
  const filtered = store.patterns.filter((p) => {
    if (isRu && p.ruSafe === false) return false;
    if (cat && p.category !== cat) return false;
    if (density && !(p.densities || []).includes(density)) return false;
    if (avoidSigs.has(p.topo) || avoidSigs.has(p.colSig) || avoidSigs.has(p.id)) return false;
    return true;
  });

  const pool = filtered.length > 0 ? filtered : store.patterns.filter((p) => !isRu || p.ruSafe !== false);
  const picks = [];
  for (const candidate of pool) {
    if (picks.length === 0 || !picks.some((pk) => pk.topo === candidate.topo)) {
      picks.push(candidate);
    }
    if (picks.length >= k) break;
  }
  while (picks.length < Math.min(k, pool.length)) {
    const next = pool.find((c) => !picks.includes(c));
    if (!next) break;
    picks.push(next);
  }

  return {
    mode: 'single',
    lang,
    role: opts.role || 'any',
    density: density || 'any',
    matches: picks.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      dgs: p.dgs,
      topo: p.topo,
      colSig: p.colSig,
      dom: p.dom,
      wordBudget: isRu ? p.ruWords : p.enWords,
      whenToUse: p.whenToUse,
      asciiMap: p.asciiMap,
      skeleton: compilePatternSkeleton(p, lang),
    })),
  };
}
