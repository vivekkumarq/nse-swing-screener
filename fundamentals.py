"""Step 1 of the daily top 5: a fundamental screen, run before any chart rule.

One free Yahoo Finance request per stock returns its yearly and recent figures (sales, profit, debt,
equity, operating profit, interest, operating cash flow, shares). Results are cached in
data/fundamentals.json and refreshed when older than a week, a few hundred stocks per run, so a run
never depends on 750 requests succeeding. Fixed rules decide pass or fail; there is no judgement call.
"""
import datetime as dt
import json
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

URL = ("https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{}.NS"
       "?type={}&period1=1500000000&period2={}")
ANNUAL = {"rev": "OperatingRevenue", "ni": "NetIncome", "debt": "TotalDebt", "eq": "StockholdersEquity",
          "ebit": "EBIT", "int": "InterestExpense", "ocf": "OperatingCashFlow", "shares": "OrdinarySharesNumber"}
TRAILING = {"rev": "OperatingRevenue", "ni": "NetIncome"}
MAX_AGE = 7          # days before a stock's figures are fetched again
BUDGET = 300         # most stocks fetched in one run
ALWAYS = 20          # the oldest few are fetched every run anyway: spreads the weekly refresh and proves the feed still answers
FINANCIAL = "Financial Services"   # lenders carry debt by design, so debt, interest and cash-flow checks skip them

# The rules, shown on the page exactly as applied.
RULES = {"sales": "Sales grew in the latest financial year", "profit": "Profit positive and higher than the year before",
         "recent": "Last 12 months' profit at least 80% of the latest year's (no sharp fall since)",
         "debt": "Debt below equity (debt-to-equity under 1)", "cover": "Operating profit covers interest at least 3 times",
         "cash": "Operating cash flow positive over the last two years", "roe": "Return on equity at least 12%",
         "pe": "Price-to-earnings between 0 and 80 (profitable and not extremely priced)"}


def fetch(sym, timeout=20):
    types = ",".join([f"annual{v}" for v in ANNUAL.values()] + [f"trailing{v}" for v in TRAILING.values()])
    url = URL.format(urllib.parse.quote(sym), types, int(time.time()) + 86400 * 400)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    res = json.load(urllib.request.urlopen(req, timeout=timeout))["timeseries"]["result"]
    series = {}
    for r in res:
        name = r["meta"]["type"][0]
        pts = sorted((p["asOfDate"], p["reportedValue"]["raw"]) for p in r.get(name) or [] if p)
        series[name] = pts
    pick = lambda prefix, names: {k: [[d, round(v / 1e7, 2)] for d, v in series.get(prefix + n, [])][-4:] for k, n in names.items()}
    a = pick("annual", ANNUAL)
    a["shares"] = [[d, v] for d, v in a["shares"]]  # crore shares
    return {"at": str(dt.date.today()), "a": a, "ttm": pick("trailing", TRAILING)}


def refresh(symbols, path, today=None, budget=BUDGET, workers=8):
    """Load the cache, fetch missing or stale stocks (oldest first, at most `budget`) and save it.
    A failed fetch keeps the old figures. Returns (cache, report)."""
    today = today or dt.date.today()
    cache = json.loads(path.read_text()) if path.exists() else {}
    age = lambda s: (today - dt.date.fromisoformat(cache[s]["at"])).days if s in cache else 10**6
    by_age = sorted(symbols, key=age, reverse=True)
    due = [s for k, s in enumerate(by_age) if k < ALWAYS or age(s) >= MAX_AGE][:budget]

    def one(s):
        for attempt in range(2):
            try:
                return s, fetch(s)
            except Exception as e:
                err = e
                time.sleep(2)
        return s, err

    ok = 0
    with ThreadPoolExecutor(workers) as pool:
        for s, rec in pool.map(one, due):
            if isinstance(rec, dict):
                cache[s], ok = rec, ok + 1
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({s: cache[s] for s in sorted(cache)}, separators=(",", ":")))
    fresh = sum(age(s) < MAX_AGE for s in symbols)
    return cache, {"fetched": ok, "tried": len(due), "fresh": fresh, "stocks": len(symbols)}


def assess(rec, price, industry):
    """Pass or fail on fixed rules. Each check is [key, status, value]; status is pass, fail, skip
    (does not apply to lenders) or none (figure missing). A stock passes only if every check that
    applies passes: a missing figure counts against it, because it cannot be verified."""
    if not rec:
        return {"ok": False, "checks": [], "note": "No figures available"}
    a, ttm, fin = rec["a"], rec["ttm"], industry == FINANCIAL
    v = lambda k, i=-1: a[k][i][1] if len(a.get(k, [])) >= -i else None
    fy = a["ni"][-1][0] if a.get("ni") else None
    checks = []

    def add(key, status, value):
        checks.append([key, status, value])

    pctf = lambda x: f"{x * 100:+.0f}%"
    r1, r0 = v("rev"), v("rev", -2)
    add("sales", "none" if r1 is None or not r0 else "pass" if r1 > r0 else "fail",
        f"{pctf(r1 / r0 - 1)} in FY{fy[2:4]}" if r1 is not None and r0 else "no figures")
    n1, n0 = v("ni"), v("ni", -2)
    add("profit", "none" if n1 is None or n0 is None else "pass" if n1 > 0 and n1 > n0 else "fail",
        f"₹{n1:,.0f} cr, {pctf(n1 / abs(n0) - 1)}" if n1 is not None and n0 else "no figures")
    t = ttm.get("ni") or []
    tn = t[-1][1] if t and fy and t[-1][0] > fy else None
    add("recent", "skip" if tn is None and n1 is not None else "none" if n1 is None else "pass" if tn >= 0.8 * n1 and tn > 0 else "fail",
        f"₹{tn:,.0f} cr over the last 12 months" if tn is not None else "no report since the year end")
    eq, debt = v("eq"), v("debt")
    if fin:
        add("debt", "skip", "lender: borrowing is the business")
        add("cover", "skip", "lender")
        add("cash", "skip", "lender")
    else:
        de = (debt or 0) / eq if eq and eq > 0 else None
        add("debt", "none" if eq is None else "fail" if eq <= 0 else "pass" if de < 1 else "fail",
            f"{de:.2f}" if de is not None else "negative equity" if eq is not None else "no figures")
        ebit, intr = v("ebit"), v("int")
        if de is not None and de < 0.1 and not intr:
            add("cover", "pass", "almost no debt")
        else:
            cov = ebit / intr if ebit is not None and intr else None
            add("cover", "none" if cov is None else "pass" if cov >= 3 else "fail", f"{cov:.1f}×" if cov is not None else "no figures")
        o1, o0 = v("ocf"), v("ocf", -2)
        add("cash", "none" if o1 is None else "pass" if o1 + (o0 or 0) > 0 else "fail",
            f"₹{o1 + (o0 or 0):,.0f} cr over 2 years" if o1 is not None else "no figures")
    eq0 = v("eq", -2)
    roe = n1 / ((eq + eq0) / 2 if eq0 else eq) if n1 is not None and eq and eq > 0 else None
    add("roe", "none" if roe is None else "pass" if roe >= 0.12 else "fail", f"{roe * 100:.0f}%" if roe is not None else "no figures")
    # ponytail: share count is the latest annual report's; a split or bonus since then skews P/E until the next report
    shares, earn = v("shares"), tn if tn is not None else n1
    pe = price * shares / earn if shares and earn else None
    if earn is None or (earn > 0 and pe is None):
        add("pe", "none", "no figures")
    elif earn <= 0:
        add("pe", "fail", "loss-making")
    else:
        add("pe", "pass" if pe <= 80 else "fail", f"{pe:.0f}")
    roes = [a["ni"][i][1] / a["eq"][i][1] for i in range(-min(3, len(a.get("ni", [])), len(a.get("eq", []))), 0)
            if a["eq"][i][1] > 0 and a["ni"][i][0] == a["eq"][i][0]]
    applies = [c for c in checks if c[1] != "skip"]
    return {"ok": all(c[1] == "pass" for c in applies), "passed": sum(c[1] == "pass" for c in applies), "of": len(applies),
            "checks": checks, "fy": fy, "asOf": rec["at"], "roe": round(roe * 100, 1) if roe is not None else None,
            "pe": round(pe, 1) if pe is not None and earn > 0 else None,
            "steady": len(roes) == 3 and min(roes) >= 0.15}


if __name__ == "__main__":
    import sys
    from pathlib import Path
    for s in sys.argv[1:] or ["TVSMOTOR", "HDFCBANK"]:
        r = fetch(s)
        print(s, json.dumps(assess(r, 1000, "")["checks"]))
