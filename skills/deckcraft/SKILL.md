---
name: deckcraft
description: >-
  Build new presentation decks from scratch: pitch decks, board and investor dossiers,
  analytical slide briefs, keynotes, and A4 one-pagers exported as editable layered PPTX,
  vector PDF, and offline web. Powered by a 12-col HTML/CSS stage, design packs, charts,
  3D/ASCII effects, --auto-fit layout optimization, and DOM/OOXML QA. Use when asked to
  design and build a new deck or one-pager. Do NOT use to edit, fix, or extract text from
  an existing .pptx (use pptx), and not for Word, Excel, or standalone PDF documents. If
  a project or brand skill names a pack or profile, follow it.
---

# DeckCraft — Grid-Driven Web-First Presentation Engine

## Setup (CLI Runtime)
Ensure the `deckcraft` CLI engine is available on `PATH` before running commands:
```bash
command -v deckcraft || npm install -g github:azixxxxx/deckcraft
deckcraft doctor
```
*(Do NOT run bare `npx deckcraft` — that unscoped npm name belongs to a different project.)*

Design and build presentations on a fixed vector stage (`1920×1080` 16:9 or `1191×1684` A4 portrait, both at exact `144 px/in`, `1 CSS px = 0.5 pt`), powered by a **12-column × modular vertical grid (`.dc-field` / `.dc-grid`)**, **even-px Optical Scale Ladder (`data-scale="T1".."T6"`)**, **real-DOM `--auto-fit` tuning**, and strict **Anti-Void & Physical QA**, then compile deterministically to **offline Web HTML**, **searchable Vector PDF**, and **Layered Editable PPTX** (native text, rich `<a:tbl>` tables with DOM-measured `rowH`, native `<c:chart>` charts, speaker notes, vector `<asvg:svgBlip>` brand marks, scrubbed metadata).

## 0. Routing: Reading Mode, Visual Register, Packs & Brand Chrome

Configure **three independent axes** plus design system:
1. **`--reading` (`present` | `hybrid` | `read`):** governs density cadence. Dense analytical slides (`450–650` words) thrive in `read` (`dossier` / `deep-dossier`) when structured cleanly with bold scan anchors (`<strong>`) and synchronized baselines.
2. **`--register` (`showcase` | `pitch` | `boardroom`):** visual FX boundary (`showcase`: full WebGL2 3D/ASCII/Shaders; `pitch`: hero FX on cover/dividers/concepts; `boardroom`: crisp data-first clarity).
3. **`--pack` or `--world` (24 Visual Worlds -> 120+ systems):** Never default to one repetitive look. Run `deckcraft inspire` on S3 to pick from **24 curated visual worlds** (`kinfolk-linen`, `ft-salmon-ledger`, `teenage-field`, `dark-cinema-keynote`, `private-bank-emerald`, `cad-blueprint`, etc., see `references/visual-worlds.md`) layered over the 5 structural packs (`editorial-swiss`, `bauhaus`, `liquid-glass`, `spatial-dark-3d`, `ascii-brutalist`), plus `"dna"` overrides (`typography`, `chrome`, `coverSignature`, `accentOverride`).
   - **Custom Brand Packs (`packs/<brand>/brand.json`):** Drop `world.tokens.json`, `theme.css`, `brand.json`, and vector SVGs into any pack folder (`inspire --brand <dir>` keeps corporate palette/fonts locked and varies rhythm & layouts). Declare `data-slide-kind="cover|divider|content|closing"`, `data-closing-layout="board|message"`, `data-section="..."`, `data-next="..."` on `<section class="dc-slide">` and `brand-chrome.mjs` injects official SVG chrome identically across Web, PDF, and PPTX.

**Hard creative invariants:**
- **1 deck = 1 visual voice & 1 corner-radius grammar.** Never mix sharp `0px` panels/table highlight rows into rounded decks or rounded boxes into `0px` Bauhaus/Swiss decks (`[radius-language-drift]`).
- **Anti-preference (BANNED):** Do NOT generate **attached single-sided accent stripes** (`border-left`/`border-top >= 2px` on rounded cards, thick side bars on table cells, or top stripes on filled cards -> `[accent-stripe-slop]`), **Swiss boxed-slop** (`> 6` heavy full-bordered boxes crammed with small text), **chaotic generic bento** (multi-fill uneven tiles with jagged bottoms), or **shape/text overlaps** (`[shape-overlap]`). See `references/gridcraft.md` & `references/visual-craft.md`.

## 1. Tracks: Fast vs Flagship

- **Fast Track (`--track fast`, 5–8 slides):** Pick pack + `readingMode` -> brief & facts -> pilot gate (`cover + densest slide + hero data slide`) -> `--auto-fit` -> full deck -> single batch visual fix -> final build.
- **Flagship Track (`--track flagship`, 6–18+ slides):** Follow `references/flagship-comp.md` + artifact-gated **S0–S8** workflow below.

## 2. Artifact-Gated S0–S8 Workflow

Each planning gate writes its small file before moving on:
- **S0 Source Digest:** write `.deckcraft/plan/brief.md` (audience, ask, `readingMode`, `format`, `lang`) + `facts.json` (every metric + source).
- **S1 Storyline:** write `storyline.md` (SCQA / Pyramid spine). Pass **Ghost Deck Test** (headlines alone read as a coherent memo) and **Noun-Swap Test** (`h2.dc-title` states a verdict, not a generic label).
- **S2 Content Plan:** write `deck.plan.json` setting each slide's `role`, `densityTier` (`sculptural` -> `deep-dossier` / `sheet`), `scaleToken` (`T1..T6`), `archetype`, and 10-second `skim` summary, then run `deckcraft blueprint --plan .deckcraft/plan/deck.plan.json --lang <en|ru> --json` to select non-repeating `DGS-1` patterns (`84` layouts, `DMI <= 35`).
- **S3 Art Direction:** run `deckcraft inspire --brief .deckcraft/plan/brief.md --reading <mode> --register <reg> --lang <en|ru> --json`, compare the 3 shuffled directions in `direction.md`, pick 1 cohesive visual world (`--world <id>`), and run `deckcraft fonts sync --world <id>` if needed. Load `references/visual-worlds.md`, `references/gridcraft.md` & `references/visual-craft.md`.
- **S4 Init & Visual Assets:**
  ```bash
  deckcraft init <dir> --world <world-id> --format <16x9|a4> --reading <present|hybrid|read> --lang <en|ru>
  ```
  *(Generates `deck.config.json` + starter `slides/*.html`. Keep custom CSS rules inside each slide's `<style>` block or theme CSS so `--slides 1,2,3` subset pilot builds remain self-contained.)*
  - Declare bespoke covers/hero renders in `assets/manifest.json` (use crisp monochrome vector icons from `dossier.js` for dense analytical cards — never AI clipart).
  - Run `deckcraft assets plan --json`, generate imagery if needed (`references/assets-workflow.md`), then run `deckcraft assets cutout <image> --out <abs.png> --trim`.
- **S5 Author Slides & Auto-Fit Copyfit (`deckcraft fit` / `--auto-fit`):** Load `references/charts-3d-ascii.md`, `references/story-and-density.md` & `references/gridcraft.md`.
  - Compose slides on the borderless `.dc-field` / `.dc-grid` (`12 × 120 / 32`) grid using `data-scale="T1".."T6"` (even px `>= 18px`; NEVER hardcode inline `style="font-size: 18px"` on body text), `[data-stretch="chart"]` / `[data-stretch="rows"]`, `.dc-rail-bottom`, `1px` `.dc-guide-*` hairlines, and native `<dc-*>` components. Never use `margin-top: auto` to detach a bottom strip across an empty canyon.
  - Inside `<script type="application/json">` payloads (`<dc-table>`, `<dc-chart>`, `<dc-findings-grid>`), write literal `>` / `<` characters rather than `&gt;` / `&lt;`.
  - Use `--auto-fit` during build (or `deckcraft fit --apply --json`) to automatically optimize `data-scale="T1".."T6"`, stretch tables/charts/findings grids, tune `.dc-field` row gaps, and rebalance unbalanced `[data-span]` column splits against live Chromium geometry. Opt out per slide with `data-autofit="off"`.
- **S6 Pilot Gate:** Build `cover + densest slide + primary data slide` first (`deckcraft build --slides 1,2,3 --auto-fit --target pdf,pptx --qa --sheet --grid-overlay`), then inspect `contact-sheet-320.png`, `contact-sheet.png`, and `contact-sheet-grid.png`.
- **S7 Full Build & Strict Physical QA (`--auto-fit --qa --sheet --grid-overlay --verify-pptx`):** Load `references/export-and-qa.md`.
  ```bash
  deckcraft build --auto-fit --target web,pdf,pptx --qa --sheet --grid-overlay --verify-pptx
  ```
  Must pass **all 5 physical legibility invariants**, **anti-void, shape & craft gates** (`accent-stripe-slop`, `shape-overlap`, `radius-language-drift`, `bottom-canyon`, `work-empty-rect`, `interior-canyon`, `ragged-bottom`, `slice-imbalance`, `gridline-drift`, `type-scale-underfill`, `boxed-slop`, `container-dead-void`, `closing-board`), **`variety-lint`** (DOM geometric entropy, `DMI <= 35`, zero adjacent visual clones), **`brand-chrome-guard`**, and per-slide **`ooxml-lint`**.
- **S8 Triple Visual Inspection & Clean Handoff:** Open `.deckcraft/preview/contact-sheet-320.png` (squint test), `contact-sheet.png` (1280px reading test), `contact-sheet-grid.png` (gridlines & red void box audit), and `pptx-verify/chrome-vs-pptx-diff.png` via `read_file`. Fix defects in **one batch** (max 2 passes). Deliver from `output/` with clean `blank` metadata unless `--meta-profile brand` is explicitly requested.

## 3. On-Demand References

| Topic | File |
|---|---|
| 24 Visual Worlds, `dna` overrides & 7 guardrails | `references/visual-worlds.md` |
| 84 compressed `DGS-1` patterns & `DMI` cadence grammar | `references/pattern-catalog.dgs.md` |
| `inspire`, `blueprint`, `variety-lint`, `ingest` & `fonts sync` | `references/library-and-ingest.md` |
| 12-col modular grid, psychology, `T1..T6` scale & 10 archetypes | `references/gridcraft.md` |
| Smart Editorial Spectrum, density tiers, copyfit & micro-typography | `references/story-and-density.md` |
| Surface ladder L0/L1, visual craft & refined anti-slop | `references/visual-craft.md` |
| Editorial & analytical archetypes & blueprints | `references/editorial-archetypes.md` |
| `<fx-*>` & `<dc-*>` components HTML/JSON API | `references/charts-3d-ascii.md` |
| AI asset workflow & RGBA cutouts | `references/assets-workflow.md` |
| Web/PDF/PPTX exports, `--meta-profile`, `--auto-fit` & dual-scale QA | `references/export-and-qa.md` |
| 3-anchor comp-led workflow for flagship decks | `references/flagship-comp.md` |
