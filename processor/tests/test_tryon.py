import base64
import io

import numpy as np
from PIL import Image, ImageDraw

from armario_processor.tryon import FACE, L_ARM, PANTS, R_ARM, UPPER, garment_mask

from .test_api import client


def body_labels(h=1024, w=768) -> np.ndarray:
    """A crude ATR map: face, a torso with arms, trousers."""
    lab = np.zeros((h, w), np.uint8)
    lab[60:200, 330:440] = FACE
    lab[220:560, 260:510] = UPPER
    lab[230:520, 200:255] = L_ARM
    lab[230:520, 515:570] = R_ARM
    lab[560:960, 280:490] = PANTS
    return lab


def test_upper_mask_covers_torso_and_arms_but_not_face_or_trousers():
    lab = body_labels()
    m = garment_mask(lab, "upper")
    assert m[400, 380] and m[400, 220] and m[400, 540]
    assert not m[120, 380] and not m[800, 380]


def test_lower_mask_covers_trousers_only():
    m = garment_mask(body_labels(), "lower")
    assert m[800, 380] and not m[400, 380] and not m[120, 380]


def test_outer_keeps_the_top_visible_down_the_middle():
    lab = body_labels()
    m = garment_mask(lab, "outer")
    assert not m[300, 385]  # center of the chest: the top underneath stays
    assert m[300, 280] and m[400, 220]  # sides of the torso and the arms get the coat


def jpeg(color, size=(600, 900), person=False):
    img = Image.new("RGB", size, (230, 230, 230) if person else (255, 255, 255))
    d = ImageDraw.Draw(img)
    if person:
        d.rectangle((200, 250, 400, 550), fill=(40, 120, 40))  # top
        d.rectangle((220, 560, 380, 880), fill=(30, 40, 90))  # trousers
    else:
        d.rectangle((150, 200, 450, 700), fill=color)
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=95)
    return buf.getvalue()


def test_tryon_endpoint_dresses_the_person(tmp_path, fake_models):
    fake_models.seg_colors = {(40, 120, 40): UPPER, (30, 40, 90): PANTS}
    c = client(tmp_path, fake_models)
    r = c.post("/tryon", data={"categories": '["top"]'},
               files=[("person", ("p.jpg", jpeg(None, person=True), "image/jpeg")),
                      ("garments", ("g.jpg", jpeg((200, 30, 30)), "image/jpeg"))])
    assert r.status_code == 200, r.text
    out = Image.open(io.BytesIO(base64.b64decode(r.json()["image_jpeg"])))
    assert out.size == (768, 1024)
    # The top area is now red-ish (the fake model paints the garment color), the trousers are untouched.
    rr, gg, bb = out.getpixel((384, 520))
    assert rr > 120 and gg < 90
    assert c.get("/health").json()["stored_embeddings"] == 0


def test_tryon_rejects_shoes_and_bad_input(tmp_path, fake_models):
    c = client(tmp_path, fake_models)
    person = ("person", ("p.jpg", jpeg(None, person=True), "image/jpeg"))
    garment = ("garments", ("g.jpg", jpeg((0, 0, 0)), "image/jpeg"))
    assert c.post("/tryon", data={"categories": '["shoes"]'}, files=[person, garment]).status_code == 422
    assert c.post("/tryon", data={"categories": '["top", "bottom"]'}, files=[person, garment]).status_code == 422
    assert c.post("/tryon", data={"categories": 'nope'}, files=[person, garment]).status_code == 422
