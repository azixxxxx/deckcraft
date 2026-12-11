import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { getFontsCacheDir, loadFontsRegistry, loadVisualWorlds } from '../compiler/resolve-world.mjs';

const execFileAsync = promisify(execFile);

export async function getInstalledSystemFamilies() {
  const families = new Set();
  if (process.platform === 'win32') {
    try {
      const ps = `
        Add-Type -AssemblyName System.Drawing
        $fc = New-Object System.Drawing.Text.InstalledFontCollection
        $fc.Families | ForEach-Object { $_.Name }
      `;
      const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-Command', ps]);
      for (const line of stdout.split(/\r?\n/)) {
        const clean = line.trim();
        if (clean) families.add(clean.toLowerCase());
      }
    } catch {
      // Ignore PowerShell errors
    }
  } else {
    try {
      const { stdout } = await execFileAsync('fc-list', [':', 'family']);
      for (const line of stdout.split(/\r?\n/)) {
        for (const part of line.split(',')) {
          const clean = part.trim();
          if (clean) families.add(clean.toLowerCase());
        }
      }
    } catch {
      // Ignore if fc-list unavailable
    }
  }
  return families;
}

async function readFontsManifest(cacheDir) {
  try {
    const raw = await fs.readFile(path.join(cacheDir, 'manifest.json'), 'utf8');
    return JSON.parse(raw);
  } catch {
    return { version: '1.0.0', files: {} };
  }
}

export async function listFonts(opts = {}) {
  const reg = await loadFontsRegistry();
  const cacheDir = getFontsCacheDir();
  const manifest = await readFontsManifest(cacheDir);
  const systemFamilies = opts.checkSystem !== false ? await getInstalledSystemFamilies() : new Set();

  const items = Object.values(reg.fonts).map((f) => {
    const cachedFiles = manifest.files?.[f.family] || [];
    const systemInstalled = systemFamilies.has(f.family.toLowerCase());
    return {
      family: f.family,
      category: f.category,
      cyrillic: Boolean(f.cyrillic),
      coreBundled: Boolean(f.coreBundled),
      weights: f.weights,
      systemInstalled,
      cachedCount: cachedFiles.length,
      available: systemInstalled || cachedFiles.length > 0,
    };
  });

  return {
    cacheDir,
    total: items.length,
    availableCount: items.filter((i) => i.available).length,
    fonts: opts.installedOnly ? items.filter((i) => i.available) : items,
  };
}

export async function syncFonts(opts = {}) {
  const reg = await loadFontsRegistry();
  const cacheDir = getFontsCacheDir();
  await fs.mkdir(cacheDir, { recursive: true });
  const manifest = await readFontsManifest(cacheDir);
  manifest.files = manifest.files || {};

  const targetFamilies = new Set();
  if (opts.world) {
    const worlds = await loadVisualWorlds();
    const w = worlds.worlds.find((item) => item.id === opts.world);
    if (!w) throw new Error(`Unknown world: ${opts.world}`);
    if (w.fonts?.display) targetFamilies.add(w.fonts.display);
    if (w.fonts?.body) targetFamilies.add(w.fonts.body);
    if (w.fonts?.mono) targetFamilies.add(w.fonts.mono);
  }
  if (opts.families) {
    for (const fam of String(opts.families).split(',').map((s) => s.trim()).filter(Boolean)) {
      targetFamilies.add(fam);
    }
  }
  if (opts.all || targetFamilies.size === 0) {
    for (const f of Object.values(reg.fonts)) {
      if (opts.all || f.coreBundled) targetFamilies.add(f.family);
    }
  }

  const results = [];
  for (const fam of targetFamilies) {
    const entry = reg.fonts[fam];
    if (!entry) {
      results.push({ family: fam, status: 'skipped', reason: 'not in registry' });
      continue;
    }

    const slug = fam.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const famDir = path.join(cacheDir, slug);
    await fs.mkdir(famDir, { recursive: true });

    const weightsStr = (entry.weights || [400, 700]).join(';');
    const cssUrl = `https://fonts.googleapis.com/css2?family=${entry.googleFontsFamily}:wght@${weightsStr}&display=swap`;
    try {
      // Request with a User-Agent that triggers Google Fonts to serve .ttf files directly
      const cssResp = await fetch(cssUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 6.1; rv:40.0) Gecko/20100101 Firefox/40.0' },
      });
      if (!cssResp.ok) {
        results.push({ family: fam, status: 'error', reason: `HTTP ${cssResp.status}` });
        continue;
      }
      const cssText = await cssResp.text();
      const blocks = [...cssText.matchAll(/@font-face\s*\{([^}]+)\}/g)];
      const saved = [];
      const seenWeights = new Set();

      for (const m of blocks) {
        const body = m[1];
        const wMatch = body.match(/font-weight:\s*(\d+)/);
        const uMatch = body.match(/url\((https?:[^)]+)\)/);
        if (!wMatch || !uMatch) continue;
        const weight = wMatch[1];
        if (seenWeights.has(weight)) continue;
        seenWeights.add(weight);

        const fontUrl = uMatch[1].replace(/['"]/g, '');
        const ext = fontUrl.includes('.woff2') ? 'woff2' : 'ttf';
        const outFile = path.join(famDir, `${slug}-${weight}.${ext}`);
        const binResp = await fetch(fontUrl);
        if (!binResp.ok) continue;
        const buf = Buffer.from(await binResp.arrayBuffer());
        await fs.writeFile(outFile, buf);
        saved.push({ weight: Number(weight), style: 'normal', path: outFile, bytes: buf.length });
      }

      if (saved.length > 0) {
        manifest.files[fam] = saved;
        results.push({ family: fam, status: 'synced', files: saved.length });
      } else {
        results.push({ family: fam, status: 'error', reason: 'no font URLs matched in Google Fonts CSS' });
      }
    } catch (err) {
      results.push({ family: fam, status: 'error', reason: err.message });
    }
  }

  manifest.updatedAt = new Date().toISOString();
  await fs.writeFile(path.join(cacheDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  return {
    cacheDir,
    results,
  };
}
