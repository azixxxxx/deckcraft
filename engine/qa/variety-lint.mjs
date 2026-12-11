import sharp from 'sharp';
import { computeDmi } from '../library/blueprint.mjs';

async function computeInkMapCosineSimilarity(pngA, pngB) {
  const toVec = async (filePath) => {
    const { data } = await sharp(filePath)
      .resize(32, 18, { fit: 'fill' })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    // Center around slide mean luminance so ink silhouettes compare regardless of light/dark background polarity
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i];
    const mean = sum / data.length;
    const vec = new Float64Array(data.length);
    for (let i = 0; i < data.length; i++) vec[i] = Math.abs(data[i] - mean);
    return vec;
  };
  const a = await toVec(pngA);
  const b = await toVec(pngB);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const den = Math.sqrt(na) * Math.sqrt(nb);
  return den > 0 ? dot / den : 0;
}

export async function runVarietyLint(page, assembled, opts = {}) {
  const strict = Boolean(opts.strict);
  const slidePngs = Array.isArray(opts.slidePngs) ? opts.slidePngs : [];
  const readingMode = String(assembled?.config?.readingMode || 'hybrid').toLowerCase();

  const domFeatures = await page.evaluate(() => {
    const slides = [...document.querySelectorAll('.dc-slide')];

    function parseLum(str) {
      const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return 0.9;
      return (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
    }

    return slides.map((slide, idx) => {
      const slideKind = (slide.getAttribute('data-slide-kind') || '').toLowerCase();
      const patternId = slide.getAttribute('data-pattern') || '';
      const explicitTopo = (slide.getAttribute('data-topology') || slide.getAttribute('data-topo') || '').toLowerCase();
      const density = (slide.getAttribute('data-density') || 'structured').toLowerCase();
      const cs = getComputedStyle(slide);
      const pole = parseLum(cs.backgroundColor) >= 0.45 ? 'L' : 'D';

      // Extract real geometric layout spans from .dc-field / .dc-grid
      const field = slide.querySelector('.dc-field');
      const grid = slide.querySelector('.dc-grid');
      let colSig = '12';
      let gridMode = 'block';
      if (grid) {
        gridMode = 'grid12x8';
        const zones = [...grid.querySelectorAll(':scope > .dc-zone')].map((z) => {
          return `${z.getAttribute('data-col') || 1}:${z.getAttribute('data-col-span') || 12},${z.getAttribute('data-row') || 1}:${z.getAttribute('data-row-span') || 1}`;
        });
        colSig = zones.length ? `G[${zones.join('+')}]` : 'G8';
      } else if (field) {
        gridMode = 'field12';
        const spans = [...field.children]
          .filter((el) => !el.classList.contains('dc-rail-bottom') && el.getAttribute('data-span') !== null)
          .map((el) => el.getAttribute('data-span'));
        colSig = spans.length ? spans.join(':') : '12';
      }

      const hasChart = slide.querySelectorAll('dc-chart, svg.dc-chart-svg').length;
      const hasTable = slide.querySelectorAll('dc-table, table').length;
      const hasKpi = slide.querySelectorAll('.dc-kpi-num, .dc-ks-hero-num').length;
      const hasMedia = slide.querySelectorAll('img, fx-3d-stage, fx-glass, fx-ascii, fx-dither, .dc-device-frame').length;
      const hasDiag = slide.querySelectorAll('.dc-quad-xy, .dc-funnel, .dc-swimlane, dc-formula-chain, .dc-code-panel').length;

      let dom = 'TEXT';
      if (hasDiag > 0) dom = 'DIAGRAM';
      else if (hasChart > 0 && hasTable > 0) dom = 'CHART+TABLE';
      else if (hasChart > 0) dom = 'CHART';
      else if (hasTable > 0) dom = 'TABLE';
      else if (hasMedia > 0) dom = 'MEDIA';
      else if (hasKpi >= 2) dom = 'KPI';

      const words = (slide.innerText || '').trim().split(/\s+/).filter(Boolean).length;
      const category =
        slideKind === 'cover' || explicitTopo === 'cover'
          ? 'cover'
          : slideKind === 'divider' || explicitTopo === 'divider'
            ? 'divider'
            : 'content';

      const geomSig = `${gridMode}|${colSig}|${dom}`;
      return {
        slide: idx + 1,
        id: patternId || geomSig,
        category,
        topo: explicitTopo || (grid ? 'bento' : colSig.includes(':') ? 'split-h' : 'full-12'),
        colSig,
        dom,
        geomSig,
        density,
        pole,
        words,
      };
    });
  });

  const cadence = computeDmi(domFeatures);
  const warnings = [];
  const errors = [];

  // 1. Check adjacent geometric clones
  const contentSlides = domFeatures.filter((s) => s.category !== 'cover' && s.category !== 'divider');
  let consecutiveClones = 1;
  for (let i = 1; i < domFeatures.length; i++) {
    const cur = domFeatures[i];
    const prev = domFeatures[i - 1];
    if (cur.category !== 'content' || prev.category !== 'content') {
      consecutiveClones = 1;
      continue;
    }
    const isDossierPair =
      (cur.density === 'dossier' || cur.density === 'deep-dossier') &&
      (prev.density === 'dossier' || prev.density === 'deep-dossier');

    if (cur.geomSig === prev.geomSig && !isDossierPair) {
      consecutiveClones++;
      const msg = `Slides ${prev.slide} & ${cur.slide} [layout-clone-adjacent]: identical geometric layout (${cur.geomSig})`;
      if (strict || consecutiveClones >= 3) {
        errors.push(msg);
      } else {
        warnings.push(msg);
      }
    } else {
      consecutiveClones = 1;
    }
  }

  // 2. Check Shannon entropy and DMI on decks with >= 5 content slides
  if (contentSlides.length >= 5) {
    if (cadence.normalizedEntropy < (readingMode === 'read' ? 0.45 : 0.62)) {
      const msg = `Deck [low-layout-entropy]: normalized entropy=${cadence.normalizedEntropy} across ${contentSlides.length} content slides`;
      if (strict || cadence.dmi > 55) errors.push(msg);
      else warnings.push(msg);
    }
    if (cadence.dmi > 55) {
      const msg = `Deck [flat-rhythm]: DMI=${cadence.dmi}/100 indicates repetitive slide cadence (target <= 35)`;
      errors.push(msg);
    } else if (cadence.dmi > 35) {
      warnings.push(`Deck [rhythm-notice]: DMI=${cadence.dmi}/100 (target <= 35 for live cadence)`);
    }
  }

  // 3. Perceptual visual similarity check across contact-sheet PNGs via sharp
  const visualPairs = [];
  if (slidePngs.length >= 2) {
    for (let i = 1; i < Math.min(slidePngs.length, domFeatures.length); i++) {
      const cur = domFeatures[i];
      const prev = domFeatures[i - 1];
      if (cur.category !== 'content' || prev.category !== 'content') continue;
      try {
        const cosSim = await computeInkMapCosineSimilarity(slidePngs[i - 1], slidePngs[i]);
        visualPairs.push({ pair: `${prev.slide}-${cur.slide}`, cosSim: Number(cosSim.toFixed(3)) });
        const isDossierPair =
          (cur.density === 'dossier' || cur.density === 'deep-dossier') &&
          (prev.density === 'dossier' || prev.density === 'deep-dossier');
        if (!isDossierPair && cosSim > 0.94 && (strict || cur.geomSig === prev.geomSig)) {
          errors.push(`Slides ${prev.slide} & ${cur.slide} [visual-clone-adjacent]: ink-map cosSim=${cosSim.toFixed(3)} > 0.94`);
        } else if (!isDossierPair && cosSim > 0.88) {
          warnings.push(`Slides ${prev.slide} & ${cur.slide} [visual-similarity]: ink-map cosSim=${cosSim.toFixed(3)}`);
        }
      } catch {
        // Ignore unreadable preview images
      }
    }
  }

  return {
    dmi: cadence.dmi,
    status: cadence.status,
    normalizedEntropy: cadence.normalizedEntropy,
    stdDensityWeight: cadence.stdDensityWeight,
    components: cadence.components,
    perSlide: domFeatures,
    visualPairs,
    errors,
    warnings,
  };
}
