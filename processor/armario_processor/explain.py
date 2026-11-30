"""Spanish outfit explanations from a local LLM (Ollama). Output is validated against the ids that were sent."""

import json
import re
import urllib.request
from typing import Callable

from pydantic import BaseModel, Field

UUIDISH = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)
MAX_CHARS = 400


class ExplainItem(BaseModel):
    id: str = Field(max_length=64)
    category: str = Field(max_length=40)
    subcategory: str = Field(max_length=40)
    colors: list[str] = Field(default_factory=list, max_length=5)
    pattern: str = Field(max_length=20)
    formality: int = Field(ge=1, le=5)


class ExplainOutfit(BaseModel):
    id: str = Field(max_length=64)
    style: str = Field(max_length=40)
    occasion: str = Field(default="", max_length=200)
    items: list[ExplainItem] = Field(min_length=1, max_length=8)


class ExplainRequest(BaseModel):
    outfits: list[ExplainOutfit] = Field(min_length=1, max_length=5)


SYSTEM = (
    "Eres un estilista. Para cada outfit escribe en español de 1 a 3 frases cortas explicando por qué "
    "las prendas combinan (colores, formalidad, estilo y ocasión). Habla solo de las prendas que se te dan, "
    "por su tipo y color; no inventes prendas y no escribas identificadores. "
    'Responde solo con JSON: {"explanations": [{"outfit_id": "...", "text": "..."}]}'
)

SCHEMA = {
    "type": "object",
    "properties": {
        "explanations": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"outfit_id": {"type": "string"}, "text": {"type": "string"}},
                "required": ["outfit_id", "text"],
            },
        }
    },
    "required": ["explanations"],
}


def prompt(req: ExplainRequest) -> str:
    return json.dumps(
        [
            {
                "outfit_id": o.id,
                "estilo": o.style,
                "ocasion": o.occasion,
                "prendas": [{"tipo": i.subcategory, "colores": i.colors, "estampado": i.pattern, "formalidad": i.formality}
                            for i in o.items],
            }
            for o in req.outfits
        ],
        ensure_ascii=False,
    )


def ollama_chat(url: str, model: str, timeout: float) -> Callable[[str, str], str]:
    def chat(system: str, user: str) -> str:
        body = {
            "model": model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "format": SCHEMA,
            "stream": False,
            "think": False,
            "options": {"temperature": 0.4},
        }
        req = urllib.request.Request(f"{url}/api/chat", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.load(r)["message"]["content"]

    return chat


def validate(raw: str, req: ExplainRequest) -> dict[str, str]:
    """Keep only explanations for outfit ids we sent, with no foreign ids in the text."""
    try:
        data = json.loads(raw)
        entries = data["explanations"]
    except (ValueError, KeyError, TypeError):
        return {}
    outfit_ids = {o.id for o in req.outfits}
    sent_ids = outfit_ids | {i.id for o in req.outfits for i in o.items}
    out: dict[str, str] = {}
    for e in entries if isinstance(entries, list) else []:
        if not isinstance(e, dict):
            continue
        oid, text = e.get("outfit_id"), e.get("text")
        if oid not in outfit_ids or not isinstance(text, str) or not text.strip() or len(text) > MAX_CHARS:
            continue
        if any(m.lower() not in sent_ids for m in UUIDISH.findall(text)):
            continue
        out[oid] = text.strip()
    return out
