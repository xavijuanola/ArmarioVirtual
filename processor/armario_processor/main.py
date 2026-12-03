import base64
import json
import logging
import re
import zipfile
import threading
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from PIL import UnidentifiedImageError
from pydantic import BaseModel, Field, TypeAdapter, ValidationError

from .config import Settings, get_settings
from .explain import SYSTEM, ExplainRequest, ollama_chat, prompt, validate
from .identify import identify
from .models import Models
from .pipeline import process, style_scores
from .split import split_garments
from .tryon import try_on
from .store import EmbeddingStore
from .users import Users

log = logging.getLogger("armario")
TOKEN_HEADER = "X-Armario-Token"
BACKUP_NAME = re.compile(r"^armario-[0-9-]+\.zip$")


def backup_summary(path) -> dict:
    """Name, size, date and how many items/outfits/wear days a stored backup holds (read from its data.json)."""
    info = {"name": path.name, "bytes": path.stat().st_size, "saved_at": datetime.fromtimestamp(path.stat().st_mtime).isoformat()}
    try:
        with zipfile.ZipFile(path) as z:
            data = json.loads(z.read("data.json"))
        info |= {"exported_at": data.get("exported_at"), "items": len(data.get("items", [])),
                 "outfits": len(data.get("outfits", [])), "wearlogs": len(data.get("wearlogs", []))}
    except (zipfile.BadZipFile, KeyError, ValueError):
        info["unreadable"] = True
    return info


class Style(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    description: str = Field(min_length=1, max_length=300)


STYLES = TypeAdapter(list[Style])


class IdentifyItem(BaseModel):
    id: str = Field(max_length=64)
    category: str = Field(max_length=20)


IDENTIFY_ITEMS = TypeAdapter(list[IdentifyItem])
NEW_IDS = TypeAdapter(list[uuid.UUID])


class RescoreRequest(BaseModel):
    styles: list[Style] = Field(min_length=1, max_length=50)
    # The phone's own items: a user never receives other people's item ids.
    item_ids: list[str] = Field(max_length=5000)


def create_app(settings: Settings | None = None, models=None, chat=None) -> FastAPI:
    """App factory; run with `uvicorn armario_processor.main:create_app --factory`."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    settings = settings or get_settings()
    models = models if models is not None else Models(settings)
    store = EmbeddingStore(settings.data_dir / "embeddings.sqlite")
    chat = chat or ollama_chat(settings.ollama_url, settings.ollama_model, settings.ollama_timeout_s)
    backups_dir = settings.data_dir / "backups"
    users = Users(settings.data_dir / "users.json", settings.token)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        stop = threading.Event()
        if hasattr(models, "start_idle_watcher"):
            models.start_idle_watcher(stop)
        yield
        stop.set()

    app = FastAPI(title="Armario processor", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_methods=["GET", "POST"],
        allow_headers=[TOKEN_HEADER, "Content-Type"],
    )

    def require_token(x_armario_token: str | None = Header(default=None)) -> str:
        """The calling user's name ("default" when no tokens are configured)."""
        if not users.required:
            return "default"
        name = users.who(x_armario_token)
        if name is None:
            raise HTTPException(401, "invalid or missing token")
        return name

    @app.get("/health")
    def health(x_armario_token: str | None = Header(default=None)):
        user = users.who(x_armario_token) if users.required else "default"
        return {
            "status": "ok",
            "token_required": users.required,
            "token_ok": user is not None,
            "user": user,
            "models_loaded": getattr(models, "loaded", {}),
            "rembg_model": getattr(models, "rembg_model", None) or settings.rembg_model,
            "clip_model": settings.clip_model,
            "stored_embeddings": store.count(),
        }

    @app.post("/process", dependencies=[Depends(require_token)])
    def process_photo(
        request: Request,
        item_id: str = Form(...),
        photo: UploadFile = File(...),
        styles: str = Form("[]"),
        items: str = Form("[]"),
        keep: bool = Form(True),  # false: only look ("¿Me lo compro?"), nothing is stored
    ):
        try:
            item_id = str(uuid.UUID(item_id))
        except ValueError:
            raise HTTPException(422, "item_id must be a UUID")
        try:
            style_list = [s.model_dump() for s in STYLES.validate_json(styles)]
            known = [i.id for i in IDENTIFY_ITEMS.validate_json(items)]
        except ValidationError as e:
            raise HTTPException(422, f"invalid input: {e.errors()[0]['msg']}")
        data = photo.file.read(settings.max_upload_mb * 1024 * 1024 + 1)
        if len(data) > settings.max_upload_mb * 1024 * 1024:
            raise HTTPException(413, f"photo larger than {settings.max_upload_mb} MB")
        try:
            result, emb = process(data, item_id, style_list, models)
        except UnidentifiedImageError:
            raise HTTPException(415, "unsupported image format")
        # Possible duplicates among the phone's own items (the app asks "¿es la misma prenda?").
        stored = store.all()
        sims = sorted(((float(stored[i] @ emb), i) for i in set(known) if i in stored and i != item_id), reverse=True)
        result["similar"] = [{"item_id": i, "similarity": round(s, 4)} for s, i in sims[:3]]
        if keep:
            store.put(item_id, settings.clip_model, emb)
        log.info("processed %s (%s) in %s ms: %s", item_id, result["source_px"], result["timings_ms"]["total"],
                 json.dumps(result["timings_ms"]))
        return result

    @app.post("/split", dependencies=[Depends(require_token)])
    def split_photo(photo: UploadFile = File(...)):
        """Several garments laid out in one photo: one JPEG crop per garment, to queue each as a new item."""
        data = photo.file.read(settings.max_upload_mb * 1024 * 1024 + 1)
        if len(data) > settings.max_upload_mb * 1024 * 1024:
            raise HTTPException(413, f"photo larger than {settings.max_upload_mb} MB")
        t = time.perf_counter()
        try:
            crops = split_garments(data, models.remove_background)
        except UnidentifiedImageError:
            raise HTTPException(415, "unsupported image format")
        log.info("split photo into %d garments in %.0f ms", len(crops), (time.perf_counter() - t) * 1000)
        return {"items": [{"photo_jpeg": base64.b64encode(c).decode(), "box": list(b)} for c, b in crops]}

    @app.post("/tryon", dependencies=[Depends(require_token)])
    def try_on_photo(person: UploadFile = File(...), garments: list[UploadFile] = File(...), categories: str = Form("[]")):
        """The user's full-body photo wearing 1-3 garments (cutouts) of the given item categories. Nothing is stored."""
        try:
            cats = TypeAdapter(list[str]).validate_json(categories)
        except ValidationError:
            raise HTTPException(422, "categories must be a JSON list")
        if not 1 <= len(garments) <= 3 or len(cats) != len(garments):
            raise HTTPException(422, "send 1 to 3 garments, each with its category")
        limit = settings.max_upload_mb * 1024 * 1024
        files = [f.file.read(limit + 1) for f in [person, *garments]]
        if any(len(b) > limit for b in files):
            raise HTTPException(413, f"photo larger than {settings.max_upload_mb} MB")
        try:
            jpeg, timings = try_on(files[0], list(zip(files[1:], cats)), models)
        except UnidentifiedImageError:
            raise HTTPException(415, "unsupported image format")
        except ValueError as e:
            raise HTTPException(422, str(e))
        log.info("try-on %s in %s ms", cats, json.dumps(timings))
        return {"image_jpeg": base64.b64encode(jpeg).decode(), "timings_ms": timings}

    @app.post("/identify", dependencies=[Depends(require_token)])
    def identify_outfit(photo: UploadFile = File(...), items: str = Form("[]"), new_ids: str = Form("[]"),
                        styles: str = Form("[]")):
        """Mirror photo: which of the phone's items am I wearing? Returns candidates per body region, and a
        new-item proposal (with one of the phone's new_ids) for regions that match nothing well."""
        try:
            item_list = [i.model_dump() for i in IDENTIFY_ITEMS.validate_json(items)]
            fresh = [str(i) for i in NEW_IDS.validate_json(new_ids)][:10]
            style_list = [s.model_dump() for s in STYLES.validate_json(styles)]
        except ValidationError as e:
            raise HTTPException(422, f"invalid input: {e.errors()[0]['msg']}")
        data = photo.file.read(settings.max_upload_mb * 1024 * 1024 + 1)
        if len(data) > settings.max_upload_mb * 1024 * 1024:
            raise HTTPException(413, f"photo larger than {settings.max_upload_mb} MB")
        try:
            result, new_embeddings = identify(data, item_list, store.all(), models, fresh, style_list)
        except UnidentifiedImageError:
            raise HTTPException(415, "unsupported image format")
        for item_id, emb in new_embeddings.items():
            store.put(item_id, settings.clip_model, emb)
        log.info("identified %d regions (%d new) in %s ms", len(result["regions"]), len(new_embeddings),
                 result["timings_ms"]["total"])
        return result

    @app.post("/rescore", dependencies=[Depends(require_token)])
    def rescore(req: RescoreRequest):
        """New style_scores for stored items, without re-uploading images."""
        stored = store.all()
        wanted = {i: stored[i] for i in req.item_ids if i in stored}
        styles = [s.model_dump() for s in req.styles]
        return {"scores": {item_id: style_scores(models, emb, styles) for item_id, emb in wanted.items()}}

    @app.post("/explain", dependencies=[Depends(require_token)])
    def explain(req: ExplainRequest):
        """Spanish explanations from the local LLM; only ids that were sent survive validation."""
        t = time.perf_counter()
        try:
            raw = chat(SYSTEM, prompt(req))
        except Exception as e:  # Ollama down or slow: the client keeps its template explanations
            log.warning("explain failed: %s", e)
            return {"explanations": {}, "error": "llm_unavailable"}
        out = validate(raw, req)
        log.info("explained %d/%d outfits in %.1fs", len(out), len(req.outfits), time.perf_counter() - t)
        return {"explanations": out}

    @app.post("/backup", dependencies=[Depends(require_token)])
    def backup(snapshot: UploadFile = File(...), user: str = Depends(require_token)):
        """Store a full app snapshot (.zip) in data/backups/<user>/ and keep that user's newest max_backups."""
        limit = settings.max_backup_mb * 1024 * 1024
        data = snapshot.file.read(limit + 1)
        if len(data) > limit:
            raise HTTPException(413, f"backup larger than {settings.max_backup_mb} MB")
        if data[:4] != b"PK\x03\x04":
            raise HTTPException(415, "backup must be a zip")
        folder = backups_dir / user
        folder.mkdir(parents=True, exist_ok=True)
        name = datetime.now().strftime("armario-%Y%m%d-%H%M%S-%f.zip")
        (folder / name).write_bytes(data)
        files = sorted(folder.glob("armario-*.zip"))
        for old in files[: -settings.max_backups]:
            old.unlink()
        return {"saved": name, "kept": min(len(files), settings.max_backups), "bytes": len(data)}

    @app.get("/backups")
    def list_backups(user: str = Depends(require_token)):
        """The calling user's stored backups, newest first."""
        folder = backups_dir / user
        files = sorted(folder.glob("armario-*.zip"), reverse=True) if folder.is_dir() else []
        return {"backups": [backup_summary(f) for f in files]}

    @app.get("/backups/{name}")
    def get_backup(name: str, user: str = Depends(require_token)):
        """Download one of the calling user's backups (only their own folder, only backup file names)."""
        path = backups_dir / user / name
        if not BACKUP_NAME.match(name) or not path.is_file():
            raise HTTPException(404, "backup not found")
        return FileResponse(path, media_type="application/zip", filename=name)

    return app

