"""Mirror photo -> which wardrobe items am I wearing? Segment clothes, embed each region, match stored embeddings."""

import base64
import io
import time

import numpy as np
from PIL import Image, ImageFilter, ImageOps

from .pipeline import describe, on_white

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
CUTOUT_SRC_PX = 2048  # new items are cut from the photo at this size (segmentation runs at WORK_PX)
# Below this best similarity the region is proposed as a new item (same scale as the app's preselect threshold).
NEW_ITEM_BELOW = 0.6


def _b64_webp(img: Image.Image, max_px: int, quality: int) -> str:
    img = img.copy()
    img.thumbnail((max_px, max_px), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=quality)
    return base64.b64encode(buf.getvalue()).decode()


def region_cutout(img: Image.Image, mask: np.ndarray, pad: float = 0.03) -> Image.Image:
    """The region as an RGBA cutout of `img` (any size): the mask is scaled up and its edge softened."""
    m = Image.fromarray((mask * 255).astype(np.uint8)).resize(img.size, Image.Resampling.NEAREST)
    m = m.filter(ImageFilter.GaussianBlur(max(1, img.width // 800)))
    rgba = img.convert("RGBA")
    rgba.putalpha(m)
    bbox = m.point(lambda a: 255 if a > 16 else 0).getbbox()
    p = int(pad * max(img.size))
    return rgba.crop((max(0, bbox[0] - p), max(0, bbox[1] - p), min(img.width, bbox[2] + p), min(img.height, bbox[3] + p)))


def identify(photo: bytes, items: list[dict], embeddings: dict[str, np.ndarray], models,
             new_ids: list[str] | None = None, styles: list[dict] | None = None) -> tuple[dict, dict[str, np.ndarray]]:
    """items: [{id, category}] the phone has; only those with a stored embedding can be matched.
    new_ids: ids (from the phone) for regions that match nothing well; each such region comes back with a
    `proposal`, a processed item ready to save. Returns (response, {new id: embedding to store})."""
    timings: dict[str, float] = {}
    t0 = t = time.perf_counter()
    full = ImageOps.exif_transpose(Image.open(io.BytesIO(photo))).convert("RGB")
    full.thumbnail((CUTOUT_SRC_PX, CUTOUT_SRC_PX), Image.Resampling.BILINEAR)
    img = full.copy()
    img.thumbnail((WORK_PX, WORK_PX), Image.Resampling.BILINEAR)
    labels = models.segment(img)
    timings["segment"] = round((time.perf_counter() - t) * 1000, 1)
    t = time.perf_counter()

    by_cat: dict[str, list[str]] = {}
    for it in items:
        if it["id"] in embeddings:
            by_cat.setdefault(it["category"], []).append(it["id"])

    free_ids = list(new_ids or [])
    new_embeddings: dict[str, np.ndarray] = {}
    regions = []
    for name, spec in REGIONS.items():
        mask = np.isin(labels, spec["labels"])
        if mask.mean() < MIN_REGION_FRACTION:
            continue
        cutout = region_cutout(full, mask)
        crop = on_white(cutout)
        emb = models.embed_image(crop)
        ids = [i for c in spec["categories"] for i in by_cat.get(c, [])]
        sims = sorted(((float(embeddings[i] @ emb), i) for i in ids), reverse=True)[: spec["top_k"]]
        region = {
            "region": name,
            "candidates": [{"item_id": i, "similarity": round(s, 4)} for s, i in sims],
            "crop_webp": _b64_webp(crop, CROP_PX, 80),
        }
        if free_ids and (not sims or sims[0][0] < NEW_ITEM_BELOW):
            item_id = free_ids.pop(0)
            proposal, new_emb = describe(cutout, styles or [], models, spec["categories"])
            proposal.pop("timings_ms")
            region["proposal"] = {"item_id": item_id, **proposal}
            new_embeddings[item_id] = new_emb
        regions.append(region)
    timings["match"] = round((time.perf_counter() - t) * 1000, 1)
    timings["total"] = round((time.perf_counter() - t0) * 1000, 1)
    return {"regions": regions, "photo_webp": _b64_webp(img, PHOTO_PX, 80), "timings_ms": timings}, new_embeddings
