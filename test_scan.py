"""Self-checks for the exit logic and the Monte Carlo. Run: python test_scan.py"""
import numpy as np

from scan import COST, MAX_DAYS, exit_outcome, monte_carlo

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

print("all checks passed")
