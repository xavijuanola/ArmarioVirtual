import hashlib
import io

import numpy as np
import pytest
from PIL import Image, ImageDraw

DIM = 64


def _vec(key: str) -> np.ndarray:
    seed = int.from_bytes(hashlib.sha256(key.encode()).digest()[:8], "little")
    v = np.random.default_rng(seed).normal(size=DIM)
    return v / np.linalg.norm(v)


class FakeModels:
    """Deterministic stand-in: background = pixels close to the corner color; random-but-stable embeddings."""

    logit_scale = 100.0

    def remove_background(self, img: Image.Image) -> Image.Image:
        a = np.asarray(img.convert("RGB")).astype(int)
        dist = np.abs(a - a[0, 0]).sum(-1)
        rgba = np.dstack([a, np.where(dist > 60, 255, 0)]).astype(np.uint8)
        return Image.fromarray(rgba, "RGBA")

    # Color -> ATR label, for mirror-photo tests (4 upper clothes, 6 pants, 9 left shoe).
    seg_colors: dict[tuple, int] = {}

    def embed_image(self, img: Image.Image) -> np.ndarray:
        """Same dominant (non-white, quantized) color -> same vector, so crops match their item."""
        px = np.asarray(img.convert("RGB")).reshape(-1, 3)
        px = px[np.abs(px.astype(int) - 255).sum(1) > 30]
        if not len(px):
            return _vec("blank")
        q = (px // 32).astype(int)
        vals, counts = np.unique(q, axis=0, return_counts=True)
        return _vec(str(tuple(vals[counts.argmax()])))

    def segment(self, img: Image.Image) -> np.ndarray:
        a = np.asarray(img.convert("RGB")).astype(int)
        out = np.zeros(a.shape[:2], np.uint8)
        for color, label in self.seg_colors.items():
            out[np.abs(a - np.array(color)).sum(-1) < 40] = label
        return out

    def try_on(self, person: Image.Image, garment: Image.Image, mask: np.ndarray) -> Image.Image:
        """Paints the masked area with the garment's mean color (enough to check the plumbing)."""
        a = np.asarray(person).copy()
        g = np.asarray(garment).reshape(-1, 3)
        g = g[np.abs(g.astype(int) - 255).sum(1) > 30]
        a[mask] = g.mean(0) if len(g) else 128
        return Image.fromarray(a)

    # Color -> Fashionpedia label, for splitting a jacket from the top under it (5 jacket, 2 t-shirt).
    garment_colors: dict[tuple, int] = {}

    def segment_garments(self, img: Image.Image) -> np.ndarray:
        a = np.asarray(img.convert("RGB")).astype(int)
        out = np.zeros(a.shape[:2], np.uint8)
        for color, label in self.garment_colors.items():
            out[np.abs(a - np.array(color)).sum(-1) < 40] = label
        return out

    def embed_texts(self, texts: list[str]) -> np.ndarray:
        return np.stack([_vec(t) for t in texts])


def synthetic_photo(size=(4000, 3000), bg=(200, 200, 200), shapes=(((30, 42, 70), (0.3, 0.2, 0.7, 0.8)),),
                    fmt="JPEG", stripes=None) -> bytes:
    """Solid-color rectangles on a plain background. Box coords are fractions of the size.
    stripes=(color, period_px) paints horizontal stripes over the first shape."""
    img = Image.new("RGB", size, bg)
    d = ImageDraw.Draw(img)
    w, h = size
    for color, (x0, y0, x1, y1) in shapes:
        d.rectangle((x0 * w, y0 * h, x1 * w, y1 * h), fill=color)
    if stripes:
        color, period = stripes
        x0, y0, x1, y1 = shapes[0][1]
        for y in range(int(y0 * h), int(y1 * h), period * 2):
            d.rectangle((x0 * w, y, x1 * w, min(y + period, y1 * h)), fill=color)
    buf = io.BytesIO()
    img.save(buf, fmt, quality=92)
    return buf.getvalue()


@pytest.fixture
def fake_models():
    return FakeModels()
