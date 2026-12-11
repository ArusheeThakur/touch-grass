"""Clean the supplied butterflies and split each into body (+antennae) and left/right wings.

Originals stay untouched. For each butterfly this writes
  assets/clean/butterfly-<name>.png            cleaned full-res asset (stray specks removed)
  assets/web/butterflies/<name>/butterfly.webp colour, downscaled
  assets/web/butterflies/<name>/parts.png      R = body, G = left wing, B = right wing (soft masks)
  assets/web/butterflies/<name>/rig.json       body axis + hinge geometry in texture pixels
  renders/butterfly-parts-<name>.jpg           check image of the split
"""
import json
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent
SIZE = 1024  # drawn ~240 px wide, so this keeps ample detail for mipmaps

# Body axis measured on the 2048 px sources: abdomen tip -> front of the head.
# a/t/h = half-widths of abdomen, thorax, head (px); j = fraction of the length where the thorax starts.
BUTTERFLIES = {
    'blue':   dict(src='Gemini_Generated_Image_18otk718otk718ot.png',     tip=(885, 1335),  head=(1050, 885), a=34, t=62, h=48, j=0.45),
    'pink':   dict(src='Gemini_Generated_Image_18otk718otk718ot (1).png', tip=(1220, 1410), head=(1025, 880), a=46, t=66, h=52, j=0.43),
    'orange': dict(src='Gemini_Generated_Image_18otk718otk718ot (2).png', tip=(840, 1450),  head=(1050, 890), a=32, t=62, h=48, j=0.52),
}


def clean(rgba):
    """Keep the butterfly and anything real attached to it; drop the faint specks scattered over the canvas."""
    a = rgba[..., 3]
    lab, n = nd.label(a > 0)
    sizes = nd.sum(np.ones_like(a), lab, range(1, n + 1))
    main = lab == (np.argmax(sizes) + 1)
    near = nd.binary_dilation(main, iterations=40)
    peak = nd.maximum(a, lab, range(1, n + 1))
    keep = main.copy()
    for i in np.nonzero(peak > 60)[0] + 1:
        m = lab == i
        if (m & near).any():
            keep |= m
    out = rgba.copy()
    out[..., 3] = np.where(keep, a, 0)
    out[~keep, :3] = 0
    return out


def split(name, cfg):
    src = np.asarray(Image.open(ROOT / cfg['src']).convert('RGBA'))
    rgba = clean(src)
    Image.fromarray(rgba).save(ROOT / f'assets/clean/butterfly-{name}.png', optimize=True)

    alpha = rgba[..., 3].astype(np.float32)
    H, W = alpha.shape
    TIP, HEAD = np.array(cfg['tip'], float), np.array(cfg['head'], float)
    L = np.linalg.norm(HEAD - TIP)
    fwd = (HEAD - TIP) / L
    side = np.array([-fwd[1], fwd[0]])  # the butterfly's right, seen from above
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    rel = np.stack([xx - TIP[0], yy - TIP[1]], -1)
    s, v = rel @ fwd, rel @ side
    a_, t_, h_, j = cfg['a'], cfg['t'], cfg['h'], cfg['j']
    prof = [(0, a_ * 0.4), (0.06, a_ * 0.85), (j * 0.6, a_), (j, a_), (j + 0.04, t_ * 0.9), (0.82, t_), (0.88, h_), (0.95, h_ * 0.7), (1.0, 0)]
    ps, pw = np.array(prof).T
    half = np.interp(s / L, ps, pw, left=0, right=0)
    body = (np.abs(v) <= half) & (alpha > 0)

    # antennae: thin structures ahead of the head, inside a forward wedge, plus their clubbed tips
    solid = alpha > 40
    thin = solid & ~nd.binary_opening(solid, structure=np.ones((11, 11)))
    wedge = (s > 0.9 * L) & (np.abs(v) < 1.2 * (s - 0.9 * L) + 50)
    ant = nd.binary_dilation(thin & wedge, iterations=2) & (alpha > 0)
    lab, n = nd.label((alpha > 0) & (s > 1.02 * L))
    sizes = nd.sum(np.ones_like(alpha), lab, range(1, n + 1))
    touch = nd.binary_dilation(ant, iterations=3)
    for i, sz in enumerate(sizes, 1):
        if sz < 6000 and (touch & (lab == i)).any():
            ant |= lab == i
    body |= ant

    # wing roots tuck a few px under the body's rim so no seam opens at the hinge
    near = body & ~ant & ~nd.binary_erosion(body, iterations=14) & (alpha > 0)
    wings = (alpha > 0) & ~body
    wl = ((wings | near) & (v < 0)).astype(np.float32)
    wr = ((wings | near) & (v >= 0)).astype(np.float32)
    parts = np.stack([nd.gaussian_filter(body.astype(np.float32), 1.2), nd.gaussian_filter(wl, 1.0), nd.gaussian_filter(wr, 1.0)], -1)
    parts = (np.clip(parts, 0, 1) * 255).astype(np.uint8)

    out = ROOT / 'assets/web/butterflies' / name
    out.mkdir(parents=True, exist_ok=True)
    k = SIZE / W
    Image.fromarray(rgba).resize((SIZE, SIZE), Image.LANCZOS).save(out / 'butterfly.webp', quality=92, alpha_quality=100, method=6)
    Image.fromarray(parts).resize((SIZE, SIZE), Image.BILINEAR).save(out / 'parts.png', optimize=True)

    thorax = (s > j * L) & (s < 0.85 * L)
    vb = v[body & ~ant & thorax]
    cols = np.nonzero(alpha.max(0) > 0)[0]
    rig = dict(size=SIZE, fwd=fwd.tolist(), side=side.tolist(),
               hingeLeft=float(vb.min() * k * 0.8), hingeRight=float(vb.max() * k * 0.8),
               centre=((TIP + fwd * L * (j + 0.85) / 2) * k).tolist(),  # mid-thorax, where the wings attach
               wingspan=float(np.ptp(cols) * k))
    (out / 'rig.json').write_text(json.dumps(rig, indent=1))

    viz = rgba[..., :3].astype(np.float32) * 0.5
    viz[..., 0] += parts[..., 1] * 0.5
    viz[..., 1] += parts[..., 0] * 0.5
    viz[..., 2] += parts[..., 2] * 0.5
    Image.fromarray(np.clip(viz, 0, 255).astype(np.uint8)).resize((700, 700)).save(ROOT / f'renders/butterfly-parts-{name}.jpg', quality=88)
    print(name, json.dumps(rig))


if __name__ == '__main__':
    for name, cfg in BUTTERFLIES.items():
        split(name, cfg)
