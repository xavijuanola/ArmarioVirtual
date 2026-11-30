import os
from pathlib import Path

DATA_DIR = Path(os.environ.get("ARMARIO_DATA_DIR", Path(__file__).resolve().parent.parent / "data"))

# Keep downloaded model weights inside the repo (processor/data/models) instead of ~/.cache.
# Must run before huggingface_hub / rembg are imported, since they read these at import time.
os.environ.setdefault("HF_HOME", str(DATA_DIR / "models" / "hf"))
os.environ.setdefault("U2NET_HOME", str(DATA_DIR / "models" / "rembg"))
