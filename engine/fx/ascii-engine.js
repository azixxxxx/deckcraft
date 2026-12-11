/**
 * Edge-Aware 3D ASCII Renderer.
 * Converts 3D WebGL G-buffer (beauty + view-space normals), flat images (Sobel + normalFromLuma),
 * or procedural heightfields into ultra-crisp HiDPI monospace glyph typography.
 */
import { mulberry32 } from '../stage/runtime.js';
import { render3DSampleBuffers } from '../webgl/stage3d.js';

const CHARSETS = {
  edge: ' .:-=+*#%@',
  tech: ' .·:+*#%@01',
  braille: ' ⠀⠁⠃⠇⠏⠟⠿⡿⣿',
  blocks: ' ░▒▓█',
};

const EDGE_GLYPHS = {
  horiz: '─',
  vert: '│',
  diagPos: '/',
  diagNeg: '\\',
};

function luma(r, g, b) {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function buildFieldSamples(w, h, seed, t) {
  const beauty = new Uint8Array(w * h * 4);
  const normals = new Uint8Array(w * h * 4);
  const rand = mulberry32(seed);
  const ox = (rand() - 0.5) * 0.4;
  const oy = (rand() - 0.5) * 0.4;
  const phase = Number(t || 0);

  for (let y = 0; y < h; y++) {
    const ny = (y / h - 0.5) * 2.0 + oy;
    for (let x = 0; x < w; x++) {
      const nx = ((x / w - 0.5) * 2.0 * (w / h)) + ox;
      const r = Math.hypot(nx, ny);
      const wave =
        0.5 +
        0.28 * Math.sin(r * 6.5 - phase * 1.4) +
        0.22 * Math.cos(nx * 4.2 + ny * 3.1 + phase);
      const mask = Math.max(0, Math.min(1, 1.35 - r * 0.85));
      const val = Math.max(0, Math.min(1, wave * mask));
      const idx = (y * w + x) * 4;
      const v8 = Math.round(val * 255);
      beauty[idx] = v8;
      beauty[idx + 1] = v8;
      beauty[idx + 2] = v8;
      beauty[idx + 3] = mask > 0.08 ? 255 : 0;

      // Approximate gradient normal
      const dx = Math.cos(r * 6.5 - phase * 1.4) * (nx / (r + 0.01));
      const dy = Math.cos(r * 6.5 - phase * 1.4) * (ny / (r + 0.01));
      const len = Math.hypot(dx, dy, 1.0);
      normals[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      normals[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      normals[idx + 2] = Math.round(((1.0 / len) * 0.5 + 0.5) * 255);
      normals[idx + 3] = beauty[idx + 3];
    }
  }
  return { width: w, height: h, beauty, normals };
}

function sampleImageData(img, w, h) {
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  // Contain fit
  const iw = img.naturalWidth || img.width || w;
  const ih = img.naturalHeight || img.height || h;
  const scale = Math.min(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
  const data = ctx.getImageData(0, 0, w, h).data;
  const beauty = new Uint8Array(data);
  const normals = new Uint8Array(w * h * 4);

  // Derive smooth Sobel surface normals from luminance (normalFromLuma)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      const a = beauty[idx + 3];
      if (a < 10) continue;
      const lL = luma(beauty[((y * w + (x - 1)) * 4)], beauty[((y * w + (x - 1)) * 4) + 1], beauty[((y * w + (x - 1)) * 4) + 2]);
      const lR = luma(beauty[((y * w + (x + 1)) * 4)], beauty[((y * w + (x + 1)) * 4) + 1], beauty[((y * w + (x + 1)) * 4) + 2]);
      const lU = luma(beauty[(((y - 1) * w + x) * 4)], beauty[(((y - 1) * w + x) * 4) + 1], beauty[(((y - 1) * w + x) * 4) + 2]);
      const lD = luma(beauty[(((y + 1) * w + x) * 4)], beauty[(((y + 1) * w + x) * 4) + 1], beauty[(((y + 1) * w + x) * 4) + 2]);
      const nx = (lL - lR) * 2.2;
      const ny = (lU - lD) * 2.2;
      const nz = 0.65;
      const len = Math.hypot(nx, ny, nz);
      normals[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      normals[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      normals[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      normals[idx + 3] = a;
    }
  }
  return { width: w, height: h, beauty, normals };
}

export async function renderAsciiToCanvas(targetCanvas, opts = {}) {
  const {
    mode = '3d',
    preset = 'torus-knot',
    src = '',
    charset = 'edge',
    cell = 14,
    fg = '#F3F1EA',
    accent = '#00E5A0',
    bg = 'transparent',
    edgeThreshold = 0.24,
    glow = true,
    seed = 42,
    t = 0.35,
  } = opts;

  const w = Math.max(1, targetCanvas.width | 0);
  const h = Math.max(1, targetCanvas.height | 0);
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return false;

  const cellPx = Math.max(8, Number(cell) || 14);
  const cellW = Math.round(cellPx * 0.66);
  const cellH = cellPx;
  const cols = Math.max(12, Math.floor(w / cellW));
  const rows = Math.max(8, Math.floor(h / cellH));

  let sample = null;
  if (mode === '3d') {
    sample = render3DSampleBuffers({
      preset,
      material: 'chrome',
      accent,
      t,
      seed,
      width: cols * 2,
      height: rows * 2,
    });
  } else if (mode === 'image' && src) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((res) => {
      img.onload = res;
      img.onerror = res;
      img.src = src;
    });
    if (img.naturalWidth > 0) {
      sample = sampleImageData(img, cols * 2, rows * 2);
    }
  }
  if (!sample) {
    sample = buildFieldSamples(cols * 2, rows * 2, seed, t);
  }

  ctx.clearRect(0, 0, w, h);
  if (bg && bg !== 'transparent') {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
  }

  const ramp = CHARSETS[charset] || CHARSETS.edge;
  const useDirectionalEdges = charset === 'edge' || charset === 'tech';
  const sw = sample.width;
  const sh = sample.height;
  const { beauty, normals } = sample;

  const fontPx = Math.round(cellH * 0.96);
  ctx.font = `600 ${fontPx}px "SF Mono", "Menlo", "JetBrains Mono", "MesloLGLDZNerdFontMono", ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const offsetX = (w - cols * cellW) * 0.5 + cellW * 0.5;
  const offsetY = (h - rows * cellH) * 0.5 + cellH * 0.5;

  // Light direction for directional shading enhancement
  const lx = 0.55;
  const ly = -0.62;
  const lz = 0.56;

  for (let gy = 0; gy < rows; gy++) {
    const sy = Math.min(sh - 2, Math.max(1, Math.round(((gy + 0.5) / rows) * sh)));
    for (let gx = 0; gx < cols; gx++) {
      const sx = Math.min(sw - 2, Math.max(1, Math.round(((gx + 0.5) / cols) * sw)));
      const idx = (sy * sw + sx) * 4;
      const alpha = beauty[idx + 3] / 255;
      if (alpha < 0.08) continue;

      const lum = luma(beauty[idx], beauty[idx + 1], beauty[idx + 2]);
      // Normal vector in [-1, 1]
      const nx = (normals[idx] / 255) * 2 - 1;
      const ny = (normals[idx + 1] / 255) * 2 - 1;
      const nz = (normals[idx + 2] / 255) * 2 - 1;
      const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
      const fresnel = Math.pow(1.0 - Math.max(0, nz), 2.4);

      // Sobel magnitude & direction on luminance + alpha silhouette
      const sampleVal = (px, py) => {
        const p = (py * sw + px) * 4;
        return (luma(beauty[p], beauty[p + 1], beauty[p + 2]) * 0.7 + (beauty[p + 3] / 255) * 0.3);
      };
      const gxVal =
        -sampleVal(sx - 1, sy - 1) + sampleVal(sx + 1, sy - 1) -
        2 * sampleVal(sx - 1, sy) + 2 * sampleVal(sx + 1, sy) -
        sampleVal(sx - 1, sy + 1) + sampleVal(sx + 1, sy + 1);
      const gyVal =
        -sampleVal(sx - 1, sy - 1) - 2 * sampleVal(sx, sy - 1) - sampleVal(sx + 1, sy - 1) +
        sampleVal(sx - 1, sy + 1) + 2 * sampleVal(sx, sy + 1) + sampleVal(sx + 1, sy + 1);

      const edgeMag = Math.hypot(gxVal, gyVal) * 0.5;
      let ch = '';
      let isAccent = false;

      if (useDirectionalEdges && edgeMag > edgeThreshold) {
        const angle = Math.atan2(gyVal, gxVal); // gradient perpendicular to edge
        const deg = ((angle * 180) / Math.PI + 180) % 180;
        if (deg < 22.5 || deg >= 157.5) ch = EDGE_GLYPHS.vert;
        else if (deg < 67.5) ch = EDGE_GLYPHS.diagPos;
        else if (deg < 112.5) ch = EDGE_GLYPHS.horiz;
        else ch = EDGE_GLYPHS.diagNeg;
        isAccent = edgeMag > edgeThreshold * 1.35 || fresnel > 0.42;
      } else {
        const energy = Math.min(1, lum * 0.65 + ndotl * 0.45 + 0.08);
        const charIdx = Math.min(ramp.length - 1, Math.max(1, Math.floor(energy * (ramp.length - 1))));
        ch = ramp[charIdx];
        isAccent = fresnel > 0.55 || ndotl > 0.88;
      }

      if (!ch || ch === ' ') continue;

      const x = offsetX + gx * cellW;
      const y = offsetY + gy * cellH;
      const color = isAccent ? accent : fg;

      ctx.globalAlpha = Math.min(1, 0.32 + alpha * 0.68);
      if (glow && isAccent) {
        ctx.shadowColor = accent;
        ctx.shadowBlur = 8;
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.fillStyle = color;
      ctx.fillText(ch, x, y);
    }
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  return true;
}
