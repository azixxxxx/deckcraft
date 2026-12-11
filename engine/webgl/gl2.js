/**
 * Pure WebGL2 Singleton Quad Renderer (~4 KB).
 * Shares ONE WebGL2 context across the entire presentation to stay well under
 * Chromium's per-page WebGL context cap (8-16 contexts) and renders into target 2D canvases.
 */

let glCanvas = null;
let gl = null;
const programCache = new Map();

function ensureContext() {
  if (gl && !gl.isContextLost()) return gl;
  glCanvas = document.createElement('canvas');
  glCanvas.width = 1920;
  glCanvas.height = 1080;
  gl = glCanvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  return gl;
}

const VERT_SRC = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_COMMON = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform vec2 u_res;
uniform float u_time;
uniform float u_seed;
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21) + u_seed * 0.13);
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.02;
    a *= 0.5;
  }
  return v;
}
`;

const SHADERS = {
  'mesh-aurora': `${FRAG_COMMON}
void main() {
  vec2 uv = v_uv;
  vec2 asp = vec2(u_res.x / max(1.0, u_res.y), 1.0);
  vec2 p = (uv - 0.5) * asp;
  float t = u_time * 0.18 + u_seed * 0.07;
  float q = fbm(p * 1.4 + vec2(t, -t * 0.6));
  float r = fbm(p * 1.9 + vec2(q * 1.3 - t * 0.4, q * 0.9 + t * 0.5));
  float m1 = smoothstep(0.15, 0.85, r);
  float m2 = smoothstep(0.30, 0.95, q * 0.7 + r * 0.5);
  vec3 col = mix(u_c0, u_c1, m1);
  col = mix(col, u_c2, m2 * 0.78);
  float glow = exp(-length(p - vec2(0.32 * sin(t), 0.18 * cos(t))) * 2.4);
  col += u_c3 * glow * 0.35;
  float grain = (hash21(uv * u_res) - 0.5) * 0.025;
  outColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`,
  'optical-silk': `${FRAG_COMMON}
void main() {
  vec2 uv = v_uv;
  vec2 asp = vec2(u_res.x / max(1.0, u_res.y), 1.0);
  vec2 p = (uv - 0.5) * asp;
  float t = u_time * 0.25 + u_seed * 0.11;
  float w = sin(p.x * 3.8 + fbm(p * 2.1 + t) * 4.2 + t);
  float rib = 0.5 + 0.5 * cos(w * 3.14159);
  float spec = pow(clamp(rib, 0.0, 1.0), 6.0);
  vec3 col = mix(u_c0, u_c1, smoothstep(-0.7, 0.7, p.x + p.y * 0.4));
  col = mix(col, u_c2, rib * 0.45);
  col += u_c3 * spec * 0.32;
  float grain = (hash21(uv * u_res) - 0.5) * 0.02;
  outColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}`,
  'topography': `${FRAG_COMMON}
void main() {
  vec2 uv = v_uv;
  vec2 asp = vec2(u_res.x / max(1.0, u_res.y), 1.0);
  vec2 p = (uv - 0.5) * asp;
  float t = u_time * 0.1 + u_seed * 0.09;
  float h = fbm(p * 2.6 + vec2(t, t * 0.5));
  float bands = abs(fract(h * 14.0) - 0.5);
  float line = 1.0 - smoothstep(0.015, 0.045, bands);
  vec3 col = mix(u_c0, u_c1, smoothstep(0.2, 0.85, h) * 0.65);
  col = mix(col, u_c2, line * 0.55);
  float accentMask = smoothstep(0.76, 0.88, h);
  col = mix(col, u_c3, line * accentMask * 0.85);
  outColor = vec4(col, 1.0);
}`,
  'grid-warp': `${FRAG_COMMON}
void main() {
  vec2 uv = v_uv;
  vec2 asp = vec2(u_res.x / max(1.0, u_res.y), 1.0);
  vec2 p = (uv - 0.5) * asp;
  float d = length(p);
  float t = u_time * 0.2 + u_seed * 0.05;
  vec2 warped = p * (1.0 + 0.18 * sin(d * 6.0 - t));
  vec2 g = abs(fract(warped * 8.0) - 0.5);
  float line = 1.0 - smoothstep(0.01, 0.035, min(g.x, g.y));
  float vignette = smoothstep(1.15, 0.15, d);
  vec3 col = mix(u_c0, u_c1, vignette * 0.6);
  col = mix(col, u_c2, line * vignette * 0.38);
  float ring = 1.0 - smoothstep(0.0, 0.016, abs(length(p - vec2(0.32, 0.0)) - 0.42));
  col += u_c3 * ring * 0.28;
  outColor = vec4(col, 1.0);
}`,
};

let quadVao = null;

function compileShader(context, type, src) {
  const s = context.createShader(type);
  context.shaderSource(s, src);
  context.compileShader(s);
  if (!context.getShaderParameter(s, context.COMPILE_STATUS)) {
    const log = context.getShaderInfoLog(s);
    context.deleteShader(s);
    throw new Error(`WebGL2 shader compile error: ${log}`);
  }
  return s;
}

function getProgram(context, preset) {
  if (programCache.has(preset)) return programCache.get(preset);
  const fragSrc = SHADERS[preset] || SHADERS['mesh-aurora'];
  const vs = compileShader(context, context.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(context, context.FRAGMENT_SHADER, fragSrc);
  const prog = context.createProgram();
  context.attachShader(prog, vs);
  context.attachShader(prog, fs);
  context.linkProgram(prog);
  context.deleteShader(vs);
  context.deleteShader(fs);
  if (!context.getProgramParameter(prog, context.LINK_STATUS)) {
    throw new Error(`WebGL2 link error: ${context.getProgramInfoLog(prog)}`);
  }
  if (!quadVao) {
    quadVao = context.createVertexArray();
    context.bindVertexArray(quadVao);
    const vbo = context.createBuffer();
    context.bindBuffer(context.ARRAY_BUFFER, vbo);
    context.bufferData(context.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), context.STATIC_DRAW);
    context.enableVertexAttribArray(0);
    context.vertexAttribPointer(0, 2, context.FLOAT, false, 0, 0);
  }
  programCache.set(preset, prog);
  return prog;
}

export function hexToRgbVec(hex, fallback = [0.05, 0.06, 0.09]) {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return [r, g, b];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return fallback;
}

export function renderShaderToCanvas(targetCanvas, opts = {}) {
  const {
    preset = 'mesh-aurora',
    colors = ['#07080B', '#101826', '#00E5A0', '#FFB020'],
    seed = 42,
    t = 0.0,
  } = opts;
  const w = Math.max(1, targetCanvas.width | 0);
  const h = Math.max(1, targetCanvas.height | 0);
  const ctx2d = targetCanvas.getContext('2d');
  if (!ctx2d) return false;

  const context = ensureContext();
  if (!context) {
    // Graceful Canvas2D fallback if WebGL2 is unavailable
    const grad = ctx2d.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, colors[0] || '#07080B');
    grad.addColorStop(0.55, colors[1] || '#121826');
    grad.addColorStop(1, colors[2] || '#00E5A0');
    ctx2d.fillStyle = grad;
    ctx2d.fillRect(0, 0, w, h);
    return true;
  }

  if (glCanvas.width !== w || glCanvas.height !== h) {
    glCanvas.width = w;
    glCanvas.height = h;
  }
  context.viewport(0, 0, w, h);
  const prog = getProgram(context, preset);
  context.useProgram(prog);
  context.bindVertexArray(quadVao);

  const c0 = hexToRgbVec(colors[0], [0.03, 0.03, 0.05]);
  const c1 = hexToRgbVec(colors[1], [0.08, 0.11, 0.18]);
  const c2 = hexToRgbVec(colors[2], [0.0, 0.9, 0.63]);
  const c3 = hexToRgbVec(colors[3], [1.0, 0.69, 0.13]);

  context.uniform2f(context.getUniformLocation(prog, 'u_res'), w, h);
  context.uniform1f(context.getUniformLocation(prog, 'u_time'), Number(t) || 0);
  context.uniform1f(context.getUniformLocation(prog, 'u_seed'), Number(seed) || 42);
  context.uniform3fv(context.getUniformLocation(prog, 'u_c0'), c0);
  context.uniform3fv(context.getUniformLocation(prog, 'u_c1'), c1);
  context.uniform3fv(context.getUniformLocation(prog, 'u_c2'), c2);
  context.uniform3fv(context.getUniformLocation(prog, 'u_c3'), c3);

  context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
  context.finish();

  ctx2d.clearRect(0, 0, w, h);
  ctx2d.drawImage(glCanvas, 0, 0, w, h);
  return true;
}
