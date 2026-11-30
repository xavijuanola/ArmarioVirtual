"""People allowed to use this PC: name -> token, kept in data/users.json (re-read when it changes).

CLI:
    uv run python -m armario_processor.users add NAME      # create a user, print their connection code
    uv run python -m armario_processor.users code NAME     # print the connection code again
    uv run python -m armario_processor.users list
    uv run python -m armario_processor.users remove NAME
"""

import base64
import hmac
import json
import re
import secrets
import sys
import threading
from pathlib import Path

NAME = re.compile(r"^[a-z0-9_-]{1,32}$")
LEGACY_USER = "owner"  # ARMARIO_TOKEN from .env, if set, belongs to this user


class Users:
    def __init__(self, path: Path, legacy_token: str = ""):
        self.path = path
        self.legacy_token = legacy_token
        self._lock = threading.Lock()
        self._mtime: float | None = None
        self._tokens: dict[str, str] = {}

    def _load(self) -> dict[str, str]:
        with self._lock:
            mtime = self.path.stat().st_mtime if self.path.exists() else None
            if mtime != self._mtime:
                self._tokens = json.loads(self.path.read_text()) if mtime else {}
                self._mtime = mtime
            tokens = dict(self._tokens)
        if self.legacy_token and self.legacy_token not in tokens.values():
            tokens.setdefault(LEGACY_USER, self.legacy_token)
        return tokens

    @property
    def required(self) -> bool:
        return bool(self._load())

    def who(self, token: str | None) -> str | None:
        """User owning this token (constant-time compare against every token)."""
        found = None
        for name, t in self._load().items():
            if hmac.compare_digest((token or "").encode(), t.encode()):
                found = name
        return found

    def names(self) -> list[str]:
        return sorted(self._load())

    def _save(self, tokens: dict[str, str]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(tokens, indent=2))
        tmp.chmod(0o600)
        tmp.replace(self.path)

    def add(self, name: str, token: str | None = None) -> str:
        if not NAME.match(name):
            raise ValueError("name: 1-32 chars, lowercase letters, digits, - or _")
        tokens = json.loads(self.path.read_text()) if self.path.exists() else {}
        if name in tokens:
            raise ValueError(f"user {name} already exists")
        tokens[name] = token or secrets.token_urlsafe(24)
        self._save(tokens)
        return tokens[name]

    def remove(self, name: str) -> None:
        tokens = json.loads(self.path.read_text()) if self.path.exists() else {}
        if tokens.pop(name, None) is None:
            raise ValueError(f"no user {name}")
        self._save(tokens)

    def token(self, name: str) -> str:
        return self._load()[name]


def connection_code(url: str, token: str, name: str) -> str:
    """What the phone pastes in Ajustes -> PC: address + token in one string."""
    raw = json.dumps({"u": url, "t": token, "n": name}, separators=(",", ":")).encode()
    return "armario:" + base64.urlsafe_b64encode(raw).decode().rstrip("=")


def main(argv: list[str]) -> int:
    from .config import get_settings

    s = get_settings()
    users = Users(s.data_dir / "users.json", s.token)
    cmd, *rest = argv or ["list"]
    try:
        if cmd == "list":
            print("\n".join(users.names()) or "(no users: the processor is open to anyone who can reach it)")
        elif cmd in ("add", "code") and rest:
            token = users.add(rest[0]) if cmd == "add" else users.token(rest[0])
            if not s.public_url:
                print("Set ARMARIO_PUBLIC_URL in processor/.env (e.g. https://<pc>.<tailnet>.ts.net:8443) first.")
                return 1
            print(f"User: {rest[0]}\nApp: {s.app_url or '(set ARMARIO_APP_URL)'}\n"
                  f"Connection code (Ajustes -> PC -> Código de conexión):\n\n{connection_code(s.public_url, token, rest[0])}\n")
        elif cmd == "remove" and rest:
            users.remove(rest[0])
            print(f"removed {rest[0]}")
        else:
            print(__doc__)
            return 2
    except (ValueError, KeyError) as e:
        print(f"error: {e}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
