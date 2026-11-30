"""Item embeddings keyed by the client's item UUID (processor/data/embeddings.sqlite)."""

import sqlite3
import threading
import time
from pathlib import Path

import numpy as np


class EmbeddingStore:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(path, check_same_thread=False)
        self._lock = threading.Lock()
        self._db.execute(
            "CREATE TABLE IF NOT EXISTS embeddings ("
            " item_id TEXT PRIMARY KEY, model TEXT NOT NULL, dim INTEGER NOT NULL,"
            " vector BLOB NOT NULL, updated_at REAL NOT NULL)"
        )
        self._db.commit()

    def put(self, item_id: str, model: str, vector: np.ndarray) -> None:
        v = np.asarray(vector, dtype=np.float32)
        with self._lock:
            self._db.execute(
                "INSERT OR REPLACE INTO embeddings VALUES (?, ?, ?, ?, ?)",
                (item_id, model, v.size, v.tobytes(), time.time()),
            )
            self._db.commit()

    def get(self, item_id: str) -> np.ndarray | None:
        with self._lock:
            row = self._db.execute("SELECT vector FROM embeddings WHERE item_id = ?", (item_id,)).fetchone()
        return None if row is None else np.frombuffer(row[0], dtype=np.float32)

    def all(self) -> dict[str, np.ndarray]:
        with self._lock:
            rows = self._db.execute("SELECT item_id, vector FROM embeddings").fetchall()
        return {r[0]: np.frombuffer(r[1], dtype=np.float32) for r in rows}

    def count(self) -> int:
        with self._lock:
            return self._db.execute("SELECT COUNT(*) FROM embeddings").fetchone()[0]
