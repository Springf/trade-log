"""SQLAlchemy ORM models for the Trade Log System."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import json
from typing import Any, Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import TypeDecorator

from app.database import Base


def utcnow() -> datetime:
    """Return current UTC time as a naive datetime for consistent SQLite storage."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def to_utc_naive(dt: Optional[datetime]) -> Optional[datetime]:
    """Normalize an aware or naive datetime to naive UTC."""
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


class DecimalType(TypeDecorator):
    """Store exact Decimal values as text in SQLite to preserve full precision."""

    impl = String(64)
    cache_ok = True

    def process_bind_param(self, value: Any, dialect: Any) -> Optional[str]:
        if value is None:
            return None
        if isinstance(value, Decimal):
            return str(value)
        return str(Decimal(str(value)))

    def process_result_value(self, value: Any, dialect: Any) -> Optional[Decimal]:
        if value is None:
            return None
        return Decimal(str(value))


class Trade(Base):
    __tablename__ = "trades"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    trade_kind: Mapped[str] = mapped_column(String(16), nullable=False, index=True)  # PSEUDO | REAL
    asset_class: Mapped[str] = mapped_column(String(16), nullable=False, default="STOCK")  # STOCK | ETF | CRYPTO
    symbol: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    side: Mapped[str] = mapped_column(String(8), nullable=False, default="LONG")  # LONG | SHORT
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="PLANNED", index=True)

    planned_entry: Mapped[Optional[Decimal]] = mapped_column(DecimalType(), nullable=True)
    stop_loss: Mapped[Optional[Decimal]] = mapped_column(DecimalType(), nullable=True)
    target_price: Mapped[Optional[Decimal]] = mapped_column(DecimalType(), nullable=True)
    pseudo_exit_price: Mapped[Optional[Decimal]] = mapped_column(DecimalType(), nullable=True)

    thesis: Mapped[str] = mapped_column(Text, nullable=False, default="")
    tags_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")

    origin_message_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("messages.id", ondelete="SET NULL"), nullable=True
    )
    linked_trade_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("trades.id", ondelete="SET NULL"), nullable=True
    )

    opened_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    closed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    executions: Mapped[list["Execution"]] = relationship(
        "Execution",
        back_populates="trade",
        cascade="all, delete-orphan",
        order_by="(Execution.executed_at, Execution.id)",
    )
    messages: Mapped[list["Message"]] = relationship(
        "Message",
        foreign_keys="[Message.trade_id]",
        back_populates="trade",
        cascade="all, delete-orphan",
        order_by="(Message.created_at, Message.id)",
    )
    origin_message: Mapped[Optional["Message"]] = relationship(
        "Message",
        foreign_keys=[origin_message_id],
        post_update=True,
    )
    linked_trade: Mapped[Optional["Trade"]] = relationship(
        "Trade",
        remote_side=[id],
        foreign_keys=[linked_trade_id],
        post_update=True,
    )
    attachments: Mapped[list["Attachment"]] = relationship(
        "Attachment",
        back_populates="trade",
        cascade="all, delete-orphan",
        order_by="Attachment.id",
    )

    @property
    def tags(self) -> list[str]:
        try:
            data = json.loads(self.tags_json or "[]")
            return data if isinstance(data, list) else []
        except json.JSONDecodeError:
            return []

    @tags.setter
    def tags(self, value: list[str]) -> None:
        self.tags_json = json.dumps(value)


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    message_type: Mapped[str] = mapped_column(String(32), nullable=False, default="MARKET_NOTE", index=True)
    trade_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("trades.id", ondelete="CASCADE"), nullable=True, index=True
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    tickers_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    tags_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    sentiment: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    trade: Mapped[Optional[Trade]] = relationship(
        "Trade",
        foreign_keys=[trade_id],
        back_populates="messages",
    )
    attachments: Mapped[list["Attachment"]] = relationship(
        "Attachment",
        back_populates="message",
        cascade="all, delete-orphan",
        order_by="Attachment.id",
    )

    @property
    def tickers(self) -> list[str]:
        try:
            data = json.loads(self.tickers_json or "[]")
            return data if isinstance(data, list) else []
        except json.JSONDecodeError:
            return []

    @tickers.setter
    def tickers(self, value: list[str]) -> None:
        self.tickers_json = json.dumps(value)

    @property
    def tags(self) -> list[str]:
        try:
            data = json.loads(self.tags_json or "[]")
            return data if isinstance(data, list) else []
        except json.JSONDecodeError:
            return []

    @tags.setter
    def tags(self, value: list[str]) -> None:
        self.tags_json = json.dumps(value)


class Execution(Base):
    __tablename__ = "executions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    trade_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("trades.id", ondelete="CASCADE"), nullable=False, index=True
    )
    action: Mapped[str] = mapped_column(String(16), nullable=False)  # ENTRY | EXIT
    quantity: Mapped[Decimal] = mapped_column(DecimalType(), nullable=False)
    price: Mapped[Decimal] = mapped_column(DecimalType(), nullable=False)
    fee: Mapped[Decimal] = mapped_column(DecimalType(), nullable=False, default=Decimal("0"))
    executed_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)

    trade: Mapped[Trade] = relationship("Trade", back_populates="executions")


class Attachment(Base):
    __tablename__ = "attachments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    message_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("messages.id", ondelete="CASCADE"), nullable=True, index=True
    )
    trade_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("trades.id", ondelete="CASCADE"), nullable=True, index=True
    )
    file_path: Mapped[str] = mapped_column(String(512), nullable=False)
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)

    message: Mapped[Optional[Message]] = relationship("Message", back_populates="attachments")
    trade: Mapped[Optional[Trade]] = relationship("Trade", back_populates="attachments")


class PriceQuote(Base):
    __tablename__ = "price_cache"

    symbol: Mapped[str] = mapped_column(String(32), primary_key=True)
    asset_class: Mapped[str] = mapped_column(String(16), nullable=False, default="STOCK")
    price: Mapped[Decimal] = mapped_column(DecimalType(), nullable=False)
    change_pct_24h: Mapped[Optional[Decimal]] = mapped_column(DecimalType(), nullable=True)
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="MANUAL")
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)


class AppSetting(Base):
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)
