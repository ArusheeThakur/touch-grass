# Touch Grass.exe — Phase 4: butterfly, ambient motion, final showcase

## Running it

- Live: `http://localhost:8137/?demo` (preview server), or `?demo=click` to start on the first click or key press. `?t=7.9` freezes a single frame.
- Without `?demo` the keyboard is interactive. Once every plant has finished growing, the butterfly arrives by itself 0.35 s later.
- Export: run `tools/export_server.py` (launch config "export", port 8138), open `http://localhost:8138/?demo`, then run `await TG.export()` in the console. This writes `renders/touch-grass-showcase.mp4`.

## Final showcase: `renders/touch-grass-showcase.mp4`

- 1920×1080, 60 fps, H.264. Exactly 540 frames = 9.000 s.
- Frame *i* is rendered at demo time *i*/60 from t = 0, so there is no pre-roll, recording delay or outro.
- Each frame is rendered offline at 2720×1530 and downscaled with Lanczos.

| Time | What happens |
| --- | --- |
| 0–2 s | "TOUCH GRASS" is typed (0.00–1.77 s); moss and the first plants grow locally around each key. |
| 2–6.5 s | A quickening roll over 28 more keys (2.02–5.02 s); chain-reaction growth. All plants are done by 6.24 s and the moss by 6.32 s. |
| 6.5–8 s | The butterfly enters past the upper-right corner, sweeps down across the board, swings out in front of the spacebar and turns up into the daisy. Touchdown is at 7.86 s. |
| 8–9 s | Its wingbeats slow to a basking rest. The flower settles under its weight and the meadow sways. |

## Butterfly

- **Asset:** the cleaned butterfly (`assets/clean/butterfly.png`), downscaled to 768 px. Pixels are untouched.
- **Separation:** `tools/split_butterfly.py` cuts it programmatically into body (with antennae, including their clubbed tips) and left and right wings, using a measured body axis and width profile.
  - Each wing root tucks a few px under the body's rim, so no seam opens at the hinge.
  - Outputs are in `assets/web/butterfly/` (`parts.png`, `rig.json`). The check image is `renders/butterfly-parts.jpg`.
- **Wings:** each wing is a real 3D plane hinged on its own root line along the thorax.
  - The wing tip trails the stroke (flex), and the hindwing trails a little more than the forewing.
  - The bug is oriented in 3D (heading, nose-up pitch in flight, gentle banking in turns) and projected with the photo's camera: about 39° elevation (matching the scene's 1.6 depth stretch) plus mild perspective.
  - Wings seen from beneath show a paler, duller underside, and each wing is lit by its own angle.
- **Flight:**
  - A curved Hermite path with irregular drift, a small lift on each downstroke and a brief glide.
  - Wingbeats run at an irregular 9–12 Hz, so no two strokes are identical. Heading follows the path and turns once into the landing; there is no spinning.
  - Speed falls smoothly into the touchdown.
- **Perch and settling:**
  - Lands on the daisy at the left end of the spacebar, facing away from the camera.
  - The beat rate decays from about 10 Hz to about 1 Hz while the stroke shrinks, ending in slow basking with the wings almost flat.
  - Exact perch timings: 7.86 s touchdown; about 8 Hz at 7.96 s, about 4 Hz at 8.16 s, about 1.6 Hz at 8.46 s, about 1 Hz by 8.9 s.
- **Flower reaction:** the daisy head dips about 4.5 px with a damped overshoot and settles slightly lower. The butterfly rides the head, following its dip, sway and flutter with the same maths the plant shader uses.
- **Shadow:** the same geometry is dropped along the light onto the surface below and softened with height.
  - In flight it falls on the keys and is almost invisible.
  - Near the perch it falls on the petals.
- **Scale:** 150 px wingspan in image space, about 1.3 keycaps at the 1.1 zoom.

## Ambient motion

- Taller grass and flowers keep their independent sway: per-cluster frequencies and phases plus a per-vertex flutter. The sway threshold is a little lower than in Phase 2, so slightly more mid-height plants move.
- The moss and keyboard stay still.

## Composition

- A fixed camera magnifies the whole composition by 10% about the vegetation's centre (1372, 695.5).
  - The vegetation (x 259–2486, y 82–1289) stays inside the visible 2473 × 1391 window, with at least 80 px margin on every side.
  - Click and key hit-testing account for the zoom.
- The page's edge feather was narrowed (3% / 3.5%) so it never touches the plants.
- No botanical asset was changed or regenerated. Rendering cost is about 3.9 ms per frame at 1920 px.

## Update: three butterflies

The painted lady is replaced by three supplied butterflies (originals untouched). `tools/split_butterfly.py` cleans each one, removing the thousands of faint stray specks (alpha ≤ 27), and splits it into body + antennae and left/right wings.
- Cleaned copies: `assets/clean/butterfly-{blue,pink,orange}.png`
- Web assets: `assets/web/butterflies/<name>/`
- Check images: `renders/butterfly-parts-<name>.jpg`

## Update: three landings, 30 fps-safe wings

Each butterfly now lands on its own flower (`BUTTERFLIES` in `src/butterfly.js`). All three use the same perch system: `findPerch`, `perchDip`, `headOffset` and `landTime`.

| | Blue (morpho) | Orange (monarch) | Pink |
| --- | --- | --- | --- |
| Enters | 5.6 s, from the left edge | 6.5 s, from the top | 6.05 s, from the right edge |
| **Lands** | **7.00 s** | **7.88 s** | **7.45 s** |
| Perch flower | the large white daisy above the F2–F3 gap (head nearest 1004, 324) | daisy at the left end of the spacebar (cluster 30, head 937, 970) | forget-me-nots beside P, between P, - and [ (cluster 22, head 1767, 738) |
| Rests facing | toward the camera, a touch right (yaw -0.9) | away from the camera (yaw 1.72) | toward the camera, a touch left (yaw -2.0) |
| Travel beat | 3.3 Hz, deepest strokes | 4.0 Hz | 4.5 Hz, shallower, plus one short mid-flight glide |
| Hover beat | 4.4 Hz | 4.7 Hz | 5.0 Hz |
| Wingspan | 225 px | 215 px | 210 px |

**Wingbeat, by intent**
- Wingbeats are capped at 5 Hz, so a 30 fps re-encode can't strobe them.
- Each flight runs through these stages:
  1. A few slow, deep flaps while travelling.
  2. A decelerating glide (0.35 s), wings held in a shallow V.
  3. 2–2.5 soft, shallow hover flaps over the last 0.5 s.
  4. After touchdown the wings settle into a still, shallow V. Each butterfly then makes one or two occasional slow close-and-open movements (0.75 s each, staggered between the three), and is otherwise motionless.
- The three rhythms differ only in timing and amplitude, with no noise.

**Body motion**
- All high-frequency jitter is removed: there is no wobble, stroke-locked bob, pitch rocking or left/right asymmetry.
- Position follows a C1 Hermite spline that eases to zero speed at touchdown.
- Heading is a low-pass (triangle-weighted ±0.25 s average) of the flight direction. It eases onto the perch heading over the last 0.45 s.
- Pitch blends from nose-up flight, to upright hover, to level rest. Roll comes only from the smoothed turn rate.
- The bug blends onto the flower head's own sway over the final 0.3 s, then rides its dip, so nothing snaps at the landing.

**Orange.** Its path, perch and 7.88 s landing are unchanged. It got the same 5 Hz-capped wings and jitter-free body as the others; its old 9.5 Hz beat would have strobed at 30 fps.

**Checks (60 fps sweep from 5 to 9 s)**
- Worst angular velocity:
  - blue 4.3 rad/s;
  - pink 5.5 rad/s;
  - orange 10.7 rad/s, during the original U-turn in front of the spacebar. This is continuous, banked, and down from 16 rad/s.
- No position or rotation discontinuities. Blue and pink slow to under 30 px/s in the last frames before touchdown.
- Landing stills at each touchdown, and 0.5 s either side, show each bug sitting on its flower head, clear of the keycaps, with the whole wingspan inside the frame.
- The video is still exactly 540 frames / 9.000 s.

## Update: feet on the flowers, still at rest

Blue and pink were moved to the flowers asked for: blue to the large daisy above F2–F3, pink to the forget-me-nots beside P. Pink's flight was shortened, so it now lands at 7.45 s. **All three are resting by 7.88 s**, and the final second is a still composition. Orange's path, perch and landing are unchanged.

**Contact**
- The thorax is placed above the flower head, not the sprite centre. The rotation pivots on the body's hinge line from `parts.png`, so transparent padding and wing size don't affect it.
- Each butterfly now has four thin legs (`legQuads` in `src/main.js`, drawn by a small leg shader in `src/gl.js`), and they rotate with the body.
  - The hips sit under the thorax, and each leg bends at a raised knee.
  - Feet are pinned to the flower head's world height, so they touch the petals at any yaw.
  - In flight the legs are tucked; they reach down during the hover and spread to stand once landed.
- `PERCH_LIFT` is now 6 px: the height the thorax stands above the head.

**Resting**
- Positional drift is zero apart from the flower itself. The butterfly is locked to its flower head and moves with the head's sway and dip; this adds up to about 4 px over the final second.
- The flower dip under the weight is now 3.2 px (was 5.5), a very slight bend.
- Wings: see stage 4 above.
- The shadow now fades faster with height, so only parts near the surface cast a visible shadow.

**Checks**
- Close-ups at touchdown and at 8.2 s / 8.99 s, at about 2× zoom, show the feet on the daisy petals (blue) and the forget-me-not florets (pink). Orange still sits on its spacebar daisy.
- Played back live in the browser at normal speed: 60 fps median.
- The video is still exactly 540 frames / 9.000 s.
