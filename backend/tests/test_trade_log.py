"""Comprehensive pytest suite for the Trade Log System backend."""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import text
from sqlalchemy.orm import sessionmaker

from app.database import create_sqlite_engine, get_db, init_db
from app.main import create_app
from app.services.parser import extract_tags, extract_tickers


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_trade_log.db"
    uploads_dir = tmp_path / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setenv("TRADE_LOG_DB_PATH", str(db_file))
    monkeypatch.setenv("TRADE_LOG_UPLOADS_DIR", str(uploads_dir))

    test_engine = create_sqlite_engine(db_file)
    init_db(test_engine)
    TestingSessionLocal = sessionmaker(
        autocommit=False, autoflush=False, bind=test_engine, future=True
    )

    app = create_app()

    def _override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db

    with TestClient(app) as tc:
        tc.test_engine = test_engine  # type: ignore[attr-defined]
        tc.uploads_dir = uploads_dir  # type: ignore[attr-defined]
        yield tc

    test_engine.dispose()


def test_health_and_sqlite_pragmas(client: TestClient):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}

    with client.test_engine.connect() as conn:  # type: ignore[attr-defined]
        journal_mode = conn.execute(text("PRAGMA journal_mode;")).scalar()
        foreign_keys = conn.execute(text("PRAGMA foreign_keys;")).scalar()
        busy_timeout = conn.execute(text("PRAGMA busy_timeout;")).scalar()
    assert str(journal_mode).lower() == "truncate"
    assert foreign_keys == 1
    assert busy_timeout == 5000


def test_ticker_and_tag_parser():
    content = "Watching $nvda, $BTC-USD, $BRK.B and $NVDA again #Breakout #semis #breakout not#tag $123"
    assert extract_tickers(content) == ["NVDA", "BTC-USD", "BRK.B"]
    assert extract_tags(content) == ["breakout", "semis"]


def test_market_notes_filtering_and_ticker_hub(client: TestClient):
    r1 = client.post(
        "/api/messages",
        json={
            "content": "Watching $nvda reclaim 142 after earnings volume #Breakout #semis",
            "sentiment": "BULLISH",
            "tickers": ["$AMD"],
            "tags": ["earnings"],
        },
    )
    assert r1.status_code == 201
    m1 = r1.json()
    assert m1["message_type"] == "MARKET_NOTE"
    assert m1["tickers"] == ["NVDA", "AMD"]
    assert m1["tags"] == ["breakout", "semis", "earnings"]
    assert m1["sentiment"] == "BULLISH"

    r2 = client.post(
        "/api/messages",
        json={
            "content": "Macro caution on $SPY ahead of CPI #macro",
            "sentiment": "NEUTRAL",
        },
    )
    assert r2.status_code == 201
    m2 = r2.json()

    # Stream is newest-first
    stream = client.get("/api/messages").json()
    assert [m["id"] for m in stream] == [m2["id"], m1["id"]]

    # Filter by ticker and tag
    assert len(client.get("/api/messages?ticker=nvda").json()) == 1
    assert len(client.get("/api/messages?tag=SEMIS").json()) == 1
    assert len(client.get("/api/messages?q=earnings").json()) == 1

    # PATCH content re-extracts when tickers/tags omitted
    upd = client.patch(
        f"/api/messages/{m1['id']}",
        json={"content": "Updated view on $NVDA and $TSM #foundry"},
    )
    assert upd.status_code == 200
    assert upd.json()["tickers"] == ["NVDA", "TSM"]
    assert upd.json()["tags"] == ["foundry"]

    # Explicit override on PATCH
    upd2 = client.patch(
        f"/api/messages/{m1['id']}",
        json={"tickers": ["NVDA"], "tags": ["custom"]},
    )
    assert upd2.status_code == 200
    assert upd2.json()["tickers"] == ["NVDA"]
    assert upd2.json()["tags"] == ["custom"]

    # Ticker hub summary & detail
    tickers = client.get("/api/tickers").json()
    by_sym = {t["symbol"]: t for t in tickers}
    assert "NVDA" in by_sym
    assert by_sym["NVDA"]["note_count"] == 1
    assert by_sym["NVDA"]["real_count"] == 0

    hub = client.get("/api/tickers/nvda").json()
    assert hub["symbol"] == "NVDA"
    assert len(hub["messages"]) == 1
    assert hub["pseudo_trades"] == []
    assert hub["real_trades"] == []


def test_real_long_scaling_in_out_fees_r_multiples_and_over_exit(client: TestClient):
    # Create Real LONG trade with initial fill: 10 @ 100, fee 2, stop 90
    res = client.post(
        "/api/trades",
        json={
            "trade_kind": "REAL",
            "asset_class": "STOCK",
            "symbol": "$nvda",
            "side": "LONG",
            "stop_loss": "90",
            "target_price": "130",
            "thesis": "Breakout reclaim #breakout",
            "initial_execution": {
                "quantity": "10",
                "price": "100",
                "fee": "2",
                "notes": "Starter",
            },
        },
    )
    assert res.status_code == 201
    trade = res.json()
    tid = trade["id"]
    assert trade["symbol"] == "NVDA"
    assert trade["status"] == "OPEN"
    assert trade["tags"] == ["breakout"]
    assert trade["metrics"]["open_qty"] == 10.0
    assert trade["metrics"]["avg_entry_price"] == 100.0
    assert trade["metrics"]["planned_rr"] == pytest.approx(3.0)

    # Scale IN: +10 @ 120, fee 2 => open_qty=20, avg_entry=110
    r_in = client.post(
        f"/api/trades/{tid}/executions",
        json={"action": "ENTRY", "quantity": "10", "price": "120", "fee": "2", "notes": "Add on confirmation"},
    )
    assert r_in.status_code == 201
    t_in = r_in.json()
    assert t_in["metrics"]["open_qty"] == 20.0
    assert t_in["metrics"]["avg_entry_price"] == pytest.approx(110.0)
    assert t_in["metrics"]["total_fees"] == pytest.approx(4.0)

    # Over-exit rejected with 400
    bad_exit = client.post(
        f"/api/trades/{tid}/executions",
        json={"action": "EXIT", "quantity": "25", "price": "130", "fee": "0"},
    )
    assert bad_exit.status_code == 400

    # Scale OUT: -5 @ 130, fee 1
    # Gross realized = (130 - 110) * 5 = 100
    # Allocated fees = exit_fee(1) + entry_fees(4) * (5/20) = 1 + 1 = 2
    # Net realized = 98
    r_out1 = client.post(
        f"/api/trades/{tid}/executions",
        json={"action": "EXIT", "quantity": "5", "price": "130", "fee": "1", "notes": "Trim 25%"},
    )
    assert r_out1.status_code == 201
    t_out1 = r_out1.json()
    assert t_out1["status"] == "OPEN"
    assert t_out1["metrics"]["open_qty"] == 15.0
    assert t_out1["metrics"]["avg_entry_price"] == pytest.approx(110.0)
    assert t_out1["metrics"]["realized_pnl_gross"] == pytest.approx(100.0)
    assert t_out1["metrics"]["realized_pnl_net"] == pytest.approx(98.0)

    # Set manual quote @ 140 => unrealized = (140 - 110) * 15 = 450
    q_res = client.post(
        "/api/quotes/manual",
        json={"symbol": "NVDA", "asset_class": "STOCK", "price": "140"},
    )
    assert q_res.status_code == 200
    assert q_res.json()["source"] == "MANUAL"

    detail = client.get(f"/api/trades/{tid}").json()
    assert detail["metrics"]["live_price"] == pytest.approx(140.0)
    assert detail["metrics"]["unrealized_pnl"] == pytest.approx(450.0)
    # Total net PnL = realized_gross(100) + unrealized(450) - total_fees(5) = 545
    assert detail["metrics"]["total_pnl_net"] == pytest.approx(545.0)
    # Check chronological SYSTEM_EVENT messages
    sys_msgs = [m["content"] for m in detail["messages"] if m["message_type"] == "SYSTEM_EVENT"]
    assert len(sys_msgs) == 3
    assert "Opened LONG" in sys_msgs[0]
    assert "Scaled IN" in sys_msgs[1]
    assert "Scaled OUT" in sys_msgs[2]

    # Final EXIT: -15 @ 150, fee 3
    # Gross realized = 100 + (150 - 110) * 15 = 100 + 600 = 700
    # Total fees = 2 + 2 + 1 + 3 = 8
    # Net realized = 692
    # Overall avg entry = (10*100 + 10*120)/20 = 110, stop = 90 => risk_per_unit = 20, total_risk = 400
    # Realized R = 692 / 400 = 1.73
    r_out2 = client.post(
        f"/api/trades/{tid}/executions",
        json={"action": "EXIT", "quantity": "15", "price": "150", "fee": "3"},
    )
    assert r_out2.status_code == 201
    closed = r_out2.json()
    assert closed["status"] == "CLOSED"
    assert closed["closed_at"] is not None
    assert closed["metrics"]["open_qty"] == 0.0
    assert closed["metrics"]["realized_pnl_gross"] == pytest.approx(700.0)
    assert closed["metrics"]["realized_pnl_net"] == pytest.approx(692.0)
    assert closed["metrics"]["realized_r"] == pytest.approx(1.73)
    assert closed["metrics"]["total_r"] == pytest.approx(1.73)
    # Return % = 692 / 2200 * 100
    assert closed["metrics"]["return_pct"] == pytest.approx((692.0 / 2200.0) * 100.0)

    # Deleting the final exit reopens the trade
    last_exec_id = closed["executions"][-1]["id"]
    reopened = client.delete(f"/api/trades/{tid}/executions/{last_exec_id}").json()
    assert reopened["status"] == "OPEN"
    assert reopened["closed_at"] is None
    assert reopened["metrics"]["open_qty"] == 15.0


def test_real_short_and_fractional_crypto_and_close_endpoint(client: TestClient):
    res = client.post(
        "/api/trades",
        json={
            "trade_kind": "REAL",
            "asset_class": "CRYPTO",
            "symbol": "BTC-USD",
            "side": "SHORT",
            "stop_loss": "105000",
            "initial_execution": {
                "quantity": "0.5",
                "price": "100000",
                "fee": "10",
            },
        },
    )
    assert res.status_code == 201
    tid = res.json()["id"]

    # Partial cover: 0.2 @ 95000 (profit = (100000 - 95000) * 0.2 = 1000)
    r_part = client.post(
        f"/api/trades/{tid}/executions",
        json={"action": "EXIT", "quantity": "0.2", "price": "95000", "fee": "4"},
    )
    assert r_part.status_code == 201
    assert r_part.json()["metrics"]["open_qty"] == pytest.approx(0.3)
    assert r_part.json()["metrics"]["realized_pnl_gross"] == pytest.approx(1000.0)

    # Manual quote 92000 => unrealized on 0.3 short = (100000 - 92000) * 0.3 = 2400
    client.post("/api/quotes/manual", json={"symbol": "BTC-USD", "asset_class": "CRYPTO", "price": "92000"})
    t_open = client.get(f"/api/trades/{tid}").json()
    assert t_open["metrics"]["unrealized_pnl"] == pytest.approx(2400.0)

    # Close remaining 0.3 @ 90000 via /close (profit = (100000 - 90000) * 0.3 = 3000)
    # Gross = 4000, fees = 10 + 4 + 6 = 20, net = 3980
    closed = client.post(
        f"/api/trades/{tid}/close",
        json={"price": "90000", "fee": "6", "notes": "Target hit"},
    ).json()
    assert closed["status"] == "CLOSED"
    assert closed["metrics"]["open_qty"] == 0.0
    assert closed["metrics"]["realized_pnl_gross"] == pytest.approx(4000.0)
    assert closed["metrics"]["realized_pnl_net"] == pytest.approx(3980.0)


def test_sizeless_pseudo_trade_spawn_promote_and_analytics_isolation(client: TestClient):
    # 1. Create a Market Note
    note = client.post(
        "/api/messages",
        json={"content": "Strong trend on $SOL reclaiming 185 #momentum", "sentiment": "BULLISH"},
    ).json()

    # 2. Spawn sizeless PSEUDO trade from the note
    pseudo_res = client.post(
        "/api/trades",
        json={
            "trade_kind": "PSEUDO",
            "asset_class": "CRYPTO",
            "symbol": "SOL",
            "side": "LONG",
            "status": "OPEN",
            "planned_entry": "185",
            "stop_loss": "175",
            "target_price": "215",
            "thesis": "Shadow momentum entry #momentum",
            "origin_message_id": note["id"],
        },
    )
    assert pseudo_res.status_code == 201
    pseudo = pseudo_res.json()
    pid = pseudo["id"]
    assert pseudo["metrics"]["is_sizeless"] is True
    assert pseudo["metrics"]["avg_entry_price"] == pytest.approx(185.0)

    # Live quote @ 195 => +10 / 185 = +5.4054%, +1.0R
    client.post("/api/quotes/manual", json={"symbol": "SOL", "asset_class": "CRYPTO", "price": "195"})
    pseudo_live = client.get(f"/api/trades/{pid}").json()
    assert pseudo_live["metrics"]["return_pct"] == pytest.approx((10.0 / 185.0) * 100.0)
    assert pseudo_live["metrics"]["total_r"] == pytest.approx(1.0)
    assert pseudo_live["origin_message"]["id"] == note["id"]

    # 3. Promote PSEUDO -> REAL with initial fill @ 190 (5 bucks slippage vs paper!)
    promo_res = client.post(
        f"/api/trades/{pid}/promote",
        json={
            "initial_execution": {"quantity": "10", "price": "190", "fee": "0"},
        },
    )
    assert promo_res.status_code == 201
    real = promo_res.json()
    rid = real["id"]
    assert real["trade_kind"] == "REAL"
    assert real["linked_trade_id"] == pid
    assert real["origin_message_id"] == note["id"]
    assert real["symbol"] == "SOL"
    assert "momentum" in real["tags"]

    # Verify bidirectional link & shallow linked_trade summary (no recursion)
    pseudo_detail = client.get(f"/api/trades/{pid}").json()
    real_detail = client.get(f"/api/trades/{rid}").json()
    assert pseudo_detail["linked_trade"]["id"] == rid
    assert real_detail["linked_trade"]["id"] == pid
    assert "linked_trade" not in real_detail["linked_trade"]
    assert any("Promoted to Real Trade" in m["content"] for m in pseudo_detail["messages"])
    assert any("Promoted from Pseudo Trade" in m["content"] for m in real_detail["messages"])

    # Close pseudo @ 215 (+30 / 185 = +16.216%, +3.0R)
    p_closed = client.post(f"/api/trades/{pid}/close", json={"price": "215"}).json()
    assert p_closed["status"] == "CLOSED"
    assert p_closed["pseudo_exit_price"] == pytest.approx(215.0)
    assert p_closed["metrics"]["return_pct"] == pytest.approx((30.0 / 185.0) * 100.0)
    assert p_closed["metrics"]["realized_r"] == pytest.approx(3.0)

    # Close real @ 205 (profit = (205-190)*10 = $150, return = 15/190 = 7.8947%, risk = (190-175)*10 = 150 => 1.0R)
    r_closed = client.post(f"/api/trades/{rid}/close", json={"price": "205", "fee": "0"}).json()
    assert r_closed["status"] == "CLOSED"
    assert r_closed["metrics"]["realized_pnl_net"] == pytest.approx(150.0)
    assert r_closed["metrics"]["realized_r"] == pytest.approx(1.0)

    # Also add a losing sized PSEUDO trade (-$500) to prove strict Real vs Pseudo isolation
    p_loss = client.post(
        "/api/trades",
        json={
            "trade_kind": "PSEUDO",
            "asset_class": "STOCK",
            "symbol": "AAPL",
            "side": "LONG",
            "initial_execution": {"quantity": "10", "price": "200", "fee": "0"},
        },
    ).json()
    client.post(f"/api/trades/{p_loss['id']}/close", json={"price": "150", "fee": "0"})

    # 4. Analytics strict isolation & deduplicated linked_pairs
    analytics = client.get("/api/analytics").json()
    real_stats = analytics["real"]
    pseudo_stats = analytics["pseudo"]
    pairs = analytics["linked_pairs"]

    # Real portfolio must ONLY reflect the $150 SOL win (never the -$500 AAPL pseudo loss!)
    assert real_stats["total_trades"] == 1
    assert real_stats["closed_trades"] == 1
    assert real_stats["winning_trades"] == 1
    assert real_stats["losing_trades"] == 0
    assert real_stats["win_rate"] == 100.0
    assert real_stats["net_realized_pnl"] == pytest.approx(150.0)
    assert real_stats["profit_factor"] is None  # no losses
    assert len(real_stats["equity_curve"]) == 1
    assert real_stats["equity_curve"][0]["cumulative_pnl"] == pytest.approx(150.0)

    # Pseudo portfolio has 2 closed trades (1 sizeless SOL win, 1 sized AAPL loss)
    assert pseudo_stats["total_trades"] == 2
    assert pseudo_stats["closed_trades"] == 2
    assert pseudo_stats["winning_trades"] == 1
    assert pseudo_stats["losing_trades"] == 1
    assert pseudo_stats["win_rate"] == 50.0
    assert pseudo_stats["net_realized_pnl"] == pytest.approx(-500.0)

    # Linked pairs deduplicated to exactly 1 entry
    assert len(pairs) == 1
    assert pairs[0]["pseudo_trade"]["id"] == pid
    assert pairs[0]["real_trade"]["id"] == rid
    assert pairs[0]["r_diff"] == pytest.approx(1.0 - 3.0)
    assert pairs[0]["return_pct_diff"] == pytest.approx((15.0 / 190.0 - 30.0 / 185.0) * 100.0)


def test_attachments_upload_serve_and_delete(client: TestClient):
    # Minimal valid PNG header bytes
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"

    # Reject non-image mime type
    bad = client.post(
        "/api/attachments",
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert bad.status_code == 400

    # Upload PNG
    up = client.post(
        "/api/attachments",
        files={"file": ("chart.png", png_bytes, "image/png")},
    )
    assert up.status_code == 201
    att = up.json()
    assert att["file_path"].startswith("/uploads/")
    assert att["mime_type"] == "image/png"

    # Link attachment to message
    msg = client.post(
        "/api/messages",
        json={"content": "Chart screenshot $NVDA", "attachment_ids": [att["id"]]},
    ).json()
    assert len(msg["attachments"]) == 1
    assert msg["attachments"][0]["id"] == att["id"]

    # Static file is served at /uploads/...
    served = client.get(att["file_path"])
    assert served.status_code == 200
    assert served.content == png_bytes

    # Delete attachment removes file from disk
    del_res = client.delete(f"/api/attachments/{att['id']}")
    assert del_res.status_code == 204
    assert client.get(att["file_path"]).status_code == 404


def test_quote_refresh_graceful_fallback_and_ttl(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    # Seed a cached quote
    client.post("/api/quotes/manual", json={"symbol": "NVDA", "asset_class": "STOCK", "price": "145.5"})

    # Within 30s TTL without force => returns cached quote without calling network
    res_cached = client.post(
        "/api/quotes/refresh",
        json={"items": [{"symbol": "NVDA", "asset_class": "STOCK"}], "force": False},
    )
    assert res_cached.status_code == 200
    body = res_cached.json()
    assert len(body["quotes"]) == 1
    assert body["quotes"][0]["price"] == pytest.approx(145.5)
    assert body["errors"] == {}

    # Force refresh when network fails => returns cached quote + error message gracefully (no 500)
    async def _fail_fetch(*args, **kwargs):
        raise RuntimeError("Simulated offline network")

    monkeypatch.setattr("app.services.quotes.fetch_live_quote", _fail_fetch)

    res_fail = client.post(
        "/api/quotes/refresh",
        json={"items": [{"symbol": "NVDA", "asset_class": "STOCK"}], "force": True},
    )
    assert res_fail.status_code == 200
    fail_body = res_fail.json()
    assert len(fail_body["quotes"]) == 1
    assert fail_body["quotes"][0]["price"] == pytest.approx(145.5)
    assert "NVDA" in fail_body["errors"]


def test_json_and_csv_exports(client: TestClient):
    client.post("/api/messages", json={"content": "Idea on $MSFT #cloud"})
    t = client.post(
        "/api/trades",
        json={
            "trade_kind": "REAL",
            "asset_class": "STOCK",
            "symbol": "MSFT",
            "side": "LONG",
            "initial_execution": {"quantity": "4", "price": "400", "fee": "1"},
        },
    ).json()
    client.post(f"/api/trades/{t['id']}/close", json={"price": "425", "fee": "1"})

    # JSON export
    jres = client.get("/api/export/json")
    assert jres.status_code == 200
    assert "attachment; filename=\"trade_log_export.json\"" in jres.headers["content-disposition"]
    data = json.loads(jres.text)
    assert len(data["trades"]) == 1
    assert len(data["messages"]) >= 2  # market note + system events

    # CSV exports
    for entity in ("trades", "executions", "messages"):
        cres = client.get(f"/api/export/csv?entity={entity}")
        assert cres.status_code == 200
        assert f'filename="trade_log_{entity}.csv"' in cres.headers["content-disposition"]
        rows = list(csv.reader(io.StringIO(cres.text)))
        assert len(rows) >= 2  # header + at least one row

    # Invalid CSV entity rejected
    bad = client.get("/api/export/csv?entity=unknown")
    assert bad.status_code == 400


def test_trade_update_messages_patch_reopen_and_delete_cleanup(client: TestClient):
    # Create a PLANNED pseudo trade and a linked REAL trade
    p = client.post(
        "/api/trades",
        json={
            "trade_kind": "PSEUDO",
            "asset_class": "ETF",
            "symbol": "QQQ",
            "side": "LONG",
            "planned_entry": "500",
            "stop_loss": "490",
        },
    ).json()
    r = client.post(
        f"/api/trades/{p['id']}/promote",
        json={"initial_execution": {"quantity": "2", "price": "501", "fee": "0"}},
    ).json()

    # Post a message attached to the REAL trade without specifying message_type or $QQQ
    upd_msg = client.post(
        "/api/messages",
        json={"trade_id": r["id"], "content": "Tightening stop to breakeven #risk"},
    )
    assert upd_msg.status_code == 201
    um = upd_msg.json()
    assert um["message_type"] == "TRADE_UPDATE"
    assert "QQQ" in um["tickers"]
    assert um["tags"] == ["risk"]
    assert um["trade_kind"] == "REAL"

    # Filter messages by trade_kind=REAL
    real_msgs = client.get("/api/messages?trade_kind=REAL").json()
    assert any(m["id"] == um["id"] for m in real_msgs)

    # PATCH trade stop_loss and target_price
    patched = client.patch(
        f"/api/trades/{r['id']}",
        json={"stop_loss": "501", "target_price": "530"},
    )
    assert patched.status_code == 200
    assert patched.json()["stop_loss"] == pytest.approx(501.0)
    assert patched.json()["target_price"] == pytest.approx(530.0)

    # Close REAL trade, then reopen by adding a new ENTRY execution
    closed = client.post(f"/api/trades/{r['id']}/close", json={"price": "510"}).json()
    assert closed["status"] == "CLOSED"
    reopened = client.post(
        f"/api/trades/{r['id']}/executions",
        json={"action": "ENTRY", "quantity": "1", "price": "508", "fee": "0"},
    ).json()
    assert reopened["status"] == "OPEN"
    assert reopened["closed_at"] is None
    assert reopened["metrics"]["open_qty"] == pytest.approx(1.0)

    # Deleting REAL trade clears linked_trade_id on the PSEUDO trade without FK error
    del_resp = client.delete(f"/api/trades/{r['id']}")
    assert del_resp.status_code == 204
    p_after = client.get(f"/api/trades/{p['id']}").json()
    assert p_after["linked_trade_id"] is None
    assert p_after["linked_trade"] is None


def test_portfolio_aum_settings_persistence(client: TestClient):
    init = client.get("/api/settings")
    assert init.status_code == 200
    assert init.json() == {"real_aum": None, "pseudo_aum": None}

    # Set Real AUM only
    r1 = client.patch("/api/settings", json={"real_aum": "100000"})
    assert r1.status_code == 200
    assert r1.json() == {"real_aum": pytest.approx(100000.0), "pseudo_aum": None}

    # Set Pseudo AUM independently without clobbering Real AUM
    r2 = client.patch("/api/settings", json={"pseudo_aum": "50000.5"})
    assert r2.status_code == 200
    assert r2.json() == {"real_aum": pytest.approx(100000.0), "pseudo_aum": pytest.approx(50000.5)}

    # Reject negative AUM
    bad = client.patch("/api/settings", json={"real_aum": "-500"})
    assert bad.status_code == 400

    # Clear Real AUM with null
    cleared = client.patch("/api/settings", json={"real_aum": None})
    assert cleared.status_code == 200
    assert cleared.json() == {"real_aum": None, "pseudo_aum": pytest.approx(50000.5)}

