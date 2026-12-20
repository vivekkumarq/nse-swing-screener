"""Self-checks for the IPO fetch: parsing, the daily request budget, and the no-key path. Run: python test_ipo.py"""
import datetime as dt
import json
import tempfile
from pathlib import Path

import ipo

calls = []
OPEN = [{"slug": "b-ipo", "name": "B Ltd", "type": "SME", "status": "Open", "close_date": "2026-12-23", "price_band": "90-95",
         "price_max": 95, "lot_size": 1200, "min_investment": 228000, "issue_size": "40.5", "subscription_total": "3.1"},
        {"slug": "a-ipo", "display_name": "A Ltd", "type": "Mainboard", "status": "Open", "close_date": "2026-12-22",
         "price_band": "140-148", "price_max": 148, "lot_size": 101, "min_investment": 14948, "issue_size": "708.02",
         "subscription_total": "12.5x", "gmp": {"price": "7.5", "percentage": "5.07", "updated_at_label": "21 Dec"}}]
DETAIL = {"a-ipo": {"issue": {"nse_symbol": "A.NS"},
                    "subscription_summary": {"total": "12.5", "retail": "8.0", "nii": "20.1", "qib": "15.2", "applications": "1,25,000"}}}


def fake_get(path, key):
    calls.append(path)
    if path.startswith("/ipos?status=open"):
        return {"data": [dict(i) for i in OPEN]}
    if path.startswith("/ipos?status=upcoming"):
        return {"data": [{"slug": "c-ipo", "name": "C Ltd", "status": "Upcoming", "open_date": "2026-12-28"}]}
    slug = path.split("/")[2]
    if slug == "b-ipo":
        raise OSError("boom")
    return {"data": DETAIL[slug]}


ipo.get = fake_get
now = dt.datetime(2026, 12, 21, 8, 0, tzinfo=ipo.IST)   # +2h, +7h, +14h stay on the same IST day
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / "ipo.json"
    assert ipo.refresh(path, key="", now=now) == {"enabled": False} and not calls        # no key: nothing fetched

    c = ipo.refresh(path, key="k", now=now)
    assert [r["slug"] for r in c["open"]] == ["a-ipo", "b-ipo"], c                       # soonest closing first
    a, b = c["open"]
    assert a["name"] == "A Ltd" and a["sub"] == {"total": 12.5, "retail": 8.0, "nii": 20.1, "qib": 15.2, "employee": None}, a
    assert a["apps"] == 125000 and a["price"] == 148 and a["lot"] == 101 and a["gmp"]["price"] == 7.5 and a["symbol"] == "A.NS", a
    assert b["sub"]["total"] == 3.1 and b["sub"]["retail"] is None and b["gmp"] is None, b    # failed detail: calendar total kept
    assert c["upcoming"][0]["name"] == "C Ltd" and c["calls"] == 4 == len(calls), c

    assert ipo.refresh(path, key="k", now=now + dt.timedelta(hours=2))["calls"] == 4 and len(calls) == 4   # too soon
    ipo.refresh(path, key="k", now=now + dt.timedelta(hours=7))                         # due, but 4 + 2 + 2 = 8 <= 10
    assert len(calls) == 8
    ipo.refresh(path, key="k", now=now + dt.timedelta(hours=14))                        # 8 + 4 > 10: wait for tomorrow
    assert len(calls) == 8
    ipo.refresh(path, key="k", now=now + dt.timedelta(hours=20))                        # next IST day: budget resets
    assert len(calls) == 12 and json.loads(path.read_text())["calls"] == 4

    ipo.get = lambda p, k: (_ for _ in ()).throw(OSError("down"))
    kept = ipo.refresh(path, key="k", now=now + dt.timedelta(hours=27))
    assert kept["open"][0]["slug"] == "a-ipo" and "down" in kept["error"], kept            # API down: cache kept

print("all checks passed")
