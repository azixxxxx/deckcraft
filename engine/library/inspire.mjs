import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { loadPack } from '../compiler/assemble.mjs';
import { oklchDistance, validateWorldGenome } from '../compiler/resolve-world.mjs';
import { loadKnowledgeStore, readBuildHistory } from './store.mjs';

function cosineVec(a = [], b = []) {
  const len = Math.min(a.length, b.length);
  if (!len) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    const x = Number(a[i]) || 0;
    const y = Number(b[i]) || 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  const den = Math.sqrt(na) * Math.sqrt(nb);
  return den > 0 ? dot / den : 0;
}

function deterministicHashBytes(seedStr) {
  return crypto.createHash('sha256').update(String(seedStr || 'deckcraft')).digest();
}

function deterministicShuffle(items, seedStr) {
  const copy = [...items];
  const hash = deterministicHashBytes(seedStr);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = hash[i % hash.length] % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function resolveBriefText(briefInput) {
  if (!briefInput) return '';
  try {
    return await fs.readFile(briefInput, 'utf8');
  } catch {
    return String(briefInput);
  }
}

function inferTokensFromBrief(text) {
  const lower = String(text || '').toLowerCase();
  const tags = [];
  const rules = [
    ['finance', /(finance|ebit|ebitda|npv|irr|capex|margin|revenue|cfo|выруч|марж|финанс|бюджет|инвест|окуп)/],
    ['boardroom', /(board|committee|ic |executive|quarterly|совет|комитет|отчет|отчёт|ик )/,],
    ['strategy', /(strategy|strategic|market|tam|sam|som|модель|стратег|рынок|конкурен)/],
    ['saas', /(saas|cloud|api|platform|subscription|b2b|подпис|облак|платформ|сервис)/],
    ['ai', /(ai|llm|agent|neural|ml|интеллект|ии|нейрос|агент)/],
    ['hardware', /(hardware|robot|iot|sensor|mill|factory|plant|робот|желез|завод|телеметр|датчик)/],
    ['luxury', /(luxury|atelier|fashion|premium|wealth|люкс|преми|бутик|ателье)/],
    ['biotech', /(biotech|pharma|medtech|clinical|patient|биотех|фарм|медиц|клиник)/],
    ['esg', /(esg|climate|green|carbon|agri|экол|климат|агро|углерод)/],
    ['systems', /(system|devops|security|architecture|pipeline|database|архитектур|безопас|баз дан|сеть)/],
    ['keynote', /(keynote|launch|conference|stage|анонс|запуск|конференц|сцен)/],
    ['editorial', /(editorial|monograph|magazine|essay|journal|журнал|монограф|редакц|записк)/],
  ];
  for (const [tag, re] of rules) {
    if (re.test(lower)) tags.push(tag);
  }
  return tags;
}

function pickRhythm(rhythms, { readingMode, genres, slideCount }) {
  const scored = rhythms.map((r) => {
    let score = 0;
    if (Array.isArray(r.forModes) && r.forModes.includes(readingMode)) score += 3;
    const overlap = (r.genres || []).filter((g) => genres.includes(g)).length;
    score += overlap * 2;
    const [minL, maxL] = r.lenRange || [6, 16];
    if (slideCount >= minL && slideCount <= maxL) score += 2;
    return { r, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 3).map((x) => x.r);
}

export async function runInspire(opts = {}) {
  const store = await loadKnowledgeStore();
  const briefText = await resolveBriefText(opts.brief || '');
  const lang = String(opts.lang || 'en').toLowerCase();
  const readingMode = opts.reading || 'hybrid';
  const register = opts.register || 'pitch';
  const diversity = opts.diversity || 'balanced';
  const slideCount = Number(opts.slides || 10);
  const k = Math.max(1, Math.min(5, Number(opts.k || 3)));
  const excludeRecent = Number(opts.excludeRecent ?? 5);
  const seed = String(opts.seed || `${briefText.slice(0, 64)}|${readingMode}|${register}|${lang}`);

  const briefGenres = inferTokensFromBrief(`${briefText} ${opts.genre || ''}`);
  const history = await readBuildHistory(20);
  const recentIds = history.slice(-excludeRecent).map((h) => h.worldId || h.pack).filter(Boolean);

  // If brand pack specified, return brand-locked compositional & rhythm strategies
  if (opts.brand) {
    const brandPack = await loadPack(opts.brand);
    const rhythmOpts = pickRhythm(store.rhythms, { readingMode, genres: briefGenres, slideCount });
    const strategies = [
      {
        slot: 'A',
        mode: 'brand-locked',
        strategyId: 'editorial-data-led',
        label: 'Editorial Data-Led',
        rhythmId: rhythmOpts[0]?.id || 'board-cadence',
        whyDistinct: 'Anchors arguments with full-bleed charts, small multiples, and tabular proof',
        recommendedCovers: ['CV01', 'CV04'],
      },
      {
        slot: 'B',
        mode: 'brand-locked',
        strategyId: 'monument-kpi-led',
        label: 'Monument KPI & Contrast',
        rhythmId: rhythmOpts[1]?.id || 'investor-heartbeat',
        whyDistinct: 'Opens sections with inverted monument numbers and big-statement breaks',
        recommendedCovers: ['CV07', 'CV05'],
      },
      {
        slot: 'C',
        mode: 'brand-locked',
        strategyId: 'dense-dossier-arc',
        label: 'Structured Dossier Wave',
        rhythmId: rhythmOpts[2]?.id || 'deep-dossier-wave',
        whyDistinct: 'Alternates high-density 2-column dossiers with panoramic visual breathers',
        recommendedCovers: ['CV07', 'CV04'],
      },
    ];
    return {
      seed: deterministicHashBytes(seed).toString('hex').slice(0, 6),
      mode: 'brand-locked',
      brandPack: brandPack.id,
      palette: brandPack.tokens?.palette || {},
      fonts: brandPack.tokens?.fonts || {},
      directions: deterministicShuffle(strategies, seed).map((d, idx) => ({
        ...d,
        slot: ['A', 'B', 'C', 'D', 'E'][idx],
      })),
      historyExcluded: [...new Set(recentIds)],
    };
  }

  // Filter worlds by hard invariants (Cyrillic safety + register compatibility)
  const candidates = store.worldsMeta.worlds.filter((w) => {
    const check = validateWorldGenome(w, store.worldsMeta, store.fontsMeta, { lang });
    if (!check.ok) return false;
    if (register === 'boardroom' && Array.isArray(w.registers) && !w.registers.includes('boardroom') && !w.registers.includes('pitch')) {
      return false;
    }
    return true;
  });

  // Compute relevance + recency penalty
  const scored = candidates.map((w) => {
    const genreMatches = (w.genres || []).filter((g) => briefGenres.includes(g)).length;
    let rel = Math.min(1, 0.28 + genreMatches * 0.24);
    if (Array.isArray(w.registers) && w.registers.includes(register)) rel += 0.15;
    if (readingMode === 'read' && w.chromeGrammar !== 'optical-pill') rel += 0.12;
    if (readingMode === 'present' && (w.polarity === 'dark' || w.coverSignature === 'poster-split' || w.coverSignature === 'cinema-widescreen')) rel += 0.1;

    let recPenalty = 0;
    for (let i = 0; i < recentIds.length; i++) {
      const revIdx = recentIds.length - 1 - i;
      if (recentIds[i] === w.id) {
        recPenalty = Math.max(recPenalty, 0.75 * Math.pow(0.65, revIdx));
      }
    }

    const typicalityPenalty =
      diversity === 'wild'
        ? (w.typicality || 0.25) * 0.9
        : diversity === 'high'
          ? (w.typicality || 0.25) * 0.45
          : 0;

    return {
      world: w,
      rel,
      recPenalty,
      typicalityPenalty,
      baseScore: rel - recPenalty - typicalityPenalty,
    };
  });

  // Greedy MMR + Orthogonality selection
  const selected = [];
  const lambda = diversity === 'wild' ? 0.35 : diversity === 'high' ? 0.5 : 0.62;
  const pool = [...scored];

  while (selected.length < k && pool.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const cand = pool[i];
      let maxSim = 0;
      let bonus = 0;
      for (const chosen of selected) {
        const vecSim = cosineVec(cand.world.featureVec, chosen.world.featureVec);
        const accentDist = oklchDistance(cand.world.palette.accent, chosen.world.palette.accent);
        const sameChrome = cand.world.chromeGrammar === chosen.world.chromeGrammar ? 0.12 : 0;
        const sameDisplay = cand.world.fonts.display === chosen.world.fonts.display ? 0.25 : 0;
        const sameBase = cand.world.basePack === chosen.world.basePack ? 0.08 : 0;
        const sim = Math.min(1, vecSim + sameChrome + sameDisplay + sameBase);
        if (sim > maxSim) maxSim = sim;
        if (accentDist > 0.18) bonus += 0.08;
        if (cand.world.polarity !== chosen.world.polarity) bonus += 0.1;
        if (cand.world.coverSignature !== chosen.world.coverSignature) bonus += 0.06;
      }
      const mmr = lambda * cand.baseScore - (1 - lambda) * maxSim + bonus;
      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = i;
      }
    }
    selected.push(pool.splice(bestIdx, 1)[0]);
  }

  // Anti-"Option #1" shuffle so high-typicality world isn't always slot A
  const shuffled = deterministicShuffle(selected, seed);
  const rhythmChoices = pickRhythm(store.rhythms, { readingMode, genres: briefGenres, slideCount });

  const directions = shuffled.map((entry, idx) => {
    const w = entry.world;
    const rhythm = rhythmChoices[idx % Math.max(1, rhythmChoices.length)];
    return {
      slot: ['A', 'B', 'C', 'D', 'E'][idx],
      typicality: w.typicality ?? 0.25,
      worldId: w.id,
      name: w.name,
      basePack: w.basePack,
      polarity: w.polarity,
      surfaceMaterial: w.surfaceMaterial,
      chromeGrammar: w.chromeGrammar,
      coverSignature: w.coverSignature,
      palette: {
        bg: w.palette.bg,
        surface: w.palette.surface,
        fg: w.palette.fg,
        muted: w.palette.muted,
        accent: w.palette.accent,
        accent2: w.palette.accent2,
        chartScale: w.palette.chartScale,
      },
      fonts: w.fonts,
      rhythmId: rhythm?.id || 'board-cadence',
      whyDistinct: `${w.surfaceMaterial} + ${w.chromeGrammar} + ${w.fonts.display}/${w.fonts.body} (${(w.references || []).join(', ')})`,
    };
  });

  return {
    seed: deterministicHashBytes(seed).toString('hex').slice(0, 6),
    mode: 'open',
    inferredGenres: briefGenres,
    directions,
    historyExcluded: [...new Set(recentIds)],
    selectionRule: diversity === 'high' || diversity === 'wild'
      ? 'Compare all 3 directions in direction.md against the audience and prefer typicality < 0.30.'
      : 'Compare all 3 directions in direction.md against brief.md before choosing 1 cohesive world.',
  };
}
