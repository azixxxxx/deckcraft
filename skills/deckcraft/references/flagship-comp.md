# Flagship Track: Conditional 3-Anchor Comp-Led Workflow (<= 10 min)

Use this ONLY when `--track flagship` (e.g. `showcase`, major product launch, or creating a bespoke visual world). Skip for `fast`, `boardroom`, or established templates.

## 1. Three Anchor Comps — Strictly Sequential (`concurrency = 1`)
Before writing slide HTML, generate up to 3 compositional north-star comps using **AGY `image-generator` (Nano Banana 3)** **strictly one call at a time** (wait for each `image-generator` call to finish before starting the next — never launch parallel image-generation batches so backend quotas never throw HTTP 503):
1. **Anchor 1 — Cover:** World atmosphere, key light direction, display typography scale, focal object integration.
2. **Anchor 2 — Narrative / Spatial Split:** Asymmetry, whitespace ratio (>= 35%), how 3D/2D/ASCII sits with copy without box clutter.
3. **Anchor 3 — Data / Proof Slide:** How `<dc-chart>` or `<dc-table>` inherits the palette cleanly (always subordinate, zero heavy card wrappers).

Lock Anchor 1 as the visual reference (`ref`) for any remaining hero assets in `assets/manifest.json` so lighting angle, material finish, and color temperature stay unified across the entire deck.

## 2. Translate to Clean Declarative Slides
- Map the approved comp composition into `1920×1080` CSS Grid/Flexbox + `<fx-*>` + `<dc-*>` components (never paste the full-slide comp as a static screenshot!).
- Generate isolated `transparent: true` hero cutouts in one batch -> run `deckcraft assets cutout` -> build 2–3 slide pilot -> inspect `.deckcraft/preview/contact-sheet.png` -> build full deck.
- Limit visual polish loops to **at most 2 batch fix passes** against the contact sheet.
