#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = process.env.HOME || '';

async function ensureSymlink(target, linkPath) {
  await fs.mkdir(path.dirname(linkPath), { recursive: true });
  try {
    const stat = await fs.lstat(linkPath);
    if (stat.isSymbolicLink()) {
      const existing = await fs.readlink(linkPath);
      if (existing === target) {
        console.log(`OK (already linked): ${linkPath} -> ${target}`);
        return;
      }
      await fs.unlink(linkPath);
    } else {
      throw new Error(`Refusing to overwrite non-symlink path: ${linkPath}`);
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  await fs.symlink(target, linkPath);
  console.log(`Linked: ${linkPath} -> ${target}`);
}

async function main() {
  const binSrc = path.join(ROOT, 'bin', 'deckcraft');
  await fs.chmod(binSrc, 0o755);

  const skillSrc = path.join(ROOT, 'skills', 'deckcraft');

  await ensureSymlink(binSrc, path.join(HOME, '.local', 'bin', 'deckcraft'));
  await ensureSymlink(skillSrc, path.join(HOME, '.claude', 'skills', 'deckcraft'));
  await ensureSymlink(skillSrc, path.join(HOME, '.codex', 'skills', 'deckcraft'));
  await ensureSymlink(skillSrc, path.join(HOME, '.gemini', 'config', 'skills', 'deckcraft'));
  await ensureSymlink(skillSrc, path.join(HOME, '.agents', 'skills', 'deckcraft'));
  await ensureSymlink(skillSrc, path.join(HOME, '.config', 'opencode', 'skills', 'deckcraft'));
}

main().catch((err) => {
  console.error('Install failed:', err.message);
  process.exit(1);
});
