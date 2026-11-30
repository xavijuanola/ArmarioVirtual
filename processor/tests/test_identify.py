import base64
import io
import json

from fastapi.testclient import TestClient
from PIL import Image

from armario_processor.config import Settings
from armario_processor.main import create_app

from .conftest import synthetic_photo

NAVY, BEIGE, BROWN, RED = (30, 42, 70), (214, 196, 161), (107, 68, 35), (200, 40, 40)
IDS = {
    "navy-top": "00000000-0000-4000-8000-000000000001",
    "red-top": "00000000-0000-4000-8000-000000000002",
    "beige-chinos": "00000000-0000-4000-8000-000000000003",
    "brown-shoes": "00000000-0000-4000-8000-000000000004",
}


def setup(tmp_path, fake_models):
    c = TestClient(create_app(Settings(_env_file=None, data_dir=tmp_path), fake_models))
    for key, color in [("navy-top", NAVY), ("red-top", RED), ("beige-chinos", BEIGE), ("brown-shoes", BROWN)]:
        photo = synthetic_photo(size=(400, 400), bg=(240, 240, 240), shapes=((color, (0.2, 0.2, 0.8, 0.8)),))
        assert c.post("/process", data={"item_id": IDS[key]}, files={"photo": ("p.jpg", photo, "image/jpeg")}).status_code == 200
    fake_models.seg_colors = {NAVY: 4, BEIGE: 6, BROWN: 9}
    return c


def mirror_photo() -> bytes:
    # a "person": navy top, beige trousers, brown shoes on a light wall
    return synthetic_photo(size=(900, 1600), bg=(235, 235, 230), shapes=(
        (NAVY, (0.3, 0.15, 0.7, 0.45)), (BEIGE, (0.33, 0.45, 0.67, 0.85)), (BROWN, (0.33, 0.86, 0.67, 0.95))))


ITEMS = json.dumps([{"id": IDS["navy-top"], "category": "top"}, {"id": IDS["red-top"], "category": "top"},
                    {"id": IDS["beige-chinos"], "category": "bottom"}, {"id": IDS["brown-shoes"], "category": "shoes"},
                    {"id": "00000000-0000-4000-8000-00000000dead", "category": "top"}])  # no embedding: ignored


def test_identifies_worn_items_per_region(tmp_path, fake_models):
    c = setup(tmp_path, fake_models)
    r = c.post("/identify", data={"items": ITEMS}, files={"photo": ("m.jpg", mirror_photo(), "image/jpeg")})
    assert r.status_code == 200, r.text
    body = r.json()
    best = {reg["region"]: reg["candidates"][0]["item_id"] for reg in body["regions"]}
    assert best == {"upper": IDS["navy-top"], "lower": IDS["beige-chinos"], "shoes": IDS["brown-shoes"]}
    upper = next(reg for reg in body["regions"] if reg["region"] == "upper")
    assert [c["item_id"] for c in upper["candidates"]] == [IDS["navy-top"], IDS["red-top"]]  # only categories that fit
    assert upper["candidates"][0]["similarity"] > upper["candidates"][1]["similarity"]
    photo = Image.open(io.BytesIO(base64.b64decode(body["photo_webp"])))
    assert photo.format == "WEBP" and max(photo.size) <= 1024


def test_identify_validates_input(tmp_path, fake_models):
    c = setup(tmp_path, fake_models)
    assert c.post("/identify", data={"items": "nope"}, files={"photo": ("m.jpg", mirror_photo(), "image/jpeg")}).status_code == 422
    assert c.post("/identify", data={"items": ITEMS}, files={"photo": ("m.jpg", b"not an image", "image/jpeg")}).status_code == 415


def test_identify_requires_token(tmp_path, fake_models):
    c = TestClient(create_app(Settings(_env_file=None, data_dir=tmp_path, token="t"), fake_models))
    assert c.post("/identify", data={"items": "[]"}, files={"photo": ("m.jpg", mirror_photo(), "image/jpeg")}).status_code == 401
