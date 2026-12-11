import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { resolveStageSpec } from './stage-spec.mjs';

export const CHROME_EXECUTABLE = process.platform === 'win32'
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export async function resolveChromeExecutable() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.DECKCRAFT_CHROME,
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    localAppData ? path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);

  for (const p of candidates) {
    try {
      await fs.access(p);
      return p;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export async function launchChrome() {
  const exePath = await resolveChromeExecutable();
  const baseGpu = [
    '--headless=new',
    '--use-gl=angle',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--allow-file-access-from-files',
    '--disable-dev-shm-usage',
  ];
  const baseSwift = [
    '--headless=new',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--enable-webgl',
    '--allow-file-access-from-files',
    '--disable-dev-shm-usage',
  ];

  let lastErr = null;
  for (const args of [baseGpu, baseSwift]) {
    try {
      const browser = await chromium.launch({
        ...(exePath ? { executablePath: exePath } : {}),
        headless: true,
        args,
      });
      return browser;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Failed to launch Google Chrome for Playwright capture: ${lastErr?.message}`);
}

export async function withCapturePage(captureHtmlPathOrAssembled, fnOrOpts, maybeFn) {
  let captureHtmlPath;
  let opts = {};
  let fn;

  if (typeof captureHtmlPathOrAssembled === 'object' && captureHtmlPathOrAssembled !== null) {
    captureHtmlPath = captureHtmlPathOrAssembled.capturePath;
    opts = {
      config: captureHtmlPathOrAssembled.config,
      stageSpec: captureHtmlPathOrAssembled.stageSpec,
    };
  } else {
    captureHtmlPath = captureHtmlPathOrAssembled;
  }

  if (typeof fnOrOpts === 'function') {
    fn = fnOrOpts;
    if (maybeFn && typeof maybeFn === 'object') {
      opts = { ...opts, ...maybeFn };
    }
  } else {
    opts = { ...opts, ...(fnOrOpts || {}) };
    fn = maybeFn;
  }

  const spec = opts.stageSpec || resolveStageSpec(opts.config || opts);

  const browser = await launchChrome();
  try {
    const context = await browser.newContext({
      viewport: { width: spec.widthPx, height: spec.heightPx },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.addInitScript(() => {
      window.__DECKCRAFT_CAPTURE__ = true;
    });

    await page.goto(`${pathToFileURL(path.resolve(captureHtmlPath)).href}?export=1`, {
      waitUntil: 'load',
      timeout: 30000,
    });

    await page.evaluate(async () => {
      if (window.__SLIDE_READY__) {
        await window.__SLIDE_READY__;
      }
    });

    // Verify rendered canvases are non-blank when present
    const blankCanvases = await page.evaluate(() => {
      const bad = [];
      document.querySelectorAll('canvas').forEach((c, idx) => {
        if (c.width === 0 || c.height === 0) {
          bad.push(`canvas#${idx} has zero dimensions`);
        }
      });
      return bad;
    });
    if (blankCanvases.length) {
      throw new Error(`Canvas render check failed: ${blankCanvases.join('; ')}`);
    }

    return await fn(page, { errors });
  } finally {
    await browser.close();
  }
}
