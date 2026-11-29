import hmac
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse

from .api import router
from .config import get_settings
from .llm import LLM, LLMError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

OPEN_PATHS = {"/api/health"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.llm = LLM(get_settings())
    yield


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(title="HR AI Assistant", version="0.1.0", lifespan=lifespan)

    @app.middleware("http")
    async def access_code(request: Request, call_next):
        path = request.url.path
        if s.access_code and path.startswith("/api") and path not in OPEN_PATHS:
            given = request.headers.get("x-access-code", "")
            if not hmac.compare_digest(given.encode(), s.access_code.encode()):
                return JSONResponse({"detail": "Wrong or missing access code."}, status_code=401)
        return await call_next(request)

    # Reject oversized uploads before FastAPI reads the body. The per-file check in /api/parse
    # still applies; this caps the whole request at max_files x max_upload_mb (+1 MB for form overhead).
    max_body = (s.max_files * s.max_upload_mb + 1) * 1024 * 1024

    @app.middleware("http")
    async def upload_size(request: Request, call_next):
        if request.method == "POST" and request.url.path == "/api/parse":
            length = request.headers.get("content-length")
            if length is None or not length.isdigit():
                return JSONResponse({"detail": "Upload size unknown (missing Content-Length)."}, status_code=411)
            if int(length) > max_body:
                return JSONResponse(
                    {"detail": f"Upload too large: at most {s.max_files} files of {s.max_upload_mb} MB each."},
                    status_code=413,
                )
        return await call_next(request)

    @app.exception_handler(LLMError)
    async def llm_error(_: Request, exc: LLMError):
        return JSONResponse({"detail": str(exc)}, status_code=503)

    app.include_router(router)

    dist = (Path(__file__).resolve().parent.parent / s.static_dir).resolve()
    if dist.is_dir():
        index = dist / "index.html"

        @app.get("/{path:path}", include_in_schema=False)
        async def spa(path: str):
            if path.startswith("api/"):
                return JSONResponse({"detail": "Not found"}, status_code=404)
            target = (dist / path).resolve()
            if path and target.is_file() and target.is_relative_to(dist):
                return FileResponse(target)
            return FileResponse(index)

    return app


app = create_app()
