import hmac
import json
import logging
import threading
import uuid
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import UnidentifiedImageError
from pydantic import BaseModel, Field, TypeAdapter, ValidationError

from .config import Settings, get_settings
from .models import Models
from .pipeline import process
from .store import EmbeddingStore

log = logging.getLogger("armario")
TOKEN_HEADER = "X-Armario-Token"


class Style(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    description: str = Field(min_length=1, max_length=300)


STYLES = TypeAdapter(list[Style])


def create_app(settings: Settings | None = None, models=None) -> FastAPI:
    """App factory; run with `uvicorn armario_processor.main:create_app --factory`."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    settings = settings or get_settings()
    models = models if models is not None else Models(settings)
    store = EmbeddingStore(settings.data_dir / "embeddings.sqlite")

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

    def token_ok(token: str | None) -> bool:
        return not settings.token or hmac.compare_digest(token or "", settings.token)

    def require_token(x_armario_token: str | None = Header(default=None)) -> None:
        if not token_ok(x_armario_token):
            raise HTTPException(401, "invalid or missing token")

    @app.get("/health")
    def health(x_armario_token: str | None = Header(default=None)):
        return {
            "status": "ok",
            "token_required": bool(settings.token),
            "token_ok": token_ok(x_armario_token),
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
    ):
        try:
            item_id = str(uuid.UUID(item_id))
        except ValueError:
            raise HTTPException(422, "item_id must be a UUID")
        try:
            style_list = [s.model_dump() for s in STYLES.validate_json(styles)]
        except ValidationError as e:
            raise HTTPException(422, f"invalid styles: {e.errors()[0]['msg']}")
        data = photo.file.read(settings.max_upload_mb * 1024 * 1024 + 1)
        if len(data) > settings.max_upload_mb * 1024 * 1024:
            raise HTTPException(413, f"photo larger than {settings.max_upload_mb} MB")
        try:
            result, emb = process(data, item_id, style_list, models)
        except UnidentifiedImageError:
            raise HTTPException(415, "unsupported image format")
        store.put(item_id, settings.clip_model, emb)
        log.info("processed %s (%s) in %s ms: %s", item_id, result["source_px"], result["timings_ms"]["total"],
                 json.dumps(result["timings_ms"]))
        return result

    return app

