/**
 * Optional CLI Fallback Asset Sync (OpenRouter google/gemini-nano-banana-3 or direct Gemini API)
 * Intended for Claude Code / headless CI where Antigravity's built-in image-generator is unavailable.
 * Never invoked automatically during `deckcraft build`.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { planAssets } from './plan.mjs';
import { inspectAndCutout } from './cutout.mjs';

async function loadKey(names, secretPaths) {
  for (const n of names) {
    if (process.env[n]) return process.env[n].trim();
  }
  const home = os.homedir() || process.env.HOME || process.env.USERPROFILE || '';
  const candidates = [
    path.join(home, '.config', 'deckcraft', '.env'),
    ...secretPaths.map((p) => (p.startsWith('~') ? path.join(home, p.slice(1)) : p)),
  ];
  for (const c of candidates) {
    try {
      const text = await fs.readFile(c, 'utf8');
      for (const n of names) {
        const m = text.match(new RegExp(`^${n}=["']?([^"'\\r\\n]+)`, 'm'));
        if (m) return m[1].trim();
      }
      if (!text.includes('=') && text.trim().length > 12 && names.includes('OPENROUTER_API_KEY')) {
        return text.trim();
      }
    } catch {
      // Ignore missing files
    }
  }
  return null;
}

async function generateViaOpenRouter(apiKey, item) {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'X-Title': 'DeckCraft CLI',
    },
    body: JSON.stringify({
      model: 'google/gemini-nano-banana-3',
      modalities: ['image', 'text'],
      messages: [{ role: 'user', content: item.prompt }],
      image_config: {
        aspect_ratio: item.aspect || '1:1',
        background: item.transparent ? 'transparent' : 'opaque',
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenRouter HTTP ${res.status}: ${await res.text()}`);
  }
  const json = await res.json();
  const images = json?.choices?.[0]?.message?.images || [];
  const dataUrl = images?.[0]?.image_url?.url || '';
  const m = dataUrl.match(/^data:image\/\w+;base64,(.+)$/);
  if (!m) throw new Error('OpenRouter response did not include an image payload');
  return Buffer.from(m[1], 'base64');
}

export async function syncAssets(deckDir, packTokens = {}, opts = {}) {
  const { provider = 'auto', maxAssets = 8 } = opts;
  const plan = await planAssets(deckDir, packTokens);
  if (plan.missingCount === 0) {
    return { generated: 0, skipped: plan.existingCount, items: [] };
  }

  const customKeyFile = process.env.DECKCRAFT_KEY_FILE ? [process.env.DECKCRAFT_KEY_FILE] : [];
  const orKey = await loadKey(['OPENROUTER_API_KEY'], [...customKeyFile, '~/.config/deckcraft/openrouter.key']);
  if (provider === 'openrouter' || (provider === 'auto' && orKey)) {
    if (!orKey) {
      throw new Error('OPENROUTER_API_KEY not found. In Antigravity, use the built-in image-generator subagent with `deckcraft assets plan --json`.');
    }
    const batch = plan.missing.slice(0, maxAssets);
    const results = [];
    for (const item of batch) {
      const buf = await generateViaOpenRouter(orKey, item);
      await fs.mkdir(path.dirname(item.absPath), { recursive: true });
      await fs.writeFile(item.absPath, buf);
      let cutoutInfo = null;
      if (item.transparent) {
        cutoutInfo = await inspectAndCutout(item.absPath);
      }
      results.push({ id: item.id, path: item.path, cutout: cutoutInfo });
    }
    return { provider: 'openrouter', generated: results.length, items: results };
  }

  throw new Error(
    'No CLI API key found (OPENROUTER_API_KEY). In Antigravity, run `deckcraft assets plan --json` and invoke the built-in `image-generator` subagent (Nano Banana 3).'
  );
}
