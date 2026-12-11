"""Phase 2 data: key masks + botanical clusters with roots and growth-order fields.

Outputs (assets/web/growth/):
  keyid.png            full-res 8-bit key index map (0 = no key)
  {grass,leaves,flowers}-meta.png   half-res RGB: R = growth order 0..255 within
                       the cluster (0 = root, 255 = last tip/petal), G = cluster id
  scene.json           keys, clusters (bbox, root, kind params), constants
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from skimage.graph import MCP_Geometric

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from key_layout import build  # noqa: E402

OUT = ROOT / "assets/web/growth"
CLEAN = ROOT / "Gemini_Generated_Image_d7f02yd7f02yd7f0.jpeg"
W, H = 2720, 1530
SKIRT = np.array([-8.0, 34.0])  # top face -> plate offset of a keycap in image px
Y_STRETCH = 1.6                  # plate is foreshortened vertically; distances use this

# Image-space homography from key units, fitted to 38 keycap faces (mean residual ~5 px).
H_KEYS = None


def fit_homography(kb):
    from skimage.morphology import disk, opening
    L = nd.gaussian_filter(kb.mean(2), 2)
    moss = np.asarray(Image.open(ROOT / "assets/clean/moss.png"))[..., 3]
    interior = nd.binary_fill_holes(nd.binary_closing(moss > 40, iterations=6))
    g = nd.gaussian_gradient_magnitude(L, 2)
    tops = opening(((g < 5) & (L > 150) & interior)[::2, ::2], disk(6))
    lab, k = nd.label(tops)
    cents = nd.center_of_mass(tops, lab, range(1, k + 1))
    C = {i + 1: (c[1] * 2, c[0] * 2) for i, c in enumerate(cents)}
    M = {19: (2, 2), 21: (3, 2), 23: (4, 2), 27: (5, 2), 29: (6, 2), 32: (7, 2), 38: (8, 2), 40: (9, 2), 44: (10, 2), 49: (11, 2),
         30: (2.25, 3), 33: (3.25, 3), 37: (4.25, 3), 41: (5.25, 3), 43: (6.25, 3), 48: (7.25, 3), 55: (8.25, 3), 59: (9.25, 3),
         64: (10.25, 3), 67: (11.25, 3), 69: (12.25, 3), 45: (2.75, 4), 50: (3.75, 4), 56: (4.75, 4), 60: (5.75, 4), 65: (6.75, 4),
         68: (7.75, 4), 70: (8.75, 4), 74: (9.75, 4), 76: (10.75, 4), 77: (11.75, 4),
         13: (4.5, 1), 16: (5.5, 1), 18: (6.5, 1), 20: (7.5, 1), 22: (8.5, 1), 26: (9.5, 1), 28: (10.5, 1)}
    src = np.array([[x, y + 0.5] for x, y in M.values()], np.float32)
    dst = np.array([C[i] for i in M], np.float32)
    Hm, _ = cv2.findHomography(src, dst, 0)
    return Hm


def keys_and_mask(kb):
    Hm = fit_homography(kb)
    L = kb.mean(2)
    keys = build()
    lab = np.zeros((H, W), np.uint8)
    out = []
    order = sorted(range(len(keys)), key=lambda i: (keys[i]["row"], keys[i]["x"]))  # back→front, left→right
    for i in order:
        k = keys[i]
        x, w, r = k["x"], k["w"], k["row"]
        quad = lambda e, ey: np.array([[x + e, r + ey], [x + w - e, r + ey], [x + w - e, r + 1 - ey], [x + e, r + 1 - ey]], np.float32)
        top = cv2.perspectiveTransform(quad(0.10, 0.10)[None], Hm)[0]         # sculpted top face (raised)
        base = cv2.perspectiveTransform(quad(0.035, 0.05)[None], Hm)[0] + SKIRT  # wider foot on the plate
        hull = cv2.convexHull(np.concatenate([top, base]).astype(np.float32)).astype(np.int32)
        cv2.fillConvexPoly(lab, hull, i + 1)
    lab[L < 95] = 0  # drop deep inter-key shadow...
    for i in range(len(keys)):  # ...but keep dark legends inside each cap
        m = nd.binary_fill_holes(lab == i + 1)
        lab[m & (lab == 0)] = i + 1
    for i, k in enumerate(keys):
        m = lab == i + 1
        ys, xs = np.nonzero(m)
        x, w, r = k["x"], k["w"], k["row"]
        c = cv2.perspectiveTransform(np.array([[[x + w / 2, r + 0.5]]], np.float32), Hm)[0, 0]
        out.append(dict(id=i + 1, label=k["label"], codes=k["codes"], cx=round(float(c[0]), 1), cy=round(float(c[1]), 1),
                        w=k["w"], bbox=[int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]))
    return out, lab


def petal_mask(rgb, a):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    green = (g >= r) & (g >= b) & ((mx - mn) > 25) & (g < 200)
    return (a > 40) & ~green & ((mx > 150) | ((b > g + 8) & (mx > 110)))


def clusters_for(layer, rgba, kind, rng):
    """Group a layer into botanical clusters, find roots, compute growth order (half res)."""
    a = rgba[..., 3].astype(np.float32)
    h2, w2 = H // 2, W // 2
    a2 = np.asarray(Image.fromarray(rgba[..., 3]).resize((w2, h2), Image.BOX)).astype(np.float32)
    rgb2 = np.asarray(Image.fromarray(rgba[..., :3]).resize((w2, h2), Image.BOX)).astype(np.float32)
    solid = a2 > 10
    core = a2 > 60
    lab, n = nd.label(nd.binary_dilation(core, iterations=1), structure=np.ones((3, 3)))
    lab = lab * solid
    # pixels that are solid but not in any core group join the nearest group
    _, (jy, jx) = nd.distance_transform_edt(lab == 0, return_indices=True)
    lab = np.where(solid, lab[jy, jx], 0)
    sizes = nd.sum(solid, lab, range(1, n + 1))
    # fold specks (< 40 px at half res) into their nearest real cluster
    big = np.isin(lab, np.nonzero(sizes >= 60)[0] + 1)
    _, (iy, ix) = nd.distance_transform_edt(~big, return_indices=True)
    small = solid & ~big
    lab[small] = lab[iy[small], ix[small]]
    # split sprawling, sparse groups (separate sprigs touching via faint blades)
    nxt = lab.max() + 1
    for i in [i for i in np.unique(lab) if i > 0]:
        m = lab == i
        ys, xs = np.nonzero(m)
        bbox_area = (np.ptp(ys) + 1) * (np.ptp(xs) + 1)
        if bbox_area < 6000 or m.sum() / bbox_area > 0.22:
            continue
        sl, sn = nd.label(nd.binary_erosion(m & (a2 > 150), iterations=1), structure=np.ones((3, 3)))
        ssz = nd.sum(sl > 0, sl, range(1, sn + 1))
        keep = np.nonzero(ssz >= 60)[0] + 1
        if len(keep) < 2:
            continue
        seedmap = np.where(np.isin(sl, keep), sl, 0)
        _, (ky, kx) = nd.distance_transform_edt(seedmap == 0, return_indices=True)
        part = seedmap[ky, kx]
        for j, kk in enumerate(keep):
            if j:
                lab[m & (part == kk)] = nxt
                nxt += 1
    ids = [i for i in np.unique(lab) if i > 0]
    order = np.zeros((h2, w2), np.float32)
    cid = np.zeros((h2, w2), np.uint8)
    petals = petal_mask(rgb2, a2) if kind == "flower" else np.zeros_like(solid)
    out = []
    for new_id, i in enumerate(ids, start=1):
        m = lab == i
        ys, xs = np.nonzero(m)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        sub = m[y0:y1, x0:x1]
        wsub = a2[y0:y1, x0:x1] * sub
        # root: weighted centroid of the lowest 12% of the cluster's mass
        yy = np.nonzero(sub)[0]
        cut = np.percentile(yy, 88)
        base = sub & (np.arange(sub.shape[0])[:, None] >= cut)
        by, bx = np.nonzero(base)
        wb = wsub[by, bx] + 1e-3
        ry, rx = (by * wb).sum() / wb.sum(), (bx * wb).sum() / wb.sum()
        # geodesic growth order through the plant's own pixels from the root
        cost = np.where(sub, 1.0, 25.0)
        seeds = list(zip(by, bx))
        seeds = [seeds[j] for j in np.argsort(np.hypot(by - ry, bx - rx))[:max(3, len(seeds) // 6)]]
        dist, _ = MCP_Geometric(cost).find_costs(seeds)
        dist = np.where(sub, dist, 0)
        psub = petals[y0:y1, x0:x1] & sub
        heads = []
        if kind == "flower" and psub.sum() > 6:
            stem = sub & ~psub
            ds = dist / max(dist[stem].max() if stem.any() else 1, 1)
            ord_ = np.clip(ds, 0, 1) * 0.72
            # petals bloom outward from each head's centre after the stem arrives
            plab, pn = nd.label(nd.binary_dilation(psub, iterations=1) & sub)
            for pi in range(1, pn + 1):
                pm = plab == pi
                pyy, pxx = np.nonzero(pm)
                cy_, cx_ = pyy.mean(), pxx.mean()
                rr = np.hypot(pyy - cy_, pxx - cx_)
                ord_[pyy, pxx] = 0.74 + 0.05 * rng.random() + 0.21 * rr / max(rr.max(), 1)  # staggered heads
                if len(pyy) >= 8:  # head centre/radius (full-res px) + bloom delay for the bud→bloom stage
                    heads.append([round(float((x0 + cx_) * 2), 1), round(float((y0 + cy_) * 2), 1),
                                  round(float(rr.max() * 2 + 6), 1), round(float(rng.random()), 3)])
        else:
            ord_ = dist / max(dist.max(), 1)
        o = order[y0:y1, x0:x1]
        o[sub] = ord_[sub]
        c = cid[y0:y1, x0:x1]
        c[sub] = new_id
        X0, Y0, X1, Y1 = x0 * 2, y0 * 2, x1 * 2, y1 * 2
        rootx, rooty = (x0 + rx) * 2, (y0 + ry) * 2
        out.append(dict(id=new_id, bbox=[int(X0), int(Y0), int(X1), int(Y1)], root=[round(float(rootx), 1), round(float(rooty), 1)],
                        h=int(max(rooty - Y0, 8)), area=int(sub.sum() * 4),
                        seed=round(float(rng.random()), 4), seed2=round(float(rng.random()), 4),
                        heads=sorted(heads, key=lambda h: -h[2])[:8]))
    # grow ids/order 3 texels outward so faint full-res edge pixels never sample id 0
    _, (fy, fx) = nd.distance_transform_edt(cid == 0, return_indices=True)
    near = nd.distance_transform_edt(cid == 0) <= 3
    order = np.where(near, order[fy, fx], 0)
    cid = np.where(near, cid[fy, fx], 0).astype(np.uint8)
    meta = np.zeros((h2, w2, 3), np.uint8)
    meta[..., 0] = np.clip(order * 255 + 0.5, 0, 255).astype(np.uint8)
    meta[..., 1] = cid
    Image.fromarray(meta).save(OUT / f"{layer}-meta.png", optimize=True)
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    kb = np.asarray(Image.open(CLEAN).convert("RGB")).astype(np.float32)
    keys, keylab = keys_and_mask(kb)
    Image.fromarray(keylab).save(OUT / "keyid.png", optimize=True)

    rng = np.random.default_rng(20261210)
    layers = {}
    for layer, kind in [("grass", "grass"), ("leaves", "leaf"), ("flowers", "flower")]:
        rgba = np.asarray(Image.open(ROOT / "assets/clean" / f"{layer}.png").convert("RGBA"))
        layers[layer] = dict(kind=kind, clusters=clusters_for(layer, rgba, kind, rng))
        print(layer, len(layers[layer]["clusters"]), "clusters")

    # moss reach: farthest moss pixel (foreshortening-corrected) from its nearest key centre
    moss = np.asarray(Image.open(ROOT / "assets/clean/moss.png"))[..., 3]
    ys, xs = np.nonzero(moss[::6, ::6] > 30)
    P = np.stack([xs * 6, ys * 6 * Y_STRETCH], 1)
    K = np.array([[k["cx"], k["cy"] * Y_STRETCH] for k in keys])
    d = np.sqrt(((P[:, None, :] - K[None]) ** 2).sum(-1)).min(1)
    roots = np.array([c["root"] for L in layers.values() for c in L["clusters"]])
    dr = np.sqrt(((np.stack([roots[:, 0], roots[:, 1] * Y_STRETCH], 1)[:, None] - K[None]) ** 2).sum(-1)).min(1)
    print(f"moss reach p99={np.percentile(d, 99):.0f} max={d.max():.0f}; plant-root reach max={dr.max():.0f}")
    # moss coverage samples for the demo planner (stride 40 px)
    ys, xs = np.nonzero(moss[::40, ::40] > 60)
    samples = [[int(x * 40), int(y * 40)] for x, y in zip(xs, ys)]

    scene = dict(width=W, height=H, yStretch=Y_STRETCH, skirt=SKIRT.tolist(), keys=keys, layers=layers,
                 mossSamples=samples, mossReach=float(np.percentile(d, 99.5)))
    (OUT / "scene.json").write_text(json.dumps(scene, separators=(",", ":")))
    print("keys", len(keys), "moss samples", len(samples))


if __name__ == "__main__":
    main()
