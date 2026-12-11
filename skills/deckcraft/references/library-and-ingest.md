# DeckCraft CLI Knowledge Retrieval, Variety QA & Distillation (`ingest`)

Instead of stuffing hundreds of examples into agent context, DeckCraft separates **storage (`packs/_genome/` + `knowledge/`)** from **on-demand retrieval** (`inspire`, `blueprint`, `variety-lint`, `ingest`, `library`).

## 1. Anti-Sameness Planning Workflow (S2-S3)

```bash
# Step S3: Get 3 orthogonal directions (MMR + OKLCH separation + recency history)
deckcraft inspire --brief .deckcraft/plan/brief.md --reading hybrid --register pitch --lang ru --slides 10 --json

# Step S3 (corporate brand-locked): Fix brand palette/fonts, vary cadence & layout strategy
deckcraft inspire --brief .deckcraft/plan/brief.md --brand /path/to/brand-pack --reading read --json

# Step S2/S5: Solve a full deck plan into non-repeating DGS-1 blueprints (or single-slide lookup)
deckcraft blueprint --plan .deckcraft/plan/deck.plan.json --world ft-salmon-ledger --lang ru --json
deckcraft blueprint --role comparison --density structured --lang ru --avoid-sigs "7:5,SPLIT-H" --k 2 --json
```

**Why 3 shuffled directions exist:** LLMs exhibit typicality bias toward Option #1. `deckcraft inspire` shuffles A/B/C per project seed, tracks recent builds in `~/.config/deckcraft/history.jsonl` (so consecutive decks rotate worlds), and surfaces each option's `typicality` score.

## 2. Variety QA (`variety-lint` & `DMI`)

`deckcraft build --qa --sheet` automatically runs `runVarietyLint`, computing:
- **DOM Geometric Signatures (`geomSig`):** actual `.dc-field`/`.dc-grid` column spans + dominant media + band structure (independent of manual `data-topology` labels).
- **`[layout-clone-adjacent]` & `[low-layout-entropy]`:** catches consecutive identical layouts and monotonous splits.
- **`[visual-clone-adjacent]`:** compares adjacent slide renders in `.deckcraft/preview/slide-*.png` via `32x18` luminance-centered ink maps (`cosSim > 0.94`).
- **Deck Monotony Index (`DMI`, `0..100`):** `<= 20` keynote grade, `<= 35` corporate target, `> 55` failing monotony (`--strict-variety` fails on any adjacent clone).

Standalone check: `deckcraft variety-lint --deck <dir> [--strict] --json`.

## 3. Distilling New Reference Decks (`deckcraft ingest`)

Convert any PDF, PPTX, public web deck, or PNG directory into **legally safe abstract design DNA** (zero copied text, images, or proprietary fonts — mapped via `proprietaryEquivalents` in `packs/_genome/fonts.json` and auto-repaired for APCA contrast):

```bash
# Stage 1-3: Ephemeral rasterize, PPTX XML theme peek, ink-cluster deduplication -> prompt pack
deckcraft ingest /path/to/reference.pdf --scope user

# Option A (Harness-Native Vision): inspect clustersSheetPath via read_file, refine draftDnaPath, then:
deckcraft ingest --commit ~/.cache/deckcraft/ingest/<slug>/dna.draft.json --scope user --verify

# Option B (Autonomous API via ~/.config/deckcraft/.env OPENROUTER_API_KEY):
deckcraft ingest /path/to/reference.pdf --vision openrouter --scope user --verify
```

All ingested assets live cleanly outside git in `~/.config/deckcraft/library/` (`$DECKCRAFT_LIBRARY_DIR`) and merge seamlessly into `inspire`, `blueprint`, and `worlds`.

## 4. Library Verification, Search & Visual Catalog

```bash
deckcraft library stats
deckcraft library search --query "waterfall unit economics" --lang ru --json
deckcraft library verify --worlds --blueprints --lang en,ru
deckcraft library catalog --out .deckcraft/catalog.html
```
