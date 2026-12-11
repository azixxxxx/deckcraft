# Visual Craft, Surface Ladder & Design Discipline

## 1. Exact Scale Math (`144 px/in`, `1 CSS px = 0.5 pt`)
Applies uniformly to BOTH stages (`16x9` = `1920×1080` = `13.333×7.5 in`; `a4-portrait` = `1191×1684` = `8.271×11.694 in`):
- Cover Display Title: `64–112 px` (`32–56 pt`)
- Slide Conclusion Title (`h2.dc-title`): `34–48 px` (`17–24 pt`; leave clear margin from any top-right corner logo safe zone when using a `brand.json` pack)
- Hero KPI Number: `96–136 px` (`48–68 pt` — maintain `>= 4×` scale contrast vs labels on `monument-kpi` slides)
- Body Copy / Table Cells (`9 pt` floor): **`>= 18 px`** set via `data-scale="T1".."T6"` (`T1: 18`, `T2: 20`, `T3: 22`, `T4: 24`, `T5: 26`, `T6: 28`; strictly even px -> exact integer pt). **Never pin slides at `18px` inline (`18px` is T1 for `>= 450w` slides only).**
- Source Footnotes (`data-role="footnote"`): `>= 16 px` general (`>= 18 px` when custom `brand.json` specifies `minFontSizePt: 9`)

## 2. Surface Ladder (`L0 / L1 / L2`), Matte Planes & Optical Glass
- **L0 (Canvas):** The slide background itself (`#F6F4EE` Swiss paper, `#F4EFE6` Bauhaus parchment, `#E7EDF8` liquid-glass gradient with `data-bg-surface="allow"`, `#0B0E16` spatial dark obsidian, or `#07080B` ASCII terminal black). Native `<dc-chart>` (`[data-stretch="chart"]`) and `<dc-table variant="editorial">` (`[data-stretch="rows"]`) sit directly on L0 using `1px` hairlines or inside open `.dc-field` grid zones (`A4`). Never wrap a single table or chart in a padded, empty rounded card (`redundant-wrapper-card`).
- **L1 (Translucent Matte, Optical Glass & Narrative Rails):**
  - On light canvases: `.dc-narrative-rail`, crisp flat geometric color-blocks (`0px` Bauhaus), or optical cropped-backdrop `<fx-glass tone="light">` (`backdrop-filter: blur(22px)`) over verified ambient surfaces (`data-bg-surface="allow"`).
  - On dark/slate canvases: clean `1px` hairline divisions OR subtle translucent matte panels (`rgba(255,255,255,0.06–0.09)`, `border: none`, zero noisy drop shadows).
- **L2 (Compact Pills & Status Tags):** Small KPI chips or square tags may anchor header strips or module labels; avoid empty box-in-box nesting.
- **Anti-Void Spatial Rules (Enforced strictly by `dom-lint` — see `references/gridcraft.md`):**
  - Never use `.dc-body--center` or `justify-content: center` on sparse content slides (`[bottom-canyon]` >= `88px` / `11.5%`, `[work-empty-rect]` >= `18%`, `[center-void-trap]`).
  - Never use `margin-top: auto` to pin a footer strip across an empty canyon (`[interior-canyon]` > `80px`).
  - Never use `justify-content: space-between` inside fixed-height cards wrapping 2–4 small blocks (`container-dead-void` & `space-between-void-trap`), and keep sibling columns bottom-aligned (`[ragged-bottom]` < `96px`).

## 3. Guided Reading Eye-Path (`1 -> 2 -> 3`) & Single-Focal-Accent
- **One Clear Path Per Slide:** Every slide leads cleanly (`1` Claim Headline -> `2` Primary Proof / Visual -> `3` Supporting Detail / Action). Vary visual compositions deliberately from slide to slide within a deck's shared pack language.
- **Single-Focal-Accent (`--dc-accent`):** Reserve saturated accent fill for the **one** dominant focal signal per slide (1 hero metric, 1 highlighted chart bar, 1 focus table row) paired with muted tonal structure.
- **Brand Chrome Purity (when using `brand.json`):** Leave corporate corner marks, running headers, and slide numbers to `assemble.mjs` (`data-slide-kind`, `data-section`, `data-next`). Never hand-code duplicate corner boxes or collide with safe zones.

## 4. Refined Anti-Slop Definition (Gridcraft vs Slop)
- **Slop Card Grid (BANNED):** `< 25` words per card, vague clichés, zero `<strong>` anchors, mixed low-craft clipart, wildly uneven heights, >48px empty bottom canyons, no shared baseline rule.
- **Swiss Boxed-Slop & Generic Bento (BANNED):** `> 6` heavy 4-bordered boxes OR `>= 3` chaotic box fill colors with ragged bottoms — rejected explicitly by `[boxed-slop]`.
- **Analytical Dossier & Open Matrix (`A4`/`A8`/`A9`, APPROVED):** Borderless `.dc-field` grid with `1px` hairlines OR cohesive single-radius panels + fluent prose + `<strong>` scan anchors + aligned bottoms down to `.dc-rail-bottom`.

## 5. Zero Attached Accent Stripes & Single Corner-Radius Grammar
- **Attached Accent Stripes Banned (`[accent-stripe-slop]`):** Never attach colored vertical or top accent stripes (`border-left: 3px solid ...`, `border-top: 2px solid ...`) to rounded cards, callout bars, or table highlight rows (`td:first-child`). Communicate emphasis cleanly through soft tonal fill elevation, uniform subtle `1px` full perimeter borders, typographic color hierarchy, or pill tags.
- **Single Corner-Radius Grammar Per Deck (`[radius-language-drift]`):** Keep corner geometry 100% consistent across slides 1..N:
  - *Rounded decks* (liquid glass, dark matte cards, rounded dossiers): every card, callout strip, and `<dc-table>` highlight row end-cap shares cohesive soft corners (`10–24px`). NEVER inject sharp `0px` square boxes or asymmetric half-rounded hacks (`0 16px 16px 0`).
  - *Pure rectangular Bauhaus / Swiss decks*: every structural box uses sharp `0px` corners with zero rounded card intrusion (small circular step counters <= 40px remain exempt).
- **Zero Text/Shape Overlaps (`[shape-overlap]`):** Every grid/flex child must fit strictly inside its track with clean clearance above sibling strips and neighbor cards; never rely on opaque sibling backgrounds to hide overflowing copy.

## 6. Vector Assets, Icons & Visual Inspection
- Use clean SVG monochrome icons in `<dc-card-matrix>` or inline SVG geometry (`0` raw text inside branding SVGs), WebGL2 `<fx-3d-stage>` / `<fx-ascii>` for showcases, and generated PNG cutouts (`deckcraft assets cutout`) for bespoke hero imagery.
- Inspect every `.deckcraft/preview/contact-sheet-320.png`, `.deckcraft/preview/contact-sheet.png`, and `pptx-verify/chrome-vs-pptx-diff.png` via `read_file`.
