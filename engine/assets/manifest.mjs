import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function loadManifest(deckDir, packTokens = {}) {
  const manifestPath = path.join(deckDir, 'assets', 'manifest.json');
  try {
    const raw = await fs.readFile(manifestPath, 'utf8');
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed) ? parsed : parsed.assets || [];
    const suffix = packTokens?.lighting?.nb3PromptSuffix || '';
    return items.map((item) => {
      const fullPrompt = item.rawPrompt
        ? item.prompt
        : [item.prompt, suffix].filter(Boolean).join('. ');
      const outRel = item.path || `assets/${item.id}.png`;
      const outAbs = path.resolve(deckDir, outRel);
      const hash = crypto
        .createHash('sha256')
        .update(JSON.stringify({
          id: item.id,
          prompt: fullPrompt,
          aspect: item.aspect || '1:1',
          transparent: Boolean(item.transparent),
          ref: item.ref || null,
        }))
        .digest('hex')
        .slice(0, 16);
      return {
        ...item,
        fullPrompt,
        outRel,
        outAbs,
        cacheHash: hash,
      };
    });
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

export async function fileExists(p) {
  try {
    const st = await fs.stat(p);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}
