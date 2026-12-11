<p align="center">
  <img src="assets/deckcraft-icon.png" alt="DeckCraft Icon" width="128" height="128" />
</p>

# DeckCraft

**Web-first presentation engine & cross-harness AI agent skill.** Author slides once on a fixed vector HTML/CSS/WebGL2/SVG stage (`1920x1080` 16:9 or `1191x1684` A4 Portrait at `144 px/in`) and compile deterministically to **standalone Web HTML**, **searchable Vector PDF**, and **Layered Editable PPTX** — complete with DOM-driven layout optimization (`--auto-fit`), physical anti-void QA, OOXML parity checks, and LibreOffice round-trip visual diffing.

## Why DeckCraft?

- **One Source of Truth -> Three Native Outputs:**
  - **Web:** Self-contained single-file interactive deck with keyboard/click navigation, slide-jump links, live WebGL2 3D/ASCII/shaders, and responsive viewport scaling.
  - **Vector PDF:** Exact `1:1` Chrome print export with selectable text, vector SVG crispness, and scrubbed metadata.
  - **Layered Editable PPTX:** Not screenshots pasted onto slides. Generates native PowerPoint textboxes, integer point typography (`1 CSS px = 0.5 pt`), native `<a:tbl>` tables with DOM-measured row heights, native `<c:chart>` editable charts (`bar`, `bar-horizontal`, `line`, `stacked-bar`, `stacked-100`, `waterfall`, `donut`), speaker notes, slide-jump hyperlinks, and scrubbed metadata (`--meta-profile blank` by default).
- **12-Column Modular Grid & Smart Editorial Spectrum:**
  - Exact integer grid (`12 x 120px + 11 x 32px = 1792px` working width on 16:9; `1087px` working width on A4 Portrait).
  - Independent axes for `readingMode` (`present` | `hybrid` | `read`), `visualRegister` (`showcase` | `pitch` | `boardroom`), and an even-px **Optical Scale Ladder (`T1`–`T6`)** so slides fill naturally with zero `margin-top: auto` canyons or clipped text.
- **Chromium-Backed `--auto-fit` Optimizer:**
  - Measures live DOM text rects, interior gaps, footer clearance, and sibling column bottoms inside headless Chromium; automatically tunes `data-scale="T1".."T6"`, enables stretch attributes on `<dc-table>` / `<dc-chart>` / `<dc-findings-grid>`, adjusts `.dc-field` row gaps, and rebalances two-column `[data-span]` splits.
- **Physical DOM + OOXML QA Gates:**
  - Enforces legible minimums (`>= 18px` body, `>= 16px` footnotes), APCA contrast checks, `accent-stripe-slop`, `boxed-slop`, `shape-overlap`, `radius-language-drift`, `bottom-canyon`, `interior-canyon`, `ragged-bottom`, and per-slide OOXML table/chart integrity.

---

## Showcase Gallery

All seven showcase decks below live in [`examples/showcase/`](examples/showcase) and were authored cold from [`skills/deckcraft/SKILL.md`](skills/deckcraft/SKILL.md), built across **Web + PDF + PPTX**, and verified with `--auto-fit --qa --sheet --grid-overlay --verify-pptx` (0 DOM/PDF/OOXML QA errors).

### 1. Spatial Dark 3D — Series B Keynote (`16x9`, `present` / `showcase`)
**Helios Orbital: Photonic LEO Data Relays** ([`examples/showcase/01-orbital-keynote`](examples/showcase/01-orbital-keynote)) — Interactive Three.js orbital geometry (`<fx-3d-stage>` + `<fx-shader-bg>`), quadrant KPI belt (`<dc-kpi-strip>`), unit BOM `<dc-formula-chain>`, native `<dc-chart>` & `<dc-table>`, and Series B allocation board.

![Helios Orbital Showcase Contact Sheet](examples/showcase/01-orbital-keynote/preview.png)

### 2. Editorial Swiss — Board Strategy Dossier (`16x9`, `read` / `boardroom`)
**Meridian Grid Partners: European Utility-Scale Storage Economics 2026–2032** ([`examples/showcase/02-meridian-dossier`](examples/showcase/02-meridian-dossier)) — Dense independent-reading IC dossier with bold dual-layer scan anchors, synced bottom columns, multi-series `<dc-chart type="stacked-bar">`, sovereign capex `<dc-table>`, and 10-rule `<dc-findings-grid variant="dual-layer-2col">`.

![Meridian Grid Dossier Contact Sheet](examples/showcase/02-meridian-dossier/preview.png)

### 3. Bauhaus Constructivist — Hybrid Architectural Monograph (`16x9`, `hybrid` / `pitch`)
**Kinetika Lab: Mass-Timber Modular Urban Housing** ([`examples/showcase/03-bauhaus-monograph`](examples/showcase/03-bauhaus-monograph)) — Strict `0px` geometric constructivism in primary color blocks, paired native carbon/schedule `<dc-chart>` plots, factory-vs-site `<dc-table>`, and modular bay grid.

![Kinetika Lab Bauhaus Monograph Contact Sheet](examples/showcase/03-bauhaus-monograph/preview.png)

### 4. ASCII Brutalist — Systems Architecture Talk (`16x9`, `present` / `showcase`)
**Kestrel DB: Zero-Copy Distributed Consensus & Sub-Millisecond Tail Latency** ([`examples/showcase/04-terminal-systems`](examples/showcase/04-terminal-systems)) — Live WebGL2 G-buffer ASCII shader cover (`<fx-ascii>`), kernel-bypass architecture diff, multi-series p99 `<dc-chart type="line">`, quorum `<dc-table>`, and horizontal compaction latency bar chart.

![Kestrel DB ASCII Brutalist Contact Sheet](examples/showcase/04-terminal-systems/preview.png)

### 5. Liquid Glass — A4 Portrait Executive Brief (`a4`, `read` / `pitch`)
**Veridian BioCompute: Clinical Enzyme Discovery Platform** ([`examples/showcase/05-veridian-onepager-a4`](examples/showcase/05-veridian-onepager-a4)) — Two-page vertical `1191x1684` A4 Portrait executive brief & architecture sheet combining frosted translucent `<fx-glass>` planes, hero KPI strip, native selectivity `<dc-chart>`, and 5-candidate assay benchmark `<dc-table>`.

![Veridian BioCompute A4 Portrait Showcase](examples/showcase/05-veridian-onepager-a4/preview.png)

### 6. Editorial Swiss — Industrial Engineering Operations (`16x9`, `present` / `boardroom`)
**NordSteel Pipeworks: FY 2026 Gas-Trunkline Mill Performance** ([`examples/showcase/06-nordsteel-swiss-ops`](examples/showcase/06-nordsteel-swiss-ops)) — Low-prose, numbers-first engineering deck authored in isolated cold start on the `editorial-swiss` light archive aesthetic (`412 kt` output, `Q1–Q4` OEE trajectory, `<dc-chart type="donut">` grade mix + 5-column NDT spec `<dc-table>`, `<dc-chart type="waterfall">` unit cost bridge, stacked defect telemetry, and 3-tranche capex board).

![NordSteel Swiss Engineering Operations Showcase](examples/showcase/06-nordsteel-swiss-ops/preview.png)

### 7. Spatial Dark — Precision Mill Telemetry (`16x9`, `present` / `boardroom`)
**NordSteel Pipeworks: FY 2026 Gas-Trunkline Mill Performance (Dark Telemetry)** ([`examples/showcase/07-nordsteel-dark-ops`](examples/showcase/07-nordsteel-dark-ops)) — Identical engineering dataset authored independently in isolated cold start using `spatial-dark-3d` obsidian-cobalt telemetry styling, precision SVG pipe cross-section cover graphic (`<asvg:svgBlip>` in PPTX), paired bar/line telemetry, cost bridge, defect matrix, and capex authorization table.

![NordSteel Dark Mill Telemetry Showcase](examples/showcase/07-nordsteel-dark-ops/preview.png)

---

## Built-In Design Packs & Extensible Brand Chrome

| Pack | Aesthetic | Key Components & Geometry |
|---|---|---|
| `editorial-swiss` | Crisp parchment paper, hairline rules | `PT Serif` + `Onest`, dense dossiers, open L0 hairlines |
| `spatial-dark-3d` | Obsidian (`#0B0E16`), cobalt & violet depth | `<fx-3d-stage>`, `<fx-shader-bg>`, glowing KPI rails |
| `bauhaus` | Dessau primary color blocking | `Unbounded` + `Onest`, strict `0px` square geometry |
| `ascii-brutalist` | Pitch OLED (`#07080B`), emerald accent (`#00E5A0`) | WebGL2 `<fx-ascii>` live terminal shaders |
| `liquid-glass` | Luminous gradient field & frosted depth | `<fx-glass>` translucent plates exported natively to PPTX |

Need corporate brand compliance? Drop a custom folder under `packs/<your-brand>/` with `world.tokens.json`, `theme.css`, `brand.json`, and vector SVGs (`0` `<text>` elements) to inject standardized running headers, slide numbers, logos (`<asvg:svgBlip>` + 3x PNG fallback), and metadata rules across Chrome, PDF, and PPTX `slideLayout` masters automatically.

---

## Quickstart

### Prerequisites
- **Node.js** `>= 20`
- **Google Chrome** or Playwright Chromium (for DOM layout, `--auto-fit`, WebGL2 snapshots, PDF, and PNG contact sheets)
- **LibreOffice (`soffice`)** + **Poppler (`pdftoppm`)** + **ImageMagick (`magick`)** *(optional, required only for `--verify-pptx` round-trip visual comparison)*

### Install Everywhere (Cross-Harness Plugins & Skills)

Install both the CLI engine (`@azixxxxx/deckcraft`) and the AI skill across Claude Code, Codex, Antigravity, Cursor, Gemini CLI, and OpenCode:

```bash
# Option A: Universal skill installer (Claude Code, Codex, Cursor, OpenCode, Antigravity)
npx skills add azixxxxx/deckcraft
npm install -g github:azixxxxx/deckcraft

# Option B: Claude Code Marketplace
/plugin marketplace add azixxxxx/deckcraft
/plugin install deckcraft@deckcraft

# Option C: Codex Plugin
codex plugin marketplace add azixxxxx/deckcraft

# Option D: Local clone & symlinks (links bin/deckcraft + all 5 agent skill folders)
git clone https://github.com/azixxxxx/deckcraft.git && cd deckcraft
npm install
node scripts/install.mjs
./bin/deckcraft doctor     # Verify Chrome, LibreOffice, fonts, and symlinks
```

*(Note: install the CLI from GitHub or `@azixxxxx/deckcraft`, not unscoped `npx deckcraft`.)*

### Initialize, Auto-Fit & Build a Deck

```bash
# Scaffold a 16:9 deck (use --format a4 for 1191x1684 vertical A4 portrait)
deckcraft init my-deck --pack editorial-swiss --format 16x9 --reading hybrid --lang en

# Run Chromium-backed layout fitting (pass --apply to write optimal attributes back to HTML)
deckcraft fit my-deck --apply

# Full build: Web HTML + Vector PDF + Layered PPTX + DOM/OOXML QA + Contact Sheets + LibreOffice diff
deckcraft build my-deck --auto-fit --target web,pdf,pptx --qa --sheet --grid-overlay --verify-pptx
```

### Run Automated Tests

```bash
npm test
```

Covers Scene IR extraction, PPTX `<a:tbl>` / `<c:chart>` / `<asvg:svgBlip>` generation, Web & A4 PDF dimensions, `--auto-fit` scale/stretch/span convergence, declarative `brand-chrome` guards, and 21 DOM & OOXML QA checks.

## Architecture

```text
bin/deckcraft                    Portable CLI shim
engine/
  cli.mjs                        CLI (init, fit, assets, qa, build, doctor)
  compiler/
    assemble.mjs                 Slide discovery, bundle JS/CSS, pack & brand loader
    auto-fit.mjs                 Chromium DOM optimizer (T1..T6, stretch, row-gap, [data-span])
    brand-chrome.mjs             Declarative cover/content headers, bottom nav, section tracking
    capture.mjs                  Cross-platform Chrome resolver & Playwright harness
    export-web.mjs               Single-file interactive Web HTML exporter
    export-pdf.mjs               Exact-size Vector PDF export + metadata scrubber
    export-pptx.mjs              Layered PPTX compiler (shapes, <a:tbl>, <c:chart>, svgBlip)
    scene-ir.mjs                 DOM-to-IR scene extractor (inches at 144 px/in)
    stage-spec.mjs               16x9 & A4 portrait stage definitions
  components/                    <dc-*> analytical widgets, <dc-chart>, <fx-3d/ascii/glass/shader>
  stage/                         Modular 12-col CSS grid, Optical Scale Ladder & live runtime
  qa/                            DOM lint (anti-void/APCA/overlap), copyfit, ooxml-lint, contact-sheet
packs/                           5 built-in open-source design packs
examples/showcase/               5 verified end-to-end showcase decks & preview sheets
skills/deckcraft/                  AI agent skill (SKILL.md, openai.yaml, references/)
.claude-plugin/                  Claude Code plugin & marketplace manifests
.codex-plugin/                   Codex plugin manifest (.agents/plugins/marketplace.json)
.cursor-plugin/                  Cursor plugin manifest
gemini-extension.json            Gemini CLI extension manifest
tests/                           Node test suite (node:test) with synthetic Nova brand fixture
```

## License

[MIT](LICENSE)
