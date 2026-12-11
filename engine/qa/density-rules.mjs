/**
 * Density Tier Profiles & Spatial Exemption Rules for DeckCraft V2 QA.
 */

export const EXEMPT_SPATIAL_TOPOLOGIES = new Set([
  'cover',
  'section-dark',
  'full-bleed-art',
  'divider',
  'closing',
]);

export const DENSITY_TIERS = {
  sculptural: {
    guideMin: 10,
    guideMax: 90,
    minBodyPx: 20,
    minLh: 1.24,
    maxLh: 1.65,
    maxDeadVoidRatio: 1.0,
    maxProseBlockLines: 6,
    anchorRequiredMinWords: 9999,
  },
  editorial: {
    guideMin: 60,
    guideMax: 240,
    minBodyPx: 18,
    minLh: 1.22,
    maxLh: 1.55,
    maxDeadVoidRatio: 0.36,
    maxProseBlockLines: 7,
    anchorRequiredMinWords: 220,
  },
  structured: {
    guideMin: 160,
    guideMax: 420,
    minBodyPx: 18,
    minLh: 1.18,
    maxLh: 1.48,
    maxDeadVoidRatio: 0.30,
    maxProseBlockLines: 8,
    anchorRequiredMinWords: 220,
  },
  dossier: {
    guideMin: 280,
    guideMax: 520,
    minBodyPx: 18,
    minLh: 1.16,
    maxLh: 1.42,
    maxDeadVoidRatio: 0.24,
    maxProseBlockLines: 10,
    anchorRequiredMinWords: 220,
  },
  'deep-dossier': {
    guideMin: 400,
    guideMax: 680,
    minBodyPx: 18,
    minLh: 1.15,
    maxLh: 1.38,
    maxDeadVoidRatio: 0.22,
    maxProseBlockLines: 11,
    anchorRequiredMinWords: 220,
  },
  sheet: {
    guideMin: 350,
    guideMax: 900,
    minBodyPx: 18,
    minLh: 1.16,
    maxLh: 1.44,
    maxDeadVoidRatio: 0.22,
    maxProseBlockLines: 10,
    anchorRequiredMinWords: 220,
  },
};

export const READING_DENSITY_TIERS = new Set([
  'structured',
  'dossier',
  'deep-dossier',
  'sheet',
]);

const SCULPTURAL_TOPOLOGIES = new Set([
  ...EXEMPT_SPATIAL_TOPOLOGIES,
  'hero',
  'hero-cover',
  'title',
  'statement',
  'quote',
  'kpi-hero',
  'big-number',
]);

const DEEP_DOSSIER_TOPOLOGIES = new Set([
  'deep-dossier',
  'dense-dossier',
  'analytical-deep',
  'longread-deep',
]);

const DOSSIER_TOPOLOGIES = new Set([
  'dossier',
  'row-dossier',
  'dossier-split',
  'findings-grid',
  'findings',
  'longread',
  'analytical',
  'evidence',
  'case-dossier',
  'az-dossier',
]);

const SHEET_TOPOLOGIES = new Set([
  'sheet',
  'one-pager',
  'onepager',
  'a4-sheet',
  'brief',
]);

const STRUCTURED_TOPOLOGIES = new Set([
  'structured',
  'card-matrix',
  'matrix',
  'table',
  'table-split',
  'chart-split',
  'chart',
  'comparison',
  'timeline',
  'roadmap',
  'metrics',
  'grid',
  'architecture',
  'two-col',
  'three-col',
  'kpi-grid',
]);

/**
 * Resolves a slide's density tier from explicit density, stage format, topology, and reading mode.
 */
export function resolveSlideDensityTier(topology, explicitDensity, readingMode, format) {
  const normExplicit = String(explicitDensity || '').trim().toLowerCase();
  if (normExplicit && Object.prototype.hasOwnProperty.call(DENSITY_TIERS, normExplicit)) {
    return normExplicit;
  }

  const normFormat = String(format || '').trim().toLowerCase();
  if (normFormat === 'a4-portrait' || normFormat === 'a4' || normFormat === 'sheet') {
    return 'sheet';
  }

  const normTopo = String(topology || '').trim().toLowerCase();
  if (SCULPTURAL_TOPOLOGIES.has(normTopo)) return 'sculptural';
  if (DEEP_DOSSIER_TOPOLOGIES.has(normTopo)) return 'deep-dossier';
  if (DOSSIER_TOPOLOGIES.has(normTopo)) return 'dossier';
  if (SHEET_TOPOLOGIES.has(normTopo)) return 'sheet';
  if (STRUCTURED_TOPOLOGIES.has(normTopo)) return 'structured';

  const normReading = String(readingMode || '').trim().toLowerCase();
  if (normReading) {
    if (Object.prototype.hasOwnProperty.call(DENSITY_TIERS, normReading)) {
      return normReading;
    }
    if (normReading === 'deep' || normReading === 'deep-read') return 'deep-dossier';
    if (normReading === 'longread' || normReading === 'reading' || normReading === 'az' || normReading === 'analytical') {
      return 'dossier';
    }
    if (normReading === 'one-pager' || normReading === 'onepager') return 'sheet';
    if (normReading === 'pitch' || normReading === 'boardroom' || normReading === 'casebook') {
      return 'structured';
    }
    if (normReading === 'keynote' || normReading === 'showcase') return 'sculptural';
  }

  return 'editorial';
}

export const OPTICAL_SCALES = {
  T1: { bodyPx: 18, bodyLh: 24, leadPx: 20, titlePx: 34, kpiPx: 48, gapPx: 16 },
  T2: { bodyPx: 20, bodyLh: 28, leadPx: 22, titlePx: 36, kpiPx: 56, gapPx: 20 },
  T3: { bodyPx: 22, bodyLh: 30, leadPx: 24, titlePx: 40, kpiPx: 64, gapPx: 24 },
  T4: { bodyPx: 24, bodyLh: 32, leadPx: 28, titlePx: 44, kpiPx: 80, gapPx: 24 },
  T5: { bodyPx: 26, bodyLh: 36, leadPx: 30, titlePx: 48, kpiPx: 96, gapPx: 32 },
  T6: { bodyPx: 28, bodyLh: 38, leadPx: 34, titlePx: 56, kpiPx: 112, gapPx: 32 },
};

const SCULPTURAL_ONLY_TOPOLOGIES = new Set([
  'cover',
  'hero-cover',
  'divider',
  'section-divider',
  'full-bleed-art',
  'section-dark',
]);

/**
 * Recommends starting Optical Scale token (T1..T6) from body word count and column track count.
 */
export function recommendOpticalScale(wordCount = 0, trackCount = 2) {
  const words = Number(wordCount) || 0;
  const tracks = Math.max(1, Number(trackCount) || 1);
  if (tracks <= 2) {
    if (words <= 120) return 'T6';
    if (words <= 180) return 'T5';
    if (words <= 260) return 'T4';
    if (words <= 340) return 'T3';
    if (words <= 450) return 'T2';
    return 'T1';
  }
  if (tracks === 3) {
    if (words <= 120) return 'T5';
    if (words <= 180) return 'T4';
    if (words <= 260) return 'T3';
    if (words <= 340) return 'T2';
    if (words <= 450) return 'T2';
    return 'T1';
  }
  if (words <= 120) return 'T4';
  if (words <= 180) return 'T3';
  if (words <= 260) return 'T3';
  if (words <= 340) return 'T2';
  if (words <= 450) return 'T1';
  return 'T1';
}

/**
 * Resolves whether a slide must pass strict V4 spatial & anti-void gates.
 * Structured closing boards ("closing-board") are enforced even when data-topology="closing".
 */
export function resolveSpatialIntent(info = {}) {
  const sculpturalTopos = new Set([
    'cover',
    'hero-cover',
    'divider',
    'section-divider',
    'full-bleed-art',
    'section-dark',
  ]);
  const slideKind = String(info.slideKind || '').trim().toLowerCase();
  const topology = String(info.topology || 'custom').trim().toLowerCase();
  const closingLayout = String(info.closingLayout || '').trim().toLowerCase();
  const wordCount = Number(info.wordCount) || 0;
  const hasTable = Boolean(info.hasTable);
  const hasChart = Boolean(info.hasChart);
  const cardOrKpiCount = Number(info.cardOrKpiCount) || 0;
  const takeawayGroupCount = Number(info.takeawayGroupCount) || 0;

  if (
    slideKind === 'cover' ||
    slideKind === 'divider' ||
    sculpturalTopos.has(topology)
  ) {
    return {
      intent: 'sculptural-exempt',
      exempt: true,
      intentConflict: false,
      reason: null,
    };
  }

  const isClosingSlide =
    slideKind === 'closing' ||
    topology === 'closing' ||
    topology === 'closing-summary';

  if (isClosingSlide) {
    const hasBoardEvidence =
      hasTable ||
      hasChart ||
      cardOrKpiCount >= 3 ||
      takeawayGroupCount >= 2 ||
      wordCount >= 100;

    if (hasBoardEvidence || closingLayout === 'board') {
      const conflict = closingLayout === 'message' && hasBoardEvidence;
      return {
        intent: 'closing-board',
        exempt: false,
        intentConflict: conflict,
        reason: conflict
          ? 'data-closing-layout="message" conflicts with structured closing board evidence (table/chart/KPI/takeaways/words)'
          : null,
      };
    }

    return {
      intent: 'closing-message',
      exempt: true,
      intentConflict: false,
      reason: null,
    };
  }

  return {
    intent: 'content',
    exempt: false,
    intentConflict: false,
    reason: null,
  };
}

export function getDensityProfile(tierName) {
  return DENSITY_TIERS[tierName] || DENSITY_TIERS.editorial;
}
