import fs from 'node:fs/promises';
import path from 'node:path';
import { loadManifest, fileExists } from './manifest.mjs';

export async function planAssets(deckDir, packTokens = {}) {
  const items = await loadManifest(deckDir, packTokens);
  const missing = [];
  const existing = [];

  for (const item of items) {
    const exists = await fileExists(item.outAbs);
    const entry = {
      id: item.id,
      role: item.role || 'hero',
      aspect: item.aspect || '1:1',
      transparent: Boolean(item.transparent),
      path: item.outRel,
      absPath: item.outAbs,
      ref: item.ref ? path.resolve(deckDir, item.ref) : null,
      prompt: item.fullPrompt,
      cacheHash: item.cacheHash,
      postCommand: item.transparent ? `deckcraft assets cutout "${item.outAbs}"` : null,
    };
    if (exists) existing.push(entry);
    else missing.push(entry);
  }

  return {
    total: items.length,
    existingCount: existing.length,
    missingCount: missing.length,
    primaryGenerator: 'agy-image-generator',
    missing,
    existing,
  };
}
