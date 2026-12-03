"""Real models on the GPU (downloads ~1.8 GB into processor/data/models on first run)."""

import time

import pytest

from armario_processor.config import Settings
from armario_processor.models import Models
from armario_processor.pipeline import process

from .conftest import synthetic_photo

torch = pytest.importorskip("torch")
pytestmark = [pytest.mark.gpu, pytest.mark.skipif(not torch.cuda.is_available(), reason="no CUDA GPU")]

ID = "0b6f1c1e-2f7e-4d9c-9a51-3f5f0c7e9a10"
BUDGET_S = 10.0


@pytest.fixture(scope="module")
def models():
    return Models(Settings(_env_file=None))


def test_12mp_photo_under_budget(models, capsys):
    photo = synthetic_photo(size=(4000, 3000), bg=(225, 225, 220))  # navy block on light grey, 12 MP
    t = time.perf_counter()
    cold, _ = process(photo, ID, [], models)
    cold_s = time.perf_counter() - t
    t = time.perf_counter()
    warm, _ = process(photo, ID, [{"name": "formal", "description": "a formal outfit"}], models)
    warm_s = time.perf_counter() - t
    with capsys.disabled():
        print(f"\n12 MP: cold (incl. model load) {cold_s:.2f}s {cold['timings_ms']}"
              f"\n12 MP: warm {warm_s:.2f}s {warm['timings_ms']} rembg={models.rembg_model}")
    assert models.rembg_model == "birefnet-general"
    assert warm_s < BUDGET_S
    assert warm["colors"][0]["name"] == "navy"
    assert "formal" in warm["style_scores"]


def test_release_frees_models(models):
    models.settings.model_idle_seconds = 0
    assert models.release_if_idle()
    assert models.loaded == {"rembg": False, "clip": False, "seg": False, "garments": False, "tryon": False}
