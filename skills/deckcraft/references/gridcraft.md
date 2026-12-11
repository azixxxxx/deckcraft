# DeckCraft Gridcraft: 12-Column Modular Grid, Visual Psychology & Zero Voids

Every slide sits on a mathematically exact, borderless-by-default modular grid (`12` horizontal columns × responsive vertical row bands). Do NOT turn slides into noisy boxed grids or chaotic uneven bento tiles. Align elements with `1px solid` CSS borders (exportable to native PPTX shapes; NEVER use `::before`/`::after` for structural gridlines) and match typographic scale to text volume so `workH` fills organically with zero awkward voids.

---

## 1. Perceptual Visual Psychology Rules (`1920×1080` Stage)

| Principle | Execution Rule on Slide |
|---|---|
| **Gutenberg Diagram** | Attention finishes bottom-right (terminal area). Empty space in bottom-right reads as an unfinished slide; anchor a synthesis takeaway, decision rail, or final metric there. |
| **F-Pattern (`>= 200w`)** | Align left edges of modules on identical `X` column gridlines and align headings on shared `Y` row baselines so eye scanning glides straight down. |
| **Z-Pattern (sparse / KPI / cover)** | Occupy corners purposefully: Title (top-left) -> Hero metric/visual (right) -> KPI strip (bottom-left) -> Decision/synthesis (bottom-right). Center whitespace may breathe around heroes. |
| **Proximity Hierarchy** | Keep spacing strictly monotonic: inside module `8–16px` < between modules `24–32px` < between horizontal bands `32–48px`. A `150px+` canyon severs content from its footer. |
| **Common Axis > Common Region** | Boxes (`border` + fill) are the loudest grouping cue and produce boxed-slop when overused. Prefer shared `X/Y` gridlines + `1px` hairlines (`<= 1` translucent glass/matte panel level, zero box-in-box). |
| **Figure vs Ground** | When empty space spans more than ~2 column modules (`>= 18%` of `workArea`), the void itself becomes a competing shape ("nothing"). Intentional whitespace always frames a larger figure (`air/figure = 0.25..1.0`). |
| **Optical Center** | True visual balance requires mass to anchor cleanly down to the bottom rail above the footer; content stopping at 70% height makes the slide float upward. |

---

## 2. Exact Grid Geometry (`12 × 120 / 32`)

Working width on `1920×1080` with `64px` outer margins = `1792px` = **`12 × 120px + 11 × 32px`** (exact integer columns, zero subpixel rounding).

| Ratio (`[data-span]`) | Pixel Widths (16:9) | Primary Use Case |
|---|---|---|
| `12` | `1792` | Full-width table, timeline, or `.dc-rail-bottom` decision strip |
| `8 : 4` | `1184 \| 576` | Rule of thirds (`66.7%`): Hero chart/table + structured insight rail |
| `7 : 5` | `1064 \| 696` | Modular golden ratio (`59.4%`): Narrative/table + visual/KPI proof |
| `5 : 7` | `696 \| 1064` | Mirrored: Visual object / thesis rail left, structured rows right |
| `6 : 6` | `880 \| 880` | Scenario comparison or 2×5 findings ledger |
| `4 : 4 : 4` | `576 × 3` | Open matrix of 3 pillars, 3 scaling waves, or 3 scenarios |
| `3 : 9` | `424 \| 1336` | Narrow synthesis rail + deep operator row dossier |
| `3 : 3 : 3 : 3` | `424 × 4` | Top KPI strip or 4 roadmap phases |

### Safe Work Bounds, A4 Portrait & CSS Utility Classes
- **Standard 16:9 (`1920×1080`):** default padding `54px 64px`; with `standard` chrome `padding: 96px 64px 54px 64px` (clears top running header `y2=80px` with `16px` margin); with `az` bottom-nav chrome `padding: 38px 64px 96px 64px`.
- **A4 Portrait (`a4`, `1191×1684` at `144 px/in`):** `workW = 1087px` with `data-density="sheet"` (`padding: 44px 52px`); use multi-row inline `grid-template-rows` on `.dc-field` when composing 3–4 vertical bands on A4 sheets.
- **Vertical band classes on `.dc-field` (`grid-template-columns: repeat(12, minmax(0, 1fr))`):**
  - default `.dc-field` (`minmax(0, 1fr) auto` — pair main band + `.dc-rail-bottom`),
  - `.dc-field--full` (`minmax(0, 1fr)` — use whenever there is NO bottom rail),
  - `.dc-field--rows-2`, `.dc-field--62-38`, `.dc-field--68-32`, `.dc-field--32-68`,
  - `.dc-field--auto-fill` (`auto minmax(0, 1fr)`), `.dc-field--auto-fill-auto` (`auto minmax(0, 1fr) auto`).
- **Built-in structural helpers (`engine/stage/base.css`):**
  - `.dc-header--ruled`, `.dc-eyebrow`, `.dc-kpi-num` (`var(--dc-kpi-size)`),
  - `.dc-rail-bottom` (full-span `border-top` bottom synthesis strip), `.dc-guide-v` (`border-left` divider + `padding-left: 24px`), `.dc-guide-top`,
  - `.dc-track-stack` (`gap: var(--dc-grid-gap)` flex column), `.dc-hairline-stack` (`border-top` vertical stack), `.dc-hairline-cols`, `.dc-kpi-rail`.
- Explicit 12×8 / 12×12 coordinate mode: `<div class="dc-grid" data-cols="12" data-rows="8">` with `.dc-zone[data-col][data-col-span][data-row][data-row-span]`.

---

## 3. Intentional Air vs Defective Void (QA Enforced)

| Defect Code | Definition & Threshold (`H = workH`) |
|---|---|
| `bottom-canyon` | Empty gap from lowest content ink to bottom work boundary (`G`): **WARN** `>= max(48px, 6.5% H)`, **ERROR** `>= max(88px, 11.5% H)`. |
| `work-empty-rect` | Largest contiguous empty rectangle strictly inside `workArea` (`>= 20% W × 10% H`): **WARN** `>= 12%`, **ERROR** `>= 18%`. |
| `interior-canyon` | Full-width blank horizontal strip inside content (e.g. `margin-top: auto` detached footer): **WARN** `> 56px`, **ERROR** `> 80px`. |
| `ragged-bottom` / `slice-imbalance` | Adjacent column bottoms uneven (`D`): **WARN** `>= max(56px, 7.5% H)`, **ERROR** `>= max(96px, 12.5% H)`. |
| `gridline-drift` | Grid zone edge drift vs mathematical track (`d`): `<= 2px` pass, `2–6px` **WARN**, `> 6px` **ERROR**. |
| `type-scale-underfill` | Body `<= 18px` on `< 280w` slide leaving `>= 72px` bottom void or `>= 15%` dead zone -> **ERROR** (upgrade `data-scale`). |
| `boxed-slop` | `> 6` full 4-bordered boxes OR `>= 3` distinct card fills with `> 24px` height drift -> **ERROR**. |
| `accent-stripe-slop` | Curved single-sided border (`>= 2px` on `radius >= 4`), `border-left/right >= 2.4px` on cards/cells, or `>= 2px` top stripe on filled card -> **ERROR**. |
| `shape-overlap` | Any non-ancestor shape-vs-shape, text-vs-shape, text-vs-text, or grid/flex child overflow into sibling track -> **ERROR**. |
| `radius-language-drift` | Half-rounded corners (`0 16px 16px 0`), OR sharp `0px` panels/highlighted table rows inside a rounded deck -> **ERROR**. |
| `closing-board` | `closing` slides containing tables, charts, `>= 3` cards/KPIs, `>= 2` finding rows, or `>= 100w` are **enforced** by all anti-void gates (`data-closing-layout="board"`). |

*Intentional pauses:* Wrap a deliberate architectural whitespace column with `data-editorial-pause data-pause-reason="..."` so only that explicit pause zone is excluded from void detection while the content column stays strictly balanced.

---

## 4. Optical Type Scale (`data-scale="T1".."T6"`) & 3-Step Auto-Fit Fix Order

Every font size MUST be an **even px >= 18px** (`18, 20, 22, 24, 26, 28...`) so `1 CSS px = 0.5 pt` maps to exact integer pt in PowerPoint! **Never hardcode inline `style="font-size: 18px"` on body paragraphs — set `data-scale="T1".."T6"` on `<section class="dc-slide">` (or enable `--auto-fit`).**

| Step | Body / LH | Lead | Title | KPI (`--dc-kpi-size`) | Card Pad |
|---|---:|---:|---:|---:|---|
| `T1` | `18 / 24` | `20` | `34` | `48` | `16px 20px` |
| `T2` | `20 / 28` | `22` | `36` | `56` | `20px 24px` |
| `T3` | `22 / 30` | `24` | `40` | `64` | `24px 28px` |
| `T4` | `24 / 32` | `28` | `44` | `80` | `28px 32px` |
| `T5` | `26 / 36` | `30` | `48` | `96` | `32px 36px` |
| `T6` | `28 / 38` | `34` | `56` | `112` | `36px 40px` |

### Starting Scale Matrix (Words × Text Columns)
- `<= 120w`: 1–2 cols -> `T6` | 3 cols -> `T5` | 4+ cols -> `T4`
- `120–180w`: 1–2 cols -> `T5` | 3 cols -> `T4` | 4+ cols -> `T3`
- `180–260w`: 1–2 cols -> `T4` | 3 cols -> `T3` | 4+ cols -> `T3`
- `260–340w`: 1–2 cols -> `T3` | 3–4+ cols -> `T2`
- `340–450w`: 1–3 cols -> `T2` | 4+ cols -> `T1`
- `450–650w`: `T1` (multi-column dossier only)

### Strict 3-Step Fix Order (`--auto-fit` automates Steps 1–2 + column track balance)
1. **Step 1 — Raise / Relieve Optical Scale:** Upgrade `data-scale` (`T2 -> T3 -> T4...`) until clipping or `CPL < 32` (or downstep cleanly when content overflows).
2. **Step 2 — Stretch Visuals & Rebalance Tracks:** Use `[data-stretch="chart"]` on `<dc-chart>`, `data-stretch="rows"` on `<dc-table>`, `[data-autofit-stretch="findings"]` on `<dc-findings-grid>`, tune `.dc-field` row gaps, and balance uneven `[data-span]` splits (`8:4` -> `7:5`).
3. **Step 3 — Functional Lower Rail (`.dc-rail-bottom`) or Archetype Switch:** Add a purposeful `96–120px` synthesis/decision rail carrying net-new conclusion metrics (`border-top: 1px solid var(--dc-guide)`). Never fill height by stretching empty card bottoms, `justify-content: center`, or `space-between` across large gaps.

---

## 5. 10 Spatial Archetypes (`A1..A10`)

| ID | Archetype | Tracks & Spans | Mechanism Preventing Voids |
|---|---|---|---|
| `A1` | `cover-hero` | `7` text : `5` visual object | Visual spans full height; headline/KPI strip anchors lower-left Z corner |
| `A2` | `chart-lead` | `8` `[data-stretch="chart"]` : `4` `.dc-track-stack` | Chart fills `1fr`; right insight rows share vertical height via `repeat(n, minmax(0,1fr))` |
| `A3` | `table-synthesis` | `8` `[data-stretch="rows"]` : `4` synthesis (or `7:5`) | Table distributes rows vertically to bottom rail alongside KPI/chart column |
| `A4` | `open-matrix` | `4:4:4` or `3:3:3:3` + optional `.dc-rail-bottom` | Hairline column/row guides replace heavy boxed cards (`<= 1` translucent layer on glass/slate) |
| `A5` | `kpi-waterfall` | Top `3:3:3:3` KPIs (`auto`) + Bottom `8` chart : `4` drivers (`1fr`) | `.dc-field--auto-fill` pins KPI belt cleanly and lets chart + drivers expand to bottom rail |
| `A6` | `timeline-rail` | Top axis + `4:4:4` / `3:3:3:3` phases (`1fr`) + `.dc-rail-bottom` | Phase columns align at bottom directly above decision rail |
| `A7` | `scenario-compare` | `6:6` or `4:4:4` row-aligned grid | Shared row tracks (`name / metric / bar / mechanism / risk`) guarantee flush column bottoms |
| `A8` | `rail-dossier` | `3:9` or `4:8` | Left tinted/slate narrative rail stretches `1fr`; right row stack (`repeat(n, 1fr)`) matches exact height |
| `A9` | `findings-ledger` | `6:6` `.dc-track-stack` + `.dc-rail-bottom` | Numbered conclusions distribute across both columns with `1px` rules down to mandate rail |
| `A10` | `object-narrative` | `5:7` or `4:8` | Full-height visual hero left; right `2×2` or stacked narrative modules align flush with image bottom |

---

## 6. Approved Surface Styles vs Anti-Preferences

- **Editorial Swiss / Constructivist Bauhaus:** Crisp paper/parchment L0 canvas paired with flat `0px`-corner geometric color-blocks (`>= 0px` consistently), `1px` structural hairlines (`dc-header--ruled`, `dc-guide-v`, `dc-guide-top`), zero drop shadows, and bold tabular typography.
- **Luminous Optical Glass:** Refractive translucent frosted panels (`<fx-glass tone="light">`) aligned strictly to outer band rails over subtle gradients (`data-bg-surface="allow"`), stretched charts, and consistent rounded radii (`14–24px`).
- **Spatial Dark / ASCII Brutalist:** Deep obsidian/OLED canvases (`#0B0E16` / `#07080B`) framing live `<fx-3d-stage>` / `<fx-ascii>` stages, `>= 4×` scale contrast on hero figures, and single luminous primary accents.
- **Strict Shape & Track Invariant (`[shape-overlap]`):** Every grid/flex child must contain its text and graphics strictly inside its own bounds with clean vertical clearance above sibling bands/rows.
- **BANNED ANTI-PREFERENCES:**
  1. **Swiss Boxed-Slop:** Heavy `1–2px` outlines around `> 6` cells crammed with small `<= 18px` body copy.
  2. **Chaotic Generic Bento:** Multi-colored unevenly sized tiles lacking shared baselines or leaving jagged bottom gaps.
  3. **Attached Accent Stripes & Mixed Radii:** Curved single-sided `border-left`/`border-top >= 2px` accent bars, sharp square table focus bars inside rounded decks, or half-rounded `0 16px 16px 0` panels.
