"""Room-scoped microphone access. No media ever passes through this API."""
import json
import logging
import os
import time
from urllib.parse import urlparse

import httpx
import jwt

from .database import iso


def configured():
    return all(os.getenv(key) for key in ("LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"))


def issue_ticket(session, device_id):
    issued = time.time()
    now = int(issued)
    progress = session["elapsed_ms"]
    if session["running_since"] is not None:
        progress += max(0, round((issued - session["running_since"]) * 1000))
    room = "chuease-" + session["id"]
    claims = {
        "iss": os.environ["LIVEKIT_API_KEY"],
        "sub": device_id,
        "nbf": now - 5,
        "exp": now + 60,
        "metadata": json.dumps({
            "plan_id": session["plan_id"], "mode": session["mode"],
            "elapsed_ms": min(180000, progress), "issued_at": issued,
        }),
        "video": {
            "roomJoin": True, "room": room, "canSubscribe": True,
            "canPublish": True, "canPublishData": False, "canPublishSources": ["microphone"],
        },
    }
    return {
        "url": os.environ["LIVEKIT_URL"],
        "token": jwt.encode(claims, os.environ["LIVEKIT_API_SECRET"], algorithm="HS256"),
        "expires_at": iso(claims["exp"]),
    }


def close_room(session_id):
    if not configured():
        return
    now = int(time.time())
    room = "chuease-" + session_id
    claims = {
        "iss": os.environ["LIVEKIT_API_KEY"], "nbf": now - 5, "exp": now + 30,
        "video": {"roomCreate": True, "roomAdmin": True, "room": room},
    }
    token = jwt.encode(claims, os.environ["LIVEKIT_API_SECRET"], algorithm="HS256")
    url = urlparse(os.environ["LIVEKIT_URL"])
    scheme = "https" if url.scheme in {"wss", "https"} else "http"
    endpoint = url._replace(scheme=scheme, path="/twirp/livekit.RoomService/DeleteRoom").geturl()
    try:
        response = httpx.post(endpoint, headers={"Authorization": "Bearer " + token},
                              json={"room": room}, timeout=3)
        if response.status_code != 404:
            response.raise_for_status()
    except httpx.HTTPError:
        logging.getLogger(__name__).warning("LiveKit room termination failed")
