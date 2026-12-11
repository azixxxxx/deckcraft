#!/usr/bin/env node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = os.homedir() || process.env.HOME || process.env.USERPROFILE || '';
const IS_WIN = process.platform === 'win32';

async function ensureSymlink(target, linkPath, type = 'dir') {
  await fs.mkdir(path.dirname(linkPath), { recursive: true });
  try {
    const stat = await fs.lstat(linkPath);
    if (stat.isSymbolicLink()) {
      const existing = await fs.readlink(linkPath);
      if (path.resolve(existing) === path.resolve(target)) {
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
  await fs.symlink(target, linkPath, IS_WIN && type === 'dir' ? 'junction' : type);
  console.log(`Linked: ${linkPath} -> ${target}`);
}

async function installWindowsBins(cliJsPath) {
  const binDir = path.join(HOME, '.local', 'bin');
  await fs.mkdir(binDir, { recursive: true });

  const cmdPath = path.join(binDir, 'deckcraft.cmd');
  const cmdBody = `@echo off\r\nnode "${cliJsPath}" %*\r\n`;
  await fs.writeFile(cmdPath, cmdBody, 'utf8');
  console.log(`Written: ${cmdPath} -> ${cliJsPath}`);

  const shPath = path.join(binDir, 'deckcraft');
  const posixCli = cliJsPath.replace(/\\/g, '/');
  const shBody = `#!/usr/bin/env sh\nexec node "${posixCli}" "$@"\n`;
  await fs.writeFile(shPath, shBody, 'utf8');
  console.log(`Written: ${shPath} -> ${posixCli}`);
}

async function main() {
  const binSrc = path.join(ROOT, 'bin', 'deckcraft');
  const cliJs = path.join(ROOT, 'engine', 'cli.mjs');
  const skillSrc = path.join(ROOT, 'skills', 'deckcraft');

  if (IS_WIN) {
    await installWindowsBins(cliJs);
  } else {
    await fs.chmod(binSrc, 0o755);
    await ensureSymlink(binSrc, path.join(HOME, '.local', 'bin', 'deckcraft'), 'file');
  }

  await ensureSymlink(skillSrc, path.join(HOME, '.claude', 'skills', 'deckcraft'), 'dir');
  await ensureSymlink(skillSrc, path.join(HOME, '.codex', 'skills', 'deckcraft'), 'dir');
  await ensureSymlink(skillSrc, path.join(HOME, '.gemini', 'config', 'skills', 'deckcraft'), 'dir');
  await ensureSymlink(skillSrc, path.join(HOME, '.agents', 'skills', 'deckcraft'), 'dir');
  await ensureSymlink(skillSrc, path.join(HOME, '.config', 'opencode', 'skills', 'deckcraft'), 'dir');
}

main().catch((err) => {
  console.error('Install failed:', err.message);
  process.exit(1);
});
