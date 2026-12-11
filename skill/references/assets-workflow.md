# Nano Banana 3 Asset Workflow (AGY Primary)

## 1. Asset Declaration (`assets/manifest.json`)
Keep every AI-generated image declared in `<deck-dir>/assets/manifest.json`:
```json
{
  "assets": [
    {
      "id": "hero-object",
      "role": "hero",
      "aspect": "1:1",
      "transparent": true,
      "path": "assets/hero-object.png",
      "prompt": "Minimalist sculptural 3D translucent frosted glass arch and dark obsidian sphere with crisp specular highlights, centered with generous negative margins"
    }
  ]
}
```

## 2. Generate Plan & Merge World Physics
Run:
```bash
deckcraft assets plan --json
```
This enriches each `prompt` with the active pack's lighting angle, material palette, and seamless isolation instructions from `world.tokens.json`.

## 3. Execution by Agent Environment
- **Antigravity (AGY – Primary Nano Banana 3 Path):**
  Invoke the built-in `image-generator` subagent with the exact enriched `prompt` (and `ref` path if anchoring style consistency across slides). Since `image-generator` outputs `.jpg` into the artifact directory without shell tools, immediately transfer/convert it with `deckcraft assets cutout <artifact-jpg> --out <absPath> --trim` (when `transparent: true`) or copy/convert to `<absPath>` via `sharp`/`magick`.
- **Codex:**
  Call built-in `image_gen` with the enriched prompt and copy output to `absPath`.
- **Claude Code / Headless CI Fallback:**
  Run `deckcraft assets sync --provider openrouter` (uses `google/gemini-nano-banana-3` via `OPENROUTER_API_KEY`).

## 4. Mandatory Cutout & Alpha Check (No White-Box Halos!)
Whenever `transparent: true` is set, run immediately after generation:
```bash
deckcraft assets cutout assets/hero-object.png
```
- If the model already emitted native RGBA alpha, `cutout` verifies corners and keeps alpha intact.
- If the model rendered onto a solid studio backdrop, `cutout` runs perimeter-seeded BFS flood removal + soft anti-aliased edge feathering + color despill (preserving internal white highlights on glass/aluminum!).
- Inspect the image visually on the slide background in `.deckcraft/preview/` before approving.

## 5. Offline Build Rule
`deckcraft build` NEVER calls image APIs. Once assets exist in `assets/`, all Web/PDF/PPTX rebuilds are 100% deterministic, offline, and $0.
