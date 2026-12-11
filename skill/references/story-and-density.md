# Story, Smart Editorial Spectrum & Micro-Typography

## 1. Narrative Spine & Claim Headlines
- **Ghost Deck Test:** Reading all slide headlines in sequence must read like a clear, complete executive narrative.
- **Noun-Swap Test:** On analytical slides (`chart-split`, `table-editorial`, `split-65-35`), `h2.dc-title` must state a concrete conclusion with numbers or mechanism rather than a generic topic label (e.g., avoid `"Market Overview"`).
- **Exception for Synthesis Grids:** Dense overview/dossier grids (`rail-module-grid`, `numbered-findings`, `idea-card`) may use a clean structural title (`"Ten Architecture Conclusions"`, `"Ecosystem Partner Matrix"`) **only** when a prominent top KPI verdict or `<strong>` scan anchors carry the takeaway directly below.

## 2. Smart Editorial Spectrum (Zero Arbitrary Word Caps)
Words per slide depend on `readingMode` + slide role (`data-density`), NEVER an arbitrary global script cutoff. Dense analytical slides (`450–650` words) read smoothly when structured cleanly with dual-layer bold scan anchors.

| Tier (`data-density`) | Words Guide | Default `data-scale` | Min Body (`144 px/in`) | Max Void (`bottomGap` / `ragged`) | Typical Role & Archetype |
|---|---:|---|---:|---:|---|
| `sculptural` | 15–80 | `T5–T6` (`26–28px`) | `20px` (10pt) | exempt (cover/divider/message) | Covers (`A1`), section dividers, hero statements |
| `editorial` | 80–220 | `T4–T5` (`24–26px`) | `18px` (9pt) | `<= 48px` / `<= 24px` | `<dc-kpi-strip>` (`A5`), stretched `<dc-chart>` (`A2`/`A10`) |
| `structured` | 180–380 | `T3–T4` (`22–24px`) | `18px` (9pt) | `<= 48px` / `<= 24px` | `A4` open-matrix, `A6` timeline, `A7` scenarios, `A9` `2×5` |
| `dossier` | 320–500 | `T2` (`20px`) | `18px` (9pt) | `<= 48px` / `<= 24px` | `A8` `<dc-dossier-split>` + `<dc-row-dossier>` |
| `deep-dossier` | 450–650 | `T1` (`18px`) | `18px` (9pt) | `<= 48px` / `<= 24px` | `A8`/`A4` `<dc-card-matrix>` |
| `sheet` | 400–850 | `T1–T2` (`18–20px`) | `18px` (9pt) | `<= 5% workH` | A4 Portrait executive one-pager (`--format a4`) |

**Hard floor (NOT default target):** Working body prose is NEVER `< 18px` (`9pt`), and ALL font sizes should use even px so `1 CSS px = 0.5 pt` exports cleanly. Leaving `< 280w` slides at `18px` triggers `[type-scale-underfill]` — scale up via `data-scale="T2".."T6"` or run `--auto-fit`!
`[data-role="footnote"]` / `.dc-footer` defaults to `>= 16px` (`>= 18px` if a custom brand pack sets `pptx.minFontSizePt: 9`).

## 3. Four Invariants of Effortless Reading
1. **10/90 Dual-Layer Skim:** On `structured`, `dossier`, `deep-dossier`, and `sheet` slides (`>= 220w`), mark 1–2 meaningful phrases per block with `<strong>` (target 8–22% of prose words). Passing the **Bold-Only Skim Test** means reading only headings + `<strong>` phrases communicates the core insight in 10 seconds while full fluent prose supports 90-second deep reading. Note that `density.css` inherits `strong` color (`color: inherit;`) so light text inside dark or accent cards stays crisp.
2. **Sibling Text-Parity Protocol (`<= ±1` line):**
   - Estimate characters per line before writing: `CPL = floor(W / (F * 0.53))` (`0.56` for narrow `< 360px` columns). Target band: `[(L - 0.75)*CPL .. (L - 0.15)*CPL]`.
   - Never mix 5 lines in Card A with 1 line + dead white void in Card B.
   - Fix drift in order: enrich short sibling with concrete mechanism/metric, tighten verbose sibling without telegraphic fragments, or mark intentional asymmetry with `data-parity-group="free"`.
3. **Synchronized Baselines:** Horizontal rules inside rows (`[data-sync-line="footer"]` in `<dc-card-matrix sync-footer="true">`) must snap to the same Y coordinate across every card in a row (`delta <= 2.5px`).
4. **Max 4 Visual Hierarchy Levels:** Slide claim title -> Module heading -> Body prose with `<strong>` anchors -> Source/Footer metadata. Never stack kickers + badges + subtitles inside dense cards.

## 4. Auto-Fit & Copyfit Workflow (`--auto-fit` / `deckcraft fit`)
1. Run `node engine/cli.mjs fit <dir> --json` to inspect visual lines (`ok` / `trim -N words` / `extend +N words`) and clipping.
2. Run `node engine/cli.mjs build <dir> --auto-fit --target web,pdf,pptx --qa --sheet --verify-pptx` (or `--auto-fit=write` to persist changes to source slide HTML) to automatically:
   - Step `data-scale="T1".."T6"` up on underfilled slides or down on overflowing slides;
   - Enable `data-stretch="rows"` on `<dc-table>`, `data-stretch="chart"` on `<dc-chart>`, and `data-autofit-stretch="findings"` on `<dc-findings-grid>`;
   - Balance uneven 12-column `[data-span]` splits (`8:4` -> `7:5`) when adjacent columns drift at the bottom.

## 5. Typography & Locale Conventions
- **Numbers & Units:** Apply `class="tabular"` (`font-variant-numeric: tabular-nums`) on KPIs, indices, and table metrics. When `<html lang="en">` is active in `deck.config.json`, `<dc-chart>` formats decimals with `.` automatically (`ruLocale` auto-detected from `lang`).
- **Russian / Cyrillic Micro-Typography (when `lang: "ru"` or `brand.typography.banEmDash: true`):**
  - Strictly avoid `—` (U+2014 em-dash) and straight `"..."` quotes around Cyrillic; use en-dash `–` and guillemets `«...»`.
- **Clean Prose:** Keep executive prose direct and concrete; avoid filler transitions and telegraphic truncation stubs.
