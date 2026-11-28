"""FastAPI application entry point for the Trade Log System."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.database import get_uploads_dir, init_db
from app.routers import (
    analytics,
    attachments,
    export,
    messages,
    quotes,
    settings,
    tickers,
    trades,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    get_uploads_dir()
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="Trade Log System API",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "*",
        ],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    uploads_dir = get_uploads_dir()
    app.mount("/uploads", StaticFiles(directory=str(uploads_dir)), name="uploads")

    @app.get("/api/health", tags=["health"])
    def health_check() -> dict[str, str]:
        return {"status": "ok"}

    app.include_router(messages.router, prefix="/api")
    app.include_router(trades.router, prefix="/api")
    app.include_router(tickers.router, prefix="/api")
    app.include_router(attachments.router, prefix="/api")
    app.include_router(quotes.router, prefix="/api")
    app.include_router(analytics.router, prefix="/api")
    app.include_router(export.router, prefix="/api")
    app.include_router(settings.router, prefix="/api")

    return app


app = create_app()
