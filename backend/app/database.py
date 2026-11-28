"""SQLite database configuration with WSL DrvFs-safe PRAGMAs."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

# Project root: /mnt/f/agents/trade_log
PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Base(DeclarativeBase):
    pass


def get_db_path() -> Path:
    env_path = os.environ.get("TRADE_LOG_DB_PATH")
    if env_path:
        return Path(env_path)
    return PROJECT_ROOT / "data" / "trade_log.db"


def get_uploads_dir() -> Path:
    env_dir = os.environ.get("TRADE_LOG_UPLOADS_DIR")
    path = Path(env_dir) if env_dir else (PROJECT_ROOT / "data" / "uploads")
    path.mkdir(parents=True, exist_ok=True)
    return path


def create_sqlite_engine(db_path: Path) -> Engine:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    sqlite_engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(sqlite_engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        try:
            # WSL DrvFs-safe SQLite configuration (avoids WAL -shm locking issues)
            cursor.execute("PRAGMA journal_mode=TRUNCATE;")
            cursor.execute("PRAGMA synchronous=NORMAL;")
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.execute("PRAGMA busy_timeout=5000;")
        finally:
            cursor.close()

    return sqlite_engine


engine: Engine = create_sqlite_engine(get_db_path())
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


def init_db(target_engine: Engine | None = None) -> None:
    # Ensure models are imported before creating tables
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=target_engine or engine)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
