/**
 * Generic, data-driven Corporate Brand Chrome Compiler.
 * Reads all layout geometry, SVG assets, surface classes, variants, modes, and
 * safe zones strictly from `pack.brand` (brand.json) and `pack.brandAssets`.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Load declarative brand.json and all referenced SVG assets for a pack.
 * Returns `null` when the pack has no brand.json.
 *
 * @param {string} packDir
 * @returns {Promise<{ brand: object, brandAssets: Map<string, { absPath: string, svgText: string, buffer: Buffer }> } | null>}
 */
export async function loadBrandForPack(packDir) {
  let resolvedPackDir = path.resolve(packDir);
  let brandPath = path.join(resolvedPackDir, 'brand.json');

  let raw;
  try {
    raw = await fs.readFile(brandPath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT' && !path.isAbsolute(packDir)) {
      resolvedPackDir = path.resolve(ENGINE_ROOT, packDir);
      brandPath = path.join(resolvedPackDir, 'brand.json');
      try {
        raw = await fs.readFile(brandPath, 'utf8');
      } catch (err2) {
        if (err2 && err2.code === 'ENOENT') return null;
        throw err2;
      }
    } else if (err && err.code === 'ENOENT') {
      return null;
    } else {
      throw err;
    }
  }

  const brand = JSON.parse(raw);
  const brandAssets = new Map();

  const assetRels = new Set();
  for (const kindSpec of Object.values(brand.kinds || {})) {
    for (const mark of kindSpec.marks || []) {
      if (mark?.asset) assetRels.add(mark.asset);
    }
  }
  for (const mark of brand.marks || []) {
    if (mark?.asset) assetRels.add(mark.asset);
  }

  for (const assetRel of assetRels) {
    const absPath = path.resolve(resolvedPackDir, assetRel);
    const buffer = await fs.readFile(absPath);
    const svgText = buffer.toString('utf8');
    brandAssets.set(assetRel, { absPath, svgText, buffer });
  }

  return { brand, brandAssets };
}

/**
 * Parse opening tag attributes of a `<section>` or `<div>` slide wrapper.
 * Handles double-quoted, single-quoted, unquoted, and boolean attributes cleanly.
 */
function parseOpeningTag(html) {
  const trimmed = String(html || '').trim();
  const tagStart = trimmed.match(/^<(section|div)(?=\s|>)/i);
  if (!tagStart) return null;

  const tagName = tagStart[1].toLowerCase();
  let i = tagStart[0].length;
  let quote = null;
  let endIdx = -1;
  for (; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      endIdx = i;
      break;
    }
  }
  if (endIdx === -1) return null;

  const attrStr = trimmed.slice(tagStart[0].length, endIdx);
  const attrs = new Map();
  const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = attrRe.exec(attrStr)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
    attrs.set(key, val);
  }

  const classAttr = attrs.get('class') || '';
  if (!/\bdc-slide\b/.test(classAttr)) {
    return null;
  }

  const closeRe = new RegExp(`</${tagName}\\s*>$`, 'i');
  const bodyRaw = trimmed.slice(endIdx + 1);
  const hasClosing = closeRe.test(bodyRaw);
  const innerHtml = hasClosing ? bodyRaw.replace(closeRe, '') : bodyRaw;

  return { tagName, attrs, innerHtml };
}

function serializeAttrs(attrs) {
  const parts = [];
  for (const [k, v] of attrs.entries()) {
    if (v === null || v === undefined) continue;
    parts.push(`${k}="${escapeHtml(v)}"`);
  }
  return parts.join(' ');
}

function normalizeWrapperOnly(rawHtml, slideNum, rel) {
  const parsed = parseOpeningTag(rawHtml);
  if (parsed) {
    if (!parsed.attrs.has('id')) parsed.attrs.set('id', `dc-slide-${slideNum}`);
    if (!parsed.attrs.has('data-slide-index')) parsed.attrs.set('data-slide-index', String(slideNum));
    if (rel && !parsed.attrs.has('data-slide-src')) parsed.attrs.set('data-slide-src', rel);
    return `<${parsed.tagName} ${serializeAttrs(parsed.attrs)}>${parsed.innerHtml}</${parsed.tagName}>`;
  }
  const srcAttr = rel ? ` data-slide-src="${escapeHtml(rel)}"` : '';
  return `<section id="dc-slide-${slideNum}" class="dc-slide" data-slide-index="${slideNum}"${srcAttr}>${String(rawHtml || '').trim()}</section>`;
}

function resolveStage(stageSpec, config, brand) {
  const baseW = brand?.baseCanvas?.widthPx || 1920;
  const baseH = brand?.baseCanvas?.heightPx || 1080;
  const format =
    stageSpec?.format ||
    stageSpec?.id ||
    stageSpec?.name ||
    config?.stage?.format ||
    config?.format ||
    '16x9';
  const isA4 =
    format === 'a4-portrait' ||
    format === 'a4' ||
    format === 'sheet' ||
    (typeof stageSpec?.widthPx === 'number' &&
      typeof stageSpec?.heightPx === 'number' &&
      stageSpec.widthPx < stageSpec.heightPx);

  const widthPx =
    stageSpec?.widthPx ??
    stageSpec?.width ??
    (isA4 ? 1191 : baseW);
  const heightPx =
    stageSpec?.heightPx ??
    stageSpec?.height ??
    (isA4 ? 1684 : baseH);

  return {
    format,
    widthPx,
    heightPx,
    baseW,
    baseH,
    isA4,
    scaleX: widthPx / baseW,
    scaleY: heightPx / baseH,
  };
}

function resolveRect(spec, stage) {
  if (stage.isA4 && spec.a4Rect) {
    return { ...spec.a4Rect };
  }
  const base = spec.rect || spec;
  if (stage.widthPx !== stage.baseW || stage.heightPx !== stage.baseH) {
    const s = stage.scaleX;
    const out = {};
    if (typeof base.x === 'number') out.x = round2(base.x * s);
    if (typeof base.y === 'number') out.y = round2(base.y * s);
    if (typeof base.w === 'number') out.w = round2(base.w * s);
    if (typeof base.h === 'number') out.h = round2(base.h * s);
    if (typeof base.maxW === 'number') out.maxW = round2(base.maxW * s);
    return out;
  }
  const out = {};
  if (typeof base.x === 'number') out.x = base.x;
  if (typeof base.y === 'number') out.y = base.y;
  if (typeof base.w === 'number') out.w = base.w;
  if (typeof base.h === 'number') out.h = base.h;
  if (typeof base.maxW === 'number') out.maxW = base.maxW;
  return out;
}

function resolveSafeZone(spec, stage) {
  if (stage.isA4 && spec.a4SafeZone) {
    return { ...spec.a4SafeZone };
  }
  if (!spec.safeZone) return null;
  if (stage.widthPx !== stage.baseW || stage.heightPx !== stage.baseH) {
    return {
      id: spec.safeZone.id,
      x1: Math.round(spec.safeZone.x1 * stage.scaleX),
      y1: Math.round(spec.safeZone.y1 * stage.scaleY),
      x2: Math.round(spec.safeZone.x2 * stage.scaleX),
      y2: Math.round(spec.safeZone.y2 * stage.scaleY),
    };
  }
  return { ...spec.safeZone };
}

function getBrandAsset(brandAssets, assetRel) {
  if (!brandAssets) return null;
  if (brandAssets instanceof Map) return brandAssets.get(assetRel) || null;
  return brandAssets[assetRel] || null;
}

function inferSlideKind(attrs, slideNum, totalSlides, brand, stage) {
  const kinds = brand.kinds || {};
  const explicit = (attrs.get('data-slide-kind') || '').trim().toLowerCase();
  if (explicit) return explicit;

  const topology = (attrs.get('data-topology') || '').trim().toLowerCase();
  if (topology) {
    if (/(?:^|[-_])(cover|title)(?:$|[-_])/.test(topology) && kinds.cover) return 'cover';
    if (/(?:^|[-_])(divider|section|chapter)(?:$|[-_])/.test(topology) && kinds.divider) return 'divider';
    if (/(?:^|[-_])(closing|outro|contacts|thank)(?:$|[-_])/.test(topology) && kinds.closing) return 'closing';
    if (/(?:^|[-_])(sheet|onepager|one-pager)(?:$|[-_])/.test(topology) && kinds.sheet) return 'sheet';
  }

  if (stage.isA4 && totalSlides === 1 && kinds.sheet) {
    return 'sheet';
  }
  if (slideNum === 1 && brand.defaultCoverFirst && kinds.cover) {
    return 'cover';
  }
  if (kinds.content) return 'content';
  const fallbackKey = Object.keys(kinds)[0];
  return fallbackKey || 'content';
}

function isOptOutRequested(attrs, slideKind, brand) {
  const dataChrome = (attrs.get('data-chrome') || '').trim().toLowerCase();
  if (['none', 'off', 'false', '0'].includes(dataChrome)) return true;

  if (attrs.has('data-no-chrome')) {
    const val = (attrs.get('data-no-chrome') || '').trim().toLowerCase();
    if (val !== 'false' && val !== '0') return true;
  }
  if (attrs.has('data-chrome-opt-out')) {
    const val = (attrs.get('data-chrome-opt-out') || '').trim().toLowerCase();
    if (val !== 'false' && val !== '0') return true;
  }

  const modeAttr = (attrs.get('data-chrome-mode') || '').trim().toLowerCase();
  if (modeAttr === 'none' || modeAttr === 'off') return true;

  if (slideKind === 'blank' && !brand.kinds?.blank && !brand.allowBlankKind) {
    return true;
  }

  return false;
}

function resolveSurface(attrs, classes, slideKind, kindSpec, brand, variantSpec) {
  const surfaceClasses = brand.surfaceClasses || {};
  const classToSurface = new Map();
  for (const [surf, cls] of Object.entries(surfaceClasses)) {
    if (cls) classToSurface.set(cls, surf);
  }

  const explicitSurface = (attrs.get('data-surface') || '').trim().toLowerCase();
  if (explicitSurface) return explicitSurface;

  for (const cls of classes) {
    if (classToSurface.has(cls)) {
      return classToSurface.get(cls);
    }
  }

  if (variantSpec) {
    const variantSurface = variantSpec[`${slideKind}Surface`];
    if (variantSurface) return variantSurface;
  }

  return kindSpec.defaultSurface || 'light';
}

function buildChromeCss() {
  return [
    '[data-dc-chrome="mark"] { pointer-events: none; user-select: none; }',
    '[data-dc-chrome="mark"] svg { display: block; width: 100%; height: 100%; }',
    '.dc-chrome-num { pointer-events: none; user-select: none; white-space: nowrap; font-variant-numeric: tabular-nums; }',
    '.dc-chrome-header { pointer-events: none; user-select: none; display: flex; flex-direction: column; gap: 2px; }',
    '.dc-chrome-header-primary, .dc-chrome-header-next { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.dc-chrome-az-nav { display: flex; align-items: center; justify-content: space-between; gap: 24px; }',
    '.dc-chrome-az-links { display: flex; align-items: center; gap: 28px; flex-wrap: nowrap; min-width: 0; }',
    '.dc-chrome-az-link { text-decoration: none; white-space: nowrap; }',
    '.dc-chrome-az-pager { display: flex; align-items: center; gap: 14px; flex-shrink: 0; }',
    '.dc-chrome-az-arrow { text-decoration: none; line-height: 1; user-select: none; }',
    '.dc-chrome-az-num { line-height: 1; font-variant-numeric: tabular-nums; }',
  ].join('\n');
}

/**
 * Compile slides with corporate brand chrome (SVG marks, slide numbers,
 * running headers, AZ bottom navigation, surface classes, and safe zones).
 *
 * @param {Array<{ index?: number, rel?: string, abs?: string, html: string }>} slides
 * @param {object} config
 * @param {object} pack
 * @param {object|null} stageSpec
 */
export function injectBrandChrome(slides, config = {}, pack = {}, stageSpec = null) {
  const brand = pack?.brand || null;
  if (!brand) {
    return {
      slides: (slides || []).map((s, idx) => ({
        ...s,
        compiledHtml: normalizeWrapperOnly(s.html, s.index ?? idx + 1, s.rel || ''),
        activeSafeZones: [],
        expectedMarks: [],
      })),
      chromeCss: '',
      chromeLayouts: {},
    };
  }

  const brandAssets = pack.brandAssets || brand.brandAssets || new Map();
  const stage = resolveStage(stageSpec, config, brand);
  const allowOptOut = brand.allowOptOut === true;

  if (config?.chrome === false || config?.chrome?.enabled === false) {
    if (!allowOptOut) {
      throw new Error(
        `Brand "${brand.brandId || 'unknown'}" forbids disabling chrome (allowOptOut=false)`
      );
    }
    return {
      slides: (slides || []).map((s, idx) => ({
        ...s,
        compiledHtml: normalizeWrapperOnly(s.html, s.index ?? idx + 1, s.rel || ''),
        activeSafeZones: [],
        expectedMarks: [],
      })),
      chromeCss: '',
      chromeLayouts: {},
    };
  }

  const variantId = config?.variant || config?.chrome?.variant || null;
  const variantSpec = variantId && brand.variants ? brand.variants[variantId] || null : null;
  const surfaceClasses = brand.surfaceClasses || {};
  const allKnownSurfaceClasses = new Set(Object.values(surfaceClasses).filter(Boolean));
  const totalSlides = slides.length;

  // Pass 1: parse slides, enforce opt-out policy, resolve kinds, surfaces, modes, and sections
  let lastSection = '';
  const parsedSlides = slides.map((s, idx) => {
    const slideNum = s.index ?? idx + 1;
    const parsed = parseOpeningTag(s.html);
    const tagName = parsed ? parsed.tagName : 'section';
    const attrs = parsed ? new Map(parsed.attrs) : new Map([['class', 'dc-slide']]);
    const innerHtml = parsed ? parsed.innerHtml : String(s.html || '').trim();

    if (!attrs.has('id')) attrs.set('id', `dc-slide-${slideNum}`);
    attrs.set('data-slide-index', String(slideNum));
    if (s.rel && !attrs.has('data-slide-src')) attrs.set('data-slide-src', s.rel);

    const classes = (attrs.get('class') || 'dc-slide')
      .split(/\s+/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (!classes.includes('dc-slide')) classes.unshift('dc-slide');

    const requestedKind = inferSlideKind(attrs, slideNum, totalSlides, brand, stage);
    const optOut = isOptOutRequested(attrs, requestedKind, brand);
    if (optOut && !allowOptOut) {
      throw new Error(
        `Brand "${brand.brandId || 'unknown'}" forbids chrome opt-out (allowOptOut=false) on slide ${slideNum}`
      );
    }

    const slideKind = brand.kinds?.[requestedKind] ? requestedKind : 'content';
    const kindSpec = brand.kinds?.[slideKind] || {
      defaultSurface: 'light',
      defaultClass: '',
      pptxMasterKey: `DC_CHROME_${String(brand.brandId || 'BRAND').toUpperCase()}_${slideKind.toUpperCase()}`,
      showSlideNumber: false,
      showRunningHeader: false,
      showBottomNav: false,
      marks: [],
    };

    const surface = resolveSurface(attrs, classes, slideKind, kindSpec, brand, variantSpec);
    const chromeMode =
      (attrs.get('data-chrome-mode') || '').trim().toLowerCase() ||
      (config?.chrome?.mode || '').trim().toLowerCase() ||
      brand.defaultMode ||
      'standard';
    const modeSpec =
      brand.modes?.[chromeMode] ||
      brand.modes?.[brand.defaultMode] || {
        runningHeader: true,
        slideNumber: true,
        bottomNav: false,
      };

    const explicitSection = (attrs.get('data-section') || '').trim();
    const explicitNextSection = (attrs.get('data-next-section') || '').trim();

    let currentSection = '';
    if (explicitSection) {
      currentSection = explicitSection;
      lastSection = explicitSection;
    } else if (kindSpec.showRunningHeader || kindSpec.showBottomNav) {
      currentSection = lastSection;
    }

    return {
      orig: s,
      slideNum,
      tagName,
      attrs,
      classes,
      innerHtml,
      optOut,
      slideKind,
      kindSpec,
      surface,
      chromeMode,
      modeSpec,
      explicitSection,
      explicitNextSection,
      currentSection,
    };
  });

  // Compute AZ nav sections list (explicit config OR auto-discovered unique data-section slides)
  let navSections = [];
  if (Array.isArray(config?.chrome?.sections) && config.chrome.sections.length > 0) {
    navSections = config.chrome.sections
      .map((entry) => {
        if (!entry) return null;
        const label = String(entry.label ?? entry.title ?? entry.name ?? '').trim();
        const slideIndex = Number(entry.slide ?? entry.slideIndex ?? entry.index ?? 1);
        if (!label) return null;
        return { label, slideIndex };
      })
      .filter(Boolean);
  } else {
    const seen = new Set();
    for (const ps of parsedSlides) {
      if (ps.explicitSection && !seen.has(ps.explicitSection)) {
        seen.add(ps.explicitSection);
        navSections.push({ label: ps.explicitSection, slideIndex: ps.slideNum });
      }
    }
  }

  const chromeLayouts = {};
  const compiledSlides = [];

  // Pass 2: compute forward nextSection and inject chrome markup
  for (let i = 0; i < parsedSlides.length; i++) {
    const ps = parsedSlides[i];
    const {
      orig,
      slideNum,
      tagName,
      attrs,
      classes,
      innerHtml,
      optOut,
      slideKind,
      kindSpec,
      surface,
      chromeMode,
      modeSpec,
      currentSection,
      explicitNextSection,
    } = ps;

    if (optOut) {
      const htmlOut = `<${tagName} ${serializeAttrs(attrs)}>${innerHtml}</${tagName}>`;
      compiledSlides.push({
        ...orig,
        index: slideNum,
        slideKind,
        surface,
        chromeMode,
        masterKey: null,
        section: currentSection,
        nextSection: '',
        compiledHtml: htmlOut,
        activeSafeZones: [],
        expectedMarks: [],
      });
      continue;
    }

    // Scan forward for next distinct non-empty section
    let nextSection = explicitNextSection;
    if (!nextSection) {
      for (let j = i + 1; j < parsedSlides.length; j++) {
        const cand = parsedSlides[j].explicitSection || parsedSlides[j].currentSection;
        if (cand && cand !== currentSection) {
          nextSection = cand;
          break;
        }
      }
    }

    const masterKey =
      kindSpec.pptxMasterKey ||
      `DC_CHROME_${String(brand.brandId || 'BRAND').toUpperCase()}_${slideKind.toUpperCase()}`;

    // Apply surface class cleanly
    const targetSurfaceClass = surfaceClasses[surface] ?? kindSpec.defaultClass ?? '';
    const hasExplicitSurfaceOverride = Boolean(attrs.get('data-surface')) || Boolean(variantSpec);
    if (targetSurfaceClass) {
      if (hasExplicitSurfaceOverride) {
        for (let k = classes.length - 1; k >= 0; k--) {
          if (allKnownSurfaceClasses.has(classes[k]) && classes[k] !== targetSurfaceClass) {
            classes.splice(k, 1);
          }
        }
      }
      if (!classes.includes(targetSurfaceClass)) {
        classes.push(targetSurfaceClass);
      }
    }

    attrs.set('class', classes.join(' '));
    attrs.set('data-slide-kind', slideKind);
    attrs.set('data-surface', surface);
    attrs.set('data-chrome-mode', chromeMode);
    attrs.set('data-chrome-master', masterKey);

    const activeSafeZones = [];
    const expectedMarks = [];
    const chromeParts = [];

    // 1. Static SVG Marks
    for (const mark of kindSpec.marks || []) {
      const assetEntry = getBrandAsset(brandAssets, mark.asset);
      if (!assetEntry) {
        throw new Error(
          `Brand "${brand.brandId || 'unknown'}": missing loaded asset "${mark.asset}" for mark "${mark.id}"`
        );
      }

      const rect = resolveRect(mark, stage);
      const safeZone = resolveSafeZone(mark, stage);
      if (safeZone) activeSafeZones.push(safeZone);

      expectedMarks.push({
        id: mark.id,
        asset: mark.asset,
        rect,
        pptxLayer: mark.pptxLayer || 'layout',
        masterKey,
      });

      if (!chromeLayouts[masterKey]) {
        chromeLayouts[masterKey] = {
          masterKey,
          slideKind,
          marks: [],
        };
      }
      if (!chromeLayouts[masterKey].marks.some((m) => m.id === mark.id)) {
        chromeLayouts[masterKey].marks.push({
          id: mark.id,
          asset: mark.asset,
          svgBuf: assetEntry.buffer,
          svgText: assetEntry.svgText,
          rectPx: rect,
          pptxLayer: mark.pptxLayer || 'layout',
        });
      }

      chromeParts.push(
        `<div data-dc-chrome="mark" data-chrome-id="${escapeHtml(mark.id)}" data-chrome-part="${escapeHtml(
          mark.part || 'corner-mark'
        )}" data-chrome-asset="${escapeHtml(mark.asset)}" data-chrome-master="${escapeHtml(
          masterKey
        )}" style="position:absolute;left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${
          rect.h
        }px;pointer-events:none;z-index:90;">${assetEntry.svgText.trim()}</div>`
      );
    }

    // 2. Slide Number
    const snSpec = brand.components?.slideNumber;
    if (modeSpec.slideNumber && kindSpec.showSlideNumber && snSpec) {
      const r = resolveRect(snSpec, stage);
      const snColor = snSpec.colors?.[surface] || snSpec.colors?.light || '#555555';
      const fontFamily = snSpec.fontFamily ? `'${escapeHtml(snSpec.fontFamily)}',sans-serif` : 'inherit';
      chromeParts.push(
        `<div data-dc-chrome="slide-number" data-export="text" class="dc-chrome-num tabular" style="position:absolute;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;font-family:${fontFamily};font-size:${snSpec.fontSizePx}px;color:${snColor};line-height:1.2;z-index:85;">${slideNum}</div>`
      );
    }

    // 3. Running Header
    const rhSpec = brand.components?.runningHeader;
    if (
      modeSpec.runningHeader &&
      kindSpec.showRunningHeader &&
      rhSpec &&
      (currentSection || nextSection)
    ) {
      const r = resolveRect(rhSpec, stage);
      const rhSafe = resolveSafeZone(rhSpec, stage);
      if (rhSafe) activeSafeZones.push(rhSafe);

      const rhColors = rhSpec.colors?.[surface] || rhSpec.colors?.light || {
        primary: '#111111',
        secondary: '#555555',
      };
      const fontFamily = rhSpec.fontFamily ? `'${escapeHtml(rhSpec.fontFamily)}',sans-serif` : 'inherit';
      const prefix = rhSpec.nextPrefix || '';
      const transformCss = rhSpec.uppercase ? 'text-transform:uppercase;' : '';
      const lines = [];
      if (currentSection) {
        lines.push(
          `<div class="dc-chrome-header-primary" data-export="text" style="color:${rhColors.primary};">${escapeHtml(
            currentSection
          )}</div>`
        );
      }
      if (nextSection) {
        lines.push(
          `<div class="dc-chrome-header-next" data-export="text" style="color:${rhColors.secondary};">${escapeHtml(
            prefix + nextSection
          )}</div>`
        );
      }
      chromeParts.push(
        `<div data-dc-chrome="running-header" class="dc-chrome-header" style="position:absolute;left:${r.x}px;top:${r.y}px;max-width:${r.maxW}px;font-family:${fontFamily};font-size:${rhSpec.fontSizePx}px;line-height:${
          rhSpec.lineHeight || 1.22
        };${transformCss}z-index:85;">${lines.join('')}</div>`
      );
    }

    // 4. Bottom Navigation (AZ mode)
    const bnSpec = brand.components?.bottomNav;
    if (modeSpec.bottomNav && kindSpec.showBottomNav && bnSpec) {
      const r = resolveRect(bnSpec, stage);
      const bnSafe = resolveSafeZone(bnSpec, stage);
      if (bnSafe) activeSafeZones.push(bnSafe);

      const isDarkSurface = surface === 'slate' || surface === 'dark' || surface === 'brand';
      const idleColor = isDarkSurface
        ? bnSpec.colors?.slateIdle || '#CCCCCC'
        : bnSpec.colors?.idle || '#555555';
      const activeColor = isDarkSurface
        ? bnSpec.colors?.slateActive || '#FFFFFF'
        : bnSpec.colors?.active || '#111111';
      const numColor = isDarkSurface
        ? bnSpec.colors?.slateNumber || bnSpec.colors?.slateIdle || '#CCCCCC'
        : bnSpec.colors?.number || '#555555';
      const fontFamily = bnSpec.fontFamily ? `'${escapeHtml(bnSpec.fontFamily)}',sans-serif` : 'inherit';

      // Determine active section (exact label match, or last section starting <= slideNum)
      let activeIdx = navSections.findIndex((sec) => currentSection && sec.label === currentSection);
      if (activeIdx === -1) {
        for (let sIdx = navSections.length - 1; sIdx >= 0; sIdx--) {
          if (navSections[sIdx].slideIndex <= slideNum) {
            activeIdx = sIdx;
            break;
          }
        }
      }

      const linkHtml = navSections
        .map((sec, sIdx) => {
          const isActive = sIdx === activeIdx;
          const col = isActive ? activeColor : idleColor;
          return `<a class="dc-chrome-az-link${isActive ? ' is-active' : ''}" href="#dc-slide-${
            sec.slideIndex
          }" data-slide-jump="${sec.slideIndex}" data-export-exact-width="true" style="color:${col};">${escapeHtml(
            sec.label
          )}</a>`;
        })
        .join('');

      const prevSlide = Math.max(1, slideNum - 1);
      const nextSlide = Math.min(totalSlides, slideNum + 1);
      const arrowSize = bnSpec.arrowFontSizePx || 22;
      const numSize = bnSpec.numFontSizePx || 20;

      const pagerHtml =
        `<div class="dc-chrome-az-pager">` +
        `<a class="dc-chrome-az-arrow" href="#dc-slide-${prevSlide}" data-slide-jump="${prevSlide}" data-export-exact-width="true" aria-label="Previous slide" style="font-size:${arrowSize}px;color:${idleColor};">‹</a>` +
        `<span class="dc-chrome-az-num tabular" data-export="text" style="font-size:${numSize}px;color:${numColor};">${slideNum}</span>` +
        `<a class="dc-chrome-az-arrow" href="#dc-slide-${nextSlide}" data-slide-jump="${nextSlide}" data-export-exact-width="true" aria-label="Next slide" style="font-size:${arrowSize}px;color:${idleColor};">›</a>` +
        `</div>`;

      chromeParts.push(
        `<nav data-dc-chrome="bottom-nav" class="dc-chrome-az-nav" style="position:absolute;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;font-family:${fontFamily};font-size:${bnSpec.fontSizePx}px;z-index:85;"><div class="dc-chrome-az-links">${linkHtml}</div>${pagerHtml}</nav>`
      );
    }

    const chromeHtml = chromeParts.join('\n');
    const placeholderRe = /<dc-chrome(?:\s[^>]*)?(?:\/>|>\s*<\/dc-chrome>)/i;
    const finalInner = placeholderRe.test(innerHtml)
      ? innerHtml.replace(placeholderRe, chromeHtml)
      : chromeHtml
        ? `\n${chromeHtml}\n${innerHtml}`
        : innerHtml;

    const compiledHtml = `<${tagName} ${serializeAttrs(attrs)}>${finalInner}</${tagName}>`;

    compiledSlides.push({
      ...orig,
      index: slideNum,
      slideKind,
      surface,
      chromeMode,
      masterKey,
      section: currentSection,
      nextSection,
      compiledHtml,
      activeSafeZones,
      expectedMarks,
    });
  }

  return {
    slides: compiledSlides,
    chromeCss: buildChromeCss(),
    chromeLayouts,
  };
}
