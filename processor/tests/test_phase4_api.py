import io
import json
import zipfile

from fastapi.testclient import TestClient

from armario_processor.config import Settings
from armario_processor.main import create_app

from .conftest import synthetic_photo

A = "0b6f1c1e-2f7e-4d9c-9a51-3f5f0c7e9a10"
B = "1c7a2d2f-3a8f-4ead-8b62-4a6a1d8fab21"
STYLES = [{"name": "casual", "description": "a casual outfit"}, {"name": "nuevo", "description": "a new style"}]


def make(tmp_path, fake_models, chat=None, **kw):
    s = Settings(_env_file=None, data_dir=tmp_path, **kw)
    return TestClient(create_app(s, fake_models, chat=chat))


def add(c, item_id):
    r = c.post("/process", data={"item_id": item_id}, files={"photo": ("p.jpg", synthetic_photo(size=(400, 300)), "image/jpeg")})
    assert r.status_code == 200


def test_rescore_all_and_subset(tmp_path, fake_models):
    c = make(tmp_path, fake_models)
    add(c, A)
    add(c, B)
    assert c.post("/rescore", json={"styles": STYLES}).status_code == 422  # item_ids are required
    all_ = c.post("/rescore", json={"styles": STYLES, "item_ids": [A, B]}).json()["scores"]
    assert set(all_) == {A, B} and set(all_[A]) == {"casual", "nuevo"}
    sub = c.post("/rescore", json={"styles": STYLES, "item_ids": [B, "unknown"]}).json()["scores"]
    assert set(sub) == {B}
    assert sub[B] == all_[B]  # same embedding, same score
    assert c.post("/rescore", json={"styles": []}).status_code == 422


def outfit_req(**over):
    o = {"id": "o1", "style": "casual", "items": [
        {"id": A, "category": "top", "subcategory": "shirt", "colors": ["white"], "pattern": "solid", "formality": 4},
        {"id": B, "category": "bottom", "subcategory": "chinos", "colors": ["navy"], "pattern": "solid", "formality": 3},
    ]}
    o.update(over)
    return {"outfits": [o]}


def test_explain_keeps_only_valid_ids(tmp_path, fake_models):
    sent = {}

    def chat(system, user):
        sent["user"] = json.loads(user)
        return json.dumps({"explanations": [
            {"outfit_id": "o1", "text": "La camisa blanca y los chinos marino combinan."},
            {"outfit_id": "o-invented", "text": "Inventado."},
        ]})

    r = make(tmp_path, fake_models, chat=chat).post("/explain", json=outfit_req())
    assert r.json() == {"explanations": {"o1": "La camisa blanca y los chinos marino combinan."}}
    assert sent["user"][0]["outfit_id"] == "o1" and "id" not in sent["user"][0]["prendas"][0]  # no item ids in the prompt


def test_explain_rejects_foreign_ids_and_garbage(tmp_path, fake_models):
    foreign = "9f9f9f9f-0000-4000-8000-000000000000"
    for raw in [json.dumps({"explanations": [{"outfit_id": "o1", "text": f"Usa la prenda {foreign}."}]}),
                "not json", json.dumps({"wrong": 1}), json.dumps({"explanations": [{"outfit_id": "o1", "text": "x" * 1000}]})]:
        r = make(tmp_path, fake_models, chat=lambda s, u, raw=raw: raw).post("/explain", json=outfit_req())
        assert r.status_code == 200 and r.json()["explanations"] == {}


def test_explain_llm_down(tmp_path, fake_models):
    def chat(system, user):
        raise ConnectionError("ollama not running")

    r = make(tmp_path, fake_models, chat=chat).post("/explain", json=outfit_req())
    assert r.json() == {"explanations": {}, "error": "llm_unavailable"}


def test_explain_limits(tmp_path, fake_models):
    c = make(tmp_path, fake_models, chat=lambda s, u: "{}")
    assert c.post("/explain", json={"outfits": outfit_req()["outfits"] * 6}).status_code == 422


def zip_bytes() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("data.json", "{}")
    return buf.getvalue()


def test_backup_keeps_last_n(tmp_path, fake_models):
    c = make(tmp_path, fake_models, max_backups=3)
    for _ in range(5):
        r = c.post("/backup", files={"snapshot": ("b.zip", zip_bytes(), "application/zip")})
        assert r.status_code == 200
    assert len(list((tmp_path / "backups" / "default").glob("armario-*.zip"))) == 3
    assert c.post("/backup", files={"snapshot": ("b.zip", b"not a zip", "application/zip")}).status_code == 415


def test_new_endpoints_require_token(tmp_path, fake_models):
    c = make(tmp_path, fake_models, chat=lambda s, u: "{}", token="t")
    assert c.post("/rescore", json={"styles": STYLES, "item_ids": []}).status_code == 401
    assert c.post("/explain", json=outfit_req()).status_code == 401
    assert c.post("/backup", files={"snapshot": ("b.zip", zip_bytes(), "application/zip")}).status_code == 401
