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


GREEN = (40, 140, 60)
NEW = ["00000000-0000-4000-8000-0000000000a1", "00000000-0000-4000-8000-0000000000a2"]


def test_unknown_region_comes_back_as_new_item_and_is_recognized_next_time(tmp_path, fake_models):
    c = setup(tmp_path, fake_models)
    fake_models.seg_colors[GREEN] = 4
    photo = synthetic_photo(size=(900, 1600), bg=(235, 235, 230), shapes=(
        (GREEN, (0.3, 0.15, 0.7, 0.45)), (BEIGE, (0.33, 0.45, 0.67, 0.85))))
    styles = json.dumps([{"name": "casual", "description": "a casual outfit"}])
    r = c.post("/identify", data={"items": ITEMS, "new_ids": json.dumps(NEW), "styles": styles},
               files={"photo": ("m.jpg", photo, "image/jpeg")})
    assert r.status_code == 200, r.text
    regions = {reg["region"]: reg for reg in r.json()["regions"]}
    assert "proposal" not in regions["lower"]  # the chinos are known
    p = regions["upper"]["proposal"]
    assert p["item_id"] == NEW[0]
    assert p["category"] in ("top", "outerwear", "knitwear")  # restricted to what the region can be
    assert p["colors"][0]["name"] == "green" and set(p["style_scores"]) == {"casual"}
    cutout = Image.open(io.BytesIO(base64.b64decode(p["cutout_webp"])))
    assert cutout.mode == "RGBA" and cutout.getpixel((0, 0))[3] == 0  # background removed by the mask

    items = json.loads(ITEMS) + [{"id": NEW[0], "category": p["category"]}]
    r = c.post("/identify", data={"items": json.dumps(items), "new_ids": json.dumps(NEW[1:])},
               files={"photo": ("m.jpg", photo, "image/jpeg")})
    upper = next(reg for reg in r.json()["regions"] if reg["region"] == "upper")
    assert upper["candidates"][0]["item_id"] == NEW[0] and "proposal" not in upper


def test_identify_without_new_ids_proposes_nothing(tmp_path, fake_models):
    c = setup(tmp_path, fake_models)
    fake_models.seg_colors[GREEN] = 4
    photo = synthetic_photo(size=(900, 1600), bg=(235, 235, 230), shapes=((GREEN, (0.3, 0.15, 0.7, 0.45)),))
    r = c.post("/identify", data={"items": ITEMS}, files={"photo": ("m.jpg", photo, "image/jpeg")})
    assert all("proposal" not in reg for reg in r.json()["regions"])
    assert c.post("/identify", data={"items": ITEMS, "new_ids": '["x"]'},
                  files={"photo": ("m.jpg", photo, "image/jpeg")}).status_code == 422


def test_balance_light_neutralizes_a_warm_dim_wall():
    import numpy as np

    from armario_processor.identify import balance_light

    wall, shirt = np.array([240, 240, 240]), np.array([40, 60, 150])
    warm = np.array([1.0, 0.82, 0.6]) * 0.65
    a = np.zeros((100, 100, 3))
    a[:] = wall * warm
    a[30:70, 30:70] = shirt * warm
    background = np.ones((100, 100), bool)
    background[30:70, 30:70] = False
    out = np.asarray(balance_light(Image.fromarray(a.astype(np.uint8)), background)).astype(int)
    assert np.abs(out[5, 5] - out[5, 5].mean()).max() <= 3  # wall is neutral again
    assert out[5, 5].mean() > 195  # brighter (exposure is capped at 1.6x)
    ratio = out[50, 50] / out[50, 50].sum()
    assert np.abs(ratio - shirt / shirt.sum()).max() < 0.03  # the shirt gets its hue back
    balanced = Image.fromarray(np.full((100, 100, 3), 240, np.uint8))
    assert balance_light(balanced, background) is balanced  # already fine: untouched


def test_open_jacket_over_a_tee_becomes_two_regions(tmp_path, fake_models):
    c = setup(tmp_path, fake_models)  # wardrobe: navy top, red top, beige chinos, brown shoes
    JACKET = (60, 60, 60)
    fake_models.seg_colors |= {JACKET: 4, RED: 4}  # the people model sees one upper-clothes area
    fake_models.garment_colors = {JACKET: 5, RED: 2}
    photo = synthetic_photo(size=(900, 1600), bg=(235, 235, 230), shapes=(
        (JACKET, (0.28, 0.15, 0.72, 0.45)), (RED, (0.42, 0.17, 0.58, 0.45)), (BEIGE, (0.33, 0.45, 0.67, 0.85))))
    r = c.post("/identify", data={"items": ITEMS, "new_ids": json.dumps(NEW)}, files={"photo": ("m.jpg", photo, "image/jpeg")})
    regions = {reg["region"]: reg for reg in r.json()["regions"]}
    assert set(regions) == {"outer", "upper", "lower"}
    assert regions["upper"]["candidates"][0]["item_id"] == IDS["red-top"]  # the tee matches the red top
    assert regions["outer"]["candidates"] == []  # no outerwear in this wardrobe
    assert regions["outer"]["proposal"]["category"] in ("outerwear", "knitwear")


def test_a_single_top_is_not_split(tmp_path, fake_models):
    c = setup(tmp_path, fake_models)
    fake_models.garment_colors = {NAVY: 1}
    r = c.post("/identify", data={"items": ITEMS}, files={"photo": ("m.jpg", mirror_photo(), "image/jpeg")})
    assert {reg["region"] for reg in r.json()["regions"]} == {"upper", "lower", "shoes"}
