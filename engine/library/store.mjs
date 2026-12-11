import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getUserLibraryDir,
  loadFontsRegistry,
  loadVisualWorlds,
} from '../compiler/resolve-world.mjs';

export const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function getHistoryFilePath() {
  if (process.env.DECKCRAFT_HISTORY_FILE) {
    return path.resolve(process.env.DECKCRAFT_HISTORY_FILE);
  }
  const home = os.homedir() || process.env.HOME || process.env.USERPROFILE || '';
  return path.join(home, '.config', 'deckcraft', 'history.jsonl');
}

async function readNdjsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

export async function loadKnowledgeStore() {
  const [worldsMeta, fontsMeta] = await Promise.all([
    loadVisualWorlds(),
    loadFontsRegistry(),
  ]);

  const patternsRaw = await fs.readFile(path.join(ENGINE_ROOT, 'knowledge', 'patterns.dgs.json'), 'utf8');
  const patternsJson = JSON.parse(patternsRaw);
  const patterns = [...(patternsJson.patterns || [])];
  const patternById = new Map(patterns.map((p, idx) => [p.id, idx]));

  const rhythms = await readNdjsonSafe(path.join(ENGINE_ROOT, 'knowledge', 'rhythms.ndjson'));
  const charts = await readNdjsonSafe(path.join(ENGINE_ROOT, 'knowledge', 'charts.ndjson'));

  // Merge user-ingested blueprints / rhythms / charts
  const userDir = getUserLibraryDir();
  for (const sub of ['blueprints', 'patterns']) {
    const dir = path.join(userDir, sub);
    try {
      const files = await fs.readdir(dir);
      for (const file of files.sort()) {
        if (file.endsWith('.json')) {
          try {
            const doc = JSON.parse(await fs.readFile(path.join(dir, file), 'utf8'));
            const items = Array.isArray(doc.patterns) ? doc.patterns : [doc];
            for (const item of items) {
              if (!item?.id) continue;
              const tagged = { ...item, source: 'user-library' };
              if (patternById.has(item.id)) {
                patterns[patternById.get(item.id)] = tagged;
              } else {
                patternById.set(item.id, patterns.length);
                patterns.push(tagged);
              }
            }
          } catch {
            // Skip malformed JSON
          }
        } else if (file.endsWith('.ndjson')) {
          const rows = await readNdjsonSafe(path.join(dir, file));
          for (const item of rows) {
            if (!item?.id) continue;
            const tagged = { ...item, source: 'user-library' };
            if (patternById.has(item.id)) {
              patterns[patternById.get(item.id)] = tagged;
            } else {
              patternById.set(item.id, patterns.length);
              patterns.push(tagged);
            }
          }
        }
      }
    } catch {
      // Directory absent
    }
  }

  return {
    worldsMeta,
    fontsMeta,
    patterns,
    rhythms,
    charts,
  };
}

export async function readBuildHistory(limit = 20) {
  const rows = await readNdjsonSafe(getHistoryFilePath());
  return limit > 0 ? rows.slice(-limit) : rows;
}

export async function recordBuildHistory(entry) {
  if (process.env.DECKCRAFT_NO_HISTORY === '1') return false;
  const histPath = getHistoryFilePath();
  await fs.mkdir(path.dirname(histPath), { recursive: true });
  const payload = {
    ts: new Date().toISOString(),
    ...entry,
  };
  await fs.appendFile(histPath, JSON.stringify(payload) + '\n', 'utf8');
  return true;
}
