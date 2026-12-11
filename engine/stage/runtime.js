/**
 * DeckCraft Stage Runtime
 * Manages parameterized stage scaling (--dc-stage-w / --dc-stage-h), keyboard nav,
 * [data-slide-jump] click links, speaker notes, deterministic RNG,
 * and the window.__SLIDE_READY__ barrier for capture.
 */

const params = new URLSearchParams(window.location.search);
export const isCapture = Boolean(window.__DECKCRAFT_CAPTURE__) || params.get('export') === '1';

if (isCapture) {
  document.documentElement.classList.add('dc-export');
}

const readyQueue = [];

export function mulberry32(seed) {
  let a = (Number(seed) || 1337) >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function registerReady(promise) {
  if (promise && typeof promise.then === 'function') {
    readyQueue.push(promise);
  }
}

export function getStageDims(refEl = null) {
  const target = refEl || document.querySelector('.dc-slide') || document.documentElement;
  const cs = getComputedStyle(target);
  const rootCs = getComputedStyle(document.documentElement);
  const rawW = cs.getPropertyValue('--dc-stage-w').trim() || rootCs.getPropertyValue('--dc-stage-w').trim();
  const rawH = cs.getPropertyValue('--dc-stage-h').trim() || rootCs.getPropertyValue('--dc-stage-h').trim();
  const w = parseFloat(rawW);
  const h = parseFloat(rawH);
  return {
    width: Number.isFinite(w) && w > 0 ? w : 1920,
    height: Number.isFinite(h) && h > 0 ? h : 1080,
  };
}

export function getDeckAPI() {
  return window.DeckCraft;
}

const initialSeed = Number(params.get('seed') || document.documentElement.getAttribute('data-seed') || 1337) || 1337;
const sharedRand = mulberry32(initialSeed);

const deckAPI = {
  seed: initialSeed,
  rand: sharedRand,
  isCapture,
  mulberry32,
  registerReady,
  getStageDims,
  next: () => {},
  prev: () => {},
  gotoSlide: () => {},
  get slideCount() {
    return document.querySelectorAll('.dc-slide').length;
  },
};

window.DeckCraft = deckAPI;

let readyResolved = false;
window.__SLIDE_READY__ = new Promise((resolve) => {
  const finish = async () => {
    if (readyResolved) return;
    await new Promise((r) => {
      if (document.readyState === 'complete' || document.readyState === 'interactive') {
        r();
      } else {
        window.addEventListener('DOMContentLoaded', r, { once: true });
      }
    });
    if (document.fonts && document.fonts.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // Ignore font check errors
      }
    }
    // Wait for all images
    const imgs = Array.from(document.querySelectorAll('img'));
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise((res) => {
            if (img.complete) {
              if (typeof img.decode === 'function') {
                img.decode().then(res).catch(res);
              } else {
                res();
              }
              return;
            }
            img.addEventListener('load', res, { once: true });
            img.addEventListener('error', res, { once: true });
          })
      )
    );
    // Allow custom elements microtask registration & render queue population
    await new Promise((r) => setTimeout(r, 30));
    // Drain readyQueue until empty (handles nested components registering follow-up work)
    let guard = 0;
    while (readyQueue.length > 0 && guard < 12) {
      guard += 1;
      const batch = readyQueue.splice(0, readyQueue.length);
      await Promise.allSettled(batch);
    }
    // Settle two animation frames for layout and canvas blitting
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    readyResolved = true;
    window.__SLIDE_READY__ = true;
    resolve(true);
  };
  finish();
});

// Live presentation navigation
window.addEventListener('DOMContentLoaded', () => {
  if (isCapture) return;

  const slides = Array.from(document.querySelectorAll('.dc-slide'));
  if (!slides.length) return;

  let currentIndex = 0;
  const hashNum = parseInt(window.location.hash.replace('#', ''), 10);
  if (!Number.isNaN(hashNum) && hashNum >= 1 && hashNum <= slides.length) {
    currentIndex = hashNum - 1;
  }

  // Create HUD, progress track, notes drawer, overview grid
  const track = document.createElement('div');
  track.className = 'dc-progress-track';
  const fill = document.createElement('div');
  fill.className = 'dc-progress-fill';
  track.appendChild(fill);
  document.body.appendChild(track);

  const hud = document.createElement('div');
  hud.className = 'dc-hud';
  hud.innerHTML = `
    <button data-act="prev" title="Previous (←)">◀</button>
    <span data-act="counter">1 / ${slides.length}</span>
    <button data-act="next" title="Next (→)">▶</button>
    <button data-act="notes" title="Notes (N)">Notes</button>
    <button data-act="grid" title="Grid (G)">Grid</button>
  `;
  document.body.appendChild(hud);

  const notesDrawer = document.createElement('div');
  notesDrawer.className = 'dc-notes-drawer';
  notesDrawer.innerHTML = `<div class="dc-notes-title">Speaker Notes</div><div class="dc-notes-body"></div>`;
  document.body.appendChild(notesDrawer);

  const overview = document.createElement('div');
  overview.className = 'dc-overview';
  document.body.appendChild(overview);

  function updateScale() {
    const { width, height } = getStageDims(slides[currentIndex] || slides[0]);
    const sx = window.innerWidth / width;
    const sy = window.innerHeight / height;
    const scale = Math.min(sx, sy);
    document.documentElement.style.setProperty('--dc-scale', String(scale));
    document.documentElement.style.setProperty('--dc-stage-aspect', `${width} / ${height}`);
  }

  function renderSlideState() {
    slides.forEach((s, idx) => {
      s.classList.toggle('is-active', idx === currentIndex);
    });
    const counter = hud.querySelector('[data-act="counter"]');
    if (counter) counter.textContent = `${currentIndex + 1} / ${slides.length}`;
    fill.style.width = `${((currentIndex + 1) / slides.length) * 100}%`;
    const noteEl = slides[currentIndex].querySelector('aside[data-notes]');
    const notesBody = notesDrawer.querySelector('.dc-notes-body');
    if (notesBody) {
      notesBody.textContent = noteEl ? noteEl.textContent.trim() : 'No speaker notes for this slide.';
    }
    updateScale();
    try {
      history.replaceState(null, '', `#${currentIndex + 1}`);
    } catch {
      // Ignore in restricted contexts
    }
  }

  function gotoSlide(idx) {
    currentIndex = Math.max(0, Math.min(slides.length - 1, idx));
    renderSlideState();
  }

  function next() {
    gotoSlide(currentIndex + 1);
  }

  function prev() {
    gotoSlide(currentIndex - 1);
  }

  function resolveJumpTarget(raw) {
    if (raw == null) return null;
    const val = String(raw).trim();
    if (!val) return null;
    const lower = val.toLowerCase();
    if (lower === 'next') return currentIndex + 1;
    if (lower === 'prev' || lower === 'previous') return currentIndex - 1;
    if (lower === 'first' || lower === 'home') return 0;
    if (lower === 'last' || lower === 'end') return slides.length - 1;

    const cleanNum = val.replace(/^#/, '');
    if (/^\d+$/.test(cleanNum)) {
      return parseInt(cleanNum, 10) - 1;
    }

    // Match by slide id or data-slide-id
    const targetId = cleanNum;
    const matchedIdx = slides.findIndex(
      (s) => s.id === targetId || s.getAttribute('data-slide-id') === targetId
    );
    return matchedIdx >= 0 ? matchedIdx : null;
  }

  window.DeckCraft.gotoSlide = gotoSlide;
  window.DeckCraft.next = next;
  window.DeckCraft.prev = prev;

  // Global click handler for [data-slide-jump] navigation links & breadcrumbs
  document.addEventListener('click', (e) => {
    const trigger = e.target?.closest?.('[data-slide-jump]');
    if (!trigger) return;
    const targetIdx = resolveJumpTarget(trigger.getAttribute('data-slide-jump'));
    if (targetIdx === null) return;
    e.preventDefault();
    overview.classList.remove('is-open');
    gotoSlide(targetIdx);
  });

  function buildOverview() {
    overview.innerHTML = '';
    const { width: stageW, height: stageH } = getStageDims(slides[0]);
    slides.forEach((slide, idx) => {
      const card = document.createElement('div');
      card.className = 'dc-overview-card';
      const titleEl = slide.querySelector('h1, h2');
      const titleText = titleEl ? titleEl.textContent.trim().slice(0, 60) : `Slide ${idx + 1}`;
      const thumb = document.createElement('div');
      thumb.className = 'dc-overview-thumb';
      thumb.style.aspectRatio = `${stageW} / ${stageH}`;
      const clone = slide.cloneNode(true);
      clone.classList.add('is-active');
      clone.style.position = 'absolute';
      clone.style.top = '0';
      clone.style.left = '0';
      clone.style.transformOrigin = 'top left';
      clone.style.pointerEvents = 'none';
      thumb.appendChild(clone);

      const meta = document.createElement('div');
      meta.className = 'dc-overview-meta';
      meta.innerHTML = `<span>${String(idx + 1).padStart(2, '0')} · ${titleText}</span>`;

      card.appendChild(thumb);
      card.appendChild(meta);
      card.addEventListener('click', () => {
        overview.classList.remove('is-open');
        gotoSlide(idx);
      });
      overview.appendChild(card);

      requestAnimationFrame(() => {
        const w = thumb.clientWidth || 360;
        clone.style.transform = `scale(${w / stageW})`;
      });
    });
  }

  hud.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const act = btn.getAttribute('data-act');
    if (act === 'prev') prev();
    if (act === 'next') next();
    if (act === 'notes') notesDrawer.classList.toggle('is-open');
    if (act === 'grid') {
      if (!overview.classList.contains('is-open')) buildOverview();
      overview.classList.toggle('is-open');
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
      if (overview.classList.contains('is-open')) return;
      e.preventDefault();
      next();
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      if (overview.classList.contains('is-open')) return;
      e.preventDefault();
      prev();
    } else if (e.key === 'Home') {
      gotoSlide(0);
    } else if (e.key === 'End') {
      gotoSlide(slides.length - 1);
    } else if (e.key === 'n' || e.key === 'N') {
      notesDrawer.classList.toggle('is-open');
    } else if (e.key === 'g' || e.key === 'G') {
      if (!overview.classList.contains('is-open')) buildOverview();
      overview.classList.toggle('is-open');
    } else if (e.key === 'Escape') {
      overview.classList.remove('is-open');
      notesDrawer.classList.remove('is-open');
    }
  });

  window.addEventListener('resize', updateScale);
  updateScale();
  renderSlideState();
});
