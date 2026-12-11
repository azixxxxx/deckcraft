# Editorial & Analytical Slide Archetypes

Pick an explicit `data-archetype` + `data-topology` + `data-density` per slide instead of inventing ad-hoc rounded boxes.

| Archetype | Grid (`gridcraft.md`) | Tier / Scale | Native Component / Pattern | Capacity & Parity Rules |
|---|---|---|---|---|
| `hero-object` | `A1` / `A10` (`7:5`, `5:7`) | `sculptural` / `T5–T6` | Cover (`data-slide-kind="cover"`) or divider + 3D cutout / `<fx-3d-stage>` / `<fx-ascii>` | Visual fills height; title + lead + lower-left KPI strip |
| `monument-kpi` | `A5` (`3:3:3:3` + `8:4`) | `editorial` / `T4–T5` | `<dc-kpi-strip>` on `.dc-field--auto-fill` | `64–112px` hero figures + stretched lower chart/drivers |
| `share-bar-100` | `A3` / `A5` (`7:5`, `8:4`) | `structured` / `T3–T4` | `<dc-proportion-bar>` + `[data-stretch="rows"]` `<dc-table variant="editorial">` | Left summary stat + full-height stretched table rows |
| `scenario-scale` | `A7` (`6:6` / `4:4:4`) | `structured` / `T3–T4` | `.dc-grid` / `<dc-scenario-range>` + `<dc-formula-chain>` | Row-aligned tracks so scenario bottoms match strictly |
| `numbered-findings` | `A9` (`6:6` + `.dc-rail-bottom`) | `structured` / `T2–T4` | `.dc-field` (`6:6`) + `1px` `.dc-guide-top` or `<dc-findings-grid>` (`dual-layer-2col`) | Equal lines per conclusion (`±1` line) down to decision rail |
| `rail-operator-rows` | `A8` (`3:9` / `4:8`) | `dossier` / `T2–T3` | `.dc-field` (`3:9`) + `<dc-dossier-split>` + `<dc-row-dossier>` | Left rail stretches `1fr`; right rows divide height evenly |
| `rail-module-grid` | `A4` / `A8` (`4:4:4`) | `deep-dossier` / `T1–T2` | `.dc-field` (`4:4:4`) + `<dc-card-matrix cols="3" sync-footer="true">` | Equal-height columns ending flush above `.dc-rail-bottom` |
| `canvas-data-split` | `A2` / `A3` (`8:4`, `7:5`) | `editorial` / `T3–T4` | `.dc-field` + `[data-stretch="chart"]` (`<dc-chart>` / `<dc-table>`) + `.dc-track-stack` | Zero redundant cards around data; chart & rail share identical bottom |

## Choosing Structure Over Arbitrary Trimming
1. Comparing **4–7 structured entities by positioning + action**: use `rail-operator-rows` (`<dc-row-dossier>`).
2. Explaining **6 market segments or strategic pillars in full fluent prose + concrete examples**: use `rail-module-grid` (`<dc-card-matrix sync-footer="true">`), NOT cramped shallow bullets.
3. Synthesizing **6–10 key conclusions for executive skim**: use `numbered-findings` (`<dc-findings-grid variant="dual-layer-2col">`) with `**bold**` scan anchors.
4. Arguing **unit economics, scenario sensitivity, or drivers**: use `scenario-scale` (`<dc-scenario-range>`), `<dc-formula-chain>`, or `share-bar-100` (`<dc-proportion-bar>`).
