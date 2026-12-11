# Touch Grass.exe — Phase 2: interactive growth

## Running it

WebGL can't read textures over `file://`, so serve the folder:

```bash
python3 -m http.server 8137   # from the project folder
```

| URL | What it does |
|---|---|
| `http://localhost:8137/` | Interactive. Type on your keyboard or click the keycaps. |
| `/?demo` | 9-second showcase that starts on the first displayed frame |
| `/?demo=click` | Holds the bare keyboard until the first click or key press, then runs the showcase (easier to line up with a screen recording) |
| `/?t=4.2` | Freezes the showcase at 4.2 s, for checking individual frames |
| `compare.html` | The approved Phase 1 static comparison |

There is no on-screen UI. Reload the page to replay the showcase.

## Showcase timeline (deterministic)

- **0.00 s:** first press (T). The key goes down and moss is already showing at its edges.
- **0.0–1.7 s:** "TOUCH GRASS" is typed in a human rhythm.
- **2.0–4.9 s:** a quickening roll over the 28 more keys needed to reach every plant and all the moss. The planner picks these keys automatically.
- **6.22 s:** moss is complete.
- **6.76 s:** the last flower finishes blooming. This is the fully grown state.
- **6.8–9.0 s:** payoff. The scene is settled, with a light breeze.

From 6.9 s to 9 s, every rendered frame matches the approved reconstruction: mean difference about 1.3/255, and at most 0.3% of pixels differ by more than 12/255 (mostly the breeze).

## How it works

- **Keycaps:** a perspective grid was fitted to the real layout, with a mean error of about 5 px. Each key's outline is the hull of its raised top face and its wider base.
  - A press moves the cap down into its housing, so the front skirt disappears and the gap behind it deepens.
  - The cap goes down in 38 ms and comes back with a damped spring and a faint rebound.
  - Mouse clicks are hit-tested against the same key masks.
- **Moss:** each first press of a key starts an irregular growth front.
  - The front spreads with ease-out, has a noisy edge, and fills in as speckled colonies rather than a solid disc.
  - Reach toward the keyboard frame is extended so the border fills in naturally.
  - The contact shadow appears together with the moss.
- **Plants:** there are 94 clusters, each with its own root: 25 grass, 30 leaf, 39 flower.
  - Each cluster is revealed outward from its root along its own shape (stem first, tips last), and its mesh deforms around the root.
  - **Grass** rises with a slight overshoot, and the blades straighten as they lengthen.
  - **Clover and fern leaves** lift, then open sideways while rotating into place.
  - **Flowers** grow their stems over the first 45% of their growth time, then each head opens petal by petal at a slightly different time.
  - A plant starts when the moss front reaches its root. Timing varies per plant in delay, duration and bend.
  - Nearby presses nudge plants away from the pressed key, and a faint breeze keeps them alive.
- **Occlusion:** the layers keep the Phase 1 order (keyboard, shadow, moss, grass, leaves, flowers). The camera and canvas never change.
- **Performance:** about 7 ms per frame at full 2720 px resolution (WebGL2).

## Files

- `index.html`, `src/main.js` (input, state, frame loop), `src/gl.js` (shaders), `src/growth.js` (growth model), `src/demo.js` (showcase planner)
- `assets/web/growth/`: key masks, per-layer cluster maps with growth order, and `scene.json`
- `tools/key_layout.py`, `tools/build_growth_data.py`: regenerate the growth data (needs Pillow, NumPy, SciPy, scikit-image and OpenCV)

## Refinement pass: growth instead of reveal

The assets are unchanged. Shape change now drives the growth; revealing pixels is only a soft supporting step.

- **Grass:** grows from the root upward. Each vertical strip of a clump starts at its own time and grows at its own rate, so blades emerge one after another. They start flattened, bunched together and leaning, then lengthen, fan out and straighten, with a slight overshoot.
- **Moss:** fronts push branching tendrils ahead of the main growth, along curving ridge lines; finer threads run ahead again at full resolution. Young moss is thinner and paler and thickens behind the front. The edge stays ragged and never becomes a hard line.
- **Clover and fern:** each starts folded flat and curled like a fern frond. The base opens before the tip, uncurling as it lifts.
- **Flowers, two stages:**
  - **Stem:** in the first half of its growth time, the stem rises from the root.
  - **Bloom:** in the second half, each of the 70 heads starts as a small, twisted, greenish bud and expands and untwists to full size. Heads start at staggered times.
- **Chain reaction:** a plant that is 30% grown sets off neighbours within 260 px, so growth spreads across the board and many clusters grow at once. The chain only makes plants start sooner; it never reaches a plant your key presses wouldn't eventually reach.
- **Sway:** once grown, taller plants sway with their own frequencies and phase. A per-vertex flutter also varies across each plant, so nothing moves in sync. The movement is a couple of pixels at most.
- **Key press:** travel went up from 38% to 55% of the skirt height, and the key bottoms out in 30 ms. The cap darkens slightly and the gap behind it deepens. Demo keys are held for 0.10–0.15 s.

Showcase: first press at 0.00 s, last press at 5.44 s, plants finish at 6.47 s, moss finishes at 6.74 s, and the total is 9 s. Frames from 7 s to 9 s match the approved reconstruction (mean difference 1.4/255). Render cost is about 5.5 ms per frame at 2720 px.
