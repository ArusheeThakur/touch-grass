"""Phase 1 asset cleaning for Touch Grass.exe.

Reads the original Nano Banana exports (left untouched) and writes:
  assets/clean/*.png   lossless cleaned masters (original canvas size + alignment)
  assets/web/*.webp    web versions used by the preview
Steps per vegetation layer: stray-speck removal, cross-layer de-duplication,
edge colour decontamination (un-mix against the clean keyboard that sat behind
the layer in the hero). Butterfly: speck removal + edge bleed only.
"""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent
G = "Gemini_Generated_Image_d7f02yd7f02yd7f0"
SRC = {
    "keyboard-hero": "Gemini_Generated_Image_d54q5ud54q5ud54q.jpeg",
    "keyboard-clean": G + ".jpeg",
    "moss": G + ".png",
    "grass": G + " (3).png",
    "leaves": G + " (1).png",
    "flowers": G + " (2).png",
    "butterfly": "Gemini_Generated_Image_uuimn0uuimn0uuim.png",
}
ORDER = ["moss", "grass", "leaves", "flowers"]
# upper layer -> lower layer that owns duplicated elements
DEDUP = [("flowers", "grass"), ("grass", "moss"), ("leaves", "moss")]


def load(name):
    return np.asarray(Image.open(ROOT / SRC[name]).convert("RGBA")).astype(np.float32)


def remove_specks(a, max_area=40, max_peak=128, keep_dist=12):
    al = a[..., 3]
    m = al > 8
    lab, k = nd.label(m, structure=np.ones((3, 3)))
    if k == 0:
        return a, 0
    idx = np.arange(1, k + 1)
    area = nd.sum(m, lab, idx)
    peak = nd.maximum(al, lab, idx)
    big = np.isin(lab, idx[area >= 200])
    dist = nd.distance_transform_edt(~big)
    mind = nd.minimum(dist, lab, idx)
    drop = idx[(area < max_area) & (peak < max_peak) & (mind > keep_dist)]
    kill = np.isin(lab, drop) | (al < 6)
    a = a.copy()
    a[kill] = 0
    return a, len(drop)


def dedup(upper, lower, thresh=0.5):
    """Drop components of `upper` that are mostly a pixel-copy of `lower`."""
    ua, la = upper[..., 3], lower[..., 3]
    m = ua > 8
    lab, k = nd.label(nd.binary_dilation(m, iterations=2) & m, structure=np.ones((3, 3)))
    both = (ua > 128) & (la > 128)
    same = both & (np.abs(upper[..., :3] - lower[..., :3]).mean(2) < 20)
    idx = np.arange(1, k + 1)
    solid = nd.sum(ua > 128, lab, idx)
    dup = nd.sum(same, lab, idx)
    frac = np.where(solid > 0, dup / np.maximum(solid, 1), 0)
    drop = idx[(frac > thresh) & (solid > 15)]
    out = upper.copy()
    out[np.isin(lab, drop)] = 0
    return out, len(drop), int(nd.sum(ua > 8, lab, drop).sum()) if len(drop) else 0


def decontaminate(a, behind=None, core_a=242, reach=8):
    """Replace semi-transparent edge colour with foreground-only colour."""
    al = a[..., 3] / 255.0
    rgb = a[..., :3]
    core = a[..., 3] >= core_a
    dist, (iy, ix) = nd.distance_transform_edt(~core, return_indices=True)
    near = rgb[iy, ix]
    edge = (al > 0) & (al < core_a / 255.0)
    if behind is not None:
        alc = np.clip(al, 0.15, 1)[..., None]
        unmix = np.clip((rgb - (1 - alc) * behind) / alc, 0, 255)
    else:
        unmix = rgb
    w = np.clip((al - 0.2) / 0.6, 0, 1)[..., None]
    has_near = (dist <= reach)[..., None]
    f = np.where(has_near, near * (1 - w) + unmix * w, unmix)
    # never let an edge get brighter than its body (that is what a halo is)
    f = np.where(has_near, np.minimum(f, np.maximum(near * 1.12, near + 10)), f)
    out = a.copy()
    out[..., :3] = np.where(edge[..., None], f, rgb)
    out[a[..., 3] == 0, :3] = 0
    return out


def save(a, name, sub="clean"):
    d = ROOT / "assets" / sub
    d.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(a + 0.5, 0, 255).astype(np.uint8)).save(d / f"{name}.png", optimize=True)


def main():
    clean_kb = load("keyboard-clean")[..., :3]
    L = {n: load(n) for n in ORDER}
    report = []
    for n in ORDER:
        L[n], k = remove_specks(L[n])
        report.append(f"{n}: removed {k} stray specks")
    for up, lo in DEDUP:
        L[up], k, px = dedup(L[up], L[lo])
        report.append(f"{up}: removed {k} elements duplicated in {lo} ({px} px)")
    for n in ORDER:
        L[n] = decontaminate(L[n], behind=clean_kb)
        save(L[n], n)
    bf = load("butterfly")
    bf, k = remove_specks(bf)
    bf = decontaminate(bf, behind=None)
    save(bf, "butterfly")
    report.append(f"butterfly: removed {k} stray specks, edge bleed applied")
    print("\n".join(report))


if __name__ == "__main__":
    main()
