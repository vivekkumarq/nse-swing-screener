"""Checks for the fundamental screen, the daily top 5 and its 365-day log. Run: python test_fundamentals.py"""
import datetime as dt

import fundamentals as F
import scan


def rec(**over):
    a = {"rev": [["2025-03-31", 100], ["2026-03-31", 120]], "ni": [["2025-03-31", 10], ["2026-03-31", 15]],
         "debt": [["2026-03-31", 20]], "eq": [["2025-03-31", 90], ["2026-03-31", 110]], "ebit": [["2026-03-31", 25]],
         "int": [["2026-03-31", 2]], "ocf": [["2025-03-31", 8], ["2026-03-31", 12]], "shares": [["2026-03-31", 1]]}
    a.update(over)
    return {"at": "2026-12-13", "a": a, "ttm": {"ni": [["2026-09-30", 16]]}}


status = lambda r, key, price=200, ind="": dict((k, s) for k, s, _ in F.assess(r, price, ind)["checks"])[key]

good = F.assess(rec(), 200, "Capital Goods")
assert good["ok"] and good["passed"] == good["of"] == 8, good       # P/E = 200 × 1 / 16 = 12.5
assert good["roe"] == 15.0                                          # 15 / avg(90, 110)
assert status(rec(rev=[["2025-03-31", 100], ["2026-03-31", 90]]), "sales") == "fail"
assert status(rec(ni=[["2025-03-31", 10], ["2026-03-31", -1]]), "profit") == "fail"
assert status(rec(debt=[["2026-03-31", 150]]), "debt") == "fail"
assert status(rec(int=[["2026-03-31", 10]]), "cover") == "fail"      # 25 / 10 = 2.5×
assert status(rec(ocf=[["2025-03-31", -30], ["2026-03-31", 12]]), "cash") == "fail"
assert status(rec(), "pe", price=2000) == "fail"                    # P/E 125
# A sharp fall since the year end fails; no report since the year end skips the check.
r = rec(); r["ttm"]["ni"] = [["2026-09-30", 10]]
assert status(r, "recent") == "fail"
r["ttm"]["ni"] = [["2026-03-31", 15]]
assert status(r, "recent") == "skip"
# Lenders: debt, interest and cash-flow checks do not apply; a missing figure counts against a stock.
fin = F.assess(rec(debt=[["2026-03-31", 900]]), 200, F.FINANCIAL)
assert fin["ok"] and fin["of"] == 5, fin
assert not F.assess(rec(ocf=[]), 200, "IT")["ok"]
assert not F.assess(None, 200, "IT")["ok"]

# Top 5: fundamentals first, then positive simulated result, no regulator headline, never padded.
def m(sym, ok=True, expR=0.2, reg=False):
    return {"sym": sym, "fund": {"ok": ok}, "mc": {"expR": expR},
            "news": {"items": [{"events": ["Regulatory"]}] if reg else []}}
ms = [m("A"), m("B", ok=False), m("C", expR=-0.1), m("D", reg=True), m("E"), m("F"), m("G"), m("H"), m("I")]
picks, rep = scan.top_five(ms)
assert [p["sym"] for p in picks] == ["A", "E", "F", "G", "H"], picks
assert rep["fund"] == 8 and rep["edge"] == 7 and rep["flagged"] == ["D"]
assert [p["sym"] for p in scan.top_five(ms[:4])[0]] == ["A"]

# The log: a day is written once and days older than 365 are dropped.
pick = {"sym": "A", "name": "A Ltd", "setup": "Breakout", "entry": 100, "zoneLow": 98, "stop": 90, "target": 115,
        "fund": {"passed": 8, "of": 8}}
log = scan.update_log({"2025-12-01": [], "2026-01-05": []}, "2026-12-11", [pick], dt.date(2026, 12, 13))
assert list(log) == ["2025-12-01", "2026-01-05", "2026-12-11"] and log["2026-12-11"][0]["fund"] == "8/8"
assert scan.update_log(log, "2026-12-11", [], dt.date(2026, 12, 13))["2026-12-11"] == log["2026-12-11"]
# Grading one pick: a stop crossed only intraday vs at the close, a target, and today's price.
import pandas as pd
def frame(rows):
    idx = pd.bdate_range("2026-12-01", periods=len(rows))
    return pd.DataFrame(rows, index=idx, columns=["Open", "High", "Low", "Close"])
pk = {"entry": 100.0, "stop": 90.0, "target": 115.0}
g = scan.grade_pick(frame([[100, 100, 100, 100], [99, 101, 89, 95], [95, 96, 94, 94]]), pd.Timestamp("2026-12-01"), pk)
assert g["outcome"] == "stop" and g["how"] == "intraday" and g["now"] == 94 and g["nowRet"] == -6.0, g
g = scan.grade_pick(frame([[100, 100, 100, 100], [99, 101, 88, 89]]), pd.Timestamp("2026-12-01"), pk)
assert g["outcome"] == "stop" and g["how"] == "close", g
g = scan.grade_pick(frame([[100, 100, 100, 100], [101, 116, 100, 112]]), pd.Timestamp("2026-12-01"), pk)
assert g["outcome"] == "target" and g["how"] == "intraday", g
g = scan.grade_pick(frame([[100, 100, 100, 100], [101, 105, 99, 104]]), pd.Timestamp("2026-12-01"), pk)
assert g["outcome"] == "open" and g["how"] is None and g["nowRet"] == 4.0, g
assert scan.grade_pick(frame([[100, 100, 100, 100]]), pd.Timestamp("2026-11-01"), pk) is None
print("all checks passed")
