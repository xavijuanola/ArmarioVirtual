import base64
import json
import time

from fastapi.testclient import TestClient

from armario_processor.config import Settings
from armario_processor.main import create_app
from armario_processor.users import Users, connection_code, main

from .test_phase4_api import zip_bytes


def test_per_user_tokens_and_backups(tmp_path, fake_models):
    users = Users(tmp_path / "users.json")
    t_ana, t_bea = users.add("ana"), users.add("bea")
    c = TestClient(create_app(Settings(_env_file=None, data_dir=tmp_path), fake_models))
    h = c.get("/health", headers={"X-Armario-Token": t_ana}).json()
    assert h["token_required"] and h["token_ok"] and h["user"] == "ana"
    assert c.get("/health", headers={"X-Armario-Token": "nope"}).json()["token_ok"] is False
    for tok in (t_ana, t_bea):
        assert c.post("/backup", headers={"X-Armario-Token": tok}, files={"snapshot": ("b.zip", zip_bytes(), "application/zip")}).status_code == 200
    assert {p.name for p in (tmp_path / "backups").iterdir()} == {"ana", "bea"}  # one folder per person
    assert c.post("/backup", files={"snapshot": ("b.zip", zip_bytes(), "application/zip")}).status_code == 401


def test_each_user_lists_and_downloads_only_their_backups(tmp_path, fake_models):
    import io
    import zipfile

    users = Users(tmp_path / "users.json")
    ana, bea = {"X-Armario-Token": users.add("ana")}, {"X-Armario-Token": users.add("bea")}
    c = TestClient(create_app(Settings(_env_file=None, data_dir=tmp_path), fake_models))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("data.json", json.dumps({"exported_at": "2026-12-01T10:00:00Z", "items": [{}, {}], "outfits": [{}], "wearlogs": []}))
    name = c.post("/backup", headers=ana, files={"snapshot": ("b.zip", buf.getvalue(), "application/zip")}).json()["saved"]

    listed = c.get("/backups", headers=ana).json()["backups"]
    assert [(b["name"], b["items"], b["outfits"], b["wearlogs"]) for b in listed] == [(name, 2, 1, 0)]
    assert c.get("/backups", headers=bea).json()["backups"] == []
    r = c.get(f"/backups/{name}", headers=ana)
    assert r.status_code == 200 and r.content == buf.getvalue()
    assert c.get(f"/backups/{name}", headers=bea).status_code == 404  # not bea's
    assert c.get("/backups/..%2Fusers.json", headers=ana).status_code == 404
    assert c.get("/backups/users.json", headers=ana).status_code == 404
    assert c.get("/backups").status_code == 401


def test_users_file_changes_apply_without_restart(tmp_path, fake_models):
    users = Users(tmp_path / "users.json")
    users.add("ana")
    c = TestClient(create_app(Settings(_env_file=None, data_dir=tmp_path), fake_models))
    time.sleep(0.01)  # distinct mtime
    t = users.add("nueva")
    assert c.get("/health", headers={"X-Armario-Token": t}).json()["user"] == "nueva"
    users.remove("nueva")
    assert c.get("/health", headers={"X-Armario-Token": t}).json()["token_ok"] is False


def test_legacy_env_token_is_owner(tmp_path, fake_models):
    c = TestClient(create_app(Settings(_env_file=None, data_dir=tmp_path, token="old"), fake_models))
    assert c.get("/health", headers={"X-Armario-Token": "old"}).json()["user"] == "owner"


def test_names_are_validated(tmp_path):
    users = Users(tmp_path / "users.json")
    for bad in ("", "Ana", "a b", "x" * 33, "../etc"):
        try:
            users.add(bad)
            raise AssertionError(bad)
        except ValueError:
            pass


def test_connection_code_round_trip():
    code = connection_code("https://pc.example.ts.net:8443", "tok", "ana")
    assert code.startswith("armario:")
    raw = code.split(":", 1)[1]
    data = json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)))
    assert data == {"u": "https://pc.example.ts.net:8443", "t": "tok", "n": "ana"}


def test_cli(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("ARMARIO_DATA_DIR", str(tmp_path))
    from armario_processor import config
    config.get_settings.cache_clear()
    monkeypatch.setattr(config, "get_settings", lambda: Settings(_env_file=None, data_dir=tmp_path, public_url="https://pc:8443"))
    assert main(["add", "ana"]) == 0
    assert "armario:" in capsys.readouterr().out
    assert main(["add", "ana"]) == 1  # exists
    assert main(["list"]) == 0 and "ana" in capsys.readouterr().out
    assert main(["remove", "ana"]) == 0
