import pytest
from fastapi.testclient import TestClient

from armario_processor.config import Settings
from armario_processor.main import create_app

from .conftest import synthetic_photo

ID = "0b6f1c1e-2f7e-4d9c-9a51-3f5f0c7e9a10"
ORIGIN = "https://example.github.io"


def client(tmp_path, fake_models, **kw) -> TestClient:
    s = Settings(_env_file=None, data_dir=tmp_path, allowed_origins=[ORIGIN, "http://localhost:5173"], **kw)
    return TestClient(create_app(s, fake_models))


def post(c, item_id=ID, photo=None, headers=None, styles="[]"):
    return c.post("/process", data={"item_id": item_id, "styles": styles},
                  files={"photo": ("p.jpg", photo or synthetic_photo(size=(800, 600)), "image/jpeg")},
                  headers=headers or {})


def test_health(tmp_path, fake_models):
    r = client(tmp_path, fake_models).get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok" and r.json()["token_required"] is False


def test_process_stores_embedding(tmp_path, fake_models):
    c = client(tmp_path, fake_models)
    r = post(c)
    assert r.status_code == 200, r.text
    assert r.json()["item_id"] == ID
    assert c.get("/health").json()["stored_embeddings"] == 1
    assert post(c).status_code == 200  # reprocessing the same id replaces the row
    assert c.get("/health").json()["stored_embeddings"] == 1


def test_process_without_keep_stores_nothing(tmp_path, fake_models):
    c = client(tmp_path, fake_models)
    r = c.post("/process", data={"item_id": ID, "keep": "false"},
               files={"photo": ("p.jpg", synthetic_photo(size=(800, 600)), "image/jpeg")})
    assert r.status_code == 200 and r.json()["category"]
    assert c.get("/health").json()["stored_embeddings"] == 0


def test_process_reports_similar_items_among_the_phones_own(tmp_path, fake_models):
    c = client(tmp_path, fake_models)
    navy = synthetic_photo(size=(800, 600), shapes=(((30, 42, 70), (0.3, 0.2, 0.7, 0.8)),))
    red = synthetic_photo(size=(800, 600), shapes=(((200, 40, 40), (0.3, 0.2, 0.7, 0.8)),))
    a, b, other = ID, "0b6f1c1e-2f7e-4d9c-9a51-3f5f0c7e9a11", "0b6f1c1e-2f7e-4d9c-9a51-3f5f0c7e9a12"
    assert post(c, a, navy).json()["similar"] == []
    post(c, other, red)
    items = '[{"id": "%s", "category": "top"}, {"id": "%s", "category": "top"}]' % (a, other)
    r = c.post("/process", data={"item_id": b, "items": items}, files={"photo": ("p.jpg", navy, "image/jpeg")}).json()
    assert r["similar"][0]["item_id"] == a and r["similar"][0]["similarity"] > 0.99
    assert r["similar"][1]["similarity"] < 0.5
    # ids the phone did not send are never compared
    r = c.post("/process", data={"item_id": b, "items": "[]"}, files={"photo": ("p.jpg", navy, "image/jpeg")}).json()
    assert r["similar"] == []


def test_token(tmp_path, fake_models):
    c = client(tmp_path, fake_models, token="s3cret")
    assert post(c).status_code == 401
    assert post(c, headers={"X-Armario-Token": "wrong"}).status_code == 401
    assert post(c, headers={"X-Armario-Token": "s3cret"}).status_code == 200
    h = c.get("/health").json()
    assert h["token_required"] is True and h["token_ok"] is False
    assert c.get("/health", headers={"X-Armario-Token": "s3cret"}).json()["token_ok"] is True


@pytest.mark.parametrize("kwargs, status", [
    ({"item_id": "not-a-uuid"}, 422),
    ({"photo": b"definitely not an image"}, 415),
    ({"styles": '[{"name": ""}]'}, 422),
    ({"styles": "nope"}, 422),
])
def test_bad_requests(tmp_path, fake_models, kwargs, status):
    assert post(client(tmp_path, fake_models), **kwargs).status_code == status


def test_upload_limit(tmp_path, fake_models):
    c = client(tmp_path, fake_models, max_upload_mb=1)
    assert post(c, photo=b"x" * (1024 * 1024 + 10)).status_code == 413


def test_cors(tmp_path, fake_models):
    c = client(tmp_path, fake_models)
    pre = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-armario-token"}
    ok = c.options("/process", headers={"Origin": ORIGIN, **pre})
    assert ok.status_code == 200 and ok.headers["access-control-allow-origin"] == ORIGIN
    bad = c.options("/process", headers={"Origin": "https://evil.example", **pre})
    assert "access-control-allow-origin" not in bad.headers
