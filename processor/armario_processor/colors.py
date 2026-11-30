"""Dominant colors: k-means in CIELAB over foreground pixels, mapped to the named palette."""

import numpy as np

from .taxonomy import PALETTE

MAX_COLORS = 3
MIN_SHARE = 0.08
K = 5
MAX_SAMPLES = 20_000
ALPHA_THRESHOLD = 200
# Photographed fabric never reaches the palette's extremes (white shirts land near L=85, black shoes near L=20)
# and looks less saturated than it is. Matching compresses palette lightness toward mid-grey, boosts the
# measured chroma, and weights lightness half as much as hue/chroma (kL=2, as in textile color tolerances).
L_COMPRESSION = 0.7
CHROMA_BOOST = 1.2
KL = 2.0
# A small but saturated area (logo stripes, piping) still counts as a color.
ACCENT_MIN_SHARE = 0.03
ACCENT_MIN_CHROMA = 30.0


def srgb_to_lab(rgb: np.ndarray) -> np.ndarray:
    """(N, 3) uint8/float 0..255 sRGB -> (N, 3) CIELAB (D65)."""
    c = np.asarray(rgb, dtype=np.float64) / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    m = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
    xyz = c @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > (6 / 29) ** 3, np.cbrt(xyz), xyz / (3 * (6 / 29) ** 2) + 4 / 29)
    return np.stack([116 * f[:, 1] - 16, 500 * (f[:, 0] - f[:, 1]), 200 * (f[:, 1] - f[:, 2])], axis=1)


def ciede2000(lab1: np.ndarray, lab2: np.ndarray, kl: float = 1.0) -> np.ndarray:
    """Pairwise CIEDE2000 distance; lab1 (N, 3), lab2 (M, 3) -> (N, M). kl > 1 weights lightness less."""
    L1, a1, b1 = (lab1[:, None, i] for i in range(3))
    L2, a2, b2 = (lab2[None, :, i] for i in range(3))
    C1, C2 = np.hypot(a1, b1), np.hypot(a2, b2)
    Cm7 = ((C1 + C2) / 2) ** 7
    G = 0.5 * (1 - np.sqrt(Cm7 / (Cm7 + 25.0**7)))
    a1p, a2p = a1 * (1 + G), a2 * (1 + G)
    C1p, C2p = np.hypot(a1p, b1), np.hypot(a2p, b2)
    h1p = np.degrees(np.arctan2(b1, a1p)) % 360
    h2p = np.degrees(np.arctan2(b2, a2p)) % 360
    dLp, dCp = L2 - L1, C2p - C1p
    dh = h2p - h1p
    dh = np.where(dh > 180, dh - 360, np.where(dh < -180, dh + 360, dh))
    dh = np.where(C1p * C2p == 0, 0, dh)
    dHp = 2 * np.sqrt(C1p * C2p) * np.sin(np.radians(dh / 2))
    Lpm, Cpm = (L1 + L2) / 2, (C1p + C2p) / 2
    hsum = h1p + h2p
    hpm = np.where(np.abs(h1p - h2p) > 180, np.where(hsum < 360, hsum + 360, hsum - 360), hsum) / 2
    hpm = np.where(C1p * C2p == 0, hsum, hpm)
    T = (1 - 0.17 * np.cos(np.radians(hpm - 30)) + 0.24 * np.cos(np.radians(2 * hpm))
         + 0.32 * np.cos(np.radians(3 * hpm + 6)) - 0.20 * np.cos(np.radians(4 * hpm - 63)))
    d_theta = 30 * np.exp(-(((hpm - 275) / 25) ** 2))
    Rc = 2 * np.sqrt(Cpm**7 / (Cpm**7 + 25.0**7))
    Sl = 1 + 0.015 * (Lpm - 50) ** 2 / np.sqrt(20 + (Lpm - 50) ** 2)
    Sc, Sh = 1 + 0.045 * Cpm, 1 + 0.015 * Cpm * T
    Rt = -np.sin(np.radians(2 * d_theta)) * Rc
    return np.sqrt((dLp / (kl * Sl)) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh))


PALETTE_LAB = srgb_to_lab(np.array([[int(h[i : i + 2], 16) for i in (1, 3, 5)] for _, h, _ in PALETTE]))
MATCH_LAB = PALETTE_LAB.copy()
MATCH_LAB[:, 0] = 50 + (MATCH_LAB[:, 0] - 50) * L_COMPRESSION


def nearest_palette(lab: np.ndarray) -> np.ndarray:
    """Index of the palette color each measured Lab color (N, 3) is named as."""
    adjusted = lab.copy()
    adjusted[:, 1:] *= CHROMA_BOOST
    return ciede2000(adjusted, MATCH_LAB, kl=KL).argmin(1)


def kmeans(x: np.ndarray, k: int, iters: int = 20, seed: int = 0) -> tuple[np.ndarray, np.ndarray]:
    """Plain k-means with k-means++ init. Returns (centers, labels)."""
    rng = np.random.default_rng(seed)
    k = min(k, len(x))
    centers = [x[rng.integers(len(x))]]
    for _ in range(1, k):
        d = np.min(((x[:, None] - np.array(centers)[None]) ** 2).sum(-1), axis=1)
        if d.sum() == 0:
            break
        centers.append(x[rng.choice(len(x), p=d / d.sum())])
    c = np.array(centers)
    for _ in range(iters):
        labels = ((x[:, None] - c[None]) ** 2).sum(-1).argmin(1)
        new = np.array([x[labels == j].mean(0) if np.any(labels == j) else c[j] for j in range(len(c))])
        if np.allclose(new, c):
            break
        c = new
    return c, ((x[:, None] - c[None]) ** 2).sum(-1).argmin(1)


def extract_colors(rgba: np.ndarray) -> list[dict]:
    """rgba (H, W, 4) uint8 -> up to 3 palette colors [{name, hex, neutral, share}], by share desc."""
    px = rgba.reshape(-1, 4)
    fg = px[px[:, 3] >= ALPHA_THRESHOLD, :3]
    if len(fg) < 50:  # mask failed; fall back to every pixel
        fg = px[:, :3]
    if len(fg) > MAX_SAMPLES:
        fg = fg[np.random.default_rng(0).choice(len(fg), MAX_SAMPLES, replace=False)]
    lab = srgb_to_lab(fg)
    centers, labels = kmeans(lab, K)
    shares = np.bincount(labels, minlength=len(centers)) / len(labels)
    share_by: dict[int, float] = {}
    for idx, share in zip(nearest_palette(centers), shares):
        share_by[int(idx)] = share_by.get(int(idx), 0.0) + float(share)
    ranked = sorted(share_by, key=lambda i: -share_by[i])
    picked = [i for i in ranked if share_by[i] >= MIN_SHARE][:MAX_COLORS] or ranked[:1]

    # k-means folds small saturated areas into bigger clusters, so look for an accent separately.
    vivid = lab[np.hypot(lab[:, 1], lab[:, 2]) >= ACCENT_MIN_CHROMA]
    if len(vivid) / len(lab) >= ACCENT_MIN_SHARE and not any(not PALETTE[i][2] for i in picked):
        vc, vl = kmeans(vivid, 2)
        main = int(np.bincount(vl).argmax())
        accent = int(nearest_palette(vc[main : main + 1])[0])
        if accent not in picked:
            share_by[accent] = float((vl == main).sum()) / len(lab)
            picked = picked[: MAX_COLORS - 1] + [accent]

    return [{"name": PALETTE[i][0], "hex": PALETTE[i][1], "neutral": PALETTE[i][2], "share": round(share_by[i], 3)}
            for i in picked]
