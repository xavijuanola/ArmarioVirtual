import base64
import io

from PIL import Image

from .conftest import synthetic_photo
from .test_api import client


def split(c, photo):
    r = c.post("/split", files={"photo": ("p.jpg", photo, "image/jpeg")})
    assert r.status_code == 200, r.text
    return r.json()["items"]


def test_three_garments_laid_out_become_three_crops(tmp_path, fake_models):
    photo = synthetic_photo(size=(1600, 1200), shapes=(
        ((30, 42, 70), (0.05, 0.1, 0.3, 0.5)),  # top left
        ((180, 30, 30), (0.6, 0.1, 0.9, 0.45)),  # top right
        ((40, 120, 60), (0.3, 0.6, 0.7, 0.95)),  # bottom
    ))
    items = split(client(tmp_path, fake_models), photo)
    assert len(items) == 3
    assert [round(i["box"][0], 1) for i in items] == [0.0, 0.6, 0.3]  # reading order
    crop = Image.open(io.BytesIO(base64.b64decode(items[1]["photo_jpeg"])))
    r, g, b = crop.getpixel((crop.width // 2, crop.height // 2))
    assert r > 150 and g < 80  # the red one, background kept around it


def test_one_garment_is_the_whole_photo(tmp_path, fake_models):
    items = split(client(tmp_path, fake_models), synthetic_photo(size=(800, 600)))
    assert len(items) == 1 and items[0]["box"] == [0.0, 0.0, 1.0, 1.0]


def test_close_blobs_stay_one_item_and_crumbs_are_ignored(tmp_path, fake_models):
    photo = synthetic_photo(size=(1600, 1200), shapes=(
        ((30, 30, 30), (0.2, 0.4, 0.38, 0.6)), ((30, 30, 30), (0.39, 0.4, 0.57, 0.6)),  # a pair of shoes, 1 % apart
        ((30, 30, 30), (0.9, 0.9, 0.905, 0.905)),  # a crumb
    ))
    assert len(split(client(tmp_path, fake_models), photo)) == 1
