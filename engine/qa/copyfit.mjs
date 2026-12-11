/**
 * Real-DOM Copyfit Analyzer (runs inside Playwright Chromium after fonts are loaded).
 * Measures exact visual line counts via Range.getClientRects(), container overflow,
 * word counts, and emits actionable per-flow verdicts ('ok', 'trim -N words', 'extend +N words').
 */

import { OPTICAL_SCALES, recommendOpticalScale, resolveSpatialIntent } from './density-rules.mjs';

export async function runCopyfit(page, assembled = {}) {
  const stageSpec = assembled?.stageSpec || assembled?.config?.stageSpec || null;
  const stageW = stageSpec?.widthPx || 1920;
  const stageH = stageSpec?.heightPx || 1080;

  const SCALE_ORDER = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];

  const result = await page.evaluate(
    async ({ stageW, stageH, opticalScales, scaleOrder, resolveSpatialIntentSrc, recommendOpticalScaleSrc }) => {
      const resolveSpatialIntentLocal = new Function('return ' + resolveSpatialIntentSrc)();
      const scaleRecommendLocal = new Function('return ' + recommendOpticalScaleSrc)();
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      function parseLineTarget(raw) {
        if (!raw) return { targetMin: null, targetMax: null };
        const clean = String(raw).trim();
        const rangeMatch = clean.match(/^(\d+)\s*[-–]\s*(\d+)$/);
        if (rangeMatch) {
          const a = parseInt(rangeMatch[1], 10);
          const b = parseInt(rangeMatch[2], 10);
          return { targetMin: Math.min(a, b), targetMax: Math.max(a, b) };
        }
        const singleMatch = clean.match(/^(\d+)$/);
        if (singleMatch) {
          const n = parseInt(singleMatch[1], 10);
          return { targetMin: n, targetMax: n };
        }
        return { targetMin: null, targetMax: null };
      }

      function isHidden(el) {
        if (!el || el.nodeType !== 1) return true;
        if (el.closest('aside[data-notes]') || el.closest('[data-dc-chrome]')) return true;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.01) {
          return true;
        }
        const r = el.getBoundingClientRect();
        return r.width <= 0.5 || r.height <= 0.5;
      }

      function countVisualLines(el, lineHeightPx) {
        const rects = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (!node.nodeValue || !node.nodeValue.trim()) continue;
          const p = node.parentElement;
          if (!p || isHidden(p)) continue;
          if (p.closest('script, style, noscript, aside[data-notes]')) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const r of range.getClientRects()) {
            if (r.width > 0.5 && r.height > 0.5) rects.push(r);
          }
        }
        if (!rects.length) {
          const range = document.createRange();
          range.selectNodeContents(el);
          for (const r of range.getClientRects()) {
            if (r.width > 0.5 && r.height > 0.5) rects.push(r);
          }
        }
        if (!rects.length) return { visualLines: 0, contentSpanPx: 0 };

        rects.sort((a, b) => a.top - b.top);
        const tol = Math.max(4, Math.min(10, lineHeightPx * 0.35));
        const lines = [];
        let minTop = Infinity;
        let maxBottom = -Infinity;

        for (const r of rects) {
          if (r.top < minTop) minTop = r.top;
          if (r.bottom > maxBottom) maxBottom = r.bottom;
          const last = lines[lines.length - 1];
          if (!last || Math.abs(r.top - last.top) > tol) {
            lines.push({ top: r.top, bottom: r.bottom });
          } else {
            last.bottom = Math.max(last.bottom, r.bottom);
          }
        }

        return {
          visualLines: lines.length,
          contentSpanPx: Math.max(0, maxBottom - minTop),
        };
      }

      function findOverflowState(el, slide) {
        const ownOverflow = el.scrollHeight - el.clientHeight;
        if (el.clientHeight > 0 && ownOverflow > 2) {
          return {
            overflowing: true,
            overflowPx: Math.round(ownOverflow),
            clientHeight: Math.round(el.clientHeight),
            scrollHeight: Math.round(el.scrollHeight),
          };
        }

        let cur = el.parentElement;
        while (cur && cur !== slide && cur.nodeType === 1) {
          const cs = getComputedStyle(cur);
          if (['hidden', 'clip', 'scroll', 'auto'].includes(cs.overflowY)) {
            const ancOver = cur.scrollHeight - cur.clientHeight;
            if (cur.clientHeight > 0 && ancOver > 2) {
              return {
                overflowing: true,
                overflowPx: Math.round(ancOver),
                clientHeight: Math.round(cur.clientHeight),
                scrollHeight: Math.round(cur.scrollHeight),
              };
            }
          }
          cur = cur.parentElement;
        }

        return {
          overflowing: false,
          overflowPx: 0,
          clientHeight: Math.round(el.clientHeight || el.getBoundingClientRect().height),
          scrollHeight: Math.round(el.scrollHeight || el.getBoundingClientRect().height),
        };
      }

      function measureSlideInkGeometry(slide) {
        const sRect = slide.getBoundingClientRect();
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

        const headerEl = slide.querySelector(':scope > .dc-header, :scope > header');
        const headerSkip = new Set();
        let workTop = T0;
        const headerGap = isA4 ? 12 : 16;
        if (headerEl && !isHidden(headerEl)) {
          headerSkip.add(headerEl);
          workTop = Math.max(workTop, headerEl.getBoundingClientRect().bottom - sRect.top + headerGap);
        } else {
          const fh = slide.querySelector('h1, h2');
          if (fh && !isHidden(fh) && !fh.closest('[data-dc-chrome]')) {
            const fhb = fh.getBoundingClientRect().bottom - sRect.top;
            if (fhb < stageH * 0.45) {
              headerSkip.add(fh);
              workTop = Math.max(workTop, fhb + headerGap);
            }
          }
        }

        const footerEls = Array.from(slide.querySelectorAll('footer, .dc-footer, [data-role="footer"], [data-dc-chrome="bottom-nav"]')).filter((el) => !isHidden(el));
        let workBottom = B0;
        for (const f of footerEls) {
          const ft = f.getBoundingClientRect().top - sRect.top;
          if (ft > stageH * 0.65) workBottom = Math.min(workBottom, ft - 20);
        }

        const isSkip = (el) => {
          if (isHidden(el)) return true;
          if (el.closest('aside[data-notes], script, style, noscript, [data-bg-layer], fx-shader-bg, [data-dc-chrome]')) return true;
          for (const hs of headerSkip) if (el === hs || hs.contains(el)) return true;
          for (const fs of footerEls) if (el === fs || fs.contains(el)) return true;
          return false;
        };

        let maxInkY = workTop;
        let wordCount = 0;
        let hasClippedOrOverflow = slide.scrollHeight > stageH + 3 || slide.scrollWidth > stageW + 3;
        let minCpl = Infinity;

        slide.querySelectorAll('dc-table tr, dc-chart .dc-chart-svg, img, canvas, fx-3d-stage, fx-ascii, fx-dither').forEach((el) => {
          if (isSkip(el)) return;
          const r = el.getBoundingClientRect();
          if (r.width > 4 && r.height > 4) {
            const b = Math.min(workBottom, r.bottom - sRect.top);
            if (b > maxInkY) maxInkY = b;
          }
        });

        const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
        let tNode;
        while ((tNode = walker.nextNode())) {
          const txt = (tNode.nodeValue || '').replace(/\s+/g, ' ').trim();
          if (!txt) continue;
          const p = tNode.parentElement;
          if (!p || isSkip(p)) continue;
          if (!p.closest('dc-chart')) {
            wordCount += txt.split(/\s+/).filter(Boolean).length;
          }
          const range = document.createRange();
          range.selectNodeContents(tNode);
          for (const r of range.getClientRects()) {
            if (r.width <= 0.5 || r.height <= 0.5) continue;
            if (r.bottom - sRect.top > stageH + 3) hasClippedOrOverflow = true;
            maxInkY = Math.max(maxInkY, Math.min(workBottom, r.bottom - sRect.top));
          }
          if (p.matches('p, li')) {
            const pcs = getComputedStyle(p);
            const fs = parseFloat(pcs.fontSize) || 18;
            const pw = p.getBoundingClientRect().width;
            if (pw > 60 && fs > 0) {
              const cpl = pw / (0.53 * fs);
              if (cpl < minCpl) minCpl = cpl;
            }
          }
        }

        // Check overflow ancestors on flow elements
        for (const el of slide.querySelectorAll('p, li, [data-flow], .dc-dossier-card, .pi-panel, .sh-glass')) {
          if (isSkip(el)) continue;
          if (findOverflowState(el, slide).overflowing) {
            hasClippedOrOverflow = true;
            break;
          }
        }

        const workH = Math.max(1, workBottom - workTop);
        const bottomGapPx = Math.max(0, Math.round(workBottom - maxInkY));
        return {
          workRect: { left: L, top: workTop, right: R, bottom: workBottom, width: R - L, height: workH },
          bottomGapPx,
          wordCount,
          hasClippedOrOverflow,
          minCpl: Number.isFinite(minCpl) ? Number(minCpl.toFixed(1)) : 60,
        };
      }

      const slideEls = Array.from(document.querySelectorAll('.dc-slide'));
      const slides = [];
      const allFlows = [];
      const layoutSuggestions = [];
      let issuesCount = 0;

      slideEls.forEach((slide, sIdx) => {
        const sNum = sIdx + 1;
        let targets = Array.from(slide.querySelectorAll('[data-flow]')).filter((el) => !isHidden(el));

        if (targets.length === 0) {
          const candidates = Array.from(slide.querySelectorAll('p, li')).filter((el) => {
            if (isHidden(el)) return false;
            const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
            return txt.length >= 40;
          });
          targets = candidates.filter((el) => !candidates.some((other) => other !== el && other.contains(el)));
        }

        const slideFlows = [];

        targets.forEach((el, fIdx) => {
          const cs = getComputedStyle(el);
          const fontSize = parseFloat(cs.fontSize) || 18;
          const parsedLh = parseFloat(cs.lineHeight);
          const lineHeightPx = Number.isFinite(parsedLh) ? parsedLh : fontSize * 1.3;

          const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
          const words = text ? text.split(/\s+/).filter(Boolean) : [];
          const wordCount = words.length;

          const { visualLines, contentSpanPx } = countVisualLines(el, lineHeightPx);
          const overflow = findOverflowState(el, slide);

          const rawTarget = el.getAttribute('data-lines');
          const { targetMin, targetMax } = parseLineTarget(rawTarget);

          const padT = parseFloat(cs.paddingTop) || 0;
          const padB = parseFloat(cs.paddingBottom) || 0;
          const innerClientH = Math.max(1, overflow.clientHeight - padT - padB);
          let fillPct = Math.round((contentSpanPx / innerClientH) * 100);
          if (targetMax != null && targetMax > 0) {
            fillPct = Math.round((visualLines / targetMax) * 100);
          }

          const wpl = wordCount > 0 && visualLines > 0 ? wordCount / visualLines : 8;
          let verdict = 'ok';

          let trimWords = 0;
          if (targetMax != null && visualLines > targetMax) {
            trimWords = Math.max(trimWords, Math.ceil((visualLines - targetMax) * wpl));
          }
          if (overflow.overflowing) {
            const overflowLines = Math.max(1, Math.ceil(overflow.overflowPx / Math.max(12, lineHeightPx)));
            trimWords = Math.max(trimWords, Math.ceil(overflowLines * wpl));
          }

          if (trimWords > 0) {
            verdict = `trim -${trimWords} words`;
            issuesCount++;
          } else if (targetMin != null && visualLines < targetMin) {
            const missingLines = targetMin - visualLines;
            const extendWords = Math.max(1, Math.ceil(missingLines * wpl));
            verdict = `extend +${extendWords} words`;
            issuesCount++;
          }

          const flowEntry = {
            slide: sNum,
            id: el.getAttribute('data-flow') || `${el.tagName.toLowerCase()}#${fIdx + 1}`,
            tag: el.tagName.toLowerCase(),
            wordCount,
            visualLines,
            targetLines: rawTarget || null,
            targetMin,
            targetMax,
            clientHeight: overflow.clientHeight,
            scrollHeight: overflow.scrollHeight,
            overflowPx: overflow.overflowPx,
            overflowing: overflow.overflowing,
            fillPct,
            verdict,
          };

          slideFlows.push(flowEntry);
          allFlows.push(flowEntry);
        });

        // V4 Auto-Fit Scale & Void Layout Suggestions
        const topology = slide.getAttribute('data-topology') || 'custom';
        const slideKind = slide.getAttribute('data-slide-kind') || null;
        const closingLayout = slide.getAttribute('data-closing-layout') || null;
        const hasTable = Boolean(slide.querySelector('dc-table, table'));
        const hasChart = Boolean(slide.querySelector('dc-chart'));
        const cardCount = slide.querySelectorAll('.pi-panel, .sh-glass, .dc-dossier-card, [data-card]').length;
        const takeawayCount = slide.querySelectorAll('.dc-fg-dual-item, .dc-fg-rail-row, .dc-rd-row, .dc-fc-row').length;

        const baseGeom = measureSlideInkGeometry(slide);
        const intent = resolveSpatialIntentLocal({
          slideKind,
          topology,
          closingLayout,
          hasTable,
          hasChart,
          cardOrKpiCount: cardCount,
          takeawayGroupCount: takeawayCount,
          wordCount: baseGeom.wordCount,
        });

        const currentScale = slide.getAttribute('data-scale') || 'T1';
        const recommendedScale = scaleRecommendLocal(baseGeom.wordCount, 2);
        let bestScaleSuggestion = null;

        if (!intent.exempt && baseGeom.bottomGapPx >= 48) {
          const startIdx = Math.max(0, scaleOrder.indexOf(currentScale));
          const origAttr = slide.getAttribute('data-scale');
          const pNodes = Array.from(slide.querySelectorAll('p, li')).filter(
            (el) => !isHidden(el) && !el.closest('[data-dc-chrome], footer, .dc-footer, [data-role="footnote"]')
          );
          const origInlineFs = pNodes.map((el) => el.style.fontSize);

          try {
            for (let i = startIdx + 1; i < scaleOrder.length; i++) {
              const candScale = scaleOrder[i];
              const spec = opticalScales[candScale];
              if (!spec) continue;
              slide.setAttribute('data-scale', candScale);
              // Temporarily override inline p/li fontSize if inline overrides were blocking cascade
              pNodes.forEach((el) => {
                if (el.style.fontSize) {
                  el.style.fontSize = `${spec.bodyPx}px`;
                  el.style.lineHeight = `${spec.bodyLh}px`;
                }
              });
              void slide.offsetHeight;
              const probeGeom = measureSlideInkGeometry(slide);
              const gainPx = baseGeom.bottomGapPx - probeGeom.bottomGapPx;
              if (!probeGeom.hasClippedOrOverflow && probeGeom.minCpl >= 32 && gainPx > 0) {
                bestScaleSuggestion = {
                  slide: sNum,
                  kind: 'type-scale',
                  selector: `section.dc-slide:nth-of-type(${sNum})`,
                  currentScale,
                  recommendedScale: candScale,
                  measuredGainPx: gainPx,
                  remainingGapPx: probeGeom.bottomGapPx,
                  action: `Set data-scale="${candScale}" (saves ${gainPx}px, remaining bottomGap=${probeGeom.bottomGapPx}px)`,
                };
              } else {
                // Stop scaling once overflow/CPL violation occurs
                break;
              }
            }
          } finally {
            if (origAttr == null) slide.removeAttribute('data-scale');
            else slide.setAttribute('data-scale', origAttr);
            pNodes.forEach((el, idx) => {
              el.style.fontSize = origInlineFs[idx];
              if (origInlineFs[idx]) el.style.lineHeight = '';
            });
            void slide.offsetHeight;
          }

          if (bestScaleSuggestion) {
            layoutSuggestions.push(bestScaleSuggestion);
          } else if (hasChart || hasTable) {
            const neededDelta = Math.max(0, baseGeom.bottomGapPx - 28);
            layoutSuggestions.push({
              slide: sNum,
              kind: 'expand-visual',
              selector: hasChart ? 'dc-chart' : 'dc-table',
              currentScale,
              recommendedScale,
              measuredGainPx: 0,
              remainingGapPx: baseGeom.bottomGapPx,
              action: `Stretch ${hasChart ? 'dc-chart' : 'dc-table'} height by +${neededDelta}px using 1fr track (.dc-field / [data-stretch="chart|rows"])`,
            });
          } else {
            layoutSuggestions.push({
              slide: sNum,
              kind: 'add-rail',
              selector: '.dc-field',
              currentScale,
              recommendedScale,
              measuredGainPx: 0,
              remainingGapPx: baseGeom.bottomGapPx,
              action: `Add .dc-rail-bottom synthesis/decision strip (~${Math.min(120, Math.max(92, baseGeom.bottomGapPx))}px) or switch archetype`,
            });
          }
        }

        slides.push({
          slide: sNum,
          wordCount: baseGeom.wordCount,
          bottomGapPx: baseGeom.bottomGapPx,
          currentScale,
          recommendedScale: bestScaleSuggestion?.recommendedScale || recommendedScale,
          flows: slideFlows,
        });
      });

      return {
        slideCount: slideEls.length,
        flowCount: allFlows.length,
        issuesCount,
        slides,
        flows: allFlows,
        layoutSuggestions,
      };
    },
    {
      stageW,
      stageH,
      opticalScales: OPTICAL_SCALES,
      scaleOrder: SCALE_ORDER,
      resolveSpatialIntentSrc: resolveSpatialIntent.toString(),
      recommendOpticalScaleSrc: recommendOpticalScale.toString(),
    }
  );

  return result;
}
