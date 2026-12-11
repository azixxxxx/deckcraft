# Export Targets, Metadata Profiles, Auto-Fit & Physical QA

## 1. Stage Formats & CLI Flags
- `--format 16x9` (default): `1920×1080 px` = `13.333333×7.5 in` = exact `12192000×6858000` EMU (`144 px/in`, `1 CSS px = 0.5 pt`).
- `--format a4`: `1191×1684 px` = `8.270833×11.694444 in` portrait (`sheet` / one-pager mode).
- `--reading present|hybrid|read` & `--variant <name>` (when supported by active pack).
- `--auto-fit[=write|=off]`: automatically optimizes optical `data-scale`, stretches `<dc-table>` / `<dc-chart>` / `<dc-findings-grid>`, tunes `.dc-field` row gaps, and rebalances `[data-span]` splits inside Chromium before Web/PDF/PPTX export (`autoFit: true` enabled by default in `deckcraft init`). Opt out per slide via `data-autofit="off"`.
- `--meta-profile blank|brand`: default **`blank`** completely clears document properties, timestamps, and XMP streams in both PDF and PPTX. `--meta-profile brand` writes declarative creator metadata defined inside `packs/<brand>/brand.json -> metadata`.

## 2. Export Parity Mechanics (`compile once -> Web / PDF / PPTX`)
- **Single-source Chrome (`brand-chrome.mjs`):** `assemble.mjs` injects optional pack `brand.json` SVG marks, running headers, and bottom nav once before rendering; `--auto-fit` updates both live DOM and `assembled.slides` before `exportWeb`, `exportPdf`, and `extractSceneIR`, keeping all 3 outputs synchronized. Inline `.svg` assets remain vector in standalone Web HTML (`data:image/svg+xml`).
- **PPTX Fidelity (`scene-ir.mjs` + `export-pptx.mjs`):**
  - Brand marks register on `slideLayout` masters (`defineSlideMaster`, zero `spLocks`, shared media assets) with `<asvg:svgBlip>` + 3x `sharp` PNG fallback, while full-slide raster plates sit cleanly in `slide.background` (`<p:bg>`).
  - Deduplicated single-sided hairlines (`border-top`, `border-left`, `[data-sync-line="footer"]`, `.dc-guide-*`) and `data-shape="ellipse"` export as native OOXML vector shapes. Text inside `.dc-field`/`.dc-grid`/`.dc-zone` preserves exact grid width without `1.05x` inflation.
  - DOM-measured `<dc-table>` `colW`/`rowH` and DOM-measured `<dc-chart>` `headerIn`/`plotIn` transfer stretched bounds 1-to-1 into native `<a:tbl>` and `<c:chart>`. CSS `linear-gradient(...)` panels also transfer primary fill color cleanly into native PPTX shapes.
  - Line spacing (`lineSpacingPt`), `paraSpaceAfter`, `valign`, internal slide jumps (`data-slide-jump` -> `hyperlink: { slide }`), table cell URLs, theme fonts (zero fallback `Calibri`), and GDI font weights (`gdiFonts` mapping) are preserved end-to-end.

## 3. Copyfit & Strict Physical QA (`fit` + `--qa --sheet --grid-overlay --verify-pptx`)
- **Copyfit (`deckcraft fit [--slides 1-4] [--apply] --json`):** Measures exact visual lines via `Range.getClientRects()`, tests higher `data-scale` steps (`T1..T6`) without overflow or `CPL < 32`, emits `layoutSuggestions[]`, and applies `--auto-fit` patches when `--apply` is passed.
- **DOM Physical Linter (`dom-lint.mjs`):**
  - `text-visibility-clipping`: catches stage overflow AND hidden-overflow ancestor truncation (`scrollHeight > clientHeight` or rects clipped by parent box).
  - `optical-legibility`: enforces `>= 18px` body text, APCA contrast, no banned AI display fonts (`Inter`, `Space Grotesk`, `Playfair Display`, etc.).
  - `prose-wall-and-anchors`: rejects unstructured prose `> 260w` and dense slides (`>= 350w`) missing `<strong>` scan anchors; allows `500–650w` when structured cleanly (`dossier` / `deep-dossier`).
  - **Anti-Void, Shape & Grid Gates:** `accent-stripe-slop`, `shape-overlap` (surface collisions down to `ox > 1 && oy > 1`, text collisions, and grid/flex child track overflow), `radius-language-drift`, `bottom-canyon`, `work-empty-rect`, `interior-canyon`, `ragged-bottom` / `slice-imbalance`, `gridline-drift`, `type-scale-underfill`, `boxed-slop`, `inline-font-size`, `container-dead-void`, `space-between-void-trap`, `redundant-wrapper-card`, `footer-clearance`, `sync-footer-baseline`, and `closing-board` enforcement.
  - `brand-chrome-guard`: verifies SVG-only brand marks within `±2.5px`, blocks fake corner text, blocks content entering brand safe zones.
  - Typography: checks Cyrillic quotes/em-dash on `lang: "ru"` (or when `brand.typography.banEmDash: true`) and font-specific glyph exclusions (`brand.typography.banCjk`).
- **OOXML & PDF Linter (`ooxml-lint.mjs`):** per-slide `<a:tbl>` / `<c:chart>` count matching Scene IR, `<a:lnSpc>` verification, zero `Calibri`, integer font sizes & faux-bold policy from `brand.json`, `brand-ooxml-guard` (`svgBlip` + EMU safe-box check), metadata verification (`blank` vs brand profile).
- **Visual Diff & Grid Overlay (`--sheet --grid-overlay --verify-pptx`):** generates `contact-sheet-320.png` (squint test), `contact-sheet.png` (1280px reading sheet), `contact-sheet-grid.png` (12-column + guides + red void boxes), and LibreOffice conversion + side-by-side `chrome-vs-pptx-diff.png`. Always inspect sheets via `read_file`.
