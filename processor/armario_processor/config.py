from functools import lru_cache
from pathlib import Path
from typing import Annotated

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

from . import DATA_DIR

PROCESSOR_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=PROCESSOR_DIR / ".env", env_prefix="ARMARIO_", extra="ignore")

    # Legacy single shared token (user "owner"). Prefer per-person tokens: `python -m armario_processor.users add NAME`
    # (stored in data/users.json). With any token configured, every endpoint except /health requires X-Armario-Token.
    token: str = ""
    # Addresses handed out in connection codes: the processor (Tailscale HTTPS) and the app.
    public_url: str = ""
    app_url: str = ""
    # Comma-separated list of origins allowed by CORS.
    allowed_origins: Annotated[list[str], NoDecode] = ["http://localhost:5173", "http://localhost:4173"]
    rembg_model: str = "birefnet-general"
    rembg_fallback_model: str = "u2net"
    # VRAM cap for the background-removal model (onnxruntime CUDA arena).
    rembg_gpu_mem_gb: float = 10.0
    clip_model: str = "hf-hub:Marqo/marqo-fashionSigLIP"
    # Clothes segmentation for mirror photos (/identify).
    seg_model: str = "mattmdjaga/segformer_b2_clothes"
    # Garment types (Fashionpedia labels), used inside the upper body to split a jacket from the top under it.
    garment_seg_model: str = "sayeed99/segformer-b3-fashion"
    # Models are released from VRAM after this many seconds without requests.
    model_idle_seconds: int = 600
    max_upload_mb: int = 30
    # /explain: local LLM via Ollama.
    ollama_url: str = "http://localhost:11434"
    ollama_model: str = "qwen3:8b"
    ollama_timeout_s: float = 90.0
    # /backup: snapshots kept in data/backups.
    max_backups: int = 10
    max_backup_mb: int = 500
    data_dir: Path = DATA_DIR

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def _split(cls, v: object) -> object:
        return [o.strip().rstrip("/") for o in v.split(",") if o.strip()] if isinstance(v, str) else v


@lru_cache
def get_settings() -> Settings:
    return Settings()
