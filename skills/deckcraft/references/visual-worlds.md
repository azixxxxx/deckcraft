# DeckCraft Visual Genome (24 Curated Worlds -> 120+ Systems)

Do NOT default to one look across decks. Choose a cohesive visual world on **S3 Art Direction** via `deckcraft inspire --brief .deckcraft/plan/brief.md --lang <en|ru> --json` or `deckcraft worlds --json`, then set `"world": "<world-id>"` in `deck.config.json` (plus optional `"dna"` overrides).

All 24 built-in worlds pass **APCA contrast (`|Lc| >= 80` body, `>= 58` muted, `>= 48` accent)**, use **verified Cyrillic+Latin fonts** (`packs/_genome/fonts.json`), forbid `BANNED_DISPLAY_FONTS`, and ship synchronized `chartScale[6]` + `--dc-chart-bar-radius` chart styling.

## 1. 24 Built-In Visual Worlds

| Group | ID | Polarity | Chrome Grammar | Display / Body Fonts | Best Genres |
|---|---|---|---|---|---|
| Light Editorial | `kinfolk-linen` | light | `editorial-hairline` (0px) | `Brygada 1918` / `Commissioner` | Brand, lifestyle, architecture |
| Light Editorial | `monocle-dispatch` | light | `editorial-hairline` (0px) | `Bona Nova` / `Golos Text` | Strategy, macro, annual reports |
| Light Editorial | `muji-washi` | light | `editorial-hairline` (0px) | `Tenor Sans` / `Golos Text` | Product, design review, retail |
| Light Editorial | `luxury-atelier` | light | `editorial-hairline` (0px) | `Oranienbaum` / `Manrope` | Luxury, real estate, fashion |
| Light Editorial | `warm-clay-craft` | light | `soft-dossier` (12px) | `Vollkorn` / `Onest` | D2C, hospitality, community |
| Light Editorial | `botanical-herbarium` | light | `hardware-micro` (4px) | `Literata` / `Source Sans 3` | ESG, climate, agritech, impact |
| Light Editorial | `swiss-signal-poster` | light | `razor-0` (0px, 1.5px) | `Wix Madefor Display` / `Wix Madefor Text` | Operations, industry, logistics |
| Light Editorial | `bauhaus-dessau-archive` | light | `razor-0` (0px, 1.5px) | `Unbounded` / `Onest` | Manifesto, design system, strategy |
| Tech / Clinical / Glass | `teenage-field` | light | `hardware-micro` (4px) | `Geologica` / `Golos Text` | Hardware, robotics, IoT |
| Tech / Clinical / Glass | `bloomberg-terminal-day` | light | `hardware-micro` (4px) | `IBM Plex Sans` / `IBM Plex Sans` | Finance, equity research, CFO |
| Tech / Clinical / Glass | `biotech-clinical` | light | `soft-dossier` (12px) | `Commissioner` / `Source Sans 3` | Biotech, MedTech, R&D |
| Tech / Clinical / Glass | `nordic-ice-glass` | light | `optical-pill` (18px) | `Manrope` / `Onest` | SaaS, fintech, AI, A4 one-pagers |
| Tech / Clinical / Glass | `neo-brutal-acid` | light | `razor-0` (0px, 1.5px) | `Dela Gothic One` / `Golos Text` | Conference, dev-tools, creative |
| Tinted / Print | `ft-salmon-ledger` | tinted | `editorial-hairline` (0px) | `Source Serif 4` / `Source Sans 3` | Finance, M&A, boardroom |
| Tinted / Print | `risograph-zine` | tinted | `razor-0` (0px, 1.5px) | `Podkova` / `Fira Sans` | Media, culture, agency, workshop |
| Tinted / Print | `archive-kraft-sepia` | tinted | `editorial-hairline` (0px) | `Alegreya` / `Alegreya Sans` | Casebooks, museum, education |
| Tinted / Print | `cad-blueprint` | dark | `razor-0` (0px, 1.5px) | `Sofia Sans Condensed` / `IBM Plex Sans` | Engineering, aerospace, energy |
| Dark & Sovereign | `dark-cinema-keynote` | dark | `soft-dossier` (12px) | `Prata` / `Manrope` | Keynote, product launch, TED |
| Dark & Sovereign | `linear-obsidian-saas` | dark | `soft-dossier` (12px) | `Wix Madefor Display` / `Onest` | SaaS, AI infra, Series A/B |
| Dark & Sovereign | `bloomberg-amber-night` | dark | `hardware-micro` (4px) | `Oswald` / `IBM Plex Sans` | Trading, crypto, SOC/telemetry |
| Dark & Sovereign | `synth-emerald-terminal` | dark | `razor-0` (0px, 1.5px) | `Tektur` / `Golos Text` | Security, DevOps, DB, AI infra |
| Dark & Sovereign | `private-bank-emerald` | dark | `editorial-hairline` (0px) | `Forum` / `Commissioner` | Wealth, PE, real estate, boardroom |
| Dark & Sovereign | `bordeaux-sovereign` | dark | `editorial-hairline` (0px) | `Yeseva One` / `Manrope` | Luxury, gala, culture monographs |
| Dark & Sovereign | `carbon-automotive` | dark | `hardware-micro` (4px) | `Jura` / `Fira Sans` | Automotive, mobility, sporttech |

## 2. Combinatorial `dna` Overrides (`120+` Systems)

In `deck.config.json`, refine any world without writing custom CSS:
```json
{
  "title": "Q4 Macro & Credit Review",
  "world": "ft-salmon-ledger",
  "dna": {
    "typography": "magazine-authority",
    "chrome": "razor-0",
    "coverSignature": "poster-split",
    "accentOverride": "#8A1538"
  },
  "readingMode": "read",
  "lang": "ru"
}
```
Available `typography` pair IDs (`packs/_genome/visual-worlds.json`): `editorial-serif-clean`, `magazine-authority`, `quiet-humanist`, `high-didone-atelier`, `warm-slab-serif`, `herbarium-serif`, `swiss-neo-grotesk`, `constructivist-wide`, `hardware-geodesic`, `financial-plex`, `ft-broadsheet`, `acid-poster`, `cinema-contrast`, `quant-condensed`.

Available `chrome` grammars: `razor-0`, `editorial-hairline`, `hardware-micro`, `soft-dossier`, `optical-pill`.

Available `coverSignature` presets (auto-scaffolded by `deckcraft init --world <id>`): `magazine-asymmetric`, `monograph-centered`, `datasheet-spec`, `poster-split`, `cinema-widescreen`, `deal-opener`.

For section breaks within any world, use `.dc-slide.is-inverted` (flips surface polarity cleanly) or `.dc-slide.is-accent-band` (accent wash). Custom corporate packs (`brand.json`) stay `brand-locked`: `world` never overrides locked brand colors or SVGs.

## 3. Seven Guardrails & Offline Font Sync

1. Never mix `optical-pill` (`18px`) with historical serifs (`Oranienbaum`, `Prata`, `Forum`, `Yeseva One`, `Bona Nova`).
2. Never use `soft-dossier` / `optical-pill` with `ascii-field`, `cad-reticle`, or `riso-duotone` (`0-4px` only).
3. In `dossier` / `deep-dossier`, heavy display fonts apply strictly to `h1` / `h2.dc-title`; cards/tables stay in `body` / `mono`.
4. All chart series read `--dc-chart-series-1..6` and `--dc-chart-bar-radius` (`charts.js` + `export-pptx.mjs`).
5. Cache Google Fonts locally for offline Web/PDF/PPTX parity before building extended worlds:
   ```bash
   deckcraft fonts sync --world ft-salmon-ledger
   deckcraft fonts list
   ```
