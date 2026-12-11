# DeckCraft DGS-1 Pattern Catalog (84 Compressed Slide Layouts)

Each line is a 12-column grid signature compiled deterministically by `deckcraft blueprint` into `.dc-field` / `.dc-grid` HTML without `accent-stripe-slop`, `boxed-slop`, or `ragged-bottom`.

## Grammar
`ID | grid | geometry | dens | scale | poles | maxbox | topo`
- **`grid`:** `F` (`.dc-field`), `Ff` (`--full`), `F2` (`--rows-2`), `F62`/`F68`/`F32` (`--62-38`/`--68-32`/`--32-68`), `Faf`/`Fafa` (`--auto-fill`/`--auto-fill-auto`), `G8` (`.dc-grid[data-cols="12"][data-rows="8"]`).
- **Bands & spans:** `/` splits horizontal rows, `+` splits columns (sum = `12` per band), `Nx(...)` repeats.
- **Modifiers `[...]`:** `st` stretch, `v`/`t`/`b` `1px` guides, `h` `.dc-hairline-stack`, `sf` surface fill (no border), `gl` `<fx-glass>`, `inv` inverted/accent zone, `sy` synced rows, `bl` bleed, `ps` editorial pause.
- **`poles`:** `L` light, `D` dark, `A` accent wash, `S` polarity split. **`maxbox`:** hard box cap `b0..b6`.

## Deck Cadence Rules & DMI (`<= 35` PASS)
- Never repeat the same `ID`, `topo`, or non-`12` `colSig` on adjacent content slides (`i` and `i-1`).
- Insert a `sculptural`/`editorial` breather (`W <= 2`) after 2 consecutive `dossier` slides (`W >= 4`).
- Keep 3+ consecutive same-`dom` slides banned in `present`/`hybrid` modes; alternate `L`/`D` poles on act breaks.

## All 84 Patterns (`DGS-1`)
```text
CV01|Ff|7:title+kpi+5:media[bl]|sc|T5-T6|L,D|b0|SPLIT-H
CV02|G8|1:12,2:4=title+1:6,7:2=meta+7:6,7:2=badge|sc|T6|D,A,L|b0|FULL-12
CV03|G8|1:6,1:2=eyebrow+1:6,4:5=title+7:6,1:8=block[inv,bl]|sc|T5-T6|L,D|b0|SPLIT-H
CV04|Ff|5:title+lead+7:list(6)[v,h]|ed|T4|L,D|b0|SPLIT-H
CV05|Ff|4:bignum[inv]+8:title+thesis[v]|sc|T6|D,A,L|b1|RAIL-L
CV06|F2|12:media[bl]/4:title+4:lead[v]+4:meta[v]|sc|T5|L,D|b0|SPLIT-V
CV07|F62|12:title+thesis/4x(3:kpi[t])|ed|T4-T5|L,D|b0|QUAD-COL
ST01|G8|2:10,2:5=statement+2:10,7:2=source[t]|sc|T6|D,A,L|b0|HERO
ST02|Ff|8:statement+4:proof[v]|sc-ed|T5|L,D|b0|SPLIT-H
ST03|Ff|8:quote+4:bio+metric[v]|sc-ed|T5|L,D|b0|SPLIT-H
ST04|Ff|6:old[sf,sy]+6:new[inv,sy]|ed|T5|S|b0|SPLIT-H
ST05|Ff|3x(4:beat[t])|sc-ed|T5|L,D|b0|TRI-COL
ST06|G8|1:9,2:4=question+7:6,6:3=anchor[t]|sc|T6|D,L,A|b0|HERO
ST07|F62|12:eq(A+B=C)/3x(4:note[t])|ed|T5|L,D|b0|SPLIT-V
KP01|Ff|5:heronum+7:stack(3)[v,h]|ed|T5-T6|L,D,A|b0|RAIL-L
KP02|Faf|4x(3:kpi)/8:chart[st]+4:stack(3)[v]/12:rail|ed|T4|L,D|b0|SPLIT-H
KP03|Ff|5:herokpi[sf]+7:stack(3)[h]|ed|T4-T5|L,D|b1|RAIL-L
KP04|F2|6:kpi+6:kpi[v]/6:kpi[t]+6:kpi[t,v]|ed|T5|L,D|b0|QUAD-COL
KP05|F32|4:kpi+4:kpi[v]+4:kpi[v]/12:chart[st]|ed|T4|L,D|b0|SPLIT-V
KP06|Ff|4:score[sf]+8:bars(6)[h]|st|T3-T4|L,D|b1|RAIL-L
KP07|Ff|4:northstar[inv]+8:grid(2x2)[h]|st|T3-T4|L,D|b1|RAIL-L
DT01|Ff|8:chart[st]+4:stack(3)[v,h]|ed|T3-T4|L,D|b0|SPLIT-H
DT02|Ff|5:narrative+kpi+7:chart[st]|ed|T3-T4|L,D|b0|SPLIT-H
DT03|F|12:chart[st]/3x(4:note[t])|ed|T3-T4|L,D|b0|SPLIT-V
DT04|F|3x(4:chart[st])/3x(4:chart[st])/12:rail|st|T2-T3|L,D|b0|TRI-COL
DT05|F|6:chart[st]+6:chart[st]/12:rail|ed-st|T3|L,D|b0|SPLIT-H
DT06|Ff|7:table[st]+5:(chart[st];kpi[t])|st|T2-T3|L,D|b0|SPLIT-H
DT07|Faf|12:propbar/7:table[st]+5:stack(3)[v]/12:rail|st|T3|L,D|b0|SPLIT-H
DT08|Ff|8:waterfall[st]+4:scenrange[v]|st|T3|L,D|b0|SPLIT-H
CM01|F|6:rows(4)[sf,sy]+6:rows(4)[inv,sy]/12:rail|st|T3-T4|S,L|b2|SPLIT-H
CM02|Ff|4:col[sy]+4:col[sf,sy]+4:col[inv,sy]|st|T3|L,S|b2|TRI-COL
CM03|F|12:matrix(focuscol)[st]/12:rail|st-do|T2-T3|L,D|b0|MATRIX
CM04|F|4:scen[sy]+4:scen[sf,sy]+4:scen[sy]/12:rail|st|T3|L,D|b1|TRI-COL
CM05|Ff|8:sliders(5)[h]+4:stack(3)[v]|ed-st|T3-T4|L,D|b0|SPLIT-H
CM06|Ff|4:stack(3)[h]+8:winner[sf]|st|T3|L,D|b1|RAIL-L
CM07|F|3x(4:col[t])/12:rail|st|T3|L,D|b0|TRI-COL
PR01|Fafa|12:axis/4x(3:phase)/12:rail|st|T3|L,D|b0|QUAD-COL
PR02|Ff|4:steps(5)[h]+8:rows(5)[v,h,sy]|st-do|T2-T3|L,D|b0|RAIL-L
PR03|F|12:swimlanes(4x4)[st]/12:rail|do|T2|L,D|b0|FLOW
PR04|Ff|7:funnel(5)[st]+5:stack(5)[v,h,sy]|ed-st|T3|L,D|b0|SPLIT-H
PR05|G8|1:3,6:3=s1[t]+4:3,4:5=s2[t]+7:3,2:7=s3[t]+10:3,1:8=s4[inv]|ed-st|T3-T4|L,D|b1|FLOW
PR06|F|5:now[sf]+4:next[v]+3:later[v]/12:rail|st|T3|L,D|b1|TRI-COL
PR07|F62|12:flow(gate)/6:criteria[t]+6:fallback[t,v]|st|T3|L,D|b0|SPLIT-V
AR01|Ff|2:vbar[sf]+8:layers(4)[h]+2:vbar[sf]|st-do|T2-T3|L,D|b2|FLOW
AR02|F|12:pipeline(5nodes)/3x(4:sla[t])|st|T3|L,D|b0|SPLIT-V
AR03|G8|1:4,1:8=spokesL[h]+5:4,2:6=hub[inv]+9:4,1:8=spokesR[h]|ed-st|T3|D,L|b1|RING
AR04|Ff|6:loop(4)+6:stack(4)[v,h]|ed-st|T3-T4|L,D|b0|RING
AR05|F|12:plane(3)[sf]/12:bus/12:plane(4)|st-do|T2-T3|L,D|b1|SPLIT-V
AR06|Ff|3:sources[sf]+9:matrix(services)|do|T2|L,D|b1|RAIL-L
AR07|Ff|6:code[inv]+6:(diagram;metrics[t])|ed-st|T3|D,L|b1|SPLIT-H
MX01|Ff|8:quadxy[st]+4:stack(3)[v,h]|ed-st|T3|L,D|b0|MATRIX
MX02|F2|6:quad+6:quad[v]/6:quad[t]+6:quad[t,v]|st|T3|L,D|b0|MATRIX
MX03|Ff|7:heatmap(3x3)[st]+5:stack(4)[v,h]|st-do|T2-T3|L,D|b0|MATRIX
MX04|Ff|6:marketsize[st]+6:formula[v]|ed-st|T3|L,D|b0|SPLIT-H
MX05|Ff|8:quad2x2+4:focusplan[sf]|st|T3|L,D|b1|MATRIX
MX06|F|3x(4:col[t,sy])/12:rail|st|T3|L,D|b0|TRI-COL
MX07|Ff|6:venn3+6:stack(4)[v,h]|ed-st|T3-T4|L,D|b0|RING
ED01|Ff|3:rail[sf]+9:rowdossier(5)[st]|do|T2|L,D|b1|RAIL-L
ED02|F|6:findings(5)[h]+6:findings(5)[v,h]/12:rail|st-do|T2-T3|L,D|b0|SPLIT-H
ED03|Ff|3:rail[sf]+9:cardmatrix(3x2)[sy]|dd|T1-T2|L,D|b6|RAIL-L
ED04|Ff|4:prose+4:(quote[inv];prose)+4:prose[v]|do|T2|L|b1|TRI-COL
ED05|Ff|8:memo[h]+4:margins[v]|do|T2|L,D|b0|SPLIT-H
ED06|Ff|3:stack(3L)[h]+6:artifact[sf]+3:stack(3R)[h]|st|T2-T3|L,D|b1|TRI-COL
ED07|Ff|12:qarows(4)[h]|st-do|T2-T3|L,D|b0|FULL-12
SH01|Ff|5:object[bl]+7:grid(2x2)[h]|ed|T3-T4|L,D|b0|RAIL-L
SH02|F68|12:desktopframe/3x(4:feat[t])|ed|T3-T4|D,L|b1|SPLIT-V
SH03|Ff|3x(4:phone+cap)|ed|T4|D,L|b3|TRI-COL
SH04|G8|1:6,1:5=main[sf]+7:6,1:2=kpi[inv]+7:3,3:3=f1[sf]+10:3,3:3=f2[sf]+1:12,6:3=bar[sf]|ed|T3-T4|D,L|b5|BENTO
SH05|Ff|7:screenpins+5:legend(5)[v,h]|st|T3|L,D|b1|SPLIT-H
SH06|F|6:screenOld+6:screenNew[inv]/12:rail|ed|T3-T4|D,L|b2|SPLIT-H
SH07|G8|1:12,1:8=media[bl]+8:5,5:4=spec[gl]|sc-ed|T4-T5|D,L|b1|FULL-12
EC01|Ff|4:tier[sf,sy]+4:tier[inv,sy]+4:tier[sf,sy]|st|T3|L,D|b3|TRI-COL
EC02|Ff|7:formulachain[st]+5:stack(3kpi)[v,h]|st|T3|L,D|b0|SPLIT-H
EC03|F62|12:table(pnl)[st]/6:chart[st]+6:stack(3)[v]|do|T2|L,D|b0|SPLIT-V
EC04|Faf|12:propbar/3x(4:bucket[t])/12:rail|st|T3|L,D|b0|TRI-COL
EC05|Ff|5:chart(mix)[st]+7:table(streams)[st]|st|T3|L,D|b0|SPLIT-H
EC06|Ff|6:heatmap(sens)[st]+6:chart(breakeven)[st]|st-do|T2-T3|L,D|b0|SPLIT-H
CL01|F|4x(3:bio)/12:logostrip[t]|ed-st|T3|L,D|b0|QUAD-COL
CL02|Ff|4:portrait[bl]+8:(bio;stack(3)[h])|ed|T4|L,D|b0|RAIL-L
CL03|F62|12:logogrid(5x2)/6:quote[t]+6:quote[t,v]|ed|T3-T4|L,D|b0|SPLIT-V
CL04|Ff|4:challenge[t]+4:solution[t]+4:impact[inv]|ed-st|T3-T4|L,D|b1|TRI-COL
CL05|F|8:actiontable[st]+4:decision[sf]/12:rail|st|T3|L,D|b1|SPLIT-H
CL06|Ff|5:askhero[inv]+7:grid(2x2)[h]|ed|T4|D,A,L|b1|RAIL-L
CL07|G8|1:8,2:4=signoff+1:4,6:3=empty[ps]+8:5,6:3=contact+qr[t]|sc|T5-T6|D,A,L|b0|HERO
```
