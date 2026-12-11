# Touch Grass.exe — Phase 1 static reconstruction

Open `index.html` and switch views with the toggle or the **1 / 2 / 3** keys.

## Asset mapping (originals left untouched in the project root)

| Role | Original file | Size | Alpha |
|---|---|---|---|
| keyboard-hero | `Gemini_Generated_Image_d54q5ud54q5ud54q.jpeg` | 2720×1530 | none (JPEG) |
| keyboard-clean | `Gemini_Generated_Image_d7f02yd7f02yd7f0.jpeg` | 2720×1530 | none (JPEG) |
| moss | `…d7f02yd7f02yd7f0.png` | 2720×1530 | real alpha, 15% coverage |
| grass | `…d7f02yd7f02yd7f0 (3).png` | 2720×1530 | real alpha, 7% coverage |
| leaves | `…d7f02yd7f02yd7f0 (1).png` | 2720×1530 | real alpha, 5% coverage |
| flowers | `…d7f02yd7f02yd7f0 (2).png` | 2720×1530 | real alpha, 3% coverage |
| butterfly | `Gemini_Generated_Image_uuimn0uuimn0uuim.png` | 2048×2048 | real alpha, 24% coverage |

The files were supplied as PNG/JPEG, not the `.webp` names in the brief. The WebP versions are generated in `assets/web/`.
The clean keyboard is pixel-aligned with the hero: the best match is at a 0,0 offset and 1.00 scale.

## What was fixed

- **Fringes:** layer edges carried the cream and keycap colours from behind them in the original image. Edge colours were recalculated against the clean keyboard and blended toward the nearest solid colour.
  - Moss edge brightness went from 153 to 83 (the moss body is 58).
  - Gray and white fringe pixels went from 11% to 0.6%.
  - Grass blades, seed heads, flower stems and antennae are kept.
- **Stray pixels:** only isolated, faint specks more than 12px from any plant were removed (6 in total). Faint fragments close to plants are kept, because they are blade tips.
- **Duplicated vegetation:** 35 elements appeared in two layers. Each one now lives only in the layer it belongs to:
  - the grass seed-stalks that were also in the flowers layer now belong to grass;
  - the moss sprigs that were also in the grass and leaves layers now belong to moss.
- **Occlusion and grounding:** the vegetation layers were missing the shadow where they meet the keyboard. A new `contact-shadow` layer, limited to the keyboard, was tuned by grid search against the hero.

Average colour difference from the hero, where 0 means identical:

| | Whole frame | Exposed keyboard |
|---|---|---|
| Original layers | 6.11 | 7.94 |
| Cleaned layers + shadow | 5.75 | 7.01 |

## Known differences left in place (they come from the source images)

- The front bezel lip is a few pixels taller in keyboard-clean than in the hero. Fixing this would mean warping the keyboard photo.
- Some moss pixels under leaves in the moss layer still overlap the leaves layer. They are left in so the moss has no holes when the leaves layer is hidden.

## Outputs

- `assets/clean/*.png`: cleaned masters at the original canvas size, plus `contact-shadow.png`
- `assets/web/*.webp`: the files the preview uses
- `renders/reconstruction.png`: the composite at full resolution
- `renders/diff-vs-hero.jpg`: a heatmap of where the composite differs from the hero
- `tools/clean_assets.py`, `tools/compose_static.py`: rerun these in this order to rebuild everything
