"""Builds the contact-shadow layer, the static reconstruction, comparison
renders against the hero, and WebP exports for the browser preview."""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent
HERO = ROOT / "Gemini_Generated_Image_d54q5ud54q5ud54q.jpeg"
CLEAN = ROOT / "Gemini_Generated_Image_d7f02yd7f02yd7f0.jpeg"
LAYERS = ["moss", "grass", "leaves", "flowers"]
SHADOW_SIGMA, SHADOW_STRENGTH = 8, 0.25  # tuned by grid search against the hero


def rgba(p):
    return np.asarray(Image.open(p).convert("RGBA")).astype(np.float32)


def keyboard_mask(kb):
    h, w = kb.shape[:2]
    small = np.asarray(Image.fromarray(kb.astype(np.uint8)).resize((w // 4, h // 4), Image.BOX)).astype(float)
    yy, xx = np.mgrid[0:small.shape[0], 0:small.shape[1]].astype(float)
    border = np.zeros(small.shape[:2], bool)
    border[:20] = border[-20:] = True
    border[:, :20] = border[:, -20:] = True
    A = np.stack([np.ones_like(xx), xx, yy, xx * yy, xx ** 2, yy ** 2], -1).reshape(-1, 6)
    fit = np.stack([A @ np.linalg.lstsq(A[border.ravel()], small[..., c].ravel()[border.ravel()], rcond=None)[0]
                    for c in range(3)], -1).reshape(small.shape)
    m = nd.binary_fill_holes(nd.binary_opening(np.abs(small - fit).max(2) > 18, iterations=2))
    m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).resize((w, h), Image.BILINEAR)).astype(np.float32) / 255
    return nd.gaussian_filter(m, 2)


def over(dst, src):
    a = src[..., 3:] / 255
    return src[..., :3] * a + dst * (1 - a)


def main():
    out_r = ROOT / "renders"
    out_r.mkdir(exist_ok=True)
    hero = rgba(HERO)[..., :3]
    kb = rgba(CLEAN)[..., :3]
    L = {n: rgba(ROOT / "assets/clean" / f"{n}.png") for n in LAYERS}

    U = 1 - np.prod([1 - L[n][..., 3] / 255 for n in LAYERS], 0)
    kbm = keyboard_mask(kb)
    shadow = np.clip(nd.gaussian_filter(U, SHADOW_SIGMA) * SHADOW_STRENGTH, 0, 1) * kbm
    sh_img = np.zeros(kb.shape[:2] + (4,), np.uint8)
    sh_img[..., :3] = (38, 30, 12)  # warm dark tone instead of neutral black
    sh_img[..., 3] = np.clip(shadow * 255 + 0.5, 0, 255).astype(np.uint8)
    Image.fromarray(sh_img).save(ROOT / "assets/clean/contact-shadow.png", optimize=True)

    sh = sh_img.astype(np.float32)
    # naive = original layers, no shadow (baseline for the report)
    naive = kb.copy()
    G = "Gemini_Generated_Image_d7f02yd7f02yd7f0"
    orig = {"moss": G + ".png", "grass": G + " (3).png", "leaves": G + " (1).png", "flowers": G + " (2).png"}
    for n in LAYERS:
        naive = over(naive, rgba(ROOT / orig[n]))
    comp = over(kb, sh)
    for n in LAYERS:
        comp = over(comp, L[n])

    Image.fromarray(np.clip(comp + .5, 0, 255).astype(np.uint8)).save(out_r / "reconstruction.png", optimize=True)
    d = np.abs(comp - hero).mean(2)
    heat = np.clip(d * 4, 0, 255).astype(np.uint8)
    Image.fromarray(heat).resize((1360, 765), Image.BOX).save(out_r / "diff-vs-hero.jpg", quality=88)

    ev = (kbm > 0.5) & (U < 0.6)
    for label, img in [("originals, no shadow", naive), ("cleaned + contact shadow", comp)]:
        e = np.abs(img - hero).mean(2)
        print(f"{label:28s} mean|Δ| whole={e.mean():.2f} exposed-keyboard={e[ev].mean():.2f}")

    web = ROOT / "assets/web"
    web.mkdir(parents=True, exist_ok=True)
    Image.open(HERO).convert("RGB").save(web / "keyboard-hero.webp", quality=90, method=6)
    Image.open(CLEAN).convert("RGB").save(web / "keyboard-clean.webp", quality=90, method=6)
    for n in LAYERS + ["contact-shadow", "butterfly"]:
        Image.open(ROOT / "assets/clean" / f"{n}.png").save(web / f"{n}.webp", quality=90, alpha_quality=100, method=6)
    print("web assets:", sorted(p.name for p in web.iterdir()))


if __name__ == "__main__":
    main()
