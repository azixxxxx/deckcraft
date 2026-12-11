/**
 * Smart RGBA Cutout & Alpha Verifier for Nano Banana 3 / AGY image-generator assets.
 * Preserves native alpha if already transparent; otherwise performs edge-seeded BFS
 * flood-fill removal with soft anti-aliased edge feathering + color despill,
 * ensuring internal white/dark highlights inside 3D objects are never punched out.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

function colorDist(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

export async function inspectAndCutout(inputPath, options = {}) {
  const {
    outPath = inputPath,
    threshold = 34,
    feather = 18,
    trim = false,
  } = options;

  const img = sharp(inputPath).ensureAlpha();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info;
  const buf = Buffer.from(data);

  // Sample perimeter alpha and background color
  const sampleCoords = [
    [0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1],
    [Math.floor(w / 2), 0], [Math.floor(w / 2), h - 1],
    [0, Math.floor(h / 2)], [w - 1, Math.floor(h / 2)],
  ];
  let transparentCorners = 0;
  let sumR = 0, sumG = 0, sumB = 0;
  for (const [cx, cy] of sampleCoords) {
    const idx = (cy * w + cx) * channels;
    if (buf[idx + 3] < 20) transparentCorners++;
    sumR += buf[idx];
    sumG += buf[idx + 1];
    sumB += buf[idx + 2];
  }

  let status = 'already_transparent';
  if (transparentCorners < sampleCoords.length - 1) {
    // Opaque studio backdrop detected -> BFS flood fill from all border pixels
    status = 'cutout_applied';
    const bgR = sumR / sampleCoords.length;
    const bgG = sumG / sampleCoords.length;
    const bgB = sumB / sampleCoords.length;

    const visited = new Uint8Array(w * h);
    const bgMask = new Uint8Array(w * h); // 1 = background, 2 = soft edge
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    const pushIfBg = (x, y) => {
      const p = y * w + x;
      if (visited[p]) return;
      visited[p] = 1;
      const idx = p * channels;
      const dist = colorDist(buf[idx], buf[idx + 1], buf[idx + 2], bgR, bgG, bgB);
      if (dist <= threshold) {
        bgMask[p] = 1;
        queue[tail++] = p;
      } else if (dist <= threshold + feather) {
        bgMask[p] = 2;
      }
    };

    for (let x = 0; x < w; x++) {
      pushIfBg(x, 0);
      pushIfBg(x, h - 1);
    }
    for (let y = 1; y < h - 1; y++) {
      pushIfBg(0, y);
      pushIfBg(w - 1, y);
    }

    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p / w) | 0;
      if (x > 0) pushIfBg(x - 1, y);
      if (x < w - 1) pushIfBg(x + 1, y);
      if (y > 0) pushIfBg(x, y - 1);
      if (y < h - 1) pushIfBg(x, y + 1);
    }

    // Apply alpha ramp & gentle background despill on boundary pixels
    for (let p = 0; p < w * h; p++) {
      const idx = p * channels;
      if (bgMask[p] === 1) {
        buf[idx + 3] = 0;
      } else if (bgMask[p] === 2) {
        const dist = colorDist(buf[idx], buf[idx + 1], buf[idx + 2], bgR, bgG, bgB);
        const t = Math.max(0, Math.min(1, (dist - threshold) / feather));
        buf[idx + 3] = Math.round(buf[idx + 3] * t);
        if (t > 0.05 && t < 0.98) {
          // Despill color contribution from removed backdrop
          buf[idx] = Math.max(0, Math.min(255, Math.round((buf[idx] - bgR * (1 - t)) / t)));
          buf[idx + 1] = Math.max(0, Math.min(255, Math.round((buf[idx + 1] - bgG * (1 - t)) / t)));
          buf[idx + 2] = Math.max(0, Math.min(255, Math.round((buf[idx + 2] - bgB * (1 - t)) / t)));
        }
      }
    }
  }

  let pipeline = sharp(buf, { raw: { width: w, height: h, channels } });
  if (trim) {
    pipeline = pipeline.trim({ threshold: 5 });
  }
  const outBuf = await pipeline.png({ compressionLevel: 9 }).toBuffer();

  // Compute post-cutout alpha coverage stats
  const finalMeta = await sharp(outBuf).raw().toBuffer({ resolveWithObject: true });
  let opaqueCount = 0;
  let edgeOpaque = 0;
  const fw = finalMeta.info.width;
  const fh = finalMeta.info.height;
  const fd = finalMeta.data;
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const a = fd[(y * fw + x) * 4 + 3];
      if (a > 20) {
        opaqueCount++;
        if (x === 0 || x === fw - 1 || y === 0 || y === fh - 1) edgeOpaque++;
      }
    }
  }

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, outBuf);

  return {
    status,
    outPath,
    width: fw,
    height: fh,
    opaquePct: Number(((opaqueCount / (fw * fh)) * 100).toFixed(1)),
    borderTouchPixels: edgeOpaque,
  };
}
