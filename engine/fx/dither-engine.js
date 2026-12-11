/**
 * Dither & Halftone Engine.
 * Supports Bayer 8x8 ordered dithering, Atkinson error diffusion, and angled halftone screens
 * quantized strictly to the active theme palette (bg, fg, accent).
 */
import { mulberry32 } from '../stage/runtime.js';

const BAYER_8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

function parseHexRgb(hex, fallback) {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return fallback;
}

function buildProceduralField(w, h, seed) {
  const buf = new Float32Array(w * h * 2); // [luma, alpha]
  const rand = mulberry32(seed);
  const cx = 0.5 + (rand() - 0.5) * 0.12;
  const cy = 0.5 + (rand() - 0.5) * 0.12;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x / w - cx) * (w / h);
      const dy = y / h - cy;
      const r = Math.hypot(dx, dy);
      const rings = 0.5 + 0.5 * Math.sin(r * 16.0 + Math.atan2(dy, dx) * 3.0);
      const sphere = Math.max(0, 1.0 - r * 1.9);
      const val = Math.min(1, sphere * (0.45 + 0.55 * rings));
      const idx = (y * w + x) * 2;
      buf[idx] = val;
      buf[idx + 1] = sphere > 0.02 ? 1.0 : 0.0;
    }
  }
  return buf;
}

export async function renderDitherToCanvas(targetCanvas, opts = {}) {
  const {
    src = '',
    algo = 'bayer8',
    fg = '#F3F1EA',
    bg = '#07080B',
    accent = '#00E5A0',
    scale = 4,
    seed = 42,
  } = opts;

  const w = Math.max(1, targetCanvas.width | 0);
  const h = Math.max(1, targetCanvas.height | 0);
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return false;

  const step = Math.max(2, Number(scale) || 4);
  const gw = Math.max(16, Math.floor(w / step));
  const gh = Math.max(16, Math.floor(h / step));

  let lumaField = null;
  if (src) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((res) => {
      img.onload = res;
      img.onerror = res;
      img.src = src;
    });
    if (img.naturalWidth > 0) {
      const off = document.createElement('canvas');
      off.width = gw;
      off.height = gh;
      const octx = off.getContext('2d', { willReadFrequently: true });
      const s = Math.min(gw / img.naturalWidth, gh / img.naturalHeight);
      const dw = img.naturalWidth * s;
      const dh = img.naturalHeight * s;
      octx.drawImage(img, (gw - dw) * 0.5, (gh - dh) * 0.5, dw, dh);
      const data = octx.getImageData(0, 0, gw, gh).data;
      lumaField = new Float32Array(gw * gh * 2);
      for (let i = 0; i < gw * gh; i++) {
        const p = i * 4;
        lumaField[i * 2] = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
        lumaField[i * 2 + 1] = data[p + 3] / 255;
      }
    }
  }
  if (!lumaField) {
    lumaField = buildProceduralField(gw, gh, seed);
  }

  const fgRgb = parseHexRgb(fg, [243, 241, 234]);
  const bgRgb = parseHexRgb(bg === 'transparent' ? '#000000' : bg, [7, 8, 11]);
  const accRgb = parseHexRgb(accent, [0, 229, 160]);
  const transparentBg = bg === 'transparent';

  ctx.clearRect(0, 0, w, h);
  if (!transparentBg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
  }

  if (algo === 'halftone') {
    const cell = Math.max(6, step * 2.2);
    const cols = Math.floor(w / cell);
    const rows = Math.floor(h / cell);
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const sx = Math.min(gw - 1, Math.floor((gx / cols) * gw));
        const sy = Math.min(gh - 1, Math.floor((gy / rows) * gh));
        const idx = (sy * gw + sx) * 2;
        const val = lumaField[idx];
        const a = lumaField[idx + 1];
        if (a < 0.08 || val < 0.05) continue;
        const r = (cell * 0.48) * Math.sqrt(val);
        ctx.fillStyle = val > 0.78 ? accent : fg;
        ctx.beginPath();
        ctx.arc((gx + 0.5) * cell, (gy + 0.5) * cell, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return true;
  }

  const out = document.createElement('canvas');
  out.width = gw;
  out.height = gh;
  const octx = out.getContext('2d');
  const imgData = octx.createImageData(gw, gh);
  const px = imgData.data;

  if (algo === 'atkinson') {
    const work = new Float32Array(gw * gh);
    for (let i = 0; i < gw * gh; i++) work[i] = lumaField[i * 2];
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        const a = lumaField[i * 2 + 1];
        if (a < 0.08) {
          px[i * 4 + 3] = 0;
          continue;
        }
        const oldVal = work[i];
        const newVal = oldVal >= 0.5 ? 1 : 0;
        const err = (oldVal - newVal) / 8;
        const spread = [
          [1, 0], [2, 0],
          [-1, 1], [0, 1], [1, 1],
          [0, 2],
        ];
        for (const [dx, dy] of spread) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < gw && ny >= 0 && ny < gh) {
            work[ny * gw + nx] += err;
          }
        }
        const rgb = newVal ? (oldVal > 0.85 ? accRgb : fgRgb) : bgRgb;
        px[i * 4] = rgb[0];
        px[i * 4 + 1] = rgb[1];
        px[i * 4 + 2] = rgb[2];
        px[i * 4 + 3] = newVal ? 255 : transparentBg ? 0 : 255;
      }
    }
  } else {
    // Bayer 8x8
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        const val = lumaField[i * 2];
        const a = lumaField[i * 2 + 1];
        if (a < 0.08) {
          px[i * 4 + 3] = 0;
          continue;
        }
        const threshold = (BAYER_8[y & 7][x & 7] + 0.5) / 64;
        const on = val > threshold;
        const isAcc = on && val > 0.84;
        const rgb = on ? (isAcc ? accRgb : fgRgb) : bgRgb;
        px[i * 4] = rgb[0];
        px[i * 4 + 1] = rgb[1];
        px[i * 4 + 2] = rgb[2];
        px[i * 4 + 3] = on ? 255 : transparentBg ? 0 : 255;
      }
    }
  }

  octx.putImageData(imgData, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(out, 0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  return true;
}
