import base64
import io

import numpy as np
from PIL import Image

from armario_processor.pipeline import CUTOUT_PX, THUMB_PX, process
from armario_processor.taxonomy import PATTERNS, SEASONS, SUBCATEGORIES

from .conftest import synthetic_photo

ID = "0b6f1c1e-2f7e-4d9c-9a51-3f5f0c7e9a10"


def decode(b64: str) -> Image.Image:
    data = base64.b64decode(b64)
    assert data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return Image.open(io.BytesIO(data))


def test_process_12mp_synthetic(fake_models):
    photo = synthetic_photo(size=(4000, 3000))  # navy rectangle on grey
    result, emb = process(photo, ID, [], fake_models)

    assert result["item_id"] == ID
    assert result["source_px"] == "4000x3000"
    cutout, thumb = decode(result["cutout_webp"]), decode(result["thumbnail_webp"])
    assert max(cutout.size) <= CUTOUT_PX and max(thumb.size) <= THUMB_PX
    assert cutout.mode == "RGBA"
    # cropped to the shape: rectangle is 0.4w x 0.6h of a 4:3 photo -> portrait cutout
    assert cutout.height > cutout.width
    alpha = np.asarray(cutout.getchannel("A"))
    assert alpha[0, 0] == 0 and alpha[alpha.shape[0] // 2, alpha.shape[1] // 2] == 255

    assert result["colors"][0]["name"] == "navy"
    assert result["category"] in SUBCATEGORIES
    assert result["subcategory"] in SUBCATEGORIES[result["category"]]
    assert result["pattern"] in PATTERNS
    assert 1 <= result["formality"] <= 5 and 1 <= result["warmth"] <= 5
    assert result["seasons"] and set(result["seasons"]) <= set(SEASONS)
    assert set(result["confidences"]) == {"category", "subcategory", "pattern", "formality", "warmth"}
    assert all(0 <= v <= 1 for v in result["confidences"].values())
    assert result["style_scores"] == {}
    assert emb.shape == (64,)
    assert {"decode", "background", "colors", "tagging", "encode", "total"} <= set(result["timings_ms"])


def test_style_scores_for_every_style(fake_models):
    styles = [{"name": "casual", "description": "a casual outfit"}, {"name": "formal", "description": "a formal outfit"}]
    result, _ = process(synthetic_photo(size=(800, 600)), ID, styles, fake_models)
    assert set(result["style_scores"]) == {"casual", "formal"}
    assert all(-1 <= v <= 1 for v in result["style_scores"].values())


def test_exif_orientation_is_applied(fake_models):
    img = Image.open(io.BytesIO(synthetic_photo(size=(800, 600))))
    exif = img.getexif()
    exif[0x0112] = 6  # rotate 90° CW on display
    buf = io.BytesIO()
    img.save(buf, "JPEG", exif=exif)
    result, _ = process(buf.getvalue(), ID, [], fake_models)
    assert result["source_px"] == "600x800"


def test_png_with_red_stripes(fake_models):
    photo = synthetic_photo(size=(1000, 1000), bg=(20, 160, 60), shapes=(((250, 250, 248), (0.2, 0.2, 0.8, 0.8)),),
                            fmt="PNG", stripes=((200, 40, 40), 20))
    result, _ = process(photo, ID, [], fake_models)
    assert {c["name"] for c in result["colors"]} == {"white", "red"}
