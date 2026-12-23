"""The engine has no login, so it answers only on this computer's own names and
never to another website open in the browser (cross-site requests, DNS rebinding).
The web app calls it from its server, which sends neither Origin nor Sec-Fetch-Site.
"""

from __future__ import annotations

import os
import re

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

LOCAL = re.compile(r"(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?", re.IGNORECASE)


def _allowed(host: str) -> bool:
    # Extra names, for an engine in a container or on another machine: OPENCHALK_ALLOWED_HOSTS=engine
    extra = {h.strip().lower() for h in os.environ.get("OPENCHALK_ALLOWED_HOSTS", "").split(",") if h.strip()}
    host = host.lower()
    return bool(LOCAL.fullmatch(host)) or host in extra or re.sub(r":\d+$", "", host) in extra


def refusal(headers: Headers) -> str | None:
    """Why this request is refused, or None when it is fine."""
    host = headers.get("host", "")
    if not _allowed(host):
        return "The engine only answers on this computer. To use another address, set OPENCHALK_ALLOWED_HOSTS."
    origin = headers.get("origin")
    if origin is not None and origin.lower() not in (f"http://{host.lower()}", f"https://{host.lower()}"):
        return "This request came from another website."
    if headers.get("sec-fetch-site", "none") not in ("same-origin", "none"):
        return "This request came from another website."
    return None


class LocalOnly:
    """Refuses before the body is read, so a large upload is never taken in."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and (why := refusal(Headers(scope=scope))):
            await JSONResponse({"detail": why}, status_code=403)(scope, receive, send)
            return
        await self.app(scope, receive, send)
