"""Open and upcoming IPOs from the IPO Guru API (https://www.ipoguru.in), cached in data/ipo.json.

The free key allows 10 requests a day, so a refresh (open list, upcoming list, then one detail call per open IPO
for its category-wise subscription) runs at most every REFRESH_HOURS and only while today's calls stay in
budget. Without IPO_API_KEY nothing is fetched and the page shows its allotment calculator only.
The allotment chances themselves are worked out in the browser (site/app.js, allotChance)."""
import datetime as dt
import json
import os
import urllib.request

API = "https://www.ipoguru.in/api/v2"
DAILY_CALLS = 10                 # the free plan's daily quota
REFRESH_HOURS = 6
MAX_DETAILS = 6                  # detail calls per refresh (open IPOs, soonest closing first)
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))


def get(path, key):
    req = urllib.request.Request(API + path, headers={"X-API-KEY": key, "User-Agent": "nse-swing-screener"})
    return json.loads(urllib.request.urlopen(req, timeout=30).read())


def num(v):
    """'71.25' / '71.25x' / 71.25 -> 71.25; anything else -> None."""
    try:
        return float(str(v).replace(",", "").rstrip("xX ").strip())
    except (TypeError, ValueError):
        return None


def summary(item, detail=None):
    """One IPO, reduced to what the page needs. Subscription figures are in 'times' (x)."""
    d = detail or {}
    issue, sub, gmp = d.get("issue") or {}, d.get("subscription_summary") or {}, item.get("gmp") or {}
    apps = sub.get("applications")
    return {
        "slug": item.get("slug"), "name": item.get("display_name") or item.get("name"),
        "type": item.get("type"), "status": item.get("status"), "sector": item.get("sector"),
        "open": item.get("open_date"), "close": item.get("close_date"),
        "allot": item.get("allotment_date"), "listing": item.get("listing_date"),
        "band": item.get("price_band"), "price": num(item.get("price_max")), "lot": num(item.get("lot_size")),
        "minInv": num(item.get("min_investment")), "sizeCr": num(item.get("issue_size")),
        "sub": {"total": num(sub.get("total", item.get("subscription_total"))), "retail": num(sub.get("retail")),
                "nii": num(sub.get("nii")), "qib": num(sub.get("qib")), "employee": num(sub.get("employee"))},
        "apps": apps if isinstance(apps, (int, float, dict)) else num(apps),
        "subAt": sub.get("updated_at_label") or sub.get("updated_at"),
        "gmp": {"price": num(gmp.get("price")), "pct": num(gmp.get("percentage")), "at": gmp.get("updated_at_label")}
        if gmp.get("price") is not None else None,
        "url": item.get("web_url"), "symbol": issue.get("nse_symbol"),
    }


def refresh(path, key=None, now=None):
    """Return the cached IPO data, refreshed from the API when due and within today's request budget."""
    key = key if key is not None else os.environ.get("IPO_API_KEY", "")
    now = now or dt.datetime.now(IST)
    cache = json.loads(path.read_text()) if path.exists() else {}
    today = str(now.date())
    calls = cache.get("calls", 0) if cache.get("day") == today else 0
    last = dt.datetime.fromisoformat(cache["at"]) if cache.get("at") else None
    need = 2 + min(MAX_DETAILS, len(cache.get("open", [])) or 3)
    if not key or (last and now - last < dt.timedelta(hours=REFRESH_HOURS)) or calls + need > DAILY_CALLS:
        return {**cache, "enabled": bool(key) or bool(cache.get("open") or cache.get("upcoming"))}
    try:
        opened = get("/ipos?status=open&months=0", key).get("data", [])
        upcoming = get("/ipos?status=upcoming", key).get("data", [])
        calls += 2
        opened.sort(key=lambda i: i.get("close_date") or "9999")
        rows = []
        for k, item in enumerate(opened):
            detail = None
            if k < MAX_DETAILS and calls < DAILY_CALLS:
                try:
                    detail = get(f"/ipos/{item['slug']}", key).get("data")
                except Exception as e:  # one bad detail call keeps the IPO, with the calendar's total only
                    print("ipo detail failed for", item.get("slug"), e)
                calls += 1
            rows.append(summary(item, detail))
        cache = {"at": now.isoformat(timespec="seconds"), "day": today, "calls": calls, "enabled": True,
                 "open": rows, "upcoming": [summary(i) for i in upcoming]}
        path.write_text(json.dumps(cache, separators=(",", ":")))
    except Exception as e:
        print("ipo refresh failed, keeping the cache:", e)
        cache = {**cache, "day": today, "calls": calls + 1, "error": str(e)[:200], "enabled": True}
        path.write_text(json.dumps(cache, separators=(",", ":")))
    return cache
