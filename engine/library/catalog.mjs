import fs from 'node:fs/promises';
import path from 'node:path';
import {
  apcaContrast,
  getUserLibraryDir,
  validateWorldGenome,
} from '../compiler/resolve-world.mjs';
import { compilePatternSkeleton } from './blueprint.mjs';
import { loadKnowledgeStore, readBuildHistory } from './store.mjs';

export async function listWorlds(opts = {}) {
  const store = await loadKnowledgeStore();
  const genreFilter = opts.genre ? String(opts.genre).toLowerCase() : null;
  const toneFilter = opts.tone ? String(opts.tone).toLowerCase() : null;
  const lang = opts.lang ? String(opts.lang).toLowerCase() : 'en';

  const items = store.worldsMeta.worlds
    .filter((w) => {
      if (genreFilter && !(w.genres || []).some((g) => g.toLowerCase().includes(genreFilter))) return false;
      if (toneFilter && w.polarity !== toneFilter) return false;
      if (lang.startsWith('ru')) {
        const chk = validateWorldGenome(w, store.worldsMeta, store.fontsMeta, { lang });
        if (!chk.ok) return false;
      }
      return true;
    })
    .map((w) => ({
      id: w.id,
      name: w.name,
      group: w.group,
      basePack: w.basePack,
      polarity: w.polarity,
      chromeGrammar: w.chromeGrammar,
      coverSignature: w.coverSignature,
      fonts: w.fonts,
      palette: { bg: w.palette.bg, fg: w.palette.fg, accent: w.palette.accent, accent2: w.palette.accent2 },
      genres: w.genres,
    }));

  return { count: items.length, worlds: items };
}

export async function libraryStats() {
  const store = await loadKnowledgeStore();
  const history = await readBuildHistory(100);
  const byCategory = {};
  for (const p of store.patterns) {
    byCategory[p.category] = (byCategory[p.category] || 0) + 1;
  }
  const byGroup = {};
  for (const w of store.worldsMeta.worlds) {
    byGroup[w.group || 'custom'] = (byGroup[w.group || 'custom'] || 0) + 1;
  }
  return {
    userLibraryDir: getUserLibraryDir(),
    counts: {
      worlds: store.worldsMeta.worlds.length,
      patterns: store.patterns.length,
      rhythms: store.rhythms.length,
      chartRecipes: store.charts.length,
      fonts: Object.keys(store.fontsMeta.fonts).length,
      historyEntries: history.length,
    },
    worldsByGroup: byGroup,
    patternsByCategory: byCategory,
  };
}

export async function librarySearch(opts = {}) {
  const store = await loadKnowledgeStore();
  const q = String(opts.query || '').toLowerCase().trim();
  const terms = q.split(/\s+/).filter(Boolean);
  const lang = String(opts.lang || 'en').toLowerCase();
  const typeFilter = String(opts.type || 'all').toLowerCase();

  const scoreItem = (blob) => {
    if (!terms.length) return 1;
    const text = blob.toLowerCase();
    let hits = 0;
    for (const t of terms) {
      if (text.includes(t)) hits++;
    }
    return hits / terms.length;
  };

  const results = { query: opts.query || '', worlds: [], patterns: [], charts: [], rhythms: [] };

  if (typeFilter === 'all' || typeFilter === 'worlds') {
    results.worlds = store.worldsMeta.worlds
      .map((w) => ({
        item: { id: w.id, name: w.name, polarity: w.polarity, genres: w.genres, fonts: w.fonts, accent: w.palette.accent },
        score: scoreItem(`${w.id} ${w.name} ${(w.genres || []).join(' ')} ${(w.references || []).join(' ')} ${w.surfaceMaterial}`),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((x) => x.item);
  }

  if (typeFilter === 'all' || typeFilter === 'patterns' || typeFilter === 'blueprints') {
    results.patterns = store.patterns
      .filter((p) => !lang.startsWith('ru') || p.ruSafe !== false)
      .map((p) => ({
        item: { id: p.id, name: p.name, category: p.category, dgs: p.dgs, whenToUse: p.whenToUse, asciiMap: p.asciiMap },
        score: scoreItem(`${p.id} ${p.name} ${p.category} ${p.whenToUse} ${p.dom} ${p.topo}`),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map((x) => x.item);
  }

  if (typeFilter === 'all' || typeFilter === 'charts') {
    results.charts = store.charts
      .map((c) => ({
        item: c,
        score: scoreItem(`${c.id} ${c.family} ${c.component} ${(c.bestFor || []).join(' ')}`),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((x) => x.item);
  }

  if (typeFilter === 'all' || typeFilter === 'rhythms') {
    results.rhythms = store.rhythms
      .map((r) => ({
        item: r,
        score: scoreItem(`${r.id} ${r.label} ${(r.genres || []).join(' ')} ${r.polarityProfile}`),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((x) => x.item);
  }

  return results;
}

export async function libraryVerify(opts = {}) {
  const store = await loadKnowledgeStore();
  const checkWorlds = opts.worlds !== false;
  const checkBlueprints = opts.blueprints !== false;
  const langs = String(opts.lang || 'en,ru')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const errors = [];
  const warnings = [];
  let checkedWorlds = 0;
  let checkedPatterns = 0;

  if (checkWorlds) {
    const seenIds = new Set();
    for (const w of store.worldsMeta.worlds) {
      checkedWorlds++;
      if (seenIds.has(w.id)) errors.push(`Duplicate world ID: ${w.id}`);
      seenIds.add(w.id);
      for (const l of langs) {
        const res = validateWorldGenome(w, store.worldsMeta, store.fontsMeta, { lang: l });
        for (const e of res.errors) errors.push(`World ${w.id} (${l}): ${e}`);
        for (const warn of res.warnings) warnings.push(`World ${w.id} (${l}): ${warn}`);
      }
      if (!Array.isArray(w.palette?.chartScale) || w.palette.chartScale.length < 4) {
        errors.push(`World ${w.id}: missing chartScale[4..6]`);
      }
      const lcFg = Math.abs(apcaContrast(w.palette.fg, w.palette.bg));
      if (lcFg < 80) errors.push(`World ${w.id}: APCA fg/bg ${lcFg.toFixed(1)} < 80`);
    }
  }

  if (checkBlueprints) {
    const seenPat = new Set();
    for (const p of store.patterns) {
      checkedPatterns++;
      if (seenPat.has(p.id)) errors.push(`Duplicate pattern ID: ${p.id}`);
      seenPat.add(p.id);
      if (!p.dgs || !p.geometry || !p.asciiMap) {
        errors.push(`Pattern ${p.id}: incomplete metadata`);
        continue;
      }
      // Validate 12-column span integrity for F* patterns
      if (p.grid !== 'G8' && p.grid !== 'G12') {
        for (const band of p.geometry.split('/')) {
          const b = band.trim();
          const rep = b.match(/^(\d+)x\((.+)\)$/);
          if (rep) {
            const count = Number(rep[1]);
            const trackM = rep[2].match(/^(\d+):/);
            const spanSum = trackM ? count * Number(trackM[1]) : 0;
            if (spanSum !== 12) errors.push(`Pattern ${p.id} band "${b}": span sum ${spanSum} !== 12`);
          } else {
            const spans = b.split(/\+(?=\d+:|\d+x\()/).map((part) => Number((part.trim().match(/^(\d+):/) || [])[1] || 0));
            const sum = spans.reduce((a, c) => a + c, 0);
            if (sum !== 12) errors.push(`Pattern ${p.id} band "${b}": span sum ${sum} !== 12`);
          }
        }
      }
      for (const l of langs) {
        const html = compilePatternSkeleton(p, l);
        if (!html.includes('class="dc-slide"')) {
          errors.push(`Pattern ${p.id} (${l}): failed skeleton compilation`);
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    checkedWorlds,
    checkedPatterns,
    errors,
    warnings,
  };
}

export async function generateCatalogHtml(outPath) {
  const store = await loadKnowledgeStore();
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const worldCards = store.worldsMeta.worlds
    .map((w) => {
      const swatches = [w.palette.bg, w.palette.surfaceSolid, w.palette.fg, w.palette.accent, w.palette.accent2]
        .map((c) => `<span title="${esc(c)}" style="display:inline-block;width:22px;height:22px;background:${esc(c)};border:1px solid rgba(0,0,0,0.2)"></span>`)
        .join('');
      return `<div class="card" style="background:${esc(w.palette.bg)};color:${esc(w.palette.fg)};border-color:${esc(w.palette.border || '#ccc')}">
        <div class="meta">${esc(w.group)} · ${esc(w.chromeGrammar)} · ${esc(w.coverSignature)}</div>
        <h3 style="color:${esc(w.palette.fg)}">${esc(w.name)} <code>${esc(w.id)}</code></h3>
        <div class="fonts">${esc(w.fonts.display)} / ${esc(w.fonts.body)} / ${esc(w.fonts.mono)}</div>
        <div class="swatches">${swatches}</div>
        <div class="refs">Refs: ${esc((w.references || []).join(', '))}</div>
      </div>`;
    })
    .join('\n');

  const patternCards = store.patterns
    .map((p) => `<div class="pcard">
      <div class="phead"><strong>${esc(p.id)}</strong> · ${esc(p.name)} <span>${esc(p.topo)} (${esc(p.colSig)})</span></div>
      <pre>${esc(p.asciiMap)}</pre>
      <div class="pdesc">${esc(p.whenToUse)}</div>
    </div>`)
    .join('\n');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>DeckCraft Visual Genome & Pattern Catalog</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 32px; background: #F5F5F4; color: #18181B; }
  h1, h2 { margin: 0 0 12px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 16px; margin-bottom: 40px; }
  .card { padding: 18px; border: 1px solid #D4D4D8; border-radius: 6px; }
  .meta { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; opacity: 0.72; }
  .card h3 { margin: 6px 0; font-size: 18px; }
  .card code { font-size: 12px; opacity: 0.8; }
  .fonts, .refs { font-size: 12px; margin-top: 6px; opacity: 0.85; }
  .swatches { display: flex; gap: 6px; margin-top: 10px; }
  .pgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
  .pcard { background: #FFF; border: 1px solid #E4E4E7; border-radius: 6px; padding: 14px; }
  .phead { font-size: 13px; margin-bottom: 8px; }
  .phead span { color: #71717A; font-size: 11px; }
  pre { background: #18181B; color: #E4E4E7; padding: 10px; border-radius: 4px; font-size: 11px; overflow: hidden; margin: 0; }
  .pdesc { font-size: 12px; color: #52525B; margin-top: 8px; }
</style></head><body>
<h1>DeckCraft V2.3 Library Catalog</h1>
<p>${store.worldsMeta.worlds.length} Visual Worlds · ${store.patterns.length} DGS-1 Patterns · ${store.rhythms.length} Rhythms · ${store.charts.length} Chart Recipes</p>
<h2>Visual Worlds (${store.worldsMeta.worlds.length})</h2>
<div class="grid">${worldCards}</div>
<h2>Slide Patterns (${store.patterns.length})</h2>
<div class="pgrid">${patternCards}</div>
</body></html>`;

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, html, 'utf8');
  return { outPath, worlds: store.worldsMeta.worlds.length, patterns: store.patterns.length };
}
