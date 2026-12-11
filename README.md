# Touch Grass.exe

**Live:** https://arusheethakur.github.io/touch-grass/ · **Showcase video:** [`renders/touch-grass-showcase.mp4`](renders/touch-grass-showcase.mp4) (9.00 s, 1920×1080, 60 fps)

## Concept

A literal take on "go touch grass". A clean retro keyboard sits on a cream desk, and every key you press grows a living meadow out of it. Moss creeps out from under the pressed keycap. Grass, clover, ferns and wildflowers rise up between the keys. Once the keyboard is fully overgrown, three butterflies drift in and settle on the flowers. The screen you were glued to has turned into the outdoors.

- **Interactive** (`/`): type on a physical keyboard, or click or tap the keycaps.
- **Showcase** (`/?demo`): a deterministic 9-second sequence. "TOUCH GRASS" is typed, a roll of keys follows, the meadow grows, and three butterflies land.

There is no on-screen UI and no sound. Reload the page to replay it.

## Asset generation (Nano Banana)

All imagery was generated with Google's Nano Banana (Gemini image model). The originals are kept untouched at the repository root as `Gemini_Generated_Image_*.png/.jpeg`:

| Asset | Purpose |
| --- | --- |
| Keyboard hero (`…d54q5u….jpeg`) | the fully overgrown reference shot, used to check the composite |
| Keyboard clean (`…d7f02y….jpeg`) | the same keyboard, same camera, with no vegetation: the base plate |
| Moss, grass, leaves, flowers (`…d7f02y…` PNGs) | transparent vegetation layers, pixel-aligned to the keyboard |
| Butterflies: blue, pink, orange (`…18otk7…` PNGs) | transparent cut-outs |

The vegetation layers came from the same generation as the keyboard, so they line up exactly with it: the best match is at a 0,0 offset and 1.00 scale. No asset was regenerated or repainted after the art was approved.

## Layer separation

Python tools in `tools/` turn the raw generations into clean, animatable layers:

- **`clean_assets.py`** removes stray specks and gives each duplicated plant to a single layer. It also fixes edge colours: the cream and keycap colours baked into the edges are recalculated against the clean keyboard.
- **`compose_static.py`** builds a contact-shadow layer, limited to the keyboard and tuned against the hero shot. It also writes the WebP files the site uses, and a reconstruction compared against the hero.
- **`key_layout.py` + `build_growth_data.py`** fit a perspective grid to the real key layout and write per-key hit masks (`keyid.png`). They also split each vegetation layer into 94 plant clusters, each with a root point and a growth-order field that runs from root to tip (`*-meta.png`, `scene.json`).
- **`split_butterfly.py`** cleans each butterfly and cuts it into body + antennae, left wing and right wing (`parts.png`). It also writes `rig.json`, which holds the measured body axis and wing hinge lines.

Phase notes with measurements are in `PHASE1-NOTES.md`, `PHASE2-NOTES.md` and `PHASE4-NOTES.md`.

## Animation

Plain WebGL2 and ES modules: no framework and no build step (`src/`).

- **Keys** (`main.js`): a press sinks the keycap into its housing and releases with a damped spring. Mouse and touch input are hit-tested against the same key masks as the keyboard.
- **Moss** (`growth.js`, `gl.js`): each press starts an irregular, speckled growth front that spreads outward with an ease-out, along with the contact shadow.
- **Plants:** each cluster grows from its root outward along its own shape, with its mesh deforming around the root.
  - Grass rises with a slight overshoot.
  - Clover and ferns unfurl.
  - Flowers grow their stem first, then open petal by petal.
  - Nearby presses nudge plants away from the key, and a light breeze keeps them moving.
- **Butterflies** (`butterfly.js`):
  - Each wing is a 3D plane hinged at the thorax, projected with the photo's camera. The wing tip trails the stroke, and wings seen from beneath show a paler underside.
  - Flight follows a smooth Hermite path through travel, glide, hover and landing, with wingbeats capped at 5 Hz.
  - Once landed, each butterfly stands on its flower on small legs and rides the flower's sway. The flower bends slightly under its weight, and the wings move only occasionally.
  - The shadow is projected onto the surface below.
- **Showcase** (`demo.js`): a planner picks the key sequence so that every plant and all the moss is reached. The whole showcase is a pure function of time, so every frame is reproducible.

## Running locally

WebGL can't load textures over `file://`, so serve the folder:

```bash
python3 -m http.server 8137
```

Then open `http://localhost:8137/` (interactive) or `http://localhost:8137/?demo` (showcase). `?t=7.9` freezes the showcase at a single frame.

## Exporting the video

```bash
python3 tools/export_server.py 8138   # needs ffmpeg on PATH or imageio-ffmpeg
```

Open `http://localhost:8138/?demo` and run `await TG.export()` in the console. It renders frame *i* at exactly *i*/60 s, at 2720×1530, then downscales with Lanczos to 1920×1080 H.264. The result is exactly 540 frames, with no pre-roll, outro, cursor or dropped frames.
