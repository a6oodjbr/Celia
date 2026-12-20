"""Short-lived admin sessions for the single-process WebSocket service."""
import os
import secrets
from time import monotonic

from fastapi import Header, HTTPException, Request
from pydantic import BaseModel

_sessions: dict[str, float] = {}
_failures: dict[str, list[float]] = {}


class Login(BaseModel):
    pin: str


def login(payload: Login, request: Request) -> dict[str, str]:
    pin = os.getenv("ADMIN_PIN", "")
    if not pin:
        raise HTTPException(503, "ADMIN_PIN is not configured.")
    host = request.client.host if request.client else "unknown"
    now = monotonic()
    attempts = [t for t in _failures.get(host, []) if now - t < 60]
    if len(attempts) >= 5:
        raise HTTPException(429, "Try again in a minute.")
    if not secrets.compare_digest(pin.encode(), payload.pin.encode()):
        _failures[host] = attempts + [now]
        raise HTTPException(401, "Incorrect PIN.")
    _failures.pop(host, None)
    for key, expiry in list(_sessions.items()):
        if expiry <= now:
            del _sessions[key]
    token = secrets.token_urlsafe(32)
    _sessions[token] = now + 8 * 3600
    return {"token": token}


def valid(token: str) -> bool:
    return _sessions.get(token, 0) > monotonic()


def require_admin(authorization: str = Header(default="")) -> None:
    if not valid(authorization.removeprefix("Bearer ")):
        raise HTTPException(401, "Admin login required.")
