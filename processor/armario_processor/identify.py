"""Mirror photo -> which wardrobe items am I wearing? Segment clothes, embed each region, match stored embeddings."""

import base64
import io
import time

import numpy as np
from PIL import Image, ImageOps

# ATR labels of mattmdjaga/segformer_b2_clothes -> region, and the item categories each region can match.
REGIONS: dict[str, dict] = {
    "upper": {"labels": [4, 7], "categories": ["top", "outerwear", "knitwear"], "top_k": 5},
    "lower": {"labels": [5, 6], "categories": ["bottom"], "top_k": 3},
    "shoes": {"labels": [9, 10], "categories": ["shoes"], "top_k": 3},
    "hat": {"labels": [1], "categories": ["accessory"], "top_k": 3},
    "scarf": {"labels": [17], "categories": ["accessory"], "top_k": 3},
    "bag": {"labels": [16], "categories": ["accessory"], "top_k": 3},
}
MIN_REGION_FRACTION = 0.004  # ignore specks
WORK_PX = 1024
PHOTO_PX = 1024  # stored on the phone with the wear log
CROP_PX = 256


def _b64_webp(img: Image.Image, max_px: int, quality: int) -> str:
    img = img.copy()
    img.thumbnail((max_px, max_px), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=quality)
    return base64.b64encode(buf.getvalue()).decode()


def region_crop(img: Image.Image, mask: np.ndarray, pad: float = 0.04) -> Image.Image:
    """The masked pixels on white, cropped to their bounding box."""
    ys, xs = np.nonzero(mask)
    p = int(pad * max(img.size))
    box = (max(0, xs.min() - p), max(0, ys.min() - p), min(img.width, xs.max() + p + 1), min(img.height, ys.max() + p + 1))
    white = Image.new("RGB", img.size, (255, 255, 255))
    white.paste(img, mask=Image.fromarray((mask * 255).astype(np.uint8)))
    return white.crop(box)


def identify(photo: bytes, items: list[dict], embeddings: dict[str, np.ndarray], models) -> dict:
    """items: [{id, category}] the phone has; only those with a stored embedding can be matched."""
    timings: dict[str, float] = {}
    t0 = t = time.perf_counter()
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(photo))).convert("RGB")
    img.thumbnail((WORK_PX, WORK_PX), Image.Resampling.BILINEAR)
    labels = models.segment(img)
    timings["segment"] = round((time.perf_counter() - t) * 1000, 1)
    t = time.perf_counter()

    by_cat: dict[str, list[str]] = {}
    for it in items:
        if it["id"] in embeddings:
            by_cat.setdefault(it["category"], []).append(it["id"])

    regions = []
    for name, spec in REGIONS.items():
        mask = np.isin(labels, spec["labels"])
        if mask.mean() < MIN_REGION_FRACTION:
            continue
        crop = region_crop(img, mask)
        emb = models.embed_image(crop)
        ids = [i for c in spec["categories"] for i in by_cat.get(c, [])]
        sims = sorted(((float(embeddings[i] @ emb), i) for i in ids), reverse=True)[: spec["top_k"]]
        regions.append({
            "region": name,
            "candidates": [{"item_id": i, "similarity": round(s, 4)} for s, i in sims],
            "crop_webp": _b64_webp(crop, CROP_PX, 80),
        })
    timings["match"] = round((time.perf_counter() - t) * 1000, 1)
    timings["total"] = round((time.perf_counter() - t0) * 1000, 1)
    return {"regions": regions, "photo_webp": _b64_webp(img, PHOTO_PX, 80), "timings_ms": timings}
