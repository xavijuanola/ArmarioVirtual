"""The processor's label sets must match the client's (app/src/taxonomy.ts)."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from armario_processor import taxonomy

TS = Path(__file__).resolve().parents[2] / "app" / "src" / "taxonomy.ts"


@pytest.fixture(scope="module")
def client_taxonomy():
    if not shutil.which("node"):
        pytest.skip("node not installed")
    js = ("const m = await import(process.argv[1]); console.log(JSON.stringify({"
          "sub: Object.fromEntries(Object.entries(m.SUBCATEGORIES).map(([k, v]) => [k, Object.keys(v)])),"
          "patterns: Object.keys(m.PATTERNS), seasons: Object.keys(m.SEASONS),"
          "palette: m.PALETTE.map((c) => [c.name, c.hex, c.neutral])}))")
    out = subprocess.run(["node", "--input-type=module", "-e", js, TS.as_uri()], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def test_subcategories_match(client_taxonomy):
    assert {k: list(v) for k, v in taxonomy.SUBCATEGORIES.items()} == client_taxonomy["sub"]


def test_patterns_seasons_palette_match(client_taxonomy):
    assert list(taxonomy.PATTERNS) == client_taxonomy["patterns"]
    assert taxonomy.SEASONS == client_taxonomy["seasons"]
    assert [list(c) for c in taxonomy.PALETTE] == client_taxonomy["palette"]
