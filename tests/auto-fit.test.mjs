import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { applyPatchToSlideHtml, runAutoFit } from '../engine/compiler/auto-fit.mjs';
import { withCapturePage } from '../engine/compiler/capture.mjs';
import { bundleEngineJs, ENGINE_ROOT, loadPack } from '../engine/compiler/assemble.mjs';
import { runDomLint } from '../engine/qa/dom-lint.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function withStagePage(slidesHtml, fn) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deckcraft-autofit-'));
  try {
    const baseCss = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/base.css'), 'utf8');
    const densityCss = await fs.readFile(path.join(ENGINE_ROOT, 'engine/stage/density.css'), 'utf8');
    const pack = await loadPack('editorial-swiss');
    const runtimeJs = await bundleEngineJs(false);

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>${baseCss}</style>
  <style>${pack.css}</style>
  <style>${densityCss}</style>
</head>
<body>
  <main class="dc-deck">${slidesHtml}</main>
  <script>${runtimeJs}</script>
</body>
</html>`;

    const capturePath = path.join(tmpDir, 'stage-capture.html');
    await fs.writeFile(capturePath, html, 'utf8');
    const assembled = {
      config: { title: 'AutoFit Test', pack: 'editorial-swiss', format: '16x9', lang: 'en', visualRegister: 'pitch' },
      pack,
      slides: [{ index: 1, html: slidesHtml, compiledHtml: slidesHtml }],
      capturePath,
    };

    return await withCapturePage(assembled, async (page, { errors }) => {
      assert.equal(errors.length, 0, `Unexpected browser errors: ${errors.join('; ')}`);
      return await fn(page, assembled);
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

test('auto-fit upgrades sparse T1 slide up the optical scale ladder to eliminate bottom void & passes QA', async () => {
  const slideHtml = `<section class="dc-slide is-light" data-slide-kind="content" data-topology="open-matrix" data-scale="T1">
  <header class="dc-header">
    <h2 class="dc-title">Modular edge compute slashes telemetry backhaul cost by 62%</h2>
  </header>
  <div class="dc-field dc-field--full">
    <div data-span="6" class="dc-track-rows" style="gap: 18px;">
      <p><strong>Distributed local inference:</strong> Running quantized vision models on substation gateways eliminates 88% of raw video uplink frames before regional aggregation, shrinking LTE backhaul invoices and sustaining sub-40ms alert response during fiber cuts across mountainous utility corridors, uncrewed switching yards, and exposed alpine substations.</p>
      <p><strong>Zero-touch provisioning:</strong> Signed container bundles update over dual-SIM control planes with automatic cryptographic rollback whenever packet loss exceeds two percent across a rolling five-minute maintenance window in remote regional grids spanning cold-weather hydro basins and offshore wind collector stations.</p>
      <p><strong>Deterministic failover:</strong> Dual hardware watchdogs isolate anomalous kernel tasks and preserve protective relay telemetry across unscheduled power brownouts, ensuring sovereign operators retain millisecond event logs during peak winter load spikes and automated feeder reclosing maneuvers.</p>
      <p><strong>Bandwidth budgeting:</strong> Edge compression caps cellular fallback below 120 kbps per feeder even during storm triage across multi-state utility footprints.</p>
    </div>
    <div data-span="6" class="dc-track-rows" style="gap: 18px;">
      <p><strong>Thermal envelope headroom:</strong> Fanless passive heatsinks rated to 65°C allow pole-mount installation alongside existing medium-voltage switchgear without active HVAC enclosures, external battery cabinets, or dedicated diesel backup circuits anywhere in the coastal, river, or desert corridor.</p>
      <p><strong>Auditability at scale:</strong> Cryptographic frame hashes anchor every compliance event to immutable object storage so grid auditors verify anomaly response latency across every regional depot, border interconnect, and high-voltage transmission substation under strict regulatory retention rules.</p>
      <p><strong>Lifecycle TCO advantage:</strong> Consolidated field hardware lowers five-year truck-roll maintenance hours by 41% compared to discrete PLC gateways while unlocking unified fleet firmware observability, deterministic OTA staging, and continuous thermal telemetry alerts.</p>
      <p><strong>Vendor portability:</strong> Open container abstractions run unchanged across ARM and x86 substation appliance generations with zero proprietary lock-in.</p>
    </div>
  </div>
  <footer class="dc-footer" data-role="footnote">Source: European Utility Grid Telemetry Benchmark 2026.</footer>
</section>`;

  await withStagePage(slideHtml, async (page, assembled) => {
    const beforeQa = await runDomLint(page, assembled);
    assert.ok(beforeQa.errors.some((e) => e.includes('bottom-canyon') || e.includes('type-scale-underfill')));

    const fitRep = await runAutoFit(page, assembled);
    assert.equal(fitRep.adjustedSlides, 1);
    const s1 = fitRep.slides[0];
    assert.ok(s1.patch?.scale && ['T3', 'T4', 'T5', 'T6'].includes(s1.patch.scale), `Expected scale upgrade, got ${s1.patch?.scale}`);
    assert.ok(s1.after.bottomGapPx < s1.before.bottomGapPx, `Expected bottomGap reduction: ${s1.before.bottomGapPx} -> ${s1.after.bottomGapPx}`);

    const afterQa = await runDomLint(page, assembled);
    assert.equal(afterQa.errors.length, 0, `Expected 0 QA errors after auto-fit, got:\n${afterQa.errors.join('\n')}`);

    const patchedHtml = applyPatchToSlideHtml(slideHtml, s1.patch);
    assert.ok(patchedHtml.includes(`data-scale="${s1.patch.scale}"`));
  });
});

test('auto-fit steps down overflowing T6 slide until footer overlap is resolved', async () => {
  const longPara = 'Enterprise procurement teams evaluate total lifecycle unit economics across capital hardware expenditure, battery augmentation cadence over fifteen-year warranties, interconnection queue delay costs, ancillary grid-frequency response revenue streams, and regional wholesale price spread volatility across Northern Europe and the Iberian interconnect.';
  const slideHtml = `<section class="dc-slide is-light" data-slide-kind="content" data-topology="open-matrix" data-scale="T6">
  <header class="dc-header">
    <h2 class="dc-title">Dense multi-column storage underwriting requires stepping down from T6</h2>
  </header>
  <div class="dc-field dc-field--full">
    <div data-span="6" class="dc-track-rows" style="gap: 14px;">
      <p><strong>Revenue stacking model:</strong> ${longPara}</p>
      <p><strong>Bankability covenants:</strong> ${longPara}</p>
      <p><strong>Dispatch telemetry SLAs:</strong> ${longPara}</p>
      <p><strong>Counterparty credit floors:</strong> ${longPara}</p>
    </div>
    <div data-span="6" class="dc-track-rows" style="gap: 14px;">
      <p><strong>Cell degradation curves:</strong> ${longPara}</p>
      <p><strong>Curtailment hedge:</strong> ${longPara}</p>
      <p><strong>Augmentation capex reserve:</strong> ${longPara}</p>
      <p><strong>Insurance wrapping terms:</strong> ${longPara}</p>
    </div>
  </div>
  <footer class="dc-footer" data-role="footnote">Source: Internal Underwriting Playbook.</footer>
</section>`;

  await withStagePage(slideHtml, async (page, assembled) => {
    const beforeQa = await runDomLint(page, assembled);
    assert.ok(beforeQa.errors.length > 0, 'Expected overflow/footer-clearance errors at T6 before auto-fit');

    const fitRep = await runAutoFit(page, assembled);
    const s1 = fitRep.slides[0];
    assert.equal(s1.changed, true);
    assert.equal(s1.before.hasOverflow, true);
    assert.equal(s1.after.hasOverflow, false, 'Expected auto-fit to cure overflow');
    assert.ok(['T1', 'T2', 'T3', 'T4'].includes(s1.patch?.scale), `Expected downward scale step, got ${s1.patch?.scale}`);

    const afterQa = await runDomLint(page, assembled);
    const overflowErrors = afterQa.errors.filter((e) => e.includes('footer-clearance') || e.includes('text-visibility-clipping'));
    assert.equal(overflowErrors.length, 0, `Unexpected overflow errors after downscale: ${overflowErrors.join('\n')}`);
  });
});

test('auto-fit rebalances ragged 4:8 [data-span] split to align sibling column bottoms', async () => {
  const slideHtml = `<section class="dc-slide is-light" data-slide-kind="content" data-topology="asymmetric-split" data-scale="T2">
  <header class="dc-header">
    <h2 class="dc-title">Rebalancing column track proportions cures uneven vertical density</h2>
  </header>
  <div class="dc-field dc-field--full">
    <div data-span="4" class="dc-track-rows" style="gap: 14px;">
      <p><strong>Left narrow track carries rich prose:</strong> Because the left column was assigned only four grid columns while holding three full analytical paragraphs, text wraps vertically into many short lines and stops near the lower margin.</p>
      <p><strong>Second detailed point:</strong> Meanwhile the wider right column finishes much higher, creating an asymmetric void at the bottom right corner that triggers ragged-bottom QA checks.</p>
      <p><strong>Third synthesis paragraph:</strong> Shifting track proportions widens this cramped column so lines reflow horizontally while tightening total column height.</p>
    </div>
    <div data-span="8" class="dc-track-rows" style="gap: 14px;">
      <p><strong>Right wide track finishes early:</strong> This wide eight-column narrative explains how horizontal space lets prose breathe cleanly without accumulating tall wrapping stacks across multiple paragraphs in boardroom briefs.</p>
      <p><strong>Complementary evidence block:</strong> Expanding left width from four columns to six narrows this column proportionally, bringing both bottom ink edges onto a balanced shared horizon line without hiding or deleting text.</p>
    </div>
  </div>
  <footer class="dc-footer" data-role="footnote">Source: Typography Layout Benchmark.</footer>
</section>`;

  await withStagePage(slideHtml, async (page, assembled) => {
    const fitRep = await runAutoFit(page, assembled);
    const s1 = fitRep.slides[0];
    assert.equal(s1.changed, true);
    assert.ok(s1.patch?.spanChanges?.length === 2, `Expected [data-span] rebalance patch, got ${JSON.stringify(s1.applied)}`);
    assert.ok(s1.after.raggedBottomPx < s1.before.raggedBottomPx, `Expected raggedBottomPx drop: ${s1.before.raggedBottomPx} -> ${s1.after.raggedBottomPx}`);

    const patchedHtml = applyPatchToSlideHtml(slideHtml, s1.patch);
    const newSpans = [...patchedHtml.matchAll(/data-span="(\d+)"/g)].map((m) => Number(m[1]));
    assert.equal(newSpans[0] + newSpans[1], 12);
    assert.ok(newSpans[0] > 4, `Expected left span > 4, got ${newSpans[0]}`);
  });
});

test('auto-fit stretches dc-table and dual dc-findings-grid to eliminate interior canyons', async () => {
  const findingsJson = JSON.stringify({
    variant: 'dual-layer-2col',
    items: Array.from({ length: 10 }, (_, idx) => ({
      num: String(idx + 1),
      body: `**Finding ${idx + 1}:** Standardized modular racks cut substation commission cycles by 34% across Tier-1 European grid deployments.`,
    })),
  });

  const slideHtml = `<section class="dc-slide is-light" data-slide-kind="content" data-topology="findings-grid" data-scale="T2">
  <header class="dc-header">
    <h2 class="dc-title">Ten operating conclusions fill the vertical canvas smoothly</h2>
  </header>
  <div class="dc-field" style="grid-template-rows: minmax(0, 1fr) auto; gap: 14px;">
    <div data-span="12" style="display:flex; flex-direction:column; min-height:0;">
      <dc-findings-grid variant="dual-layer-2col">${`<script type="application/json">${findingsJson}</script>`}</dc-findings-grid>
    </div>
    <div data-span="12" style="border-top: 1px solid #141413; padding-top: 12px;">
      <strong>Executive Mandate:</strong> Expand grid deployment to 4.2 GWh across core European hubs before Q4 2027.
    </div>
  </div>
  <footer class="dc-footer" data-role="footnote">Source: Strategy Synthesis.</footer>
</section>`;

  await withStagePage(slideHtml, async (page, assembled) => {
    const beforeFit = await runDomLint(page, assembled);
    assert.ok(beforeFit.errors.some((e) => e.includes('interior-canyon')), 'Expected interior-canyon before auto-fit');

    const fitRep = await runAutoFit(page, assembled);
    const s1 = fitRep.slides[0];
    assert.equal(s1.changed, true);
    assert.ok(s1.patch?.findingsStretchIndices?.length === 1, `Expected findings stretch, got ${JSON.stringify(s1.applied)}`);
    assert.ok(s1.after.maxInteriorCanyonPx < s1.before.maxInteriorCanyonPx);

    const afterQa = await runDomLint(page, assembled);
    const canyonErrs = afterQa.errors.filter((e) => e.includes('interior-canyon'));
    assert.equal(canyonErrs.length, 0, `Expected 0 interior-canyon errors after auto-fit, got: ${canyonErrs.join('\n')}`);
  });
});
