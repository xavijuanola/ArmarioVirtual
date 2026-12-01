"""Photo -> processed item. Stateless apart from storing the item's embedding."""

import base64
import io
import time
from typing import Protocol

import numpy as np
from PIL import Image, ImageOps

from .colors import extract_colors
from .taxonomy import FORMALITY_PROMPTS, PATTERNS, SUBCATEGORIES, WARMTH_PROMPTS, seasons_for

WORK_PX = 2048  # longest side fed to background removal
CUTOUT_PX = 1024
THUMB_PX = 256
PRIOR_WEIGHT = 0.6  # subcategory prior vs. zero-shot for formality/warmth
# Zero-shot reads fabric texture (wool, denim) as "print"; most clothes are plain, so favor solid.
SOLID_PRIOR = 2.0


class ModelsLike(Protocol):
    def remove_background(self, img: Image.Image) -> Image.Image: ...
    def embed_image(self, img: Image.Image) -> np.ndarray: ...
    def embed_texts(self, texts: list[str]) -> np.ndarray: ...
    @property
    def logit_scale(self) -> float: ...


def _softmax(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - x.max())
    return e / e.sum()


def _webp_b64(img: Image.Image, max_px: int, quality: int) -> str:
    img = img.copy()
    img.thumbnail((max_px, max_px), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=quality, method=4)
    return base64.b64encode(buf.getvalue()).decode()


def crop_to_alpha(rgba: Image.Image, pad: float = 0.03) -> Image.Image:
    bbox = rgba.getchannel("A").point(lambda a: 255 if a > 16 else 0).getbbox()
    if not bbox:
        return rgba
    p = int(pad * max(rgba.size))
    l, t, r, b = bbox
    return rgba.crop((max(0, l - p), max(0, t - p), min(rgba.width, r + p), min(rgba.height, b + p)))


def zero_shot(models: ModelsLike, img_emb: np.ndarray, prompts: list[str]) -> np.ndarray:
    return _softmax(models.logit_scale * (models.embed_texts(prompts) @ img_emb))


def _scale(models: ModelsLike, img_emb: np.ndarray, templates: list[str], desc: str, prior: int) -> tuple[int, float]:
    p = zero_shot(models, img_emb, [t.format(desc) for t in templates])
    expected = float((p * np.arange(1, 6)).sum())
    return int(np.clip(round(PRIOR_WEIGHT * prior + (1 - PRIOR_WEIGHT) * expected), 1, 5)), float(p.max())


def tag(models: ModelsLike, img_emb: np.ndarray, categories: list[str] | None = None) -> dict:
    """categories: restrict the prediction (a mirror-photo region already knows it is, say, shoes)."""
    subs = [(cat, sub, *v) for cat, d in SUBCATEGORIES.items() for sub, v in d.items() if not categories or cat in categories]
    p = zero_shot(models, img_emb, [f"a photo of {desc}" for _, _, desc, _, _ in subs])
    i = int(p.argmax())
    category, subcategory, desc, f_prior, w_prior = subs[i]
    cat_conf = float(sum(pi for pi, s in zip(p, subs) if s[0] == category))

    pp = zero_shot(models, img_emb, [t.format(desc) for t in PATTERNS.values()])
    pp = pp * np.array([SOLID_PRIOR if k == "solid" else 1.0 for k in PATTERNS])
    pp /= pp.sum()
    pattern = list(PATTERNS)[int(pp.argmax())]
    if subcategory == "graphic tee" and pattern == "solid":
        pattern = "graphic"

    formality, f_conf = _scale(models, img_emb, FORMALITY_PROMPTS, desc, f_prior)
    warmth, w_conf = _scale(models, img_emb, WARMTH_PROMPTS, desc, w_prior)
    return {
        "category": category,
        "subcategory": subcategory,
        "pattern": pattern,
        "formality": formality,
        "warmth": warmth,
        "seasons": seasons_for(subcategory, warmth),
        "confidences": {
            "category": round(cat_conf, 3),
            "subcategory": round(float(p[i]), 3),
            "pattern": round(float(pp.max()), 3),
            "formality": round(f_conf, 3),
            "warmth": round(w_conf, 3),
        },
    }


def style_scores(models: ModelsLike, img_emb: np.ndarray, styles: list[dict]) -> dict[str, float]:
    """Raw cosine similarity per style; the client min-max normalizes across the wardrobe."""
    if not styles:
        return {}
    sims = models.embed_texts([s["description"] for s in styles]) @ img_emb
    return {s["name"]: round(float(v), 4) for s, v in zip(styles, sims)}


def process(photo: bytes, item_id: str, styles: list[dict], models: ModelsLike) -> tuple[dict, np.ndarray]:
    """Returns (response dict, item embedding)."""
    timings: dict[str, float] = {}
    t = time.perf_counter()

    def lap(name: str):
        nonlocal t
        now = time.perf_counter()
        timings[name] = round((now - t) * 1000, 1)
        t = now

    img = ImageOps.exif_transpose(Image.open(io.BytesIO(photo)))
    img = img.convert("RGB")
    source_px = f"{img.width}x{img.height}"
    img.thumbnail((WORK_PX, WORK_PX), Image.Resampling.BILINEAR)
    lap("decode")

    cutout = crop_to_alpha(models.remove_background(img))
    lap("background")
    result, emb = describe(cutout, styles, models)
    timings.update(result.pop("timings_ms"))
    timings["total"] = round(sum(timings.values()), 1)
    return {"item_id": item_id, **result, "source_px": source_px, "timings_ms": timings}, emb


def describe(cutout: Image.Image, styles: list[dict], models: ModelsLike,
             categories: list[str] | None = None) -> tuple[dict, np.ndarray]:
    """RGBA cutout (alpha = garment) -> images, tags, colors, style scores; and its embedding."""
    timings: dict[str, float] = {}
    t = time.perf_counter()

    def lap(name: str):
        nonlocal t
        now = time.perf_counter()
        timings[name] = round((now - t) * 1000, 1)
        t = now

    cutout = cutout.copy()
    cutout.thumbnail((CUTOUT_PX, CUTOUT_PX), Image.Resampling.LANCZOS)
    colors = extract_colors(np.asarray(cutout))
    lap("colors")

    emb = models.embed_image(on_white(cutout))
    tags = tag(models, emb, categories)
    scores = style_scores(models, emb, styles)
    lap("tagging")

    cutout_b64 = _webp_b64(cutout, CUTOUT_PX, 85)
    thumb_b64 = _webp_b64(cutout, THUMB_PX, 80)
    lap("encode")

    return {
        "cutout_webp": cutout_b64,
        "thumbnail_webp": thumb_b64,
        "category": tags["category"],
        "subcategory": tags["subcategory"],
        "colors": colors,
        "pattern": tags["pattern"],
        "formality": tags["formality"],
        "seasons": tags["seasons"],
        "warmth": tags["warmth"],
        "style_scores": scores,
        "confidences": tags["confidences"],
        "timings_ms": timings,
    }, emb


def on_white(rgba: Image.Image) -> Image.Image:
    out = Image.new("RGB", rgba.size, (255, 255, 255))
    out.paste(rgba, mask=rgba.getchannel("A"))
    return out
