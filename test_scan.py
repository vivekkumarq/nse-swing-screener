"""Self-checks for the exit logic, the Monte Carlo, the NSE merge and the headline tags. Run: python test_scan.py"""
import datetime as dt

import numpy as np
import pandas as pd

from scan import (COST, IST, MAX_DAYS, company_query, drop_unfinished_day, exit_outcome, headline_events,
                  headline_tone, merge_official, monte_carlo)

flat = np.full(MAX_DAYS, 100.0)


def one(O, H, L, C, entry=100, stop=90, target=115):
    r, out, held = exit_outcome(entry, stop, target, O, H, L, C)
    return round(float(r[0]), 4), str(out[0]), int(held[0])


cost_r = COST * 100 / 10

# Target touched on day 3, stop never.
H = flat.copy(); H[2] = 116
assert one(flat, H, flat, flat) == (round(1.5 - cost_r, 4), "target", 3)

# Stop touched on day 5.
L = flat.copy(); L[4] = 89
assert one(flat, flat, L, flat) == (round(-1 - cost_r, 4), "stop", 5)

# Both touched the same day: counts as the stop.
assert one(flat, H, np.where(np.arange(MAX_DAYS) == 2, 80, 100.0), flat)[1] == "stop"

# Gap down through the stop fills at the open, not the stop.
O = flat.copy(); O[1] = 80; L = flat.copy(); L[1] = 78
assert one(O, flat, L, flat) == (round(-2 - cost_r, 4), "stop", 2)

# Nothing touched in MAX_DAYS: time exit at the last close.
C = flat.copy(); C[-1] = 105
assert one(flat, flat, flat, C) == (round(0.5 - cost_r, 4), "time", MAX_DAYS)

# Fewer than MAX_DAYS bars and nothing touched: still open.
assert one(flat[:3], flat[:3], flat[:3], flat[:3])[1] == "open"


def bars(ratios):
    """Daily bars where each day's O/H/L/C is a fixed ratio of the previous close."""
    out, c = [[100, 100, 100, 100]], 100.0
    for o, h, l, cl in ratios:
        out.append([c * o, c * h, c * l, c * cl])
        c *= cl
    return out


# Symmetric +-1% days with symmetric levels: about half reach the target first.
up, down = (1, 1.01, 1, 1.01), (1, 1, 0.99, 0.99)
mc = monte_carlo(bars([up, down] * 150), 100, 97.05, 103)  # 3 net moves either way
assert 0.4 < mc["pTarget"] < 0.6 and abs(mc["pTarget"] - mc["pStop"]) < 0.06, mc

# Every day rises 1%: every path reaches the target.
mc = monte_carlo(bars([up] * 300), 100, 97, 103)
assert mc["pTarget"] == 1.0 and mc["pStop"] == 0.0, mc

# NSE merge: a day Yahoo lacks is filled, and the newest day is checked and replaced by NSE's bar.
idx = pd.to_datetime(["2026-11-24", "2026-11-25"])
yahoo = lambda close: pd.DataFrame({"Open": 1.0, "High": 2.0, "Low": 0.5, "Close": close, "Volume": 10.0}, index=idx)
frames = {"AAA.NS": yahoo([100.0, 101.0]), "BBB.NS": yahoo([50.0, 55.0]), "CCC.NS": yahoo([10.0, 11.0])}
official = [(dt.date(2026, 11, 25), {"AAA": [1, 2, 0.5, 101.2, 10], "BBB": [1, 2, 0.5, 50.0, 10]}),
            (dt.date(2026, 11, 26), {"AAA": [101, 104, 100, 103, 99], "BBB": [50, 51, 49, 50.5, 7]})]
rep = merge_official(frames, official)
assert frames["AAA.NS"].index[-1] == pd.Timestamp("2026-11-26") and frames["AAA.NS"].Close.iloc[-1] == 103
assert frames["AAA.NS"].Close.iloc[-2] == 101.0                      # older days already present are kept
assert frames["CCC.NS"].index[-1] == pd.Timestamp("2026-11-25")       # not in NSE's file: untouched
assert rep["filled"] == 2 and rep["checked"] == 0 and rep["latest"] == "2026-11-26", rep
frames = {"AAA.NS": yahoo([100.0, 101.0]), "BBB.NS": yahoo([50.0, 55.0])}
rep = merge_official(frames, official[:1])                            # newest day present in Yahoo: checked
assert rep["checked"] == 2 and rep["matched"] == 1 and rep["corrected"] == [["BBB", 55.0, 50.0]], rep
assert frames["BBB.NS"].Close.iloc[-1] == 50.0                        # NSE's close wins

# A half-finished day (run during market hours, before NSE's file for today exists) is dropped.
days = pd.to_datetime(["2026-11-30", "2026-12-01"])
fresh = lambda: {"AAA.NS": pd.DataFrame({"Close": [100.0, 101.0]}, index=days), "^NSEI": pd.DataFrame({"Close": [1.0, 2.0]}, index=days)}
morning, evening = dt.datetime(2026, 12, 1, 9, 41, tzinfo=IST), dt.datetime(2026, 12, 1, 19, 7, tzinfo=IST)
f = fresh()
assert drop_unfinished_day(f, {dt.date(2026, 11, 30)}, morning) == "2026-12-01"
assert all(x.index[-1] == pd.Timestamp("2026-11-30") for x in f.values())
f = fresh()                                                           # NSE has published today: keep it
assert drop_unfinished_day(f, {dt.date(2026, 11, 30), dt.date(2026, 12, 1)}, evening) is None and len(f["AAA.NS"]) == 2
f = fresh()                                                           # NSE unreachable: keep today after 4 PM only
assert drop_unfinished_day(f, set(), evening) is None and len(f["AAA.NS"]) == 2
assert drop_unfinished_day(f, set(), morning) == "2026-12-01"

# Headline tags.
assert headline_tone("MCX share price rises 7% as gold rebounds") == 1
assert headline_tone("Shares fall 2% as silver prices crash") == -1
assert headline_tone("Board meeting on Friday") == 0
assert headline_events("Q2 results: profit up; board declares dividend") == ["Results", "Dividend"]
assert company_query("Multi Commodity Exchange of India Ltd.") == '"Multi Commodity Exchange of India"'
assert company_query("Bajaj Holdings & Investment Limited") == '"Bajaj Holdings & Investment"'

print("all checks passed")
