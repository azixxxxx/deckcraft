# Declarative FX, Analytical & Typed Data Components

All components auto-register via `engine/components/register.js` (`charts.js` + `dossier.js`) and export deterministically to **Web**, **Vector PDF**, and **Native Editable PPTX** (shapes, `<a:tbl>`, `<c:chart>`, rich text runs).

Note: Inside `<script type="application/json">` payloads, always write literal `>` / `<` characters rather than `&gt;` / `&lt;`. Every string property supports inline `**bold**` markers converted cleanly into `<strong>` anchors.

## 1. Visual FX Components (`<fx-*>`)
- **`<fx-ascii>`**: singleton WebGL2/Three.js G-buffer or image ASCII (`mode="3d|image|field"`, `preset="torus-knot|glass-prism|icosa-core|orbital-rings|wave-lattice"`, `charset="edge|tech|braille|blocks"`, `cell="20"`).
- **`<fx-3d-stage>`**: PBR 3D canvas (`preset`, `material="glass|chrome|obsidian|ruby|emerald"`, `post="none|ascii"`, `seed`, `t`). Note: in WebGL2 showcase mode, set static snapshot or animation frame cleanly (`prefers` deterministic initial angle for PDF/PPTX capture).
- **`<fx-dither>`**: `algo="bayer8|atkinson|halftone"`, `src`, `scale`, `fg`, `bg`, `accent`.
- **`<fx-shader-bg>`** & **`<fx-glass>`**: `<fx-shader-bg>` is automatically positioned as a full-slide ambient backdrop (`inset: 0`, `z-index: 0`; ensure custom ambient layers use `[data-bg-layer]` + `overflow: hidden` and `[data-bg-surface="allow"]` on the `<section class="dc-slide">`). `<fx-glass>` on `liquid-glass` uses light frosted planes (`tone="light" variant="frosted|prism"`); child `.dc-glass-plane` text stays editable in PPTX.
- **`<fx-vector>`**: `preset="reticle|iso-grid|orbit|waves"` -> exports PNG fallback + `<asvg:svgBlip>`.

## 2. Typed Table (`<dc-table variant="editorial">`) -> Native `<a:tbl>`
Supports `**bold**` markdown inside strings AND rich cell objects `{ "text": "...", "bold": true, "href": "https://..." }`:
```html
<dc-table variant="editorial" data-stretch="rows" style="width: 100%;">
  <script type="application/json">
    {
      "variant": "editorial",
      "columns": [
        { "key": "segment", "label": "Segment", "width": "24%", "bold": true },
        { "key": "metrics", "label": "2026–2030 Benchmark", "width": "38%" },
        { "key": "implication", "label": "Operating Implication", "width": "38%" }
      ],
      "focusRows": [1],
      "rows": [
        {
          "segment": "Utility Co-Located Storage",
          "metrics": "**2.4 GWh** pipeline across 6 grids",
          "implication": { "text": "Grid-connection SLA review", "href": "https://example.org/sla" }
        }
      ]
    }
  </script>
</dc-table>
```

## 3. Typed Native Charts (`<dc-chart>`) -> Native `<c:chart>`
Supports `"type"`: `"bar"` | `"bar-horizontal"` | `"line"` | `"stacked-bar"` | `"stacked-100"` | `"waterfall"` | `"donut"`. Number formatting automatically adapts to `config.lang` (`"."` for `en`, `","` for `ru`, or override explicitly via `"ruLocale": false|true`), and defaults pure integer series cleanly to integer formatting (`"format": "int"` / `"decimals": 0|1`). Supports `"highlightIndices": [3]`, `"showLegend": true|false`, and explicit `"color": "#..."` on each series object (Chrome SVG, Legend, and PPTX share the exact same palette order: `line` starts with `[accent, accent2, chartBase]`; bars/stacked use `[chartBase, accent2, accent]`).
```html
<dc-chart data-stretch="chart" style="width: 100%; height: 100%;">
  <script type="application/json">
    {
      "type": "waterfall",
      "title": "Operating Profit EBIT Bridge, $M",
      "unit": "$M",
      "categories": ["Base", "Core Relays", "Cloud Edge", "OpEx", "2030 EBIT"],
      "series": [{ "name": "Bridge", "values": [5.0, 18.2, 12.4, -10.4, 25.2], "totals": [0, 4] }]
    }
  </script>
</dc-chart>
```

## 4. Analytical & Dossier Components (`engine/components/dossier.js`)
Every string field parses `**bold**` into `<strong>` for dual-layer 10s/90s readability and emits native PPTX shapes + text boxes (`data-valign`, `[data-flow]` copyfit):

- **`<dc-kpi-strip>`**:
  - `variant`: `"hero-columns"` | `"meta-strip"` | `"quadrant-glow"`
  - `hero-columns` JSON: `{ "hero": { "value": "82%", "caption": "..." }, "columns": [{ "value": "...", "label": "...", "desc": "...", "confidence": 1 }] }`
  - `meta-strip` / `quadrant-glow` JSON: `{ "items": [{ "label": "...", "value": "...", "note": "...", "accent": true }] }`
- **`<dc-findings-grid>`**:
  - `variant`: `"dual-layer-2col"` | `"hairline-top"` | `"numbered-rail"`
  - Attributes: optional `cols="2|3"`, optional `data-autofit-stretch="findings"` (applies vertical flex row stretching on `dual-layer-2col`)
  - JSON: `{ "variant": "dual-layer-2col", "items": [{ "num": "1", "title": "Short Verdict:", "body": "**Anchor:** concise evidence...", "lines": "3" }] }` *(use `**bold**` Markdown in JSON — raw HTML tags like `<strong>` are escaped!)*
- **`<dc-dossier-split rail="28%">`**:
  - JSON child for rail: `{ "kicker": "...", "title": "...", "paragraphs": ["..."], "bullets": ["..."], "summary": "..." }` (or pass `<div slot="rail">...</div>`) plus right slotted DOM (`<dc-card-matrix>`, `<dc-row-dossier>`, `<dc-table>`).
- **`<dc-card-matrix cols="3" rows="2" sync-footer="true">`**:
  - JSON: `{ "items": [{ "icon": "network|layers|cpu|briefcase|shield|compass|chart|globe|bolt|database|scale|target", "title": "...", "body": "**Lead:** 5–7 lines...", "bodyLines": "6-8", "footer": "..." }] }`
- **`<dc-row-dossier>`**:
  - JSON: `{ "rows": [{ "badge": "TIER 1", "brand": "Name", "logoName": "optional-pack-logo", "summary": "...", "detail": "**Mechanism:** ...", "summaryLines": "3", "detailLines": "3" }] }`
- **`<dc-proportion-bar>`**:
  - JSON: `{ "totalLabel": "...", "totalValue": "...", "totalNote": "...", "segments": [{ "label": "...", "value": "...", "share": 42, "sub": "...", "accent": true }] }` *(keep segment shares `>= 10%` or merge micro-slices so labels do not wrap narrowly)*
- **`<dc-scenario-range>`**:
  - `variant`: `"hero"` | `"table-list"` | `"compact"`
  - JSON: `{ "zeroLine": true, "rows": [{ "label": "...", "low": -12, "lowLabel": "-$12M", "base": 24, "baseLabel": "+$24M", "high": 48, "highLabel": "+$48M", "accentBase": true }] }`
- **`<dc-formula-chain>`**:
  - JSON: `{ "title": "...", "subtitle": "...", "terms": [{ "op": "+", "val": "$18.2M", "label": "...", "basis": "...", "href": "https://..." }], "result": { "op": "=", "val": "$25.2M", "label": "...", "basis": "...", "accent": true } }`
