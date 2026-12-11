/**
 * DOM Quality, Physical Legibility & Spatial Harmony Linter (DeckCraft V2).
 * Runs inside Playwright Chromium on rendered slides (supports 16x9, a4-portrait, custom stageSpec).
 * Enforces:
 *   - brand-chrome-guard (marks, SVG paths-only, exact coords, forbidden selectors, safe zones)
 *   - text-visibility-clipping (TreeWalker Range rects vs stage & overflow ancestors)
 *   - optical-legibility (tier minBodyPx, footnote min, APCA contrast, banned AI display fonts)
 *   - prose-wall-and-anchors (structuring containers > 260w, dual-layer bold anchors & skimLine)
 *   - container-dead-void (boxed surface ink intervals)
 *   - space-between-void-trap (flex-column void gaps)
 *   - sibling-parity-drift (visual row line/height parity)
 *   - redundant-wrapper-card (boxed wrappers around single table/chart)
 *   - footer-clearance (explicit & heuristic footers)
 *   - sync-footer-baseline ([data-sync-line="footer"] row alignment)
 *   - Russian typography (no m-dash, no straight Cyrillic quotes, spaced hyphen warning)
 *   - Topology cadence (WARNING, exempt on dossier/deep-dossier series)
 */
import {
  DENSITY_TIERS,
  EXEMPT_SPATIAL_TOPOLOGIES,
  OPTICAL_SCALES,
  READING_DENSITY_TIERS,
  recommendOpticalScale,
  resolveSlideDensityTier,
  resolveSpatialIntent,
} from './density-rules.mjs';

export async function runDomLint(page, assembled = {}) {
  const config = assembled?.config || {};
  const pack = assembled?.pack || {};
  const tokens = pack.tokens || {};
  const stageSpec = assembled?.stageSpec || config.stageSpec || null;
  const stageW = stageSpec?.widthPx || 1920;
  const stageH = stageSpec?.heightPx || 1080;
  const format = stageSpec?.format || config.format || '16x9';
  const visualRegister = config.visualRegister || tokens.visualRegister || 'pitch';
  const pptxPolicy = config.pptxPolicy || tokens.pptxPolicy || 'visual-rich';
  const readingMode = config.readingMode || tokens.readingMode || null;
  const packId = pack.id || tokens.id || config.pack || '';
  const brand = pack.brand || tokens.brand || config.brand || null;
  const brandChrome = assembled?.brandChrome || null;

  // Step 1: Read slide metadata to resolve exact density tiers via shared density-rules.mjs
  const slideMeta = await page.evaluate(async () => {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    return Array.from(document.querySelectorAll('.dc-slide')).map((slide) => ({
      topology: slide.getAttribute('data-topology') || 'custom',
      explicitDensity: slide.getAttribute('data-density') || null,
      slideKind: slide.getAttribute('data-slide-kind') || null,
    }));
  });

  const resolvedTiers = slideMeta.map((m) =>
    resolveSlideDensityTier(m.topology, m.explicitDensity, readingMode, format)
  );

  // Step 2: Run full DOM lint inside Playwright Chromium
  const result = await page.evaluate(
    ({
      stageW,
      stageH,
      visualRegister,
      pptxPolicy,
      packId,
      brand,
      brandChrome,
      resolvedTiers,
      densityTiers,
      exemptTopologies,
      readingTiers,
      resolveSpatialIntentSrc,
      recommendOpticalScaleSrc,
    }) => {
      const resolveSpatialIntentLocal = new Function('return ' + resolveSpatialIntentSrc)();
      const scaleRecommendLocal = new Function('return ' + recommendOpticalScaleSrc)();
      const errors = [];
      const warnings = [];
      const exemptSet = new Set(exemptTopologies);
      const readingSet = new Set(readingTiers);
      const isBusinessMode =
        visualRegister === 'pitch' ||
        visualRegister === 'boardroom' ||
        pptxPolicy === 'strict-corporate';

      const BANNED_DISPLAY_FONTS = [
        'inter',
        'space grotesk',
        'playfair display',
        'fraunces',
        'cormorant',
        'syne',
      ];

      function parseRgb(str) {
        if (!str) return null;
        const m = String(str).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        if (!m) return null;
        return {
          r: parseInt(m[1], 10),
          g: parseInt(m[2], 10),
          b: parseInt(m[3], 10),
          a: m[4] !== undefined ? parseFloat(m[4]) : 1,
        };
      }

      function compositeRgb(fg, bg) {
        const a = fg.a ?? 1;
        return {
          r: bg.r * (1 - a) + fg.r * a,
          g: bg.g * (1 - a) + fg.g * a,
          b: bg.b * (1 - a) + fg.b * a,
          a: 1,
        };
      }

      function srgbToY(rgb) {
        const lin = (c) => Math.pow(Math.max(0, Math.min(255, c)) / 255, 2.4);
        return 0.2126729 * lin(rgb.r) + 0.7151522 * lin(rgb.g) + 0.072175 * lin(rgb.b);
      }

      function apcaLc(txtRgb, bgRgb) {
        let Ytxt = srgbToY(txtRgb);
        let Ybg = srgbToY(bgRgb);
        if (Ytxt < 0.022) Ytxt += Math.pow(0.022 - Ytxt, 1.414);
        if (Ybg < 0.022) Ybg += Math.pow(0.022 - Ybg, 1.414);
        if (Math.abs(Ybg - Ytxt) < 0.0005) return 0;
        if (Ybg > Ytxt) {
          const sapc = (Math.pow(Ybg, 0.56) - Math.pow(Ytxt, 0.57)) * 1.14;
          return sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
        }
        const sapc = (Math.pow(Ybg, 0.65) - Math.pow(Ytxt, 0.62)) * 1.14;
        return sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
      }

      function resolveOpaqueBg(el, fallback = { r: 245, g: 245, b: 245, a: 1 }) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const cs = getComputedStyle(cur);
          const bg = parseRgb(cs.backgroundColor);
          if (bg && bg.a >= 0.75) return bg;
          cur = cur.parentElement;
        }
        return fallback;
      }

      function isHiddenEl(el) {
        if (!el || el.nodeType !== 1) return true;
        if (el.closest('aside[data-notes]')) return true;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.01) {
          return true;
        }
        const r = el.getBoundingClientRect();
        return r.width <= 0.5 || r.height <= 0.5;
      }

      function isChromeEl(el) {
        return Boolean(el && el.nodeType === 1 && el.closest('[data-dc-chrome]'));
      }

      function isFullSlideBg(el, sRect) {
        const r = el.getBoundingClientRect();
        return r.width >= sRect.width - 8 && r.height >= sRect.height - 8;
      }

      const ATOMIC_TAGS = new Set([
        'DC-CHART',
        'DC-TABLE',
        'DC-LOGO',
        'TABLE',
        'IMG',
        'SVG',
        'CANVAS',
        'FX-3D-STAGE',
        'FX-ASCII',
        'FX-DITHER',
        'FX-SHADER-BG',
        'FX-VECTOR',
      ]);

      function isAtomicElement(el) {
        if (!el || el.nodeType !== 1) return false;
        if (ATOMIC_TAGS.has(el.tagName)) return true;
        if (el.tagName.startsWith('FX-') && el.tagName !== 'FX-GLASS') return true;
        return false;
      }

      const CJK_RE = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/;

      function isVisibleBoxedSurface(el, slideBgRgb, sRect) {
        if (!el || el.nodeType !== 1) return false;
        if (el.classList.contains('dc-slide')) return false;
        if (isChromeEl(el) || isHiddenEl(el)) return false;
        if (
          ATOMIC_TAGS.has(el.tagName) ||
          el.classList.contains('dc-glass-plane') ||
          ['TR', 'TD', 'TH', 'THEAD', 'TBODY', 'SCRIPT', 'STYLE', 'ASIDE'].includes(el.tagName)
        ) {
          return false;
        }
        if (el.getAttribute('data-export') === 'plate' && el.parentElement?.tagName === 'FX-GLASS') {
          return false;
        }
        if (isFullSlideBg(el, sRect)) return false;

        if (el.tagName === 'FX-GLASS' || el.classList.contains('fx-glass')) {
          return true;
        }

        const cs = getComputedStyle(el);

        // Distinct background check
        if (cs.backgroundImage && cs.backgroundImage !== 'none' && cs.backgroundImage.includes('gradient')) {
          return true;
        }
        const bg = parseRgb(cs.backgroundColor);
        if (bg && bg.a >= 0.05) {
          const parentBg = el.parentElement ? resolveOpaqueBg(el.parentElement, slideBgRgb) : slideBgRgb;
          const eff = compositeRgb(bg, parentBg);
          const deltaVsSlide = Math.max(
            Math.abs(eff.r - slideBgRgb.r),
            Math.abs(eff.g - slideBgRgb.g),
            Math.abs(eff.b - slideBgRgb.b)
          );
          const deltaVsParent = Math.max(
            Math.abs(eff.r - parentBg.r),
            Math.abs(eff.g - parentBg.g),
            Math.abs(eff.b - parentBg.b)
          );
          if (Math.max(deltaVsSlide, deltaVsParent) >= 6) {
            return true;
          }
        }

        // Full 4-sided border check (single-sided border-left / border-top do NOT count)
        const bT = parseFloat(cs.borderTopWidth) || 0;
        const bR = parseFloat(cs.borderRightWidth) || 0;
        const bB = parseFloat(cs.borderBottomWidth) || 0;
        const bL = parseFloat(cs.borderLeftWidth) || 0;
        const hasAll4Widths = bT >= 0.5 && bR >= 0.5 && bB >= 0.5 && bL >= 0.5;
        if (hasAll4Widths) {
          const styles = [
            cs.borderTopStyle,
            cs.borderRightStyle,
            cs.borderBottomStyle,
            cs.borderLeftStyle,
          ];
          const colors = [
            parseRgb(cs.borderTopColor),
            parseRgb(cs.borderRightColor),
            parseRgb(cs.borderBottomColor),
            parseRgb(cs.borderLeftColor),
          ];
          const allVisible =
            styles.every((st) => st && st !== 'none' && st !== 'hidden') &&
            colors.every((c) => c && c.a > 0.02);
          if (allVisible) return true;
        }

        return false;
      }

      function parseRadiusPx(val, rect) {
        if (!val) return 0;
        const n = parseFloat(val) || 0;
        if (String(val).trim().endsWith('%') && rect) {
          return (n / 100) * Math.min(rect.width || 0, rect.height || 0);
        }
        return n;
      }

      function getCornerRadii(cs, rect) {
        const tl = parseRadiusPx(cs.borderTopLeftRadius, rect);
        const tr = parseRadiusPx(cs.borderTopRightRadius, rect);
        const br = parseRadiusPx(cs.borderBottomRightRadius, rect);
        const bl = parseRadiusPx(cs.borderBottomLeftRadius, rect);
        return {
          tl,
          tr,
          br,
          bl,
          max: Math.max(tl, tr, br, bl),
          min: Math.min(tl, tr, br, bl),
        };
      }

      function isBgDecorEl(el, sRect) {
        if (!el || el.nodeType !== 1) return true;
        if (el.hasAttribute('data-bg-layer') || el.closest('[data-bg-layer]')) return true;
        if (el.classList.contains('dc-glass-plane')) return true;
        if (el.getAttribute('data-export') === 'plate' && el.parentElement?.tagName === 'FX-GLASS') return true;
        if (isFullSlideBg(el, sRect)) return true;
        return false;
      }

      function getBorderSides(cs) {
        const specs = [
          { side: 'top', w: parseFloat(cs.borderTopWidth) || 0, st: cs.borderTopStyle, c: parseRgb(cs.borderTopColor) },
          { side: 'right', w: parseFloat(cs.borderRightWidth) || 0, st: cs.borderRightStyle, c: parseRgb(cs.borderRightColor) },
          { side: 'bottom', w: parseFloat(cs.borderBottomWidth) || 0, st: cs.borderBottomStyle, c: parseRgb(cs.borderBottomColor) },
          { side: 'left', w: parseFloat(cs.borderLeftWidth) || 0, st: cs.borderLeftStyle, c: parseRgb(cs.borderLeftColor) },
        ];
        return specs.map((s) => ({
          ...s,
          vis: s.w >= 0.5 && Boolean(s.st) && s.st !== 'none' && s.st !== 'hidden' && Boolean(s.c && s.c.a >= 0.15),
        }));
      }

      function measureInkIntervals(el) {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const padT = parseFloat(cs.paddingTop) || 0;
        const padB = parseFloat(cs.paddingBottom) || 0;
        const bT = parseFloat(cs.borderTopWidth) || 0;
        const bB = parseFloat(cs.borderBottomWidth) || 0;
        const innerTop = r.top + padT + bT;
        const innerBottom = r.bottom - padB - bB;
        const innerH = Math.max(0, innerBottom - innerTop);

        const rawIntervals = [];
        const atomicEls = [];

        // Collect atomic elements directly
        const allDesc = el.querySelectorAll(
          'dc-chart, dc-table, table, img, svg, canvas, fx-3d-stage, fx-ascii, fx-dither, fx-shader-bg, fx-vector'
        );
        for (const a of allDesc) {
          if (isHiddenEl(a) || isChromeEl(a)) continue;
          // Skip nested atomic inside another atomic (e.g. svg inside dc-chart, table inside dc-table)
          if (atomicEls.some((parentA) => parentA.contains(a))) continue;
          atomicEls.push(a);
          const ar = a.getBoundingClientRect();
          if (ar.height > 0.5 && ar.width > 0.5) {
            rawIntervals.push([
              Math.max(innerTop, ar.top),
              Math.min(innerBottom, ar.bottom),
            ]);
          }
        }

        // Collect text line rects via TreeWalker
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (!node.nodeValue || !node.nodeValue.trim()) continue;
          const p = node.parentElement;
          if (!p || isHiddenEl(p) || isChromeEl(p)) continue;
          if (p.closest('script, style, noscript, aside[data-notes]')) continue;
          if (atomicEls.some((a) => a.contains(p))) continue;

          const range = document.createRange();
          range.selectNodeContents(node);
          const rects = range.getClientRects();
          for (const rr of rects) {
            if (rr.width > 0.5 && rr.height > 0.5) {
              rawIntervals.push([
                Math.max(innerTop, rr.top),
                Math.min(innerBottom, rr.bottom),
              ]);
            }
          }
        }

        const valid = rawIntervals.filter(([t, b]) => b > t + 0.25);
        if (!valid.length || innerH <= 0) {
          return {
            innerH,
            inkHeight: 0,
            fill: 0,
            deadPx: innerH,
            topGap: innerH,
            botGap: innerH,
            maxEdge: innerH,
            edgeRatio: innerH > 0 ? 1 : 0,
            bands: [],
          };
        }

        valid.sort((a, b) => a[0] - b[0]);

        // Merge nearby line rects into semantic bands (gaps <= 32px count as normal leading/paragraph spacing)
        const bands = [];
        for (const [t, b] of valid) {
          const prev = bands[bands.length - 1];
          if (!prev || t - prev[1] > 32) {
            bands.push([t, b]);
          } else {
            prev[1] = Math.max(prev[1], b);
          }
        }

        const inkHeight = bands.reduce((acc, [t, b]) => acc + (b - t), 0);
        const topGap = Math.max(0, bands[0][0] - innerTop);
        const botGap = Math.max(0, innerBottom - bands[bands.length - 1][1]);
        const maxEdge = Math.max(topGap, botGap);
        const fill = innerH > 0 ? Math.min(1, inkHeight / innerH) : 1;
        const deadPx = Math.max(0, innerH - inkHeight);
        const edgeRatio = innerH > 0 ? (topGap + botGap) / innerH : 0;

        return {
          innerH,
          inkHeight,
          fill,
          deadPx,
          topGap,
          botGap,
          maxEdge,
          edgeRatio,
          bands,
        };
      }

      function countVisualLinesInEl(el) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const lineTops = [];
        let node;
        while ((node = walker.nextNode())) {
          if (!node.nodeValue || !node.nodeValue.trim()) continue;
          const p = node.parentElement;
          if (!p || isHiddenEl(p) || isChromeEl(p)) continue;
          if (p.closest('script, style, noscript, aside[data-notes], dc-chart, svg')) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const rects = range.getClientRects();
          for (const rr of rects) {
            if (rr.width > 0.5 && rr.height > 0.5) {
              lineTops.push(rr.top);
            }
          }
        }
        if (!lineTops.length) return 0;
        lineTops.sort((a, b) => a - b);
        let lines = 1;
        let lastTop = lineTops[0];
        for (let i = 1; i < lineTops.length; i++) {
          if (lineTops[i] - lastTop > 4) {
            lines++;
            lastTop = lineTops[i];
          }
        }
        return lines;
      }

      function computeMaxEmptyRectRatio(slide, sRect) {
        const cols = 24;
        const rows = 16;
        const cellW = sRect.width / cols;
        const cellH = sRect.height / rows;
        const grid = Array.from({ length: rows }, () => new Uint8Array(cols));

        function markRect(r) {
          const l = r.left - sRect.left;
          const t = r.top - sRect.top;
          const rr = r.right - sRect.left;
          const b = r.bottom - sRect.top;
          const c0 = Math.max(0, Math.floor(l / cellW));
          const c1 = Math.min(cols - 1, Math.floor((rr - 0.5) / cellW));
          const r0 = Math.max(0, Math.floor(t / cellH));
          const r1 = Math.min(rows - 1, Math.floor((b - 0.5) / cellH));
          for (let y = r0; y <= r1; y++) {
            for (let x = c0; x <= c1; x++) {
              grid[y][x] = 1;
            }
          }
        }

        // Mark atomic visual blocks & chrome (exclude background layers)
        slide
          .querySelectorAll('dc-table, dc-chart, dc-logo, table, img, svg, canvas, [data-dc-chrome]')
          .forEach((el) => {
            if (isHiddenEl(el) || isFullSlideBg(el, sRect)) return;
            if (el.hasAttribute('data-bg-layer') || el.closest('[data-bg-layer], fx-shader-bg')) return;
            markRect(el.getBoundingClientRect());
          });

        // Mark text rects
        const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (!node.nodeValue || !node.nodeValue.trim()) continue;
          const p = node.parentElement;
          if (!p || isHiddenEl(p) || p.closest('script, style, aside[data-notes]')) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const rr of range.getClientRects()) {
            if (rr.width > 0.5 && rr.height > 0.5) markRect(rr);
          }
        }

        // Largest empty rectangle via histogram
        const heights = new Int32Array(cols);
        let maxCells = 0;
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            heights[x] = grid[y][x] === 0 ? heights[x] + 1 : 0;
          }
          for (let x = 0; x < cols; x++) {
            let minH = heights[x];
            if (minH === 0) continue;
            for (let k = x; k < cols && heights[k] > 0; k++) {
              if (heights[k] < minH) minH = heights[k];
              const area = minH * (k - x + 1);
              if (area > maxCells) maxCells = area;
            }
          }
        }

        return Number((maxCells / (rows * cols)).toFixed(3));
      }

      function computeContainRect(el) {
        const r = el.getBoundingClientRect();
        if (r.width <= 0.5 || r.height <= 0.5) return null;
        if (el.tagName !== 'IMG') return r;
        const cs = getComputedStyle(el);
        const natW = el.naturalWidth || 0;
        const natH = el.naturalHeight || 0;
        if (cs.objectFit !== 'contain' || natW <= 0 || natH <= 0) return r;
        const imgAspect = natW / natH;
        const boxAspect = r.width / r.height;
        let left = r.left;
        let top = r.top;
        let width = r.width;
        let height = r.height;
        if (imgAspect > boxAspect) {
          height = r.width / imgAspect;
          top += (r.height - height) * 0.5;
        } else {
          width = r.height * imgAspect;
          left += (r.width - width) * 0.5;
        }
        return { left, top, right: left + width, bottom: top + height, width, height };
      }

      function resolveChartPlotInkRects(chartEl) {
        const out = [];
        const hdr = chartEl.querySelector('.dc-chart-header');
        if (hdr && !isHiddenEl(hdr)) {
          const hr = hdr.getBoundingClientRect();
          if (hr.width > 1 && hr.height > 1) out.push(hr);
        }
        const svg = chartEl.querySelector('svg.dc-chart-svg, svg');
        if (svg && !isHiddenEl(svg) && svg.querySelector('path, rect, circle, ellipse, line, polyline, polygon, text')) {
          const sr = svg.getBoundingClientRect();
          if (sr.width > 10 && sr.height > 10) out.push(sr);
        }
        return out;
      }

      function intersectWithClipAncestors(rawRect, el, slide) {
        let l = rawRect.left;
        let t = rawRect.top;
        let r = rawRect.right;
        let b = rawRect.bottom;
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const acs = getComputedStyle(cur);
          if (
            cur === slide ||
            ['hidden', 'clip', 'scroll', 'auto'].includes(acs.overflowY) ||
            ['hidden', 'clip', 'scroll', 'auto'].includes(acs.overflowX)
          ) {
            const ar = cur.getBoundingClientRect();
            l = Math.max(l, ar.left);
            t = Math.max(t, ar.top);
            r = Math.min(r, ar.right);
            b = Math.min(b, ar.bottom);
            if (r <= l + 0.5 || b <= t + 0.5) return null;
          }
          if (cur === slide) break;
          cur = cur.parentElement;
        }
        return { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t };
      }

      function measureWorkAreaV4(slide, sRect, stageW, stageH, headerSkipEls, footerBandEls) {
        const csSlide = getComputedStyle(slide);
        const padL = parseFloat(csSlide.paddingLeft) || 0;
        const padR = parseFloat(csSlide.paddingRight) || 0;
        const padT = parseFloat(csSlide.paddingTop) || 0;
        const padB = parseFloat(csSlide.paddingBottom) || 0;

        const isA4 = stageW < 1400;
        const chromeMode = (slide.getAttribute('data-chrome-mode') || '').trim().toLowerCase();
        const isAzNavActive = chromeMode === 'az' && Boolean(slide.querySelector('[data-dc-chrome="bottom-nav"]'));

        const L = Math.max(isA4 ? 36 : 48, padL || (isA4 ? 52 : 64));
        const R = Math.min(stageW - (isA4 ? 36 : 48), stageW - (padR || (isA4 ? 52 : 64)));
        const T0 = padT > 0 ? padT : chromeMode === 'standard' ? (isA4 ? 80 : 96) : isA4 ? 44 : chromeMode === 'az' ? 38 : 54;
        const B0 = stageH - (padB > 0 ? padB : isAzNavActive ? (isA4 ? 92 : 96) : isA4 ? 44 : 54);

        let workTop = T0;
        const headerGap = isA4 ? 12 : 16;
        for (const hs of headerSkipEls) {
          const hr = hs.getBoundingClientRect();
          const hBot = hr.bottom - sRect.top;
          if (hBot > 0 && hBot < stageH * 0.45) {
            workTop = Math.max(workTop, hBot + headerGap);
          }
        }

        let minFooterTop = Infinity;
        for (const fel of footerBandEls) {
          const fTop = fel.getBoundingClientRect().top - sRect.top;
          if (fTop > stageH * 0.65) {
            minFooterTop = Math.min(minFooterTop, fTop);
          }
        }
        const footerGapSpec = 20;
        const workBottom = Number.isFinite(minFooterTop) ? Math.min(B0, minFooterTop - footerGapSpec) : B0;
        const workW = Math.max(1, R - L);
        const workH = Math.max(1, workBottom - workTop);
        const workRect = { left: L, top: workTop, right: R, bottom: workBottom, width: workW, height: workH };

        const isExcludedFromInk = (nodeEl) => {
          if (!nodeEl || isHiddenEl(nodeEl) || isChromeEl(nodeEl)) return true;
          if (nodeEl.closest('aside[data-notes], script, style, noscript, [data-bg-layer], fx-shader-bg')) return true;
          for (const hs of headerSkipEls) {
            if (nodeEl === hs || hs.contains(nodeEl)) return true;
          }
          for (const fs of footerBandEls) {
            if (nodeEl === fs || fs.contains(nodeEl)) return true;
          }
          return false;
        };

        const inkRects = [];
        const addInkRect = (clientRect) => {
          if (!clientRect) return;
          const x0 = Math.max(L, clientRect.left - sRect.left);
          const y0 = Math.max(workTop, clientRect.top - sRect.top);
          const x1 = Math.min(R, clientRect.right - sRect.left);
          const y1 = Math.min(workBottom, clientRect.bottom - sRect.top);
          if (x1 - x0 > 1 && y1 - y0 > 1) {
            inkRects.push({ l: x0, t: y0, r: x1, b: y1, w: x1 - x0, h: y1 - y0 });
          }
        };

        // Tables: actual rendered <tr> rows (empty dc-table contributes 0 ink)
        slide.querySelectorAll('dc-table, table').forEach((tblHost) => {
          if (tblHost.tagName === 'TABLE' && tblHost.closest('dc-table')) return;
          if (isExcludedFromInk(tblHost)) return;
          const rows = tblHost.querySelectorAll('tr');
          rows.forEach((tr) => {
            if (!isHiddenEl(tr)) addInkRect(tr.getBoundingClientRect());
          });
        });

        // Charts: hydrated .dc-chart-header + svg plot footprint (empty dc-chart contributes 0 ink)
        slide.querySelectorAll('dc-chart').forEach((chartEl) => {
          if (isExcludedFromInk(chartEl)) return;
          for (const cr of resolveChartPlotInkRects(chartEl)) {
            addInkRect(cr);
          }
        });

        // Images (contain-aware), standalone SVG graphics (excluding 1-3px hairline bars), canvas & FX media
        slide.querySelectorAll('img, svg, canvas, fx-vector, fx-3d-stage, fx-ascii, fx-dither, dc-proportion-bar, dc-scenario-range').forEach((el) => {
          if (isExcludedFromInk(el) || isFullSlideBg(el, sRect)) return;
          if (el.closest('dc-chart, dc-table, table')) return;
          if (el.tagName === 'SVG' && el.closest('fx-vector')) return;
          const r = el.tagName === 'IMG' ? computeContainRect(el) : el.getBoundingClientRect();
          if (!r) return;
          if ((r.height <= 4 && r.width > 20) || (r.width <= 4 && r.height > 20)) return;
          addInkRect(r);
        });

        // Visible non-clipped text rects via TreeWalker
        const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
        let tNode;
        while ((tNode = walker.nextNode())) {
          if (!tNode.nodeValue || !tNode.nodeValue.trim()) continue;
          const p = tNode.parentElement;
          if (!p || isExcludedFromInk(p)) continue;
          if (p.closest('dc-table, table, dc-chart')) continue;
          const range = document.createRange();
          range.selectNodeContents(tNode);
          for (const rawR of range.getClientRects()) {
            if (rawR.width <= 0.5 || rawR.height <= 0.5) continue;
            const clipped = intersectWithClipAncestors(rawR, p, slide);
            if (clipped) addInkRect(clipped);
          }
        }

        // Declared editorial pause rectangles (subtract ONLY from 2D empty void search, NOT ink)
        const pauseRects = [];
        slide.querySelectorAll('[data-editorial-pause][data-pause-reason]').forEach((el) => {
          const reason = (el.getAttribute('data-pause-reason') || '').trim();
          if (!reason || isHiddenEl(el) || isChromeEl(el)) return;
          const pr = el.getBoundingClientRect();
          const x0 = Math.max(L, pr.left - sRect.left);
          const y0 = Math.max(workTop, pr.top - sRect.top);
          const x1 = Math.min(R, pr.right - sRect.left);
          const y1 = Math.min(workBottom, pr.bottom - sRect.top);
          if (x1 - x0 > 8 && y1 - y0 > 8) {
            pauseRects.push({ l: x0, t: y0, r: x1, b: y1 });
          }
        });

        const minInkY = inkRects.length ? Math.min(...inkRects.map((i) => i.t)) : Infinity;
        const maxInkY = inkRects.length ? Math.max(...inkRects.map((i) => i.b)) : -Infinity;
        const bottomGapPx = Number.isFinite(maxInkY) ? Math.max(0, workBottom - maxInkY) : workH;
        const footerGapPx = Number.isFinite(minFooterTop)
          ? Number.isFinite(maxInkY)
            ? Math.max(0, minFooterTop - maxInkY)
            : Math.max(0, minFooterTop - workTop)
          : null;

        // Rasterize ONLY workRect at <= 8px cell resolution
        const cellTarget = 8;
        const cols = Math.max(12, Math.ceil(workW / cellTarget));
        const rows = Math.max(12, Math.ceil(workH / cellTarget));
        const cellW = workW / cols;
        const cellH = workH / rows;
        const grid = Array.from({ length: rows }, () => new Uint8Array(cols));

        const markBoxOnGrid = (box) => {
          const c0 = Math.max(0, Math.floor((box.l - L) / cellW));
          const c1 = Math.min(cols - 1, Math.floor((box.r - L - 0.5) / cellW));
          const r0 = Math.max(0, Math.floor((box.t - workTop) / cellH));
          const r1 = Math.min(rows - 1, Math.floor((box.b - workTop - 0.5) / cellH));
          for (let y = r0; y <= r1; y++) {
            for (let x = c0; x <= c1; x++) {
              grid[y][x] = 1;
            }
          }
        };
        inkRects.forEach(markBoxOnGrid);
        pauseRects.forEach(markBoxOnGrid);

        // O(rows * cols) monotonic-stack max empty rectangle inside workRect
        const heights = new Int32Array(cols);
        let bestArea = 0;
        let bestRect = null;
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            heights[x] = grid[y][x] === 0 ? heights[x] + 1 : 0;
          }
          const stack = [];
          for (let x = 0; x <= cols; x++) {
            const curH = x === cols ? 0 : heights[x];
            let startIdx = x;
            while (stack.length > 0 && stack[stack.length - 1].h > curH) {
              const popped = stack.pop();
              const spanCols = x - popped.idx;
              const rectW = spanCols * cellW;
              const rectH = popped.h * cellH;
              if (rectW >= 0.20 * workW && rectH >= 0.10 * workH) {
                const area = rectW * rectH;
                if (area > bestArea) {
                  bestArea = area;
                  bestRect = {
                    x: Math.round(L + popped.idx * cellW),
                    y: Math.round(workTop + (y - popped.h + 1) * cellH),
                    w: Math.round(rectW),
                    h: Math.round(rectH),
                  };
                }
              }
              startIdx = popped.idx;
            }
            stack.push({ idx: startIdx, h: curH });
          }
        }
        const workEmptyRatio = Number((bestArea / (workW * workH)).toFixed(3));

        // Detect full-width interior horizontal canyons (rows with <= 12% filled cols strictly between minInkY & maxInkY)
        let maxInteriorCanyonPx = 0;
        let interiorCanyonRect = null;
        if (inkRects.length > 0 && maxInkY > minInkY) {
          const minInkRow = Math.max(0, Math.floor((minInkY - workTop) / cellH));
          const maxInkRow = Math.min(rows - 1, Math.floor((maxInkY - workTop - 0.5) / cellH));
          let runStart = -1;
          for (let y = minInkRow; y <= maxInkRow; y++) {
            let filled = 0;
            for (let x = 0; x < cols; x++) filled += grid[y][x];
            const emptyRow = filled / cols <= 0.12;
            if (emptyRow) {
              if (runStart === -1) runStart = y;
            } else if (runStart !== -1) {
              const hPx = (y - runStart) * cellH;
              if (hPx > maxInteriorCanyonPx) {
                maxInteriorCanyonPx = Math.round(hPx);
                interiorCanyonRect = {
                  x: Math.round(L),
                  y: Math.round(workTop + runStart * cellH),
                  w: Math.round(workW),
                  h: Math.round(hPx),
                };
              }
              runStart = -1;
            }
          }
        }

        // Measure vertical slice balance (12 strips across workW)
        const sliceCount = 12;
        const sliceW = workW / sliceCount;
        const sliceBottoms = new Array(sliceCount).fill(workTop);
        for (let i = 0; i < sliceCount; i++) {
          const sx0 = L + i * sliceW;
          const sx1 = sx0 + sliceW;
          let sMax = workTop;
          for (const ir of inkRects) {
            if (Math.min(ir.r, sx1) - Math.max(ir.l, sx0) > 2) {
              if (ir.b > sMax) sMax = ir.b;
            }
          }
          for (const pr of pauseRects) {
            if (Math.min(pr.r, sx1) - Math.max(pr.l, sx0) > 2) {
              if (pr.b > sMax) sMax = pr.b;
            }
          }
          sliceBottoms[i] = sMax;
        }
        let sliceImbalancePx = 0;
        let shortSideLabel = '';
        if (inkRects.length > 0) {
          const maxSliceBot = Math.max(...sliceBottoms);
          for (let i = 0; i <= sliceCount - 3; i++) {
            const runMax = Math.max(sliceBottoms[i], sliceBottoms[i + 1], sliceBottoms[i + 2]);
            const diff = maxSliceBot - runMax;
            if (diff > sliceImbalancePx) {
              sliceImbalancePx = Math.round(diff);
              const centerFrac = (i + 1.5) / sliceCount;
              shortSideLabel = centerFrac < 0.42 ? 'left' : centerFrac > 0.58 ? 'right' : 'center';
            }
          }
        }

        return {
          workRect,
          inkRects,
          pauseRects,
          minInkY,
          maxInkY,
          bottomGapPx: Math.round(bottomGapPx),
          footerGapPx: footerGapPx != null ? Math.round(footerGapPx) : null,
          workEmptyRatio,
          workEmptyRect: bestRect,
          maxInteriorCanyonPx,
          interiorCanyonRect,
          sliceBottoms,
          sliceImbalancePx,
          shortSideLabel,
        };
      }

      function normalizeRectObj(obj) {
        if (!obj) return null;
        const src = obj.rect || obj;
        const x = src.x ?? src.left ?? null;
        const y = src.y ?? src.top ?? null;
        const w = src.w ?? src.width ?? null;
        const h = src.h ?? src.height ?? null;
        if (x == null || y == null) return null;
        return {
          id: obj.id || obj.chromeId || obj.name || 'mark',
          x: Number(x),
          y: Number(y),
          w: w != null ? Number(w) : null,
          h: h != null ? Number(h) : null,
          requireSvgPathsOnly:
            obj.requireSvgPathsOnly !== undefined ? Boolean(obj.requireSvgPathsOnly) : undefined,
        };
      }

      function parseJsonAttr(el, attr) {
        const raw = el.getAttribute(attr);
        if (!raw) return null;
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      }

      function resolveBrandExpectations(slide, sIdx, topology) {
        const slideKind =
          slide.getAttribute('data-slide-kind') ||
          (topology === 'cover' ? 'cover' : topology === 'closing' ? 'closing' : 'content');

        const fromChromeSlide = brandChrome?.slides?.[sIdx] || null;
        let expectedMarks =
          parseJsonAttr(slide, 'data-expected-marks') ||
          fromChromeSlide?.expectedMarks ||
          null;
        let activeSafeZones =
          parseJsonAttr(slide, 'data-active-safe-zones') ||
          fromChromeSlide?.activeSafeZones ||
          null;

        if (!expectedMarks && brand) {
          const layout =
            brand.chromeLayouts?.[slideKind] ||
            brand.chromeLayouts?.default ||
            brand.chrome?.[slideKind] ||
            null;
          if (layout && Array.isArray(layout.marks)) {
            expectedMarks = layout.marks;
          } else if (Array.isArray(brand.marks)) {
            expectedMarks = brand.marks.filter((m) => {
              const kinds = m.slideKinds || m.appliesTo;
              if (!Array.isArray(kinds) || !kinds.length) return true;
              return kinds.includes(slideKind) || kinds.includes('*') || kinds.includes(topology);
            });
          }
        }

        if (!activeSafeZones && brand) {
          const layout =
            brand.chromeLayouts?.[slideKind] ||
            brand.chromeLayouts?.default ||
            brand.chrome?.[slideKind] ||
            null;
          if (layout && Array.isArray(layout.safeZones)) {
            activeSafeZones = layout.safeZones;
          } else if (Array.isArray(brand.safeZones)) {
            activeSafeZones = brand.safeZones.filter((z) => {
              const kinds = z.slideKinds || z.appliesTo;
              if (!Array.isArray(kinds) || !kinds.length) return true;
              return kinds.includes(slideKind) || kinds.includes('*') || kinds.includes(topology);
            });
          } else if (Array.isArray(expectedMarks)) {
            const derived = expectedMarks
              .map((m) => (m.safeZone ? { id: `${m.id || 'mark'}-safe`, ...m.safeZone } : null))
              .filter(Boolean);
            if (derived.length) activeSafeZones = derived;
          }
        }

        const lintCfg = brand?.lint || {};
        const defaultPathsOnly =
          brand && brand.requireSvgPathsOnly !== undefined
            ? Boolean(brand.requireSvgPathsOnly)
            : lintCfg.requireSvgPathsOnly !== undefined
              ? Boolean(lintCfg.requireSvgPathsOnly)
              : true;

        return {
          slideKind,
          expectedMarks: (expectedMarks || [])
            .map(normalizeRectObj)
            .filter(Boolean)
            .map((m) => ({
              ...m,
              requireSvgPathsOnly:
                m.requireSvgPathsOnly !== undefined ? m.requireSvgPathsOnly : defaultPathsOnly,
            })),
          activeSafeZones: (activeSafeZones || []).map(normalizeRectObj).filter(Boolean),
          forbiddenSelectors: Array.isArray(brand?.forbiddenSelectors)
            ? brand.forbiddenSelectors
            : Array.isArray(lintCfg.forbiddenSelectors)
              ? lintCfg.forbiddenSelectors
              : [],
          fakeLogoTextRegex: brand?.fakeLogoTextRegex || lintCfg.fakeLogoTextRegex || null,
        };
      }

      const slides = Array.from(document.querySelectorAll('.dc-slide'));
      const topologies = [];
      const slideTelemetry = [];
      const minFootnotePx = brand?.pptx?.minFontSizePt ? brand.pptx.minFontSizePt * 2 : 16;

      slides.forEach((slide, idx) => {
        const sNum = idx + 1;
        const sRect = slide.getBoundingClientRect();
        const topology = slide.getAttribute('data-topology') || 'custom';
        const tier = resolvedTiers[idx] || 'editorial';
        const tierProfile = densityTiers[tier] || densityTiers.editorial;
        const isSpatialExempt = exemptSet.has(topology);
        const slideStyle = getComputedStyle(slide);
        const slideBgRgb = resolveOpaqueBg(slide, { r: 245, g: 245, b: 245, a: 1 });
        const slideFgRgb = parseRgb(slideStyle.color) || { r: 29, g: 32, b: 35, a: 1 };

        topologies.push(topology);

        // 0. Slide-level scroll overflow
        if (slide.scrollHeight > stageH + 4 || slide.scrollWidth > stageW + 4) {
          errors.push(
            `Slide ${sNum} [text-visibility-clipping]: Stage overflow (${Math.round(slide.scrollWidth)}x${Math.round(slide.scrollHeight)} > ${stageW}x${stageH})`
          );
        }

        // Broken images
        slide.querySelectorAll('img').forEach((img) => {
          if (isHiddenEl(img)) return;
          if (!img.complete || img.naturalWidth === 0) {
            errors.push(`Slide ${sNum}: Broken image src="${img.getAttribute('src')}"`);
          }
        });

        // Visual register rules
        const hasData = Boolean(slide.querySelector('dc-table, dc-chart'));
        const hasHeavyFx = Boolean(slide.querySelector('fx-ascii, fx-3d-stage'));
        if (hasData && hasHeavyFx && (visualRegister === 'boardroom' || visualRegister === 'pitch')) {
          errors.push(
            `Slide ${sNum}: visual_register="${visualRegister}" forbids <fx-ascii>/<fx-3d-stage> on slides containing <dc-table> or <dc-chart>`
          );
        }

        // Nested cards warning
        slide.querySelectorAll('fx-glass fx-glass').forEach(() => {
          warnings.push(`Slide ${sNum}: Nested <fx-glass> containers detected`);
        });

        // ============================================================
        // BRAND CHROME GUARD
        // ============================================================
        const brandExpect = resolveBrandExpectations(slide, idx, topology);
        if (
          brand ||
          brandExpect.expectedMarks.length > 0 ||
          brandExpect.activeSafeZones.length > 0 ||
          brandExpect.forbiddenSelectors.length > 0
        ) {
          // 1. Expected marks existence, SVG paths-only, and ±2.5px geometry
          for (const mark of brandExpect.expectedMarks) {
            const el = slide.querySelector(
              `[data-dc-chrome="mark"][data-chrome-id="${CSS.escape(mark.id)}"]`
            );
            if (!el || isHiddenEl(el)) {
              errors.push(
                `Slide ${sNum} [brand-chrome-guard]: Missing expected brand mark "${mark.id}"`
              );
              continue;
            }
            if (mark.requireSvgPathsOnly) {
              const svg = el.tagName === 'SVG' ? el : el.querySelector('svg');
              if (!svg) {
                errors.push(
                  `Slide ${sNum} [brand-chrome-guard]: Brand mark "${mark.id}" missing <svg> element`
                );
              } else {
                const hasGeom = Boolean(
                  svg.querySelector('path, rect, circle, ellipse, polygon, polyline')
                );
                const hasSvgText = Boolean(svg.querySelector('text, tspan'));
                if (!hasGeom) {
                  errors.push(
                    `Slide ${sNum} [brand-chrome-guard]: Brand mark "${mark.id}" <svg> has no vector geometry paths`
                  );
                }
                if (hasSvgText) {
                  errors.push(
                    `Slide ${sNum} [brand-chrome-guard]: Brand mark "${mark.id}" <svg> contains forbidden <text> element`
                  );
                }
              }
            }
            const mr = el.getBoundingClientRect();
            const relL = mr.left - sRect.left;
            const relT = mr.top - sRect.top;
            const dx = Math.abs(relL - mark.x);
            const dy = Math.abs(relT - mark.y);
            const dw = mark.w != null ? Math.abs(mr.width - mark.w) : 0;
            const dh = mark.h != null ? Math.abs(mr.height - mark.h) : 0;
            if (dx > 2.5 || dy > 2.5 || dw > 2.5 || dh > 2.5) {
              errors.push(
                `Slide ${sNum} [brand-chrome-guard]: Brand mark "${mark.id}" misaligned (${relL.toFixed(1)},${relT.toFixed(1)} ${mr.width.toFixed(1)}x${mr.height.toFixed(1)} vs expected ${mark.x},${mark.y} ${mark.w ?? '?'}x${mark.h ?? '?'})`
              );
            }
          }

          // 2. Forbidden selectors & fake logo text heuristics
          for (const sel of brandExpect.forbiddenSelectors) {
            try {
              const found = slide.querySelector(sel);
              if (found) {
                errors.push(
                  `Slide ${sNum} [brand-chrome-guard]: Forbidden selector "${sel}" found on slide`
                );
              }
            } catch {
              // Invalid selector in config; ignore
            }
          }
          if (brandExpect.fakeLogoTextRegex) {
            try {
              const fakeRe = new RegExp(brandExpect.fakeLogoTextRegex);
              for (const el of slide.querySelectorAll('div, span')) {
                if (isChromeEl(el) || isHiddenEl(el)) continue;
                const er = el.getBoundingClientRect();
                const cornerX = er.left - sRect.left;
                const cornerY = er.top - sRect.top;
                const inCornerZone =
                  (cornerX <= 160 && cornerY <= 130) ||
                  (cornerX >= stageW - 180 && cornerY <= 130) ||
                  (cornerX >= stageW - 180 && cornerY >= stageH - 130);
                if (!inCornerZone || er.width > 160 || er.height > 140) continue;
                const txt = (el.textContent || '').trim();
                if (txt && fakeRe.test(txt)) {
                  errors.push(
                    `Slide ${sNum} [brand-chrome-guard]: Fake corner text logo "${txt}" detected instead of official brand vector`
                  );
                }
              }
            } catch {
              // Invalid regex; ignore
            }
          }

          // 3. Safe zones intersection check (> 1px overlap with non-chrome visible elements)
          if (brandExpect.activeSafeZones.length > 0) {
            const safeTargets = [];
            const allNonChrome = Array.from(slide.querySelectorAll('*')).filter((el) => {
              if (isChromeEl(el) || isHiddenEl(el)) return false;
              if (el.closest('aside[data-notes], script, style, noscript')) return false;
              if (isFullSlideBg(el, sRect)) return false;
              return true;
            });

            for (const el of allNonChrome) {
              const isWidget =
                ATOMIC_TAGS.has(el.tagName) && !el.parentElement?.closest('dc-chart, dc-table');
              const isBoxed = isVisibleBoxedSurface(el, slideBgRgb, sRect);
              let hasDirectText = false;
              for (const n of el.childNodes) {
                if (n.nodeType === Node.TEXT_NODE && n.nodeValue && n.nodeValue.trim().length > 0) {
                  hasDirectText = true;
                  break;
                }
              }
              if (isWidget || isBoxed || hasDirectText) {
                const r = el.getBoundingClientRect();
                safeTargets.push({
                  label:
                    (el.textContent || '').trim().slice(0, 28) || el.tagName.toLowerCase(),
                  l: r.left - sRect.left,
                  t: r.top - sRect.top,
                  r: r.right - sRect.left,
                  b: r.bottom - sRect.top,
                });
              }
            }

            for (const zone of brandExpect.activeSafeZones) {
              if (zone.w == null || zone.h == null) continue;
              const zl = zone.x;
              const zt = zone.y;
              const zr = zone.x + zone.w;
              const zb = zone.y + zone.h;
              const reported = new Set();
              for (const t of safeTargets) {
                const ox = Math.min(t.r, zr) - Math.max(t.l, zl);
                const oy = Math.min(t.b, zb) - Math.max(t.t, zt);
                if (ox > 1 && oy > 1) {
                  const key = `${zone.id}:${t.label}`;
                  if (!reported.has(key)) {
                    reported.add(key);
                    errors.push(
                      `Slide ${sNum} [brand-chrome-guard]: Element "${t.label}" intersects brand safe zone "${zone.id}" (${Math.round(ox)}x${Math.round(oy)}px)`
                    );
                  }
                }
              }
            }
          }
        }

        // ============================================================
        // RULE 1: TEXT VISIBILITY & CLIPPING (ALL slides/tiers)
        // ============================================================
        {
          const reportedClipAncestors = new Set();
          const reportedStageClip = new Set();
          const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
          let tNode;
          while ((tNode = walker.nextNode())) {
            const raw = tNode.nodeValue || '';
            if (!raw.trim()) continue;
            const p = tNode.parentElement;
            if (!p || isHiddenEl(p) || isChromeEl(p)) continue;
            if (p.closest('aside[data-notes], script, style, noscript, template, [data-qa-ignore~="clip"]')) {
              continue;
            }
            if (p.closest('dc-chart svg')) continue;

            const snippet = raw.replace(/\s+/g, ' ').trim().slice(0, 40);
            const range = document.createRange();
            range.selectNodeContents(tNode);
            const rects = Array.from(range.getClientRects()).filter(
              (r) => r.width > 0.5 && r.height > 0.5
            );

            for (const r of rects) {
              const relL = r.left - sRect.left;
              const relT = r.top - sRect.top;
              const relR = r.right - sRect.left;
              const relB = r.bottom - sRect.top;

              if (relL < -4 || relT < -4 || relR > stageW + 4 || relB > stageH + 4) {
                if (!reportedStageClip.has(p)) {
                  reportedStageClip.add(p);
                  errors.push(
                    `Slide ${sNum} [text-visibility-clipping]: Text "${snippet}" clipped outside ${stageW}x${stageH} stage (${Math.round(relL)},${Math.round(relT)} -> ${Math.round(relR)},${Math.round(relB)})`
                  );
                }
              }

              // Walk ancestors up to .dc-slide checking overflow clipping
              let anc = p;
              while (anc && anc.nodeType === 1) {
                const acs = getComputedStyle(anc);
                const clipY = ['hidden', 'clip', 'scroll', 'auto'].includes(acs.overflowY);
                const clipX = ['hidden', 'clip', 'scroll', 'auto'].includes(acs.overflowX);

                if (clipY || clipX) {
                  const ancRect = anc.getBoundingClientRect();
                  const yClipped =
                    clipY &&
                    (r.bottom > ancRect.bottom + 2 ||
                      r.top < ancRect.top - 2 ||
                      anc.scrollHeight > anc.clientHeight + 3);
                  const xClipped =
                    clipX &&
                    (r.right > ancRect.right + 2 ||
                      r.left < ancRect.left - 2 ||
                      anc.scrollWidth > anc.clientWidth + 3);

                  if (yClipped || xClipped) {
                    if (!reportedClipAncestors.has(anc)) {
                      reportedClipAncestors.add(anc);
                      errors.push(
                        `Slide ${sNum} [text-visibility-clipping]: Text clipped by overflow ancestor (<${anc.tagName.toLowerCase()}> ${Math.round(anc.clientHeight)}px/${Math.round(anc.scrollHeight)}px): "${snippet}"`
                      );
                    }
                  }
                }
                if (anc === slide) break;
                anc = anc.parentElement;
              }
            }
          }
        }

        // ============================================================
        // RULE 2 & RUSSIAN TYPOGRAPHY & WORD COUNT & PAIRWISE OVERLAP
        // ============================================================
        const checkBoxes = [];
        let totalWords = 0;
        let proseWords = 0;

        // Walk visible non-chrome leaf text nodes for exact word count + Russian typography
        {
          const reportedTypography = new Set();
          const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
          let tNode;
          while ((tNode = walker.nextNode())) {
            const raw = tNode.nodeValue || '';
            const txt = raw.replace(/\s+/g, ' ').trim();
            if (!txt) continue;
            const p = tNode.parentElement;
            if (!p || isHiddenEl(p) || isChromeEl(p)) continue;
            if (p.closest('aside[data-notes], script, style, noscript, template')) continue;

            const docLang = (document.documentElement?.lang || 'en').toLowerCase();
            const enforceEmDash =
              docLang.startsWith('ru') ||
              /[А-Яа-яЁё]/.test(txt) ||
              brand?.typography?.banEmDash === true;

            // Typography checks across visible non-chrome text
            if (enforceEmDash && txt.includes('\u2014') && !reportedTypography.has(`mdash:${p}`)) {
              reportedTypography.add(`mdash:${p}`);
              errors.push(
                `Slide ${sNum} [typography]: Forbidden m-dash (U+2014) found in "${txt.slice(0, 48)}"`
              );
            }
            if (/"[А-Яа-яЁё][^"]*"/.test(txt) && !reportedTypography.has(`quote:${p}`)) {
              reportedTypography.add(`quote:${p}`);
              errors.push(
                `Slide ${sNum} [typography]: Straight Cyrillic quotes found in "${txt.slice(0, 48)}" (use «ёлочки»)`
              );
            }
            if (
              /\s-\s/.test(raw) &&
              /[А-Яа-яЁё]/.test(raw) &&
              !p.closest('code, pre') &&
              !reportedTypography.has(`hyphen:${p}`)
            ) {
              reportedTypography.add(`hyphen:${p}`);
              warnings.push(
                `Slide ${sNum} [typography]: Spaced hyphen " - " found in "${txt.slice(0, 48)}"`
              );
            }

            // Exclude inline UI text, script/style, and non-bg layers from CJK check
            const banCjk = Boolean(brand?.typography?.banCjk);
            if (banCjk && !reportedTypography.has(`cjk:${p}`)) {
              const cjkMatch = raw.match(CJK_RE);
              if (cjkMatch) {
                reportedTypography.add(`cjk:${p}`);
                errors.push(
                  `Slide ${sNum} [cjk-tofu]: Forbidden CJK character "${cjkMatch[0]}" in "${txt.slice(0, 48)}" (selected font lacks CJK glyphs)`
                );
              }
            }

            // Exclude footers & charts from content word count
            const inFooter = Boolean(
              p.closest('footer, .dc-footer, [data-role="footer"], [data-role="footnote"], .dc-footnote')
            );
            const inChart = Boolean(p.closest('dc-chart'));
            if (!inFooter && !inChart) {
              const wc = txt.split(/\s+/).filter(Boolean).length;
              totalWords += wc;
              if (!p.closest('h1, h2')) {
                proseWords += wc;
              }
            }
          }
        }

        // Element-level legibility, banned display fonts, APCA contrast, and bounding-box collisions
        const textEls = Array.from(
          slide.querySelectorAll(
            'h1, h2, h3, h4, p, li, a, td, th, footer, .dc-footer, [data-role="footer"], [data-role="footnote"], .dc-footnote, .dc-kpi-num, [data-flow], [data-export="text"]'
          )
        );
        const legibilityChecked = new Set();

        for (const el of textEls) {
          if (isHiddenEl(el) || isChromeEl(el)) continue;
          if (el.closest('aside[data-notes], script, style')) continue;
          const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!txt) continue;

          const cs = getComputedStyle(el);
          const fontSize = parseFloat(cs.fontSize) || 18;
          const isFooterOrFootnote = Boolean(
            el.matches(
              'footer, .dc-footer, [data-role="footer"], [data-role="footnote"], .dc-footnote, .dc-caption'
            ) ||
              el.closest(
                'footer, .dc-footer, [data-role="footer"], [data-role="footnote"], .dc-footnote'
              )
          );

          // Banned AI display fonts on headings
          if (['H1', 'H2', 'H3'].includes(el.tagName)) {
            const fam = (cs.fontFamily || '')
              .split(',')[0]
              .replace(/["']/g, '')
              .trim()
              .toLowerCase();
            if (BANNED_DISPLAY_FONTS.includes(fam)) {
              errors.push(
                `Slide ${sNum} [optical-legibility]: Banned default AI display font "${fam}" on <${el.tagName.toLowerCase()}>`
              );
            }
          }

          // Optical legibility font size floors
          if (!el.closest('[data-qa-ignore~="legibility"]') && !el.closest('dc-chart')) {
            if (isFooterOrFootnote) {
              if (fontSize < minFootnotePx - 0.5 && !legibilityChecked.has(el)) {
                legibilityChecked.add(el);
                errors.push(
                  `Slide ${sNum} [optical-legibility]: Footnote/footer font size ${fontSize.toFixed(1)}px < ${minFootnotePx}px minimum on "${txt.slice(0, 32)}"`
                );
              }
            } else if (['TD', 'TH'].includes(el.tagName)) {
              if (fontSize < minFootnotePx - 0.5 && !legibilityChecked.has(el)) {
                legibilityChecked.add(el);
                errors.push(
                  `Slide ${sNum} [optical-legibility]: Table text font size ${fontSize.toFixed(1)}px < ${minFootnotePx}px minimum on "${txt.slice(0, 32)}"`
                );
              }
            } else if (
              ['P', 'LI'].includes(el.tagName) ||
              el.hasAttribute('data-flow') ||
              el.classList.contains('dc-body') ||
              el.classList.contains('dc-lead')
            ) {
              if (fontSize < tierProfile.minBodyPx - 0.5 && !legibilityChecked.has(el)) {
                legibilityChecked.add(el);
                errors.push(
                  `Slide ${sNum} [optical-legibility]: Body text ${fontSize.toFixed(1)}px < ${tierProfile.minBodyPx}px minimum for "${tier}" tier on "${txt.slice(0, 32)}"`
                );
              }
            }
          }

          // APCA contrast on visible solid backgrounds
          if (!el.closest('dc-chart') && !el.closest('fx-glass')) {
            const fgRgb = parseRgb(cs.color);
            const bgRgb = resolveOpaqueBg(el, slideBgRgb);
            if (fgRgb && bgRgb) {
              const lc = Math.abs(apcaLc(fgRgb, bgRgb));
              const minLc = fontSize >= 36 ? 43 : 56;
              if (lc < minLc) {
                warnings.push(
                  `Slide ${sNum} [optical-legibility]: Low APCA contrast |Lc|=${lc.toFixed(1)} (< ${minLc}) on "${txt.slice(0, 30)}"`
                );
              }
            }
          }

          // Collect non-nested leaf text rects for pairwise overlap (skip inline <a> inside text blocks, tables, charts, footers)
          const isInlineInsideText =
            el.tagName === 'A' && Boolean(el.parentElement?.closest('h1, h2, h3, h4, p, li, td, th'));
          if (
            !isInlineInsideText &&
            !isFooterOrFootnote &&
            !el.closest('dc-table') &&
            !el.closest('dc-chart') &&
            !el.closest('table') &&
            !el.querySelector('h1, h2, h3, h4, p, li, dc-table, dc-chart')
          ) {
            const r = el.getBoundingClientRect();
            checkBoxes.push({
              el,
              label: txt.slice(0, 28),
              l: r.left - sRect.left,
              t: r.top - sRect.top,
              r: r.right - sRect.left,
              b: r.bottom - sRect.top,
            });
          }
        }

        slide.querySelectorAll('dc-table, dc-chart').forEach((el) => {
          if (isHiddenEl(el) || isChromeEl(el)) return;
          const r = el.getBoundingClientRect();
          checkBoxes.push({
            el,
            label: el.tagName.toLowerCase(),
            l: r.left - sRect.left,
            t: r.top - sRect.top,
            r: r.right - sRect.left,
            b: r.bottom - sRect.top,
          });
        });

        // Pairwise bounding-box collisions (> 8px intersection in both axes, skip ancestor/descendant)
        for (let i = 0; i < checkBoxes.length; i++) {
          for (let j = i + 1; j < checkBoxes.length; j++) {
            const a = checkBoxes[i];
            const b = checkBoxes[j];
            if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
            const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
            const oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
            if (ox > 8 && oy > 8) {
              errors.push(
                `Slide ${sNum}: Bounding-box collision between "${a.label}" and "${b.label}" (${Math.round(ox)}x${Math.round(oy)}px)`
              );
            }
          }
        }

        // ============================================================
        // RULE 2B: ACCENT-STRIPE-SLOP & SHAPE-OVERLAP (ALWAYS ACTIVE)
        // ============================================================
        {
          const overlapSkip = (el) =>
            !el ||
            el.nodeType !== 1 ||
            isHiddenEl(el) ||
            isChromeEl(el) ||
            Boolean(el.closest('[data-qa-ignore~="overlap"], aside[data-notes], script, style, noscript, template, dc-chart, svg'));

          // 1. Collect all foreground visible surface shapes for [shape-overlap] and radius tracking
          const fgShapeBoxes = [];
          const accentReported = new Set();

          for (const el of slide.querySelectorAll('*')) {
            if (isHiddenEl(el) || isChromeEl(el)) continue;
            if (el.closest('aside[data-notes], script, style, noscript, template, dc-chart')) continue;
            if (['SVG', 'PATH', 'RECT', 'CIRCLE', 'ELLIPSE', 'POLYGON', 'POLYLINE', 'LINE'].includes(el.tagName)) continue;

            const er = el.getBoundingClientRect();
            const cs = getComputedStyle(el);

            // [accent-stripe-slop]: checks all non-chrome elements including TD/TH
            if (
              !el.closest('[data-qa-ignore~="accent-stripe"]') &&
              !['TR', 'THEAD', 'TBODY', 'TABLE'].includes(el.tagName) &&
              !el.classList.contains('dc-glass-plane') &&
              cs.display !== 'inline' &&
              er.width >= 36 &&
              er.height >= 16 &&
              !accentReported.has(el)
            ) {
              const radii = getCornerRadii(cs, er);
              const [bTop, bRight, bBot, bLeft] = getBorderSides(cs);
              const sides = [bTop, bRight, bBot, bLeft];
              const bg = parseRgb(cs.backgroundColor);
              const hasGrad = Boolean(cs.backgroundImage && cs.backgroundImage !== 'none' && cs.backgroundImage.includes('gradient'));
              const hasFill = hasGrad || Boolean(bg && bg.a >= 0.04) || el.tagName === 'FX-GLASS';
              const label = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 32) || el.tagName.toLowerCase();

              const curvedSingleStripe =
                radii.max >= 4 &&
                sides.some((s) => s.vis && s.w >= 2) &&
                sides.some((s) => s.w < 0.9);
              const thickLeftRightSucker =
                (bLeft.vis && bLeft.w >= 2.4 && bRight.w < 1) ||
                (bRight.vis && bRight.w >= 2.4 && bLeft.w < 1);
              const thickTopBarOnFilledCard =
                hasFill &&
                bTop.vis &&
                bTop.w >= 2 &&
                bBot.w < 1 &&
                bLeft.w < 1 &&
                bRight.w < 1;

              if (curvedSingleStripe || thickLeftRightSucker || thickTopBarOnFilledCard) {
                accentReported.add(el);
                const why = thickLeftRightSucker
                  ? `side accent stripe (${bLeft.w.toFixed(1)}px/${bRight.w.toFixed(1)}px)`
                  : curvedSingleStripe
                    ? `curved single-sided border (r=${Math.round(radii.max)}px)`
                    : `top accent bar (${bTop.w.toFixed(1)}px) on filled box`;
                errors.push(
                  `Slide ${sNum} [accent-stripe-slop]: Attached ${why} on "${label}"`
                );
              }
            }

            // Collect foreground shape boxes for [shape-overlap]
            if (overlapSkip(el) || isBgDecorEl(el, sRect)) continue;
            if (['TR', 'TD', 'TH', 'THEAD', 'TBODY', 'TABLE', 'FOOTER'].includes(el.tagName) || el.classList.contains('dc-footer')) {
              continue;
            }
            if (er.width < 32 || er.height < 20) continue;

            const isDataContainer = el.tagName === 'DC-TABLE' || el.tagName === 'DC-CHART';
            const bg = parseRgb(cs.backgroundColor);
            const hasSubtleFill = Boolean(bg && bg.a >= 0.04 && !el.classList.contains('dc-slide'));
            const isBox = isDataContainer || isVisibleBoxedSurface(el, slideBgRgb, sRect) || hasSubtleFill;
            if (!isBox) continue;

            // Avoid counting parent + direct sole card child twice? Wait: non-ancestor skips ancestor/descendant automatically!
            fgShapeBoxes.push({
              el,
              label: isDataContainer
                ? el.tagName.toLowerCase()
                : (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28) || el.className || el.tagName.toLowerCase(),
              l: er.left - sRect.left,
              t: er.top - sRect.top,
              r: er.right - sRect.left,
              b: er.bottom - sRect.top,
            });
          }

          // 2a. [shape-overlap]: Non-ancestor visible surface-vs-surface collisions
          const reportedShapePairs = new Set();
          for (let i = 0; i < fgShapeBoxes.length; i++) {
            for (let j = i + 1; j < fgShapeBoxes.length; j++) {
              const a = fgShapeBoxes[i];
              const b = fgShapeBoxes[j];
              if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
              const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
              const oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
              if (ox > 1 && oy > 1) {
                const key = `${a.label}|${b.label}`;
                if (!reportedShapePairs.has(key)) {
                  reportedShapePairs.add(key);
                  errors.push(
                    `Slide ${sNum} [shape-overlap]: Shape "${a.label}" overlaps shape "${b.label}" (${Math.round(ox)}x${Math.round(oy)}px)`
                  );
                }
              }
            }
          }

          // Helper: nearest block-level container for a text node's parent
          function nearestBlockOwner(el) {
            let cur = el;
            while (cur && cur !== slide) {
              const d = getComputedStyle(cur).display;
              if (['block', 'flex', 'inline-flex', 'grid', 'inline-grid', 'list-item', 'table-cell', 'table-caption'].includes(d)) {
                return cur;
              }
              cur = cur.parentElement;
            }
            return el;
          }

          // 2b. Collect leaf text line rects (including plain <div> blocks, excluding dc-chart & table internals)
          const textLineEntries = [];
          const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
          let tNode;
          while ((tNode = walker.nextNode())) {
            const raw = tNode.nodeValue || '';
            const txt = raw.replace(/\s+/g, ' ').trim();
            if (!txt) continue;
            const p = tNode.parentElement;
            if (!p || overlapSkip(p)) continue;
            if (p.closest('dc-table, table')) continue;
            const owner = nearestBlockOwner(p);
            const range = document.createRange();
            range.selectNodeContents(tNode);
            const rects = [];
            for (const rr of range.getClientRects()) {
              if (rr.width > 1 && rr.height > 1) {
                rects.push({
                  l: rr.left - sRect.left,
                  t: rr.top - sRect.top,
                  r: rr.right - sRect.left,
                  b: rr.bottom - sRect.top,
                });
              }
            }
            if (rects.length > 0) {
              textLineEntries.push({
                p,
                owner,
                label: txt.slice(0, 32),
                rects,
              });
            }
          }

          // Check leaf text rects against non-ancestor foreground shapes
          const reportedTextShape = new Set();
          for (const te of textLineEntries) {
            for (const box of fgShapeBoxes) {
              if (box.el.contains(te.p) || te.p.contains(box.el)) continue;
              if (box.el.contains(te.owner) || te.owner.contains(box.el)) continue;
              for (const lr of te.rects) {
                const ox = Math.min(lr.r, box.r) - Math.max(lr.l, box.l);
                const oy = Math.min(lr.b, box.b) - Math.max(lr.t, box.t);
                if (ox > 6 && oy > 6) {
                  if (!reportedTextShape.has(te.owner)) {
                    reportedTextShape.add(te.owner);
                    errors.push(
                      `Slide ${sNum} [shape-overlap]: Text "${te.label}" occluded by shape "${box.label}" (${Math.round(ox)}x${Math.round(oy)}px)`
                    );
                  }
                  break;
                }
              }
            }
          }

          // 2c. Cross-block leaf text vs leaf text line-rect collision (catches overlapping <div>/<p> siblings)
          const reportedTextText = new Set();
          for (let i = 0; i < textLineEntries.length; i++) {
            const a = textLineEntries[i];
            for (let j = i + 1; j < textLineEntries.length; j++) {
              const b = textLineEntries[j];
              if (a.owner === b.owner || a.owner.contains(b.owner) || b.owner.contains(a.owner)) continue;
              let hit = null;
              for (const ra of a.rects) {
                for (const rb of b.rects) {
                  const ox = Math.min(ra.r, rb.r) - Math.max(ra.l, rb.l);
                  const oy = Math.min(ra.b, rb.b) - Math.max(ra.t, rb.t);
                  if (ox > 6 && oy > 6) {
                    hit = { ox, oy };
                    break;
                  }
                }
                if (hit) break;
              }
              if (hit) {
                const key = `${a.label}|${b.label}`;
                if (!reportedTextText.has(key)) {
                  reportedTextText.add(key);
                  errors.push(
                    `Slide ${sNum} [shape-overlap]: Text "${a.label}" collides with "${b.label}" (${Math.round(hit.ox)}x${Math.round(hit.oy)}px)`
                  );
                }
              }
            }
          }

          // 2d. Grid / Flex child track overflow into sibling track (e.g. overflowing row band)
          const reportedTrackOverflow = new Set();
          for (const container of slide.querySelectorAll('*')) {
            if (overlapSkip(container)) continue;
            const ccs = getComputedStyle(container);
            const isGridOrFlex = ['grid', 'inline-grid', 'flex', 'inline-flex'].includes(ccs.display);
            if (!isGridOrFlex) continue;
            const chEls = Array.from(container.children).filter((ch) => {
              if (overlapSkip(ch) || isBgDecorEl(ch, sRect)) return false;
              const pcs = getComputedStyle(ch);
              return pcs.position !== 'absolute' && pcs.position !== 'fixed';
            });
            if (chEls.length < 2) continue;

            for (const ch of chEls) {
              if (reportedTrackOverflow.has(ch)) continue;
              const chR = ch.getBoundingClientRect();
              if (chR.width < 10 || chR.height < 10) continue;
              const overflowHoriz = ch.scrollWidth > ch.clientWidth + 3 && ['visible', ''].includes(ccs.overflowX);
              const overflowVert = ch.scrollHeight > ch.clientHeight + 3;
              if (!overflowHoriz && !overflowVert) {
                // Also inspect descendant rects in case scrollHeight wasn't expanded
                let maxDescB = chR.bottom;
                let maxDescR = chR.right;
                for (const desc of ch.querySelectorAll('*')) {
                  if (overlapSkip(desc)) continue;
                  const dr = desc.getBoundingClientRect();
                  if (dr.bottom > maxDescB) maxDescB = dr.bottom;
                  if (dr.right > maxDescR) maxDescR = dr.right;
                }
                if (maxDescB <= chR.bottom + 2 && maxDescR <= chR.right + 2) continue;
              }

              // Check whether ch or any descendant inside ch intersects any non-ancestor sibling of ch
              let hitSib = null;
              for (const desc of [ch, ...ch.querySelectorAll('p, div, span, img, dc-table, dc-chart')]) {
                if (overlapSkip(desc) || (desc !== ch && desc.children.length > 3)) continue;
                const dr = desc.getBoundingClientRect();
                if (dr.width < 2 || dr.height < 2) continue;
                if (desc !== ch && dr.bottom <= chR.bottom + 2 && dr.right <= chR.right + 2 && dr.top >= chR.top - 2 && dr.left >= chR.left - 2) {
                  continue;
                }
                for (const sib of chEls) {
                  if (sib === ch) continue;
                  const sr = sib.getBoundingClientRect();
                  const ox = Math.min(dr.right, sr.right) - Math.max(dr.left, sr.left);
                  const oy = Math.min(dr.bottom, sr.bottom) - Math.max(dr.top, sr.top);
                  if (ox > 2 && oy > 2) {
                    hitSib = sib;
                    break;
                  }
                }
                if (hitSib) break;
              }

              if (hitSib) {
                reportedTrackOverflow.add(ch);
                const chLbl = (ch.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28) || ch.tagName.toLowerCase();
                const sibLbl = (hitSib.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28) || hitSib.tagName.toLowerCase();
                errors.push(
                  `Slide ${sNum} [shape-overlap]: Child content "${chLbl}" overflows container into sibling "${sibLbl}"`
                );
              }
            }
          }
        }

        // ============================================================
        // RULE 3: PROSE WALL & DUAL-LAYER BOLD ANCHORS
        // ============================================================
        let hasStructuringContainer = Boolean(
          slide.querySelector(
            'dc-card-matrix, .dc-card-matrix, dc-row-dossier, .dc-row-dossier, dc-findings-grid, .dc-findings-grid, dc-dossier-split, .dc-dossier-split, dc-table, .dc-table, table, dc-chart, .dc-chart, .dc-hairline-cols'
          )
        );
        if (!hasStructuringContainer) {
          for (const el of slide.querySelectorAll('*')) {
            if (isHiddenEl(el) || isChromeEl(el)) continue;
            const d = getComputedStyle(el).display;
            if (d === 'grid' || d === 'inline-grid') {
              const visChildren = Array.from(el.children).filter(
                (c) => !isHiddenEl(c) && !isChromeEl(c) && !c.matches('aside[data-notes], script, style')
              );
              if (visChildren.length >= 3) {
                hasStructuringContainer = true;
                break;
              }
              if (visChildren.length >= 2) {
                const lefts = visChildren.map((c) => c.getBoundingClientRect().left);
                if (Math.max(...lefts) - Math.min(...lefts) > 40) {
                  hasStructuringContainer = true;
                  break;
                }
              }
            }
          }
        }

        if (totalWords > 260 && !hasStructuringContainer) {
          errors.push(
            `Slide ${sNum} [prose-wall-and-anchors]: Unstructured prose wall (${totalWords}w with zero structuring containers)`
          );
        }

        // Collect bold scan anchors & skimLine
        const rawAnchors = Array.from(slide.querySelectorAll('strong, b, .dc-anchor, [data-anchor]')).filter(
          (el) => {
            if (isHiddenEl(el) || isChromeEl(el)) return false;
            if (
              el.closest(
                'h1, h2, aside[data-notes], footer, .dc-footer, [data-role="footer"], dc-chart'
              )
            ) {
              return false;
            }
            return (el.textContent || '').trim().length > 0;
          }
        );
        // Avoid nested duplicates (e.g. <b> inside .dc-anchor)
        const anchorEls = rawAnchors.filter(
          (el) => !rawAnchors.some((other) => other !== el && other.contains(el))
        );
        const anchorTexts = anchorEls.map((el) =>
          (el.textContent || '').replace(/\s+/g, ' ').trim()
        );
        const anchorWords = anchorTexts.reduce(
          (acc, t) => acc + t.split(/\s+/).filter(Boolean).length,
          0
        );
        const skimLine = anchorTexts.join(' · ');
        const boldRatio = proseWords > 0 ? anchorWords / proseWords : 0;

        if (readingSet.has(tier) && totalWords >= tierProfile.anchorRequiredMinWords) {
          if (totalWords >= 350 && anchorEls.length === 0) {
            errors.push(
              `Slide ${sNum} [prose-wall-and-anchors]: Dense slide missing dual-layer bold scan anchors (${totalWords}w, 0 anchors)`
            );
          } else if (boldRatio < 0.04) {
            warnings.push(
              `Slide ${sNum} [prose-wall-and-anchors]: Low bold scan-anchor ratio (${(boldRatio * 100).toFixed(1)}% < 4% on ${totalWords}w)`
            );
          } else if (boldRatio > 0.60) {
            warnings.push(
              `Slide ${sNum} [prose-wall-and-anchors]: Excessive bold text ratio (${(boldRatio * 100).toFixed(1)}% > 60%)`
            );
          }
        }

        // ============================================================
        // RULE 4: CONTAINER DEAD VOID
        // ============================================================
        const allSlideEls = Array.from(slide.querySelectorAll('*'));
        if (!isSpatialExempt) {
          for (const el of allSlideEls) {
            if (el.closest('[data-qa-ignore~="void"]')) continue;
            if (!isVisibleBoxedSurface(el, slideBgRgb, sRect)) continue;
            const ink = measureInkIntervals(el);
            if (ink.innerH < 140) continue;

            const label = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28) || el.tagName.toLowerCase();
            const isVoidError =
              (ink.fill < 0.58 && ink.deadPx >= 110) ||
              (ink.topGap + ink.botGap >= 112 && ink.edgeRatio >= 0.16) ||
              (ink.maxEdge >= 84 && ink.maxEdge / ink.innerH >= 0.14);

            const isVoidWarn =
              !isVoidError &&
              ((ink.fill < 0.70 && ink.deadPx >= 72) ||
                (ink.topGap + ink.botGap >= 88 && ink.edgeRatio >= 0.14) ||
                (ink.maxEdge >= 64 && ink.maxEdge / ink.innerH >= 0.12));

            if (isVoidError) {
              errors.push(
                `Slide ${sNum} [container-dead-void]: Boxed surface "${label}" has excessive dead void (fill=${Math.round(ink.fill * 100)}%, dead=${Math.round(ink.deadPx)}px, maxEdge=${Math.round(ink.maxEdge)}px / ${Math.round(ink.innerH)}px)`
              );
            } else if (isVoidWarn) {
              warnings.push(
                `Slide ${sNum} [container-dead-void]: Boxed surface "${label}" has noticeable void (fill=${Math.round(ink.fill * 100)}%, dead=${Math.round(ink.deadPx)}px)`
              );
            }
          }
        }

        // ============================================================
        // RULE 5: SPACE-BETWEEN VOID TRAP
        // ============================================================
        if (!isSpatialExempt) {
          for (const el of allSlideEls) {
            if (isHiddenEl(el) || isChromeEl(el)) continue;
            if (el.closest('[data-qa-ignore~="void"], [data-qa-ignore~="space-between"]')) continue;
            const cs = getComputedStyle(el);
            const isFlex = cs.display === 'flex' || cs.display === 'inline-flex';
            const isCol = cs.flexDirection === 'column' || cs.flexDirection === 'column-reverse';
            const isSpread = ['space-between', 'space-around', 'space-evenly'].includes(
              cs.justifyContent
            );
            if (!isFlex || !isCol || !isSpread) continue;

            // Strip 1px hairlines & empty spacers
            const realChildren = Array.from(el.children).filter((ch) => {
              if (isHiddenEl(ch) || isChromeEl(ch)) return false;
              if (ch.matches('aside[data-notes], script, style')) return false;
              const cr = ch.getBoundingClientRect();
              const txt = (ch.textContent || '').trim();
              const hasMedia = Boolean(
                ATOMIC_TAGS.has(ch.tagName) ||
                  ch.querySelector('img, svg, canvas, dc-chart, dc-table, table')
              );
              if (cr.height <= 3 && !txt && !hasMedia) return false; // hairline
              if (!txt && !hasMedia) return false; // empty spacer
              return true;
            });

            if (realChildren.length < 2) continue;

            const rects = realChildren
              .map((ch) => ({ el: ch, r: ch.getBoundingClientRect() }))
              .sort((a, b) => a.r.top - b.r.top);

            const gaps = [];
            for (let i = 0; i < rects.length - 1; i++) {
              gaps.push(Math.max(0, rects[i + 1].r.top - rects[i].r.bottom));
            }
            const maxGap = Math.max(...gaps);
            const gapSum = gaps.reduce((a, b) => a + b, 0);

            const sortedH = rects.map((x) => x.r.height).sort((a, b) => a - b);
            const mid = Math.floor(sortedH.length / 2);
            const medH = Math.max(
              1,
              sortedH.length % 2 === 1 ? sortedH[mid] : (sortedH[mid - 1] + sortedH[mid]) / 2
            );

            const er = el.getBoundingClientRect();
            const padT = parseFloat(cs.paddingTop) || 0;
            const padB = parseFloat(cs.paddingBottom) || 0;
            const bT = parseFloat(cs.borderTopWidth) || 0;
            const bB = parseFloat(cs.borderBottomWidth) || 0;
            const innerH = Math.max(1, er.height - padT - padB - bT - bB);

            const isBoxed = isVisibleBoxedSurface(el, slideBgRgb, sRect);
            const label = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28) || el.tagName.toLowerCase();

            if (isBoxed) {
              if (
                (maxGap >= 96 && maxGap / medH >= 1.15) ||
                (maxGap >= 160 && gapSum / innerH >= 0.30)
              ) {
                errors.push(
                  `Slide ${sNum} [space-between-void-trap]: Boxed flex-column "${label}" (${cs.justifyContent}) creates ${Math.round(maxGap)}px void gap (medH=${Math.round(medH)}px, gapRatio=${Math.round((gapSum / innerH) * 100)}%)`
                );
              }
            } else if (isBusinessMode) {
              const hasMediaChild = realChildren.some(
                (ch) => ATOMIC_TAGS.has(ch.tagName) || Boolean(ch.querySelector('img, svg, canvas'))
              );
              if (visualRegister === 'showcase' && realChildren.length === 2 && hasMediaChild) {
                continue;
              }
              if (
                maxGap >= 140 &&
                maxGap / medH >= 1.35 &&
                gapSum / innerH >= 0.36
              ) {
                errors.push(
                  `Slide ${sNum} [space-between-void-trap]: Borderless flex-column "${label}" (${cs.justifyContent}) creates ${Math.round(maxGap)}px void gap`
                );
              }
            }
          }
        }

        // ============================================================
        // RULE 6: SIBLING PARITY DRIFT
        // ============================================================
        if (!isSpatialExempt) {
          const containers = [slide, ...allSlideEls];
          for (const parent of containers) {
            if (isHiddenEl(parent) || isChromeEl(parent)) continue;
            if (parent.getAttribute('data-parity-group') === 'free') continue;
            if (parent.closest('[data-qa-ignore~="parity"], table, dc-table, dc-chart')) continue;

            const visChildren = Array.from(parent.children).filter((ch) => {
              if (isHiddenEl(ch) || isChromeEl(ch)) return false;
              if (ch.matches('aside[data-notes], script, style, .dc-glass-plane, [data-bg-layer]')) return false;
              const chCs = getComputedStyle(ch);
              if (chCs.position === 'absolute' || chCs.position === 'fixed') return false;
              if (ch.getAttribute('data-parity-group') === 'free') return false;
              const cr = ch.getBoundingClientRect();
              if (cr.width <= 4 || cr.height <= 4) return false;
              return true;
            });
            if (visChildren.length < 2) continue;

            // Build candidate items
            const items = visChildren.map((ch) => {
              const r = ch.getBoundingClientRect();
              const isBoxed = isVisibleBoxedSurface(ch, slideBgRgb, sRect);
              const lines = countVisualLinesInEl(ch);
              const ink = measureInkIntervals(ch);
              // Media dominance check (>= 45% area)
              let mediaArea = 0;
              if (ATOMIC_TAGS.has(ch.tagName)) {
                mediaArea = r.width * r.height;
              } else {
                const mediaNodes = ch.querySelectorAll(
                  'img, svg, canvas, dc-chart, dc-table, table, fx-3d-stage, fx-ascii, fx-dither'
                );
                mediaNodes.forEach((m) => {
                  if (isHiddenEl(m)) return;
                  const mr = m.getBoundingClientRect();
                  mediaArea += mr.width * mr.height;
                });
              }
              const boxArea = Math.max(1, r.width * r.height);
              return {
                el: ch,
                top: r.top,
                w: r.width,
                boxH: r.height,
                isBoxed,
                lines,
                ownContentH: Math.max(1, ink.inkHeight),
                mediaDominated: mediaArea / boxArea >= 0.45,
              };
            });

            // Group into visual rows (|topA - topB| <= 24 and width ratio <= 1.45)
            const used = new Set();
            for (let i = 0; i < items.length; i++) {
              if (used.has(i)) continue;
              const row = [items[i]];
              used.add(i);
              for (let j = i + 1; j < items.length; j++) {
                if (used.has(j)) continue;
                const ref = row[0];
                const cand = items[j];
                const topDiff = Math.abs(ref.top - cand.top);
                const wRatio = Math.max(ref.w, cand.w) / Math.max(1, Math.min(ref.w, cand.w));
                if (topDiff <= 24 && wRatio <= 1.45) {
                  row.push(cand);
                  used.add(j);
                }
              }

              if (row.length < 2) continue;
              if (row.some((x) => x.mediaDominated)) continue;

              const maxH = Math.max(...row.map((x) => x.boxH));
              const maxLines = Math.max(...row.map((x) => x.lines));
              if (maxH < 96 && maxLines <= 3) continue; // skip tiny strips
              if (maxLines === 0) continue;

              const minC = Math.max(1, Math.min(...row.map((x) => x.ownContentH)));
              const maxC = Math.max(...row.map((x) => x.ownContentH));
              const rC = maxC / minC;
              const deltaC = maxC - minC;

              const minL = Math.max(1, Math.min(...row.map((x) => Math.max(1, x.lines))));
              const maxL = Math.max(...row.map((x) => x.lines));
              const rL = maxL / minL;
              const deltaL = maxL - minL;

              const rowIsBoxed = row.some((x) => x.isBoxed);
              if (rowIsBoxed) {
                if ((rC >= 2.1 && deltaC >= 100) || (rL >= 2.5 && deltaL >= 3)) {
                  errors.push(
                    `Slide ${sNum} [sibling-parity-drift]: Boxed sibling row content drift (${minL}-${maxL} lines, ${Math.round(minC)}-${Math.round(maxC)}px)`
                  );
                }
              } else if (isBusinessMode) {
                if (rL >= 3.0 && deltaL >= 4) {
                  errors.push(
                    `Slide ${sNum} [sibling-parity-drift]: Borderless sibling columns drift (${minL}-${maxL} lines)`
                  );
                }
              }
            }
          }
        }

        // ============================================================
        // RULE 7: REDUNDANT WRAPPER CARD (around single dc-table / dc-chart)
        // ============================================================
        {
          const hasNoisyBackdrop = Boolean(
            (slideStyle.backgroundImage && slideStyle.backgroundImage.includes('url(')) ||
              slide.querySelector('fx-shader-bg, fx-3d-stage, fx-dither, canvas.dc-bg-canvas') ||
              Array.from(slide.querySelectorAll('img')).some((img) => isFullSlideBg(img, sRect))
          );
          const canvasContrast = Math.abs(apcaLc(slideFgRgb, slideBgRgb));

          for (const el of allSlideEls) {
            if (el.closest('[data-qa-ignore~="wrapper"]')) continue;
            if (!isVisibleBoxedSurface(el, slideBgRgb, sRect)) continue;

            const widgets = Array.from(el.querySelectorAll('dc-table, dc-chart')).filter(
              (w) => !isHiddenEl(w)
            );
            // Also detect direct single <table> when not inside <dc-table>
            const directTables =
              widgets.length === 0
                ? Array.from(el.querySelectorAll('table')).filter(
                    (t) => !isHiddenEl(t) && !t.closest('dc-table')
                  )
                : [];
            const allWidgets = widgets.length ? widgets : directTables;
            if (allWidgets.length !== 1) continue;

            // Ensure wrapper isn't a multi-section layout container holding peer cards
            const nestedBoxed = Array.from(el.querySelectorAll('*')).filter(
              (child) =>
                child !== allWidgets[0] &&
                !allWidgets[0].contains(child) &&
                isVisibleBoxedSurface(child, slideBgRgb, sRect)
            );
            if (nestedBoxed.length > 0) continue;

            const widget = allWidgets[0];
            const wr = widget.getBoundingClientRect();
            const er = el.getBoundingClientRect();
            const ink = measureInkIntervals(el);
            // Measure height of any non-widget header/caption text inside wrapper
            let otherTextH = 0;
            for (const ch of el.children) {
              if (ch === widget || ch.contains(widget) || isHiddenEl(ch)) continue;
              if ((ch.textContent || '').trim()) {
                otherTextH += ch.getBoundingClientRect().height;
              }
            }
            const deadVertPx = Math.max(ink.deadPx, er.height - wr.height - otherTextH);
            const wTag = widget.tagName.toLowerCase();

            if (deadVertPx >= 110) {
              errors.push(
                `Slide ${sNum} [redundant-wrapper-card]: Boxed wrapper around <${wTag}> wastes ${Math.round(deadVertPx)}px vertical space`
              );
            } else if (
              (visualRegister === 'boardroom' || pptxPolicy === 'strict-corporate') &&
              canvasContrast >= 60 &&
              !hasNoisyBackdrop
            ) {
              errors.push(
                `Slide ${sNum} [redundant-wrapper-card]: Redundant boxed card wrapping <${wTag}> on clean ${visualRegister}/${pptxPolicy} canvas (|Lc|=${canvasContrast.toFixed(0)})`
              );
            }
          }
        }

        // ============================================================
        // RULE 8: FOOTER CLEARANCE
        // ============================================================
        {
          const explicitFooters = Array.from(
            slide.querySelectorAll('footer, .dc-footer, [data-role="footer"]')
          ).filter((el) => !isHiddenEl(el) && !isChromeEl(el));

          // Heuristic bottom-band text <div>s (relT >= stageH * 0.85 && fontSize <= 20)
          const heuristicFooters = Array.from(slide.querySelectorAll('div, p')).filter((el) => {
            if (isHiddenEl(el) || isChromeEl(el)) return false;
            if (explicitFooters.some((f) => f === el || f.contains(el) || el.contains(f))) return false;
            if (el.hasAttribute('data-sync-line') || el.closest('[data-sync-line]')) return false;
            if (el.closest('dc-table, dc-chart, table, aside[data-notes]')) return false;
            if (el.querySelector('h1, h2, h3, p, div, dc-table, dc-chart, table')) return false;
            const txt = (el.textContent || '').trim();
            if (!txt) return false;
            // Skip text inside boxed cards or multi-column grid items
            let anc = el.parentElement;
            while (anc && anc !== slide) {
              if (isVisibleBoxedSurface(anc, slideBgRgb, sRect)) return false;
              const pDisp = anc.parentElement ? getComputedStyle(anc.parentElement).display : '';
              if (pDisp === 'grid' || pDisp === 'inline-grid') return false;
              anc = anc.parentElement;
            }
            const r = el.getBoundingClientRect();
            const relT = r.top - sRect.top;
            const fs = parseFloat(getComputedStyle(el).fontSize) || 20;
            return relT >= stageH * 0.85 && fs <= 20 && r.height <= 64;
          });

          const footers = [...explicitFooters, ...heuristicFooters];
          const minClearance =
            visualRegister === 'pitch' ||
            visualRegister === 'boardroom' ||
            pptxPolicy === 'strict-corporate' ||
            Boolean(brand)
              ? 20
              : 8;

          for (const f of footers) {
            const fr = f.getBoundingClientRect();
            const fL = fr.left - sRect.left;
            const fR = fr.right - sRect.left;
            const fT = fr.top - sRect.top;
            const fH = fr.height;

            let worstGap = Infinity;
            let worstLabel = '';

            const candidates = Array.from(slide.querySelectorAll('*')).filter((el) => {
              if (el === f || f.contains(el) || el.contains(f)) return false;
              if (isHiddenEl(el) || isChromeEl(el)) return false;
              if (el.closest('aside[data-notes], script, style')) return false;
              if (footers.some((otherF) => otherF === el || otherF.contains(el))) return false;
              if (isFullSlideBg(el, sRect)) return false;
              // Check concrete visual/leaf elements & boxed cards & data widgets
              const isWidget = ATOMIC_TAGS.has(el.tagName);
              const isBoxed = isVisibleBoxedSurface(el, slideBgRgb, sRect);
              const isLeafText =
                !el.querySelector('h1, h2, h3, h4, p, li, div, dc-table, dc-chart, table') &&
                (el.textContent || '').trim().length > 0;
              return isWidget || isBoxed || isLeafText;
            });

            for (const el of candidates) {
              const er = el.getBoundingClientRect();
              const eL = er.left - sRect.left;
              const eR = er.right - sRect.left;
              const eT = er.top - sRect.top;
              const eB = er.bottom - sRect.top;

              // Must overlap horizontally with footer and start above the footer's midline
              const horizOverlap = Math.min(eR, fR) - Math.max(eL, fL);
              if (horizOverlap <= 2) continue;
              if (eT >= fT + fH * 0.5) continue;

              const gap = fT - eB;
              if (gap < worstGap) {
                worstGap = gap;
                worstLabel =
                  (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28) ||
                  el.tagName.toLowerCase();
              }
            }

            if (worstGap < 8) {
              errors.push(
                `Slide ${sNum} [footer-clearance]: Content "${worstLabel}" collides with footer (clearance ${Math.round(worstGap)}px < 8px)`
              );
            } else if (worstGap < minClearance) {
              errors.push(
                `Slide ${sNum} [footer-clearance]: Insufficient footer clearance for "${worstLabel}" (${Math.round(worstGap)}px < ${minClearance}px)`
              );
            }
          }
        }

        // ============================================================
        // RULE 9: SYNC FOOTER BASELINE ([data-sync-line="footer"])
        // ============================================================
        {
          const syncLines = Array.from(slide.querySelectorAll('[data-sync-line="footer"]')).filter(
            (el) => !isHiddenEl(el) && !isChromeEl(el)
          );
          if (syncLines.length >= 2) {
            const entries = syncLines.map((el) => {
              let card =
                el.closest('[data-card], .dc-card, fx-glass, article, li') || el.parentElement;
              // Climb until parent is a grid/flex container or slide
              let cur = el.parentElement;
              while (cur && cur !== slide) {
                const p = cur.parentElement;
                if (p && p !== slide) {
                  const pDisp = getComputedStyle(p).display;
                  if (pDisp === 'grid' || pDisp === 'inline-grid' || pDisp === 'flex' || pDisp === 'inline-flex') {
                    const pDir = getComputedStyle(p).flexDirection;
                    if (pDisp.includes('grid') || pDir === 'row' || pDir === 'row-reverse') {
                      card = cur;
                      break;
                    }
                  }
                }
                cur = cur.parentElement;
              }
              const lr = el.getBoundingClientRect();
              const cr = (card || el).getBoundingClientRect();
              return {
                lineTop: lr.top - sRect.top,
                cardTop: cr.top - sRect.top,
              };
            });

            // Group by visual grid row (|cardTopA - cardTopB| <= 40)
            const used = new Set();
            for (let i = 0; i < entries.length; i++) {
              if (used.has(i)) continue;
              const row = [entries[i]];
              used.add(i);
              for (let j = i + 1; j < entries.length; j++) {
                if (used.has(j)) continue;
                if (Math.abs(entries[i].cardTop - entries[j].cardTop) <= 40) {
                  row.push(entries[j]);
                  used.add(j);
                }
              }
              if (row.length < 2) continue;
              const tops = row.map((x) => x.lineTop);
              const drift = Math.max(...tops) - Math.min(...tops);
              if (drift > 2.5) {
                errors.push(
                  `Slide ${sNum} [sync-footer-baseline]: Synced footer baselines misaligned by ${drift.toFixed(1)}px (> 2.5px)`
                );
              }
            }
          }
        }

        // ============================================================
        // RULE 10: V4 MATHEMATICAL GRID, ANTI-VOID & ANTI-SLOP GATES
        // ============================================================
        const explicitSlideKind = slide.getAttribute('data-slide-kind');
        const closingLayout = slide.getAttribute('data-closing-layout');
        const cardOrKpiCount = slide.querySelectorAll('.pi-panel, .sh-glass, .dc-dossier-card, .lo-card, .ia-card, fx-glass, [data-card], .dc-ks-col, .dc-ks-quad-cell, .dc-fg-item').length;
        const takeawayGroupCount = slide.querySelectorAll('.dc-fg-dual-item, .dc-fg-rail-row, .dc-rd-row, .dc-fc-row').length;

        const spatialIntent = resolveSpatialIntentLocal({
          slideKind: explicitSlideKind,
          topology,
          closingLayout,
          hasTable: Boolean(slide.querySelector('dc-table, table')),
          hasChart: Boolean(slide.querySelector('dc-chart')),
          cardOrKpiCount,
          takeawayGroupCount,
          wordCount: totalWords,
        });

        if (spatialIntent.intentConflict) {
          warnings.push(
            `Slide ${sNum} [spatial-intent-conflict]: ${spatialIntent.reason}; enforcing board rules`
          );
        }

        const headerEl = slide.querySelector(':scope > .dc-header, :scope > header');
        const headerSkipEls = new Set();
        if (headerEl && !isHiddenEl(headerEl)) {
          headerSkipEls.add(headerEl);
        } else {
          const firstHeading = slide.querySelector('h1, h2');
          if (firstHeading && !isHiddenEl(firstHeading) && !isChromeEl(firstHeading)) {
            const hr = firstHeading.getBoundingClientRect();
            if (hr.bottom - sRect.top < stageH * 0.45) headerSkipEls.add(firstHeading);
          }
        }
        const explicitFootersV4 = Array.from(
          slide.querySelectorAll('footer, .dc-footer, [data-role="footer"], [data-dc-chrome="bottom-nav"]')
        ).filter((el) => !isHiddenEl(el));
        const heuristicFootersV4 = Array.from(slide.querySelectorAll('div, p')).filter((el) => {
          if (isHiddenEl(el) || isChromeEl(el)) return false;
          if (explicitFootersV4.some((f) => f === el || f.contains(el) || el.contains(f))) return false;
          if (el.closest('.dc-field, .dc-grid, .dc-rail-bottom, [data-span]')) return false;
          if (el.hasAttribute('data-sync-line') || el.closest('[data-sync-line]')) return false;
          if (el.closest('dc-table, dc-chart, table, aside[data-notes]')) return false;
          if (el.querySelector('h1, h2, h3, p, div, dc-table, dc-chart, table')) return false;
          const txt = (el.textContent || '').trim();
          if (!txt) return false;
          const r = el.getBoundingClientRect();
          const fs = parseFloat(getComputedStyle(el).fontSize) || 20;
          return r.top - sRect.top >= stageH * 0.85 && fs <= 20 && r.height <= 64;
        });
        const footerBandElsV4 = [...explicitFootersV4, ...heuristicFootersV4];

        const workReport = measureWorkAreaV4(slide, sRect, stageW, stageH, headerSkipEls, footerBandElsV4);
        const maxEmptyRectRatio = computeMaxEmptyRectRatio(slide, sRect);
        const hasV4Grid = Boolean(slide.querySelector('.dc-field, .dc-grid'));

        const enforceWholeSlideVoid =
          !spatialIntent.exempt &&
          !slide.closest('[data-qa-ignore~="void"]') &&
          (explicitSlideKind === 'content' ||
            spatialIntent.intent === 'closing-board' ||
            Boolean(brand) ||
            hasV4Grid ||
            (isBusinessMode &&
              (totalWords >= 45 ||
                hasData ||
                Boolean(slide.querySelector('footer, .dc-footer, [data-role="footer"], .dc-body')))));

        let raggedBottomPx = 0;
        let maxGridDriftPx = 0;
        const voidBoxes = [];
        const scaleToken = slide.getAttribute('data-scale') || null;

        if (enforceWholeSlideVoid) {
          // 10a. center-void-trap on centered primary body containers
          for (const el of allSlideEls) {
            if (isHiddenEl(el) || isChromeEl(el)) continue;
            if (el.closest('[data-qa-ignore~="void"]')) continue;
            const cs = getComputedStyle(el);
            const isFlexCol =
              (cs.display === 'flex' || cs.display === 'inline-flex') &&
              (cs.flexDirection === 'column' || cs.flexDirection === 'column-reverse');
            const isCenterClass = el.classList.contains('dc-body--center');
            const isCenteredCol = isFlexCol && cs.justifyContent === 'center';
            if (!isCenterClass && !isCenteredCol) continue;

            const er = el.getBoundingClientRect();
            if (er.height < 450) continue;
            const chRects = Array.from(el.children)
              .filter((ch) => !isHiddenEl(ch) && !isChromeEl(ch) && !ch.matches('aside[data-notes], script, style'))
              .map((ch) => ch.getBoundingClientRect())
              .filter((r) => r.height > 1 && r.width > 1);
            if (!chRects.length) continue;

            const topGap = Math.min(...chRects.map((r) => r.top)) - er.top;
            const botGap = er.bottom - Math.max(...chRects.map((r) => r.bottom));
            if (topGap > 110 && botGap > 110) {
              errors.push(
                `Slide ${sNum} [center-void-trap]: Vertically centered body container wastes ${Math.round(
                  topGap
                )}px top + ${Math.round(botGap)}px bottom vertical space`
              );
            }
          }

          const { workRect, bottomGapPx, footerGapPx, workEmptyRatio, workEmptyRect, maxInteriorCanyonPx, interiorCanyonRect, inkRects, sliceImbalancePx, shortSideLabel } = workReport;
          const W = workRect.width;
          const H = workRect.height;

          // 10b. bottom-canyon (strict top/bottom threshold on workRect)
          if (inkRects.length === 0) {
            errors.push(
              `Slide ${sNum} [bottom-canyon]: Working canvas (${Math.round(H)}px) has zero content ink below header`
            );
            voidBoxes.push({ kind: 'bottom-canyon', ...workRect });
          } else {
            const errThresh = Math.max(88, 0.115 * H);
            const warnThresh = Math.max(48, 0.065 * H);
            const canyonBox = {
              kind: 'bottom-canyon',
              x: Math.round(workRect.left),
              y: Math.round(workReport.maxInkY),
              w: Math.round(W),
              h: Math.round(bottomGapPx),
            };
            if (bottomGapPx >= errThresh) {
              errors.push(
                `Slide ${sNum} [bottom-canyon]: Unused bottom void ${bottomGapPx}px / ${Math.round(H)}px workH (${Math.round((bottomGapPx / H) * 100)}%${footerGapPx != null ? `, footerGap=${footerGapPx}px` : ''})`
              );
              voidBoxes.push(canyonBox);
            } else if (bottomGapPx >= warnThresh) {
              warnings.push(
                `Slide ${sNum} [bottom-canyon]: Noticeable bottom gap ${bottomGapPx}px / ${Math.round(H)}px workH (${footerGapPx != null ? `footerGap=${footerGapPx}px` : 'no footer'})`
              );
              voidBoxes.push(canyonBox);
            }
          }

          // 10c. work-empty-rect (strict 2D empty void inside workRect)
          if (workEmptyRatio >= 0.18 && workEmptyRect) {
            errors.push(
              `Slide ${sNum} [work-empty-rect]: Dead empty zone inside workArea (${workEmptyRect.w}x${workEmptyRect.h}px at ${workEmptyRect.x},${workEmptyRect.y}, ${Math.round(workEmptyRatio * 100)}% >= 18%)`
            );
            voidBoxes.push({ kind: 'work-empty-rect', ...workEmptyRect });
          } else if (workEmptyRatio >= 0.12 && workEmptyRect) {
            warnings.push(
              `Slide ${sNum} [work-empty-rect]: Empty zone inside workArea (${workEmptyRect.w}x${workEmptyRect.h}px, ${Math.round(workEmptyRatio * 100)}%)`
            );
            voidBoxes.push({ kind: 'work-empty-rect', ...workEmptyRect });
          }

          // 10d. interior-canyon (full-width vertical break inside workArea)
          if (maxInteriorCanyonPx > 80) {
            errors.push(
              `Slide ${sNum} [interior-canyon]: Full-width interior empty canyon (${maxInteriorCanyonPx}px > 80px) between vertical bands`
            );
            if (interiorCanyonRect) voidBoxes.push({ kind: 'interior-canyon', ...interiorCanyonRect });
          } else if (maxInteriorCanyonPx > 56) {
            warnings.push(
              `Slide ${sNum} [interior-canyon]: Noticeable interior gap (${maxInteriorCanyonPx}px > 56px)`
            );
            if (interiorCanyonRect) voidBoxes.push({ kind: 'interior-canyon', ...interiorCanyonRect });
          }

          // 10e. ragged-bottom & slice-imbalance (compare side-by-side column slots excluding full-width rails)
          let reportedRagged = false;
          const colContainers = Array.from(slide.querySelectorAll('.dc-field, .dc-grid, .dc-split-50-50, .dc-split-60-40, .dc-split-65-35, .dc-hairline-cols, dc-dossier-split'));
          for (const el of allSlideEls) {
            if (colContainers.includes(el) || isHiddenEl(el) || isChromeEl(el)) continue;
            if (el.closest('dc-table, dc-chart, table, .dc-header, footer, .dc-footer')) continue;
            const cs = getComputedStyle(el);
            if (cs.display === 'grid' || cs.display === 'inline-grid') {
              const er = el.getBoundingClientRect();
              if (er.width >= W * 0.65 && er.height >= 240) colContainers.push(el);
            }
          }

          const raggedErr = Math.max(96, 0.125 * H);
          const raggedWarn = Math.max(56, 0.075 * H);

          for (const cont of colContainers) {
            if (cont.getAttribute('data-parity-group') === 'free' || cont.closest('[data-qa-ignore~="ragged"]')) continue;
            const cr = cont.getBoundingClientRect();
            const children = Array.from(cont.children).filter((ch) => !isHiddenEl(ch) && !isChromeEl(ch) && !ch.matches('aside[data-notes], script, style'));
            const colTracks = children.filter((ch) => {
              const r = ch.getBoundingClientRect();
              return r.width > 40 && r.width < cr.width * 0.85 && r.height >= 80;
            });
            if (colTracks.length < 2) continue;

            // Cluster children into horizontal column slots (handles stacked rows on one side vs full-height track on other)
            const xSlots = [];
            for (const colEl of colTracks) {
              const r = colEl.getBoundingClientRect();
              const cl = r.left - sRect.left;
              const crX = r.right - sRect.left;
              const cw = Math.max(1, crX - cl);
              let matched = null;
              for (const slot of xSlots) {
                const overlap = Math.min(slot.r, crX) - Math.max(slot.l, cl);
                if (overlap / Math.min(slot.w, cw) >= 0.7) {
                  matched = slot;
                  break;
                }
              }
              if (!matched) {
                matched = { l: cl, r: crX, w: cw, minTop: r.top - sRect.top, maxBoxBot: r.bottom - sRect.top, els: [colEl] };
                xSlots.push(matched);
              } else {
                matched.l = Math.min(matched.l, cl);
                matched.r = Math.max(matched.r, crX);
                matched.w = matched.r - matched.l;
                matched.minTop = Math.min(matched.minTop, r.top - sRect.top);
                matched.maxBoxBot = Math.max(matched.maxBoxBot, r.bottom - sRect.top);
                matched.els.push(colEl);
              }
            }
            if (xSlots.length < 2) continue;

            const colInkBottoms = xSlots.map((slot) => {
              let maxB = slot.minTop;
              for (const ir of inkRects) {
                if (Math.min(ir.r, slot.r) - Math.max(ir.l, slot.l) > 2 && ir.t >= slot.minTop - 4 && ir.b <= slot.maxBoxBot + 8) {
                  if (ir.b > maxB) maxB = ir.b;
                }
              }
              for (const pr of workReport.pauseRects) {
                if (Math.min(pr.r, slot.r) - Math.max(pr.l, slot.l) > 2) {
                  if (pr.b > maxB) maxB = pr.b;
                }
              }
              const centerFrac = ((slot.l + slot.r) * 0.5 - workRect.left) / W;
              const side = centerFrac < 0.42 ? 'left' : centerFrac > 0.58 ? 'right' : 'middle';
              return { maxB, side, colL: slot.l, colR: slot.r };
            });

            const maxB = Math.max(...colInkBottoms.map((x) => x.maxB));
            const minEntry = colInkBottoms.reduce((a, b) => (b.maxB < a.maxB ? b : a));
            const diff = Math.round(maxB - minEntry.maxB);
            if (diff > raggedBottomPx) raggedBottomPx = diff;
            if (!reportedRagged && diff >= raggedErr) {
              reportedRagged = true;
              errors.push(
                `Slide ${sNum} [ragged-bottom]: ${minEntry.side} column ends ${diff}px above adjacent column (max ${Math.round(raggedErr - 1)}px)`
              );
              voidBoxes.push({
                kind: 'ragged-bottom',
                x: Math.round(minEntry.colL),
                y: Math.round(minEntry.maxB),
                w: Math.round(minEntry.colR - minEntry.colL),
                h: diff,
              });
            } else if (!reportedRagged && diff >= raggedWarn) {
              reportedRagged = true;
              warnings.push(
                `Slide ${sNum} [ragged-bottom]: ${minEntry.side} column ends ${diff}px above neighbor`
              );
            }
          }

          if (!reportedRagged && sliceImbalancePx >= raggedErr) {
            errors.push(
              `Slide ${sNum} [slice-imbalance]: ${shortSideLabel} third ends ${sliceImbalancePx}px higher than sibling content`
            );
          } else if (!reportedRagged && sliceImbalancePx >= raggedWarn) {
            warnings.push(
              `Slide ${sNum} [slice-imbalance]: ${shortSideLabel} third ends ${sliceImbalancePx}px higher than sibling content`
            );
          }
          if (sliceImbalancePx > raggedBottomPx) raggedBottomPx = sliceImbalancePx;

          // 10f. type-scale-underfill (18px body on sparse slide leaving large empty void)
          const bodyFontSizes = Array.from(slide.querySelectorAll('p, li'))
            .filter((el) => !isHiddenEl(el) && !isChromeEl(el) && !el.closest('footer, .dc-footer, [data-role="footnote"], dc-table, dc-chart'))
            .map((el) => parseFloat(getComputedStyle(el).fontSize) || 18);
          if (bodyFontSizes.length > 0 && totalWords < 280) {
            bodyFontSizes.sort((a, b) => a - b);
            const medFs = bodyFontSizes[Math.floor(bodyFontSizes.length / 2)];
            if (medFs <= 18.2 && (bottomGapPx >= 72 || workEmptyRatio >= 0.15)) {
              const targetScale = scaleRecommendLocal(totalWords, 2);
              errors.push(
                `Slide ${sNum} [type-scale-underfill]: Median body ${medFs}px on ${totalWords}w slide leaves ${bottomGapPx}px bottom void; upgrade to data-scale="${targetScale}"`
              );
            }
          }

          // 10g. boxed-slop (user anti-preference: rigid Swiss boxes > 6 OR chaotic multi-fill misaligned cards)
          const boxedCards = allSlideEls.filter((el) => {
            if (!isVisibleBoxedSurface(el, slideBgRgb, sRect)) return false;
            const r = el.getBoundingClientRect();
            return r.width >= 100 && r.height >= 60;
          });
          let fullBorderCount = 0;
          const distinctFillKeys = new Set();
          for (const card of boxedCards) {
            const ccs = getComputedStyle(card);
            const bW = [ccs.borderTopWidth, ccs.borderRightWidth, ccs.borderBottomWidth, ccs.borderLeftWidth].map((v) => parseFloat(v) || 0);
            const bS = [ccs.borderTopStyle, ccs.borderRightStyle, ccs.borderBottomStyle, ccs.borderLeftStyle];
            if (bW.every((w) => w >= 0.75) && bS.every((st) => st && st !== 'none' && st !== 'hidden')) {
              fullBorderCount++;
            }
            const cbg = parseRgb(ccs.backgroundColor);
            if (cbg && cbg.a >= 0.08) {
              distinctFillKeys.add(`${Math.round(cbg.r / 12)}-${Math.round(cbg.g / 12)}-${Math.round(cbg.b / 12)}`);
            }
          }
          if (fullBorderCount > 6) {
            errors.push(
              `Slide ${sNum} [boxed-slop]: ${fullBorderCount} full-bordered boxes (> 6) resemble Swiss/bento grid slop; use open gridlines or <= 1 glass layer`
            );
          } else if (distinctFillKeys.size >= 3 && raggedBottomPx > 24) {
            errors.push(
              `Slide ${sNum} [boxed-slop]: ${distinctFillKeys.size} distinct box fills with ${raggedBottomPx}px height drift resembles chaotic bento slop`
            );
          }
        }

        // 10h. gridline-drift & span validation (runs on any slide using .dc-grid/.dc-field zones)
        {
          const grids = Array.from(slide.querySelectorAll('.dc-grid[data-cols="12"]'));
          for (const g of grids) {
            if (isHiddenEl(g)) continue;
            const nCols = 12;
            const nRows = parseInt(g.getAttribute('data-rows') || '8', 10) || 8;
            const gcs = getComputedStyle(g);
            const gRect = g.getBoundingClientRect();
            const colGap = parseFloat(gcs.columnGap) || 32;
            const rowGap = parseFloat(gcs.rowGap) || 16;
            const colSize = (gRect.width - (nCols - 1) * colGap) / nCols;
            const rowSize = (gRect.height - (nRows - 1) * rowGap) / nRows;
            const zones = Array.from(g.children).filter((z) => z.classList.contains('dc-zone') && !isHiddenEl(z));
            const occBoxes = [];
            for (const z of zones) {
              const col = parseInt(z.getAttribute('data-col') || '1', 10);
              const colSpan = parseInt(z.getAttribute('data-col-span') || '12', 10);
              const row = parseInt(z.getAttribute('data-row') || '1', 10);
              const rowSpan = parseInt(z.getAttribute('data-row-span') || '1', 10);
              if (col < 1 || colSpan < 1 || col + colSpan - 1 > nCols || row < 1 || rowSpan < 1 || row + rowSpan - 1 > nRows) {
                errors.push(
                  `Slide ${sNum} [gridline-drift]: .dc-zone bounds out of range (col=${col}+${colSpan}/${nCols}, row=${row}+${rowSpan}/${nRows})`
                );
                continue;
              }
              for (const prev of occBoxes) {
                const ox = Math.min(col + colSpan, prev.col + prev.colSpan) - Math.max(col, prev.col);
                const oy = Math.min(row + rowSpan, prev.row + prev.rowSpan) - Math.max(row, prev.row);
                if (ox > 0 && oy > 0) {
                  errors.push(
                    `Slide ${sNum} [gridline-drift]: Two .dc-zone siblings overlap inside .dc-grid`
                  );
                }
              }
              occBoxes.push({ col, colSpan, row, rowSpan });
              const expL = gRect.left + (col - 1) * (colSize + colGap);
              const expR = expL + colSpan * colSize + (colSpan - 1) * colGap;
              const expT = gRect.top + (row - 1) * (rowSize + rowGap);
              const expB = expT + rowSpan * rowSize + (rowSpan - 1) * rowGap;
              const zr = z.getBoundingClientRect();
              const drift = Math.max(
                Math.abs(zr.left - expL),
                Math.abs(zr.right - expR),
                Math.abs(zr.top - expT),
                Math.abs(zr.bottom - expB)
              );
              if (drift > maxGridDriftPx) maxGridDriftPx = Number(drift.toFixed(1));
              if (drift > 6) {
                errors.push(`Slide ${sNum} [gridline-drift]: .dc-zone misaligned from gridlines by ${drift.toFixed(1)}px (> 6px)`);
              } else if (drift > 2) {
                warnings.push(`Slide ${sNum} [gridline-drift]: .dc-zone drifted from gridlines by ${drift.toFixed(1)}px`);
              }
            }
          }

          const fields = Array.from(slide.querySelectorAll('.dc-field'));
          for (const f of fields) {
            if (isHiddenEl(f)) continue;
            const fcs = getComputedStyle(f);
            const fRect = f.getBoundingClientRect();
            const colGap = parseFloat(fcs.columnGap) || 32;
            const colSize = (fRect.width - 11 * colGap) / 12;
            for (const ch of f.children) {
              const span = parseInt(ch.getAttribute('data-span') || '0', 10);
              if (!span || isHiddenEl(ch)) continue;
              if (span < 1 || span > 12) {
                errors.push(`Slide ${sNum} [gridline-drift]: Invalid data-span="${span}" on .dc-field child`);
                continue;
              }
              const expW = span === 12 ? fRect.width : span * colSize + (span - 1) * colGap;
              const zr = ch.getBoundingClientRect();
              const dw = Math.abs(zr.width - expW);
              if (dw > maxGridDriftPx) maxGridDriftPx = Number(dw.toFixed(1));
              if (dw > 6) {
                errors.push(`Slide ${sNum} [gridline-drift]: [data-span="${span}"] width ${zr.width.toFixed(1)}px deviates ${dw.toFixed(1)}px from grid track ${expW.toFixed(1)}px`);
              } else if (dw > 2) {
                warnings.push(`Slide ${sNum} [gridline-drift]: [data-span="${span}"] width drifted by ${dw.toFixed(1)}px`);
              }
            }
          }
        }

        // 10i. inline-font-size warning on V4 scaled/grid slides
        if (scaleToken || hasV4Grid) {
          let inlineFsCount = 0;
          slide.querySelectorAll('p[style], li[style]').forEach((el) => {
            if (isHiddenEl(el) || isChromeEl(el) || el.closest('[data-qa-ignore~="inline-font-size"]')) return;
            const stAttr = el.getAttribute('style') || '';
            if (/font-size\s*:/i.test(stAttr)) inlineFsCount++;
          });
          if (inlineFsCount > 0) {
            warnings.push(
              `Slide ${sNum} [inline-font-size]: Found ${inlineFsCount} inline font-size override(s) on p/li; drive sizing via data-scale="T1..T6"`
            );
          }
        }

        slideTelemetry.push({
          slide: sNum,
          topology,
          tier,
          scaleToken,
          spatialIntent: spatialIntent.intent,
          wordCount: totalWords,
          skimLine,
          maxEmptyRectRatio,
          workRect: workReport.workRect,
          bottomGapPx: workReport.bottomGapPx,
          footerGapPx: workReport.footerGapPx,
          workEmptyRatio: workReport.workEmptyRatio,
          workEmptyRect: workReport.workEmptyRect,
          maxInteriorCanyonPx: workReport.maxInteriorCanyonPx,
          raggedBottomPx,
          gridlineDriftPx: maxGridDriftPx,
          voidBoxes,
          anchorCount: anchorEls.length,
          boldRatio: Number(boldRatio.toFixed(3)),
        });
      });

        // Topology cadence: downgraded to WARNING, and exempt on dossier/deep-dossier series
      for (let i = 2; i < topologies.length; i++) {
        const t = topologies[i];
        if (t === 'custom') continue;
        if (t === topologies[i - 1] && t === topologies[i - 2]) {
          const tiersTriple = [resolvedTiers[i - 2], resolvedTiers[i - 1], resolvedTiers[i]];
          const isDossierSeries =
            t === 'dossier' ||
            t === 'deep-dossier' ||
            tiersTriple.every((tr) => tr === 'dossier' || tr === 'deep-dossier');
          if (!isDossierSeries) {
            warnings.push(
              `Rhythm notice: 3 consecutive slides (${i - 1}-${i + 1}) share topology "${t}"`
            );
          }
        }
      }

      // ============================================================
      // DECK-WIDE RULE: [radius-language-drift]
      // ============================================================
      {
        let roundedPanelCount = 0;
        const slideCornerCandidates = [];

        slides.forEach((slide, idx) => {
          const sNum = idx + 1;
          const sRect = slide.getBoundingClientRect();
          const slideBgRgb = resolveOpaqueBg(slide, { r: 245, g: 245, b: 245, a: 1 });
          const panelInfos = [];
          const reportedAsym = new Set();

          for (const el of slide.querySelectorAll('*')) {
            if (isHiddenEl(el) || isChromeEl(el) || isBgDecorEl(el, sRect)) continue;
            if (
              el.closest('[data-qa-ignore~="radius"], aside[data-notes], script, style, noscript, template, dc-chart, svg')
            ) {
              continue;
            }
            if (
              [
                'SECTION',
                'TD',
                'TH',
                'TR',
                'THEAD',
                'TBODY',
                'TABLE',
                'DC-TABLE',
                'DC-CHART',
                'IMG',
                'VIDEO',
                'CANVAS',
                'SVG',
                'FOOTER',
              ].includes(el.tagName)
            ) {
              continue;
            }
            if (
              el.classList.contains('dc-footer') ||
              el.classList.contains('dc-glass-plane') ||
              el.classList.contains('dc-pb-seg') ||
              el.classList.contains('dc-pb-bar') ||
              el.classList.contains('dc-pb-track')
            ) {
              continue;
            }

            const r = el.getBoundingClientRect();
            if (r.width >= stageW * 0.96 && r.height >= stageH * 0.96) continue;
            if (r.width < 60 || r.height < 28) continue;

            const cs = getComputedStyle(el);
            const radii = getCornerRadii(cs, r);
            if (radii.max >= 200) continue; // full pills / circles

            const bg = parseRgb(cs.backgroundColor);
            const hasGrad = Boolean(cs.backgroundImage && cs.backgroundImage !== 'none' && cs.backgroundImage.includes('gradient'));
            const hasSubtleFill = Boolean(bg && bg.a >= 0.04);
            const isPanelSurface =
              el.tagName === 'FX-GLASS' ||
              hasSubtleFill ||
              hasGrad ||
              isVisibleBoxedSurface(el, slideBgRgb, sRect);
            if (!isPanelSurface) continue;

            const label = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28) || el.tagName.toLowerCase();

            // (a) Half-rounded / asymmetric corner hack (e.g. 0 16px 16px 0 or 0 0 16px 16px)
            if (radii.max >= 8 && radii.min === 0 && !reportedAsym.has(el)) {
              reportedAsym.add(el);
              errors.push(
                `Slide ${sNum} [radius-language-drift]: Asymmetric mixed square/rounded corners (${Math.round(radii.tl)}/${Math.round(radii.tr)}/${Math.round(radii.br)}/${Math.round(radii.bl)}px) on "${label}"`
              );
            }

            if (radii.min >= 10 && r.width >= 100 && r.height >= 40) {
              roundedPanelCount++;
            }
            if (r.width >= 120 && r.height >= 44) {
              panelInfos.push({ el, radii, label });
            }
          }

          // Collect highlighted/focused table rows for rounded consistency check
          const hiRows = Array.from(slide.querySelectorAll('tr.is-focus, tr.is-highlight')).filter(
            (tr) => !isHiddenEl(tr) && !tr.closest('[data-qa-ignore~="radius"]')
          );
          slideCornerCandidates.push({ sNum, panelInfos, hiRows });
        });

        if (roundedPanelCount >= 4) {
          for (const item of slideCornerCandidates) {
            for (const p of item.panelInfos) {
              if (p.radii.max < 4) {
                errors.push(
                  `Slide ${item.sNum} [radius-language-drift]: Sharp square surface (radius=${Math.round(p.radii.max)}px) inside rounded deck on "${p.label}"`
                );
              }
            }
            for (const tr of item.hiRows) {
              const cells = Array.from(tr.querySelectorAll('td')).filter((td) => !isHiddenEl(td));
              if (!cells.length) continue;
              const firstCs = getComputedStyle(cells[0]);
              const lastCs = getComputedStyle(cells[cells.length - 1]);
              const rTL = parseFloat(firstCs.borderTopLeftRadius) || 0;
              const rBL = parseFloat(firstCs.borderBottomLeftRadius) || 0;
              const rTR = parseFloat(lastCs.borderTopRightRadius) || 0;
              const rBR = parseFloat(lastCs.borderBottomRightRadius) || 0;
              if (Math.min(rTL, rBL, rTR, rBR) < 4) {
                errors.push(
                  `Slide ${item.sNum} [radius-language-drift]: Sharp square highlighted table row inside rounded deck`
                );
              }
            }
          }
        }
      }

      return {
        slideCount: slides.length,
        stageSpec: { widthPx: stageW, heightPx: stageH },
        slides: slideTelemetry,
        errors,
        warnings,
        topologies,
      };
    },
    {
      stageW,
      stageH,
      visualRegister,
      pptxPolicy,
      packId,
      brand,
      brandChrome,
      resolvedTiers,
      densityTiers: DENSITY_TIERS,
      exemptTopologies: [...EXEMPT_SPATIAL_TOPOLOGIES],
      readingTiers: [...READING_DENSITY_TIERS],
      resolveSpatialIntentSrc: resolveSpatialIntent.toString(),
      recommendOpticalScaleSrc: recommendOpticalScale.toString(),
    }
  );

  return result;
}
