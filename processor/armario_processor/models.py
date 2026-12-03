"""Lazy-loaded ML models, released from VRAM after an idle period."""

import gc
import logging
import threading
import time

import numpy as np
from PIL import Image

from .config import Settings

log = logging.getLogger("armario.models")


class Models:
    """Background removal (rembg) + image/text embeddings (open_clip). Thread-safe; GPU calls are serialized."""

    def __init__(self, settings: Settings):
        self.settings = settings
        self.lock = threading.RLock()
        self.last_used = time.monotonic()
        self._rembg = None
        self.rembg_model: str | None = None
        self._clip = None  # (model, preprocess, tokenizer)
        self._seg = None  # (model, image processor)
        self._garments = None  # (model, image processor)
        self._tryon = None  # tryon.TryOn
        self._text_cache: dict[str, np.ndarray] = {}
        self._device = None

    # -- loading -------------------------------------------------------------------------
    @property
    def device(self) -> str:
        if self._device is None:
            import torch

            self._device = "cuda" if torch.cuda.is_available() else "cpu"
        return self._device

    def _session(self):
        if self._rembg is None:
            import onnxruntime as ort
            from rembg import new_session

            if hasattr(ort, "preload_dlls"):
                ort.preload_dlls()  # use the CUDA/cuDNN libs shipped with torch
            providers: list = ["CPUExecutionProvider"]
            if "CUDAExecutionProvider" in ort.get_available_providers():
                # Uncapped, the CUDA arena grew to ~17 GB on BiRefNet (it plateaus at ~9.5 GB with these options).
                cuda_opts = {
                    "arena_extend_strategy": "kSameAsRequested",
                    "gpu_mem_limit": int(self.settings.rembg_gpu_mem_gb * 1024**3),
                    "cudnn_conv_algo_search": "HEURISTIC",
                }
                providers.insert(0, ("CUDAExecutionProvider", cuda_opts))
            for name in (self.settings.rembg_model, self.settings.rembg_fallback_model):
                try:
                    t = time.perf_counter()
                    self._rembg = new_session(name, providers=providers)
                    self.rembg_model = name
                    log.info("loaded rembg %s in %.1fs (%s)", name, time.perf_counter() - t, self._rembg.inner_session.get_providers()[0])
                    break
                except Exception:
                    log.exception("could not load rembg model %s", name)
            if self._rembg is None:
                raise RuntimeError("no background-removal model could be loaded")
        return self._rembg

    def _clip_model(self):
        if self._clip is None:
            import open_clip
            import torch

            t = time.perf_counter()
            model, _, preprocess = open_clip.create_model_and_transforms(self.settings.clip_model)
            model = model.to(self.device).eval()
            if self.device == "cuda":
                model = model.half()
            tokenizer = open_clip.get_tokenizer(self.settings.clip_model)
            self._clip = (model, preprocess, tokenizer)
            torch.set_grad_enabled(False)
            log.info("loaded %s in %.1fs on %s", self.settings.clip_model, time.perf_counter() - t, self.device)
        return self._clip

    def _load_segformer(self, name: str):
        import torch
        from transformers import AutoModelForSemanticSegmentation, SegformerImageProcessor

        t = time.perf_counter()
        processor = SegformerImageProcessor.from_pretrained(name)
        model = AutoModelForSemanticSegmentation.from_pretrained(name, use_safetensors=True).to(self.device).eval()
        torch.set_grad_enabled(False)
        log.info("loaded %s in %.1fs on %s", name, time.perf_counter() - t, self.device)
        return model, processor

    def _seg_model(self):
        if self._seg is None:
            self._seg = self._load_segformer(self.settings.seg_model)
        return self._seg

    def _garments_model(self):
        if self._garments is None:
            self._garments = self._load_segformer(self.settings.garment_seg_model)
        return self._garments

    @property
    def loaded(self) -> dict[str, bool]:
        return {"rembg": self._rembg is not None, "clip": self._clip is not None, "seg": self._seg is not None,
                "garments": self._garments is not None, "tryon": self._tryon is not None}

    # -- inference -----------------------------------------------------------------------
    def remove_background(self, img: Image.Image) -> Image.Image:
        from rembg import remove

        with self.lock:
            self.last_used = time.monotonic()
            return remove(img.convert("RGB"), session=self._session()).convert("RGBA")

    def segment(self, img: Image.Image) -> np.ndarray:
        """Per-pixel clothes labels (ATR: 4 upper, 5 skirt, 6 pants, 9/10 shoes, ...) at the image size."""
        return self._segment(img, self._seg_model)

    def segment_garments(self, img: Image.Image) -> np.ndarray:
        """Per-pixel garment types (Fashionpedia: 1 shirt, 2 t-shirt/sweatshirt, 3 sweater, 5 jacket, 10 coat, ...)."""
        return self._segment(img, self._garments_model)

    def _segment(self, img: Image.Image, load) -> np.ndarray:
        import torch

        with self.lock:
            self.last_used = time.monotonic()
            model, processor = load()
            inputs = processor(images=img.convert("RGB"), return_tensors="pt").to(self.device)
            with torch.inference_mode():
                logits = model(**inputs).logits
            up = torch.nn.functional.interpolate(logits, size=img.size[::-1], mode="bilinear", align_corners=False)
            return up.argmax(dim=1)[0].cpu().numpy().astype(np.uint8)

    def try_on(self, person: Image.Image, garment: Image.Image, mask: np.ndarray) -> Image.Image:
        """Person photo wearing the garment (both W x H RGB from tryon.fit; mask True = repaint)."""
        with self.lock:
            self.last_used = time.monotonic()
            if self._tryon is None:
                from .tryon import TryOn

                self._tryon = TryOn(self.device)
            out = self._tryon(person, garment, mask)
            self.last_used = time.monotonic()
            return out

    def embed_image(self, img: Image.Image) -> np.ndarray:
        import torch

        with self.lock:
            self.last_used = time.monotonic()
            model, preprocess, _ = self._clip_model()
            x = preprocess(img.convert("RGB")).unsqueeze(0).to(self.device, dtype=next(model.parameters()).dtype)
            with torch.inference_mode():
                v = model.encode_image(x, normalize=True)
            return v[0].float().cpu().numpy()

    def embed_texts(self, texts: list[str]) -> np.ndarray:
        """(N, D) normalized text embeddings; cached per string while the model is loaded."""
        import torch

        with self.lock:
            self.last_used = time.monotonic()
            model, _, tokenizer = self._clip_model()
            missing = [t for t in dict.fromkeys(texts) if t not in self._text_cache]
            if missing:
                with torch.inference_mode():
                    v = model.encode_text(tokenizer(missing).to(self.device), normalize=True).float().cpu().numpy()
                self._text_cache.update(zip(missing, v))
            return np.stack([self._text_cache[t] for t in texts])

    @property
    def logit_scale(self) -> float:
        with self.lock:
            model = self._clip_model()[0]
            return float(model.logit_scale.exp().item())

    # -- idle release --------------------------------------------------------------------
    def release_if_idle(self) -> bool:
        with self.lock:
            idle = time.monotonic() - self.last_used
            if idle < self.settings.model_idle_seconds or not any(self.loaded.values()):
                return False
            self._rembg = None
            self._clip = None
            self._seg = None
            self._garments = None
            self._tryon = None
            self._text_cache.clear()
            gc.collect()
            if self._device == "cuda":
                import torch

                torch.cuda.empty_cache()
            log.info("released models after %.0fs idle", idle)
            return True

    def start_idle_watcher(self, stop: threading.Event, interval: float = 30.0) -> threading.Thread:
        def run():
            while not stop.wait(interval):
                self.release_if_idle()

        th = threading.Thread(target=run, name="model-idle-watcher", daemon=True)
        th.start()
        return th
