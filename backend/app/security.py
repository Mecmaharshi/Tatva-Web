"""Localhost hardening (ADR 0002, ADR 0004): Host allow-list, cross-origin refusal, security headers."""

from fastapi import FastAPI, Request
from starlette.responses import JSONResponse, PlainTextResponse, Response

# Only these names may appear in the Host header. Anything else, such as an
# attacker's domain re-pointed at 127.0.0.1 (DNS rebinding), is refused.
ALLOWED_HOSTS = frozenset({"127.0.0.1", "localhost"})

SAFE_METHODS = frozenset({"GET", "HEAD"})

CONTENT_SECURITY_POLICY = "; ".join(
    [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self'",
        "font-src 'self'",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ]
)

SECURITY_HEADERS = {
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
}


def host_allowed(host_header: str) -> bool:
    host = host_header.lower()
    if host.startswith("["):  # IPv6 literals are never allowed; the server binds to 127.0.0.1.
        return False
    name, _, port = host.partition(":")
    return name in ALLOWED_HOSTS and (port == "" or port.isdigit())


def cross_origin_refusal(request: Request) -> str | None:
    """Why an /api request must be refused as cross-origin, or None if it may proceed."""
    if request.headers.get("sec-fetch-site") in ("cross-site", "same-site"):
        return "Cross-origin requests are refused."
    origin = request.headers.get("origin")
    if origin is None:
        # Browsers send Origin on every write, so a write without one is not from our page.
        return "Writes must carry an Origin header." if request.method not in SAFE_METHODS else None
    if origin.lower() != f"http://{request.headers.get('host', '')}".lower():
        return "Cross-origin requests are refused."
    return None


def is_api(path: str) -> bool:
    return path == "/api" or path.startswith("/api/")


def install(app: FastAPI) -> None:
    @app.middleware("http")
    async def localhost_hardening(request: Request, call_next) -> Response:
        if not host_allowed(request.headers.get("host", "")):
            response: Response = PlainTextResponse("Invalid Host header.", status_code=400)
        elif is_api(request.url.path) and (reason := cross_origin_refusal(request)):
            response = JSONResponse({"detail": reason}, status_code=403)
        else:
            response = await call_next(request)
        response.headers.update(SECURITY_HEADERS)
        if is_api(request.url.path):
            response.headers["Cache-Control"] = "no-store"
        return response
