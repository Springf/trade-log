"""Extraction and normalization utilities for $TICKER symbols and #tags."""

from __future__ import annotations

import re
from typing import Iterable

TICKER_RE = re.compile(r"\$([A-Za-z][A-Za-z0-9._-]{0,14})")
TAG_RE = re.compile(r"(?<!\w)#([A-Za-z][A-Za-z0-9_-]{0,30})")


def normalize_symbol(symbol: str) -> str:
    """Normalize a ticker symbol: strip whitespace & leading '$', uppercase."""
    return symbol.strip().lstrip("$").upper()


def normalize_tag(tag: str) -> str:
    """Normalize a tag: strip whitespace & leading '#', lowercase."""
    return tag.strip().lstrip("#").lower()


def merge_unique(primary: Iterable[str], extra: Iterable[str] | None = None) -> list[str]:
    """Merge iterables while preserving first-seen order and dropping blanks."""
    seen: set[str] = set()
    result: list[str] = []
    for item in primary:
        if item and item not in seen:
            seen.add(item)
            result.append(item)
    if extra:
        for item in extra:
            if item and item not in seen:
                seen.add(item)
                result.append(item)
    return result


def extract_tickers(text: str | None) -> list[str]:
    """Extract unique uppercase $TICKER symbols in order of appearance."""
    if not text:
        return []
    matches = [normalize_symbol(m.group(1)) for m in TICKER_RE.finditer(text)]
    return merge_unique(matches)


def extract_tags(text: str | None) -> list[str]:
    """Extract unique lowercase #tags in order of appearance."""
    if not text:
        return []
    matches = [normalize_tag(m.group(1)) for m in TAG_RE.finditer(text)]
    return merge_unique(matches)


def normalize_tickers(tickers: Iterable[str] | None) -> list[str]:
    if not tickers:
        return []
    return merge_unique(normalize_symbol(t) for t in tickers)


def normalize_tags(tags: Iterable[str] | None) -> list[str]:
    if not tags:
        return []
    return merge_unique(normalize_tag(t) for t in tags)
