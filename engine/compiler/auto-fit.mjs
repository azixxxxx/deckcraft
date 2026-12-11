/**
 * DeckCraft Auto-Fit Engine (--auto-fit / deckcraft fit --apply).
 * Automatically optimizes optical scale (T1..T6), component stretching
 * ([data-stretch], [data-autofit-stretch]), vertical row-gap rhythm, and
 * 12-column horizontal track splits ([data-span]) against real Chromium layout geometry.
 *
 * Non-destructive: mutates live DOM during capture AND patches only outer tag attributes
 * in assembled.slides[].compiledHtml (for 1:1 Web/PDF/PPTX parity) and optionally source slides.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { OPTICAL_SCALES, resolveSpatialIntent } from '../qa/density-rules.mjs';

const SCALE_ORDER = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
  'path', 'circle', 'rect', 'line', 'polygon', 'polyline', 'ellipse', 'stop', 'use',
]);

function setAttrOnTagStr(tagStr, attrName, attrVal) {
  const re = new RegExp(`(\\s${attrName}\\s*=\\s*)(?:"[^"]*"|'[^']*'|[^\\s>]+)`, 'i');
  if (re.test(tagStr)) {
    return tagStr.replace(re, `$1"${attrVal}"`);
  }
  const closeIdx = tagStr.endsWith('/>') ? tagStr.length - 2 : tagStr.length - 1;
  return `${tagStr.slice(0, closeIdx)} ${attrName}="${attrVal}"${tagStr.slice(closeIdx)}`;
}

function setInlineStylePropOnTagStr(tagStr, propName, propVal) {
  const styleRe = /(\sstyle\s*=\s*)(?:"([^"]*)"|'([^']*)')/i;
  const propRe = new RegExp(`(?:^|;)\\s*${propName}\\s*:[^;]*`, 'gi');
  const m = tagStr.match(styleRe);
  if (m) {
    const rawStyle = m[2] ?? m[3] ?? '';
    let cleaned = rawStyle.replace(propRe, '').replace(/^\s*;+\s*|\s*;+\s*$/g, '').trim();
    const nextStyle = cleaned ? `${cleaned}; ${propName}: ${propVal};` : `${propName}: ${propVal};`;
    return tagStr.replace(styleRe, `$1"${nextStyle.replace(/"/g, "'")}"`);
  }
  const closeIdx = tagStr.endsWith('/>') ? tagStr.length - 2 : tagStr.length - 1;
  return `${tagStr.slice(0, closeIdx)} style="${propName}: ${propVal};"${tagStr.slice(closeIdx)}`;
}

function replaceNthTag(html, tagName, nth, mutatorFn) {
  const re = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  let count = 0;
  return html.replace(re, (match) => {
    if (count++ === nth) return mutatorFn(match);
    return match;
  });
}

function findNthClassElementRange(html, classToken, targetIndex) {
  const rawRe = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z0-9:-]+)([^>]*)>/g;
  let match;
  let foundCount = -1;
  let captureStart = -1;
  let captureTagStart = -1;
  let captureTagEnd = -1;
  let captureDepth = 0;
  let skipRawTag = null;
  const directChildren = [];

  while ((match = rawRe.exec(html)) !== null) {
    if (match[0].startsWith('<!--')) continue;
    const isClose = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrs = match[3] || '';
    const selfClose = /\s\/\s*$/.test(attrs) || VOID_TAGS.has(tag);

    if (skipRawTag) {
      if (isClose && tag === skipRawTag) skipRawTag = null;
      continue;
    }
    if (!isClose && !selfClose && (tag === 'script' || tag === 'style')) {
      skipRawTag = tag;
      continue;
    }

    if (captureStart === -1) {
      if (!isClose) {
        const classMatch = attrs.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        const clsList = (classMatch?.[1] ?? classMatch?.[2] ?? '').split(/\s+/);
        if (clsList.includes(classToken)) {
          foundCount++;
          if (foundCount === targetIndex) {
            captureTagStart = match.index;
            captureTagEnd = rawRe.lastIndex;
            captureStart = rawRe.lastIndex;
            captureDepth = 1;
          }
        }
      }
      continue;
    }

    // Inside target container
    if (!isClose) {
      if (captureDepth === 1 && !['script', 'style', 'aside'].includes(tag)) {
        directChildren.push({
          start: match.index,
          end: rawRe.lastIndex,
          tagStr: match[0],
        });
      }
      if (!selfClose) captureDepth++;
    } else {
      captureDepth--;
      if (captureDepth <= 0) {
        return {
          openStart: captureTagStart,
          openEnd: captureTagEnd,
          openTagStr: html.slice(captureTagStart, captureTagEnd),
          directChildren,
        };
      }
    }
  }
  return null;
}

/**
 * Applies a structured autoFit slide patch non-destructively to raw or compiled slide HTML.
 */
export function applyPatchToSlideHtml(html, patch) {
  if (!html || !patch) return html;
  let out = html;

  if (patch.scale) {
    out = out.replace(/^(\s*<(?:section|div)\b[^>]*>)/i, (openTag) =>
      setAttrOnTagStr(openTag, 'data-scale', patch.scale)
    );
  }

  for (const idx of patch.tableStretchIndices || []) {
    out = replaceNthTag(out, 'dc-table', idx, (tag) => setAttrOnTagStr(tag, 'data-stretch', 'rows'));
  }
  for (const idx of patch.chartStretchIndices || []) {
    out = replaceNthTag(out, 'dc-chart', idx, (tag) => setAttrOnTagStr(tag, 'data-stretch', 'chart'));
  }
  for (const idx of patch.findingsStretchIndices || []) {
    out = replaceNthTag(out, 'dc-findings-grid', idx, (tag) =>
      setAttrOnTagStr(tag, 'data-autofit-stretch', 'findings')
    );
  }

  // Apply span and row-gap patches in reverse string index order so offsets stay valid
  const replacements = [];
  for (const sc of patch.spanChanges || []) {
    const field = findNthClassElementRange(out, sc.containerClass || 'dc-field', sc.fieldIndex);
    const spannedChildren = (field?.directChildren || []).filter((c) => /\bdata-span\s*=/i.test(c.tagStr));
    const ch = spannedChildren[sc.spanChildIndex];
    if (ch) {
      replacements.push({
        start: ch.start,
        end: ch.end,
        text: setAttrOnTagStr(ch.tagStr, 'data-span', String(sc.span)),
      });
    }
  }
  for (const rg of patch.fieldRowGaps || []) {
    const field = findNthClassElementRange(out, rg.containerClass || 'dc-field', rg.fieldIndex);
    if (field) {
      replacements.push({
        start: field.openStart,
        end: field.openEnd,
        text: setInlineStylePropOnTagStr(field.openTagStr, 'row-gap', `${rg.rowGapPx}px`),
      });
    }
  }

  replacements.sort((a, b) => b.start - a.start);
  for (const r of replacements) {
    out = out.slice(0, r.start) + r.text + out.slice(r.end);
  }

  return out;
}

/**
 * Syncs autoFit mutations into assembled.slides in memory so downstream exportWeb matches PDF/PPTX.
 */
export function applyAutoFitToAssembled(assembled, autoFitReport) {
  if (!assembled?.slides || !autoFitReport?.slides) return;
  for (const slideRep of autoFitReport.slides) {
    if (!slideRep.changed || !slideRep.patch) continue;
    const sObj = assembled.slides.find((s) => s.index === slideRep.slide) || assembled.slides[slideRep.slide - 1];
    if (!sObj) continue;
    if (sObj.compiledHtml) sObj.compiledHtml = applyPatchToSlideHtml(sObj.compiledHtml, slideRep.patch);
    if (sObj.html) sObj.html = applyPatchToSlideHtml(sObj.html, slideRep.patch);
  }
}

/**
 * Persists autoFit mutations back into source slide HTML files on disk (--auto-fit=write / fit --apply).
 */
export async function applyAutoFitToSources(deckDir, assembled, autoFitReport) {
  const updatedFiles = [];
  if (!assembled?.slides || !autoFitReport?.slides) return updatedFiles;
  for (const slideRep of autoFitReport.slides) {
    if (!slideRep.changed || !slideRep.patch) continue;
    const sObj = assembled.slides.find((s) => s.index === slideRep.slide) || assembled.slides[slideRep.slide - 1];
    if (!sObj?.abs) continue;
    const srcRaw = await fs.readFile(sObj.abs, 'utf8');
    const patched = applyPatchToSlideHtml(srcRaw, slideRep.patch);
    if (patched !== srcRaw) {
      await fs.writeFile(sObj.abs, patched, 'utf8');
      updatedFiles.push(path.relative(deckDir, sObj.abs));
    }
  }
  return updatedFiles;
}

/**
 * Executes automatic layout tuning in live Playwright Chromium page before QA & export.
 */
export async function runAutoFit(page, assembled = {}) {
  const stageSpec = assembled?.stageSpec || assembled?.config?.stageSpec || null;
  const stageW = stageSpec?.widthPx || 1920;
  const stageH = stageSpec?.heightPx || 1080;

  const report = await page.evaluate(
    async ({ stageW, stageH, opticalScales, scaleOrder, resolveSpatialIntentSrc }) => {
      const resolveSpatialIntentLocal = new Function('return ' + resolveSpatialIntentSrc)();
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      const ATOMIC_TAGS = new Set(['SVG', 'CANVAS', 'IMG', 'VIDEO', 'FX-3D-STAGE', 'FX-ASCII', 'FX-DITHER', 'FX-GLASS']);

      function isHidden(el) {
        if (!el || el.nodeType !== 1) return true;
        if (el.closest('aside[data-notes], script, style, noscript, template, [data-dc-chrome]')) return true;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.01) return true;
        const r = el.getBoundingClientRect();
        return r.width <= 0.5 || r.height <= 0.5;
      }

      function parseRgb(str) {
        if (!str) return null;
        const m = String(str).match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
        if (!m) return null;
        return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
      }

      function isFullSlideBg(el, sRect) {
        if (el.hasAttribute('data-bg-layer') || el.tagName === 'FX-SHADER-BG') return true;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const isPosBg = cs.position === 'absolute' || cs.position === 'fixed';
        return isPosBg && r.width >= sRect.width * 0.92 && r.height >= sRect.height * 0.92;
      }

      function isVisibleBoxed(el, slideBgRgb, sRect) {
        if (isHidden(el) || isFullSlideBg(el, sRect)) return false;
        if (el.classList.contains('dc-slide') || el.matches('aside[data-notes], script, style, dc-table, table, dc-chart')) {
          return false;
        }
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (r.width < 32 || r.height < 20) return false;
        const bg = parseRgb(cs.backgroundColor);
        const hasGrad = cs.backgroundImage && cs.backgroundImage !== 'none';
        let hasBg = hasGrad || el.tagName === 'FX-GLASS';
        if (bg && bg.a >= 0.04) {
          if (!slideBgRgb) hasBg = true;
          else if (Math.abs(bg.r - slideBgRgb.r) + Math.abs(bg.g - slideBgRgb.g) + Math.abs(bg.b - slideBgRgb.b) > 12 || bg.a < 0.95) {
            hasBg = true;
          }
        }
        const bSides = [parseFloat(cs.borderTopWidth) || 0, parseFloat(cs.borderRightWidth) || 0, parseFloat(cs.borderBottomWidth) || 0, parseFloat(cs.borderLeftWidth) || 0];
        const bColors = [parseRgb(cs.borderTopColor), parseRgb(cs.borderRightColor), parseRgb(cs.borderBottomColor), parseRgb(cs.borderLeftColor)];
        const visSides = bSides.filter((w, i) => w >= 0.5 && bColors[i] && bColors[i].a >= 0.05).length;
        return hasBg || visSides >= 2;
      }

      function hasOverlap(slide, sRect, slideBgRgb) {
        const boxes = [];
        for (const el of slide.querySelectorAll('*')) {
          if (isHidden(el) || isFullSlideBg(el, sRect)) continue;
          if (['TR', 'TD', 'TH', 'THEAD', 'TBODY', 'TABLE', 'FOOTER'].includes(el.tagName) || el.classList.contains('dc-footer')) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 32 || r.height < 20) continue;
          const isWidget = el.tagName === 'DC-TABLE' || el.tagName === 'DC-CHART';
          if (isWidget || isVisibleBoxed(el, slideBgRgb, sRect)) {
            boxes.push({
              el,
              l: r.left - sRect.left,
              t: r.top - sRect.top,
              r: r.right - sRect.left,
              b: r.bottom - sRect.top,
            });
          }
        }
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i];
            const b = boxes[j];
            if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
            const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
            const oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
            if (ox > 1 && oy > 1) return true;
          }
        }
        // Check grid/flex child track overflows into sibling
        for (const container of slide.querySelectorAll('*')) {
          if (isHidden(container) || isFullSlideBg(container, sRect)) continue;
          const ccs = getComputedStyle(container);
          if (!['grid', 'inline-grid', 'flex', 'inline-flex'].includes(ccs.display)) continue;
          const chEls = Array.from(container.children).filter((ch) => {
            if (isHidden(ch) || isFullSlideBg(ch, sRect)) return false;
            const pcs = getComputedStyle(ch);
            return pcs.position !== 'absolute' && pcs.position !== 'fixed';
          });
          if (chEls.length < 2) continue;
          for (const ch of chEls) {
            const chR = ch.getBoundingClientRect();
            if (chR.width < 10 || chR.height < 10) continue;
            if (ch.scrollHeight <= ch.clientHeight + 3 && ch.scrollWidth <= ch.clientWidth + 3) continue;
            for (const sib of chEls) {
              if (sib === ch) continue;
              const sr = sib.getBoundingClientRect();
              const ox = Math.min(chR.left + ch.scrollWidth, sr.right) - Math.max(chR.left, sr.left);
              const oy = Math.min(chR.top + ch.scrollHeight, sr.bottom) - Math.max(chR.top, sr.top);
              if (ox > 2 && oy > 2) return true;
            }
          }
        }
        return false;
      }

      function measureSlide(slide) {
        const sRect = slide.getBoundingClientRect();
        const csSlide = getComputedStyle(slide);
        const slideBgRgb = parseRgb(csSlide.backgroundColor);
        const padL = parseFloat(csSlide.paddingLeft) || 0;
        const padR = parseFloat(csSlide.paddingRight) || 0;
        const padT = parseFloat(csSlide.paddingTop) || 0;
        const padB = parseFloat(csSlide.paddingBottom) || 0;
        const isA4 = stageW < 1400;
        const chromeMode = (slide.getAttribute('data-chrome-mode') || '').trim().toLowerCase();
        const isAzNav = chromeMode === 'az' && Boolean(slide.querySelector('[data-dc-chrome="bottom-nav"]'));

        const L = Math.max(isA4 ? 36 : 48, padL || (isA4 ? 52 : 64));
        const R = Math.min(stageW - (isA4 ? 36 : 48), stageW - (padR || (isA4 ? 52 : 64)));
        const T0 = padT > 0 ? padT : chromeMode === 'standard' ? (isA4 ? 80 : 96) : isA4 ? 44 : chromeMode === 'az' ? 38 : 54;
        const B0 = stageH - (padB > 0 ? padB : isAzNav ? (isA4 ? 92 : 96) : isA4 ? 44 : 54);

        const headerEl = slide.querySelector(':scope > .dc-header, :scope > header');
        const headerSkip = new Set();
        let workTop = T0;
        const headerGap = isA4 ? 12 : 16;
        if (headerEl && !isHidden(headerEl)) {
          headerSkip.add(headerEl);
          workTop = Math.max(workTop, headerEl.getBoundingClientRect().bottom - sRect.top + headerGap);
        } else {
          const fh = slide.querySelector('h1, h2');
          if (fh && !isHidden(fh)) {
            const fhb = fh.getBoundingClientRect().bottom - sRect.top;
            if (fhb < stageH * 0.45) {
              headerSkip.add(fh);
              workTop = Math.max(workTop, fhb + headerGap);
            }
          }
        }

        const footers = Array.from(slide.querySelectorAll('footer, .dc-footer, [data-role="footer"], [data-dc-chrome="bottom-nav"]')).filter((el) => !isHidden(el));
        let minFooterTop = Infinity;
        for (const f of footers) {
          const ft = f.getBoundingClientRect().top - sRect.top;
          if (ft > stageH * 0.65) minFooterTop = Math.min(minFooterTop, ft);
        }
        const workBottom = Number.isFinite(minFooterTop) ? Math.min(B0, minFooterTop - 20) : B0;
        const workW = Math.max(1, R - L);
        const workH = Math.max(1, workBottom - workTop);

        const isSkip = (el) => {
          if (isHidden(el) || isFullSlideBg(el, sRect)) return true;
          for (const h of headerSkip) if (el === h || h.contains(el)) return true;
          for (const f of footers) if (el === f || f.contains(el)) return true;
          return false;
        };

        const inkRects = [];
        const addInk = (cr) => {
          if (!cr) return;
          const x0 = Math.max(L, cr.left - sRect.left);
          const y0 = Math.max(workTop, cr.top - sRect.top);
          const x1 = Math.min(R, cr.right - sRect.left);
          const y1 = Math.min(workBottom, cr.bottom - sRect.top);
          if (x1 - x0 > 1 && y1 - y0 > 1) inkRects.push({ l: x0, t: y0, r: x1, b: y1 });
        };

        let hasTextOutsideStage = false;
        let rawMaxInkY = workTop;
        let minCpl = Infinity;

        slide.querySelectorAll('dc-table tr').forEach((tr) => {
          if (!isSkip(tr)) {
            const r = tr.getBoundingClientRect();
            rawMaxInkY = Math.max(rawMaxInkY, r.bottom - sRect.top);
            addInk(r);
          }
        });
        slide.querySelectorAll('dc-chart .dc-chart-header, dc-chart svg').forEach((el) => {
          if (!isSkip(el)) {
            const r = el.getBoundingClientRect();
            rawMaxInkY = Math.max(rawMaxInkY, r.bottom - sRect.top);
            addInk(r);
          }
        });
        slide.querySelectorAll('img, canvas, fx-3d-stage, fx-ascii, fx-dither, dc-proportion-bar, dc-scenario-range').forEach((el) => {
          if (!isSkip(el) && !el.closest('dc-chart, dc-table')) {
            const r = el.getBoundingClientRect();
            rawMaxInkY = Math.max(rawMaxInkY, r.bottom - sRect.top);
            addInk(r);
          }
        });

        const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
        let tNode;
        while ((tNode = walker.nextNode())) {
          const txt = (tNode.nodeValue || '').replace(/\s+/g, ' ').trim();
          if (!txt) continue;
          const p = tNode.parentElement;
          if (!p || isSkip(p)) continue;
          if (p.closest('dc-table, dc-chart')) continue;
          const range = document.createRange();
          range.selectNodeContents(tNode);
          for (const rr of range.getClientRects()) {
            if (rr.width <= 0.5 || rr.height <= 0.5) continue;
            const relB = rr.bottom - sRect.top;
            if (relB > rawMaxInkY) rawMaxInkY = relB;
            if (relB > stageH + 3 || rr.right - sRect.left > stageW + 3) hasTextOutsideStage = true;
            addInk(rr);
          }
          if (p.matches('p, li')) {
            const fs = parseFloat(getComputedStyle(p).fontSize) || 18;
            const pw = p.getBoundingClientRect().width;
            if (pw > 60 && fs > 0) minCpl = Math.min(minCpl, pw / (0.53 * fs));
          }
        }
        for (const ir of inkRects) {
          if (ir.b > rawMaxInkY) rawMaxInkY = ir.b;
        }

        const maxInkY = inkRects.length ? Math.max(...inkRects.map((i) => i.b)) : workTop;
        const bottomGapPx = Math.max(0, Math.round(workBottom - maxInkY));
        const footerGapPx = Number.isFinite(minFooterTop) ? Math.round(minFooterTop - rawMaxInkY) : null;

        // Clipped ancestor overflow check
        let hasClipOverflow = hasTextOutsideStage || slide.scrollHeight > stageH + 3 || slide.scrollWidth > stageW + 3;
        if (!hasClipOverflow) {
          for (const el of slide.querySelectorAll('p, li, [data-flow], .dc-dossier-card, .pi-panel, .sh-glass, [data-card]')) {
            if (isSkip(el)) continue;
            if (el.clientHeight > 0 && el.scrollHeight - el.clientHeight > 2) {
              hasClipOverflow = true;
              break;
            }
            let cur = el.parentElement;
            while (cur && cur !== slide) {
              const cs = getComputedStyle(cur);
              if (['hidden', 'clip', 'scroll', 'auto'].includes(cs.overflowY) && cur.clientHeight > 0 && cur.scrollHeight - cur.clientHeight > 2) {
                hasClipOverflow = true;
                break;
              }
              cur = cur.parentElement;
            }
            if (hasClipOverflow) break;
          }
        }

        // Full-width interior horizontal canyon
        const rowSlots = 60;
        const rowH = workH / rowSlots;
        const rowOcc = new Uint8Array(rowSlots);
        for (const ir of inkRects) {
          const r0 = Math.max(0, Math.floor((ir.t - workTop) / rowH));
          const r1 = Math.min(rowSlots - 1, Math.floor((ir.b - workTop - 0.5) / rowH));
          for (let r = r0; r <= r1; r++) rowOcc[r] = 1;
        }
        let maxInteriorCanyonPx = 0;
        let run = 0;
        let seenOcc = false;
        let firstEmptyAfter = 0;
        for (let r = 0; r < rowSlots; r++) {
          if (rowOcc[r]) {
            if (seenOcc && run > 0) {
              maxInteriorCanyonPx = Math.max(maxInteriorCanyonPx, Math.round(run * rowH));
            }
            seenOcc = true;
            run = 0;
            firstEmptyAfter = r + 1;
          } else if (seenOcc) {
            run++;
          }
        }

        // Ragged bottom across horizontal column slots inside .dc-field / .dc-grid
        let raggedBottomPx = 0;
        for (const cont of slide.querySelectorAll('.dc-field, .dc-grid, .dc-split-50-50, .dc-split-60-40, .dc-split-65-35, .dc-hairline-cols, dc-dossier-split')) {
          if (cont.getAttribute('data-parity-group') === 'free' || cont.closest('[data-qa-ignore~="ragged"]')) continue;
          const cr = cont.getBoundingClientRect();
          const chs = Array.from(cont.children).filter((ch) => !isHidden(ch) && !ch.matches('aside, script, style'));
          const colTracks = chs.filter((ch) => {
            const r = ch.getBoundingClientRect();
            return r.width > 40 && r.width < cr.width * 0.85 && r.height >= 80;
          });
          if (colTracks.length < 2) continue;
          const slots = [];
          for (const colEl of colTracks) {
            const r = colEl.getBoundingClientRect();
            const cl = r.left - sRect.left;
            const crX = r.right - sRect.left;
            const cw = Math.max(1, crX - cl);
            let mSlot = slots.find((s) => (Math.min(s.r, crX) - Math.max(s.l, cl)) / Math.min(s.w, cw) >= 0.7);
            if (!mSlot) {
              slots.push({ l: cl, r: crX, w: cw, minTop: r.top - sRect.top, maxBoxBot: r.bottom - sRect.top });
            } else {
              mSlot.l = Math.min(mSlot.l, cl);
              mSlot.r = Math.max(mSlot.r, crX);
              mSlot.w = mSlot.r - mSlot.l;
              mSlot.minTop = Math.min(mSlot.minTop, r.top - sRect.top);
              mSlot.maxBoxBot = Math.max(mSlot.maxBoxBot, r.bottom - sRect.top);
            }
          }
          if (slots.length >= 2) {
            const bots = slots.map((s) => {
              let b = s.minTop;
              for (const ir of inkRects) {
                if (Math.min(ir.r, s.r) - Math.max(ir.l, s.l) > 2 && ir.t >= s.minTop - 4 && ir.b <= s.maxBoxBot + 8) {
                  if (ir.b > b) b = ir.b;
                }
              }
              return b;
            });
            raggedBottomPx = Math.max(raggedBottomPx, Math.round(Math.max(...bots) - Math.min(...bots)));
          }
        }

        const footerOverlap = footerGapPx != null && footerGapPx < 20;
        const collides = hasOverlap(slide, sRect, slideBgRgb);
        const hasOverflow = hasClipOverflow || footerOverlap || collides;
        const cleanMinCpl = Number.isFinite(minCpl) ? Number(minCpl.toFixed(1)) : 60;

        const score =
          (hasOverflow ? 10000 : 0) +
          (cleanMinCpl < 32 ? (32 - cleanMinCpl) * 80 : 0) +
          Math.max(0, bottomGapPx - 36) * 2 +
          Math.max(0, maxInteriorCanyonPx - 48) * 3 +
          Math.max(0, raggedBottomPx - 36) * 2;

        return {
          hasOverflow,
          bottomGapPx,
          footerGapPx,
          maxInteriorCanyonPx,
          raggedBottomPx,
          minCpl: cleanMinCpl,
          score: Math.round(score),
          scale: slide.getAttribute('data-scale') || null,
          workW,
          workH,
        };
      }

      function refreshCharts(slide) {
        slide.querySelectorAll('dc-chart').forEach((c) => {
          if (typeof c.renderSvg === 'function') c.renderSvg();
        });
      }

      const slideEls = Array.from(document.querySelectorAll('.dc-slide'));
      const outSlides = [];

      slideEls.forEach((slide, idx) => {
        const sNum = idx + 1;
        if ((slide.getAttribute('data-autofit') || '').toLowerCase() === 'off') {
          const snap = measureSlide(slide);
          outSlides.push({ slide: sNum, skipped: true, changed: false, before: snap, after: snap, applied: [], patch: null });
          return;
        }

        const before = measureSlide(slide);
        let cur = before;
        const applied = [];
        const patch = {
          scale: null,
          tableStretchIndices: [],
          chartStretchIndices: [],
          findingsStretchIndices: [],
          fieldRowGaps: [],
          spanChanges: [],
        };

        const intent = resolveSpatialIntentLocal({
          slideKind: slide.getAttribute('data-slide-kind'),
          topology: slide.getAttribute('data-topology') || 'custom',
          closingLayout: slide.getAttribute('data-closing-layout'),
          hasTable: Boolean(slide.querySelector('dc-table, table')),
          hasChart: Boolean(slide.querySelector('dc-chart')),
          cardOrKpiCount: slide.querySelectorAll('.pi-panel, .sh-glass, .dc-dossier-card, [data-card]').length,
          takeawayGroupCount: slide.querySelectorAll('.dc-fg-dual-item, .dc-fg-rail-row, .dc-rd-row, .dc-fc-row').length,
          wordCount: (slide.textContent || '').trim().split(/\s+/).length,
        });

        // Stage A: Bidirectional Optical Scale (T1..T6)
        const origScaleAttr = slide.getAttribute('data-scale');
        const startIdx = origScaleAttr && scaleOrder.includes(origScaleAttr) ? scaleOrder.indexOf(origScaleAttr) : 1; // T2 default baseline
        if (cur.hasOverflow && startIdx > 0) {
          for (let i = startIdx - 1; i >= 0; i--) {
            const cand = scaleOrder[i];
            slide.setAttribute('data-scale', cand);
            refreshCharts(slide);
            void slide.offsetHeight;
            const probe = measureSlide(slide);
            cur = probe;
            patch.scale = cand;
            applied.push(`scale:${origScaleAttr || 'auto'}->${cand}(overflow-relief)`);
            if (!probe.hasOverflow) break;
          }
        } else if (!cur.hasOverflow && !intent.exempt && (cur.bottomGapPx >= 44 || cur.maxInteriorCanyonPx > 52)) {
          let bestScale = origScaleAttr;
          let bestMetrics = cur;
          for (let i = startIdx + 1; i < scaleOrder.length; i++) {
            const cand = scaleOrder[i];
            slide.setAttribute('data-scale', cand);
            refreshCharts(slide);
            void slide.offsetHeight;
            const probe = measureSlide(slide);
            if (!probe.hasOverflow && probe.minCpl >= 32 && probe.score <= bestMetrics.score - 8) {
              bestMetrics = probe;
              bestScale = cand;
            } else {
              break;
            }
          }
          if (bestScale && bestScale !== origScaleAttr) {
            slide.setAttribute('data-scale', bestScale);
            refreshCharts(slide);
            void slide.offsetHeight;
            cur = measureSlide(slide);
            patch.scale = bestScale;
            applied.push(`scale:${origScaleAttr || 'auto'}->${bestScale}`);
          } else {
            if (origScaleAttr == null) slide.removeAttribute('data-scale');
            else slide.setAttribute('data-scale', origScaleAttr);
            refreshCharts(slide);
            void slide.offsetHeight;
          }
        }

        // Stage B: Stretch components & row-gap tuning
        if (!intent.exempt && (cur.maxInteriorCanyonPx > 52 || cur.bottomGapPx > 44)) {
          // 1. Stretch dc-table
          Array.from(slide.querySelectorAll('dc-table')).forEach((tbl, tIdx) => {
            if (tbl.hasAttribute('data-stretch') || tbl.closest('[data-stretch="rows"]')) return;
            tbl.setAttribute('data-stretch', 'rows');
            void slide.offsetHeight;
            const probe = measureSlide(slide);
            if (!probe.hasOverflow && probe.score < cur.score - 6) {
              cur = probe;
              patch.tableStretchIndices.push(tIdx);
              applied.push(`dc-table#${tIdx}:stretch=rows`);
            } else {
              tbl.removeAttribute('data-stretch');
              void slide.offsetHeight;
            }
          });

          // 2. Stretch dc-chart
          Array.from(slide.querySelectorAll('dc-chart')).forEach((ch, cIdx) => {
            if (ch.hasAttribute('data-stretch') || ch.closest('[data-stretch="chart"]')) return;
            ch.setAttribute('data-stretch', 'chart');
            if (typeof ch.renderSvg === 'function') ch.renderSvg();
            void slide.offsetHeight;
            const probe = measureSlide(slide);
            if (!probe.hasOverflow && probe.score < cur.score - 6) {
              cur = probe;
              patch.chartStretchIndices.push(cIdx);
              applied.push(`dc-chart#${cIdx}:stretch=chart`);
            } else {
              ch.removeAttribute('data-stretch');
              if (typeof ch.renderSvg === 'function') ch.renderSvg();
              void slide.offsetHeight;
            }
          });

          // 3. Stretch dc-findings-grid dual rows
          Array.from(slide.querySelectorAll('dc-findings-grid')).forEach((fg, fIdx) => {
            if (fg.hasAttribute('data-autofit-stretch') || !fg.querySelector('.dc-fg-dual')) return;
            fg.setAttribute('data-autofit-stretch', 'findings');
            void slide.offsetHeight;
            const probe = measureSlide(slide);
            if (!probe.hasOverflow && probe.score < cur.score - 6) {
              cur = probe;
              patch.findingsStretchIndices.push(fIdx);
              applied.push(`dc-findings-grid#${fIdx}:stretch=findings`);
            } else {
              fg.removeAttribute('data-autofit-stretch');
              void slide.offsetHeight;
            }
          });

          // 4. Vertical row-gap tuning on .dc-field when interior gaps exceed threshold
          if (cur.maxInteriorCanyonPx > 52) {
            Array.from(slide.querySelectorAll('.dc-field')).forEach((field, fIdx) => {
              const origRg = field.style.rowGap;
              let bestGap = null;
              let bestMetrics = cur;
              for (const g of [20, 24, 28, 32, 36]) {
                field.style.rowGap = `${g}px`;
                refreshCharts(slide);
                void slide.offsetHeight;
                const probe = measureSlide(slide);
                if (!probe.hasOverflow && probe.score <= bestMetrics.score - 10) {
                  bestMetrics = probe;
                  bestGap = g;
                }
              }
              if (bestGap !== null) {
                field.style.rowGap = `${bestGap}px`;
                refreshCharts(slide);
                void slide.offsetHeight;
                cur = measureSlide(slide);
                patch.fieldRowGaps.push({ containerClass: 'dc-field', fieldIndex: fIdx, rowGapPx: bestGap });
                applied.push(`dc-field#${fIdx}:rowGap=${bestGap}px`);
              } else {
                field.style.rowGap = origRg;
                refreshCharts(slide);
                void slide.offsetHeight;
              }
            });
          }
        }

        // Stage C: Rebalance horizontal 2-column [data-span] tracks in .dc-field
        if (!intent.exempt && cur.raggedBottomPx > 48) {
          Array.from(slide.querySelectorAll('.dc-field')).forEach((field, fIdx) => {
            const directSpanned = Array.from(field.children).filter(
              (c) => !isHidden(c) && !['SCRIPT', 'STYLE', 'ASIDE'].includes(c.tagName) && c.hasAttribute('data-span')
            );
            const spanned = directSpanned
              .map((el, sIdx) => ({ el, sIdx, span: parseInt(el.getAttribute('data-span') || '', 10), top: el.getBoundingClientRect().top }))
              .filter((x) => Number.isFinite(x.span) && x.span >= 3 && x.span <= 9);

            // Group pairs sitting side-by-side whose spans sum to 12
            if (spanned.length === 2 && Math.abs(spanned[0].top - spanned[1].top) <= 24 && spanned[0].span + spanned[1].span === 12) {
              const [a, b] = spanned;
              const origA = a.span;
              const origB = b.span;
              let bestPair = null;
              let bestMetrics = cur;

              for (const delta of [-1, 1, -2, 2]) {
                const candA = origA + delta;
                const candB = origB - delta;
                if (candA < 3 || candB < 3 || candA > 9 || candB > 9) continue;
                a.el.setAttribute('data-span', String(candA));
                b.el.setAttribute('data-span', String(candB));
                refreshCharts(slide);
                void slide.offsetHeight;
                const probe = measureSlide(slide);
                if (
                  !probe.hasOverflow &&
                  probe.minCpl >= 36 &&
                  probe.raggedBottomPx <= bestMetrics.raggedBottomPx - 12 &&
                  probe.score < bestMetrics.score
                ) {
                  bestMetrics = probe;
                  bestPair = [candA, candB];
                }
              }

              if (bestPair) {
                a.el.setAttribute('data-span', String(bestPair[0]));
                b.el.setAttribute('data-span', String(bestPair[1]));
                refreshCharts(slide);
                void slide.offsetHeight;
                cur = measureSlide(slide);
                patch.spanChanges.push(
                  { containerClass: 'dc-field', fieldIndex: fIdx, spanChildIndex: a.sIdx, span: bestPair[0] },
                  { containerClass: 'dc-field', fieldIndex: fIdx, spanChildIndex: b.sIdx, span: bestPair[1] }
                );
                applied.push(`dc-field#${fIdx}:span=${origA}/${origB}->${bestPair[0]}/${bestPair[1]}`);
              } else {
                a.el.setAttribute('data-span', String(origA));
                b.el.setAttribute('data-span', String(origB));
                refreshCharts(slide);
                void slide.offsetHeight;
              }
            }
          });
        }

        const changed = applied.length > 0;
        outSlides.push({
          slide: sNum,
          skipped: false,
          changed,
          before,
          after: cur,
          applied,
          patch: changed ? patch : null,
        });
      });

      return {
        enabled: true,
        adjustedSlides: outSlides.filter((s) => s.changed).length,
        slides: outSlides,
      };
    },
    {
      stageW,
      stageH,
      opticalScales: OPTICAL_SCALES,
      scaleOrder: SCALE_ORDER,
      resolveSpatialIntentSrc: resolveSpatialIntent.toString(),
    }
  );

  return report;
}
