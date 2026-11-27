"""Nightly NSE swing-setup screener for the Nifty 500.

Finds stocks that matched two rule-based swing setups on the latest daily bar, then attaches evidence:
a backtest of the same setup on that stock, a 10,000-path Monte Carlo of the rule-based levels, and a
forward track record of every earlier match. Educational screener only, not investment advice.
"""
import datetime as dt
import io
import json
import sys
import time
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).parent
SITE_DATA = ROOT / "site" / "data"
HISTORY = ROOT / "data" / "history"
UNIVERSE = ROOT / "universe.csv"
UNIVERSE_URL = "https://nsearchives.nseindia.com/content/indices/ind_nifty500list.csv"
OHLC = ["Open", "High", "Low", "Close"]

STOP_ATR, TARGET_ATR = 2.0, 3.0  # invalidation 2 ATR below the close, target 3 ATR above (1.5R)
MAX_DAYS = 20                    # time exit after 20 trading days
COST = 0.0025                    # ponytail: flat 0.25% round trip; model real STT/brokerage if it matters
MIN_TURNOVER = 10e7              # Rs 10 crore average daily turnover
WARMUP = 200                     # bars before the 200 EMA is trusted
N_PATHS, MC_LOOKBACK = 10_000, 250
CHART_BARS = 260
THIN = 5                         # fewer past trades than this = thin evidence


def indicators(df):
    """EMA 20/50/200, Wilder RSI(14) and ATR(14) (same smoothing as TradingView), 20-day turnover."""
    c = df.Close
    ema = lambda n: c.ewm(span=n, adjust=False).mean()
    wilder = lambda s: s.ewm(alpha=1 / 14, adjust=False).mean()
    d = c.diff()
    tr = pd.concat([df.High - df.Low, (df.High - c.shift()).abs(), (df.Low - c.shift()).abs()], axis=1).max(axis=1)
    return df.assign(
        ema20=ema(20), ema50=ema(50), ema200=ema(200),
        rsi=100 - 100 / (1 + wilder(d.clip(lower=0)) / wilder(-d.clip(upper=0))),
        atr=wilder(tr),
        turnover=(c * df.Volume).rolling(20).mean(),
    )


SETUPS = {
    "Trend pullback": lambda x: (x.Close > x.ema200) & (x.ema20 > x.ema50) & (x.rsi.shift() < 40) & (x.rsi >= 40),
    "Breakout": lambda x: (x.Close > x.High.rolling(55).max().shift()) & (x.Volume > 1.5 * x.Volume.rolling(20).mean().shift()),
}


def signals(x, rule):
    sig = rule(x) & (x.turnover >= MIN_TURNOVER)
    sig.iloc[:WARMUP] = False
    return sig.to_numpy()


def levels(close, atr):
    return close, close - STOP_ATR * atr, close + TARGET_ATR * atr


def exit_outcome(entry, stop, target, O, H, L, C):
    """Walk each row (one trade or one simulated path) day by day after entry; the first touch of the
    stop or target ends it. A day touching both counts as the stop (conservative). A gap through a level
    fills at that day's open. Shared by the backtest, the Monte Carlo and the track record.
    Returns R after costs, outcome ('target' | 'stop' | 'time' | 'open'), and days held, one per row."""
    O, H, L, C = (np.atleast_2d(np.asarray(a, float)) for a in (O, H, L, C))
    days = C.shape[1]
    first = lambda hit: np.where(hit.any(1), hit.argmax(1), days)
    s, t = first(L <= stop), first(H >= target)
    stopped, reached = (s <= t) & (s < days), t < s
    end = np.minimum(np.minimum(s, t), days - 1)
    open_at_end = O[np.arange(len(C)), end]
    px = np.where(stopped, np.minimum(stop, open_at_end), np.where(reached, np.maximum(target, open_at_end), C[:, -1]))
    outcome = np.where(stopped, "stop", np.where(reached, "target", "time" if days >= MAX_DAYS else "open"))
    risk = entry - stop
    return (px - entry) / risk - COST * entry / risk, outcome, end + 1


def backtest(x, sig):
    """Every past, non-overlapping occurrence of a setup on this stock with a full MAX_DAYS window."""
    O, H, L, C, A = (x[k].to_numpy() for k in OHLC + ["atr"])
    rs, free = [], 0
    for i in np.flatnonzero(sig[: len(x) - MAX_DAYS]):
        if i < free:
            continue
        w = slice(i + 1, i + 1 + MAX_DAYS)
        r, _, held = exit_outcome(*levels(C[i], A[i]), O[w], H[w], L[w], C[w])
        rs.append(r[0])
        free = i + 1 + held[0]
    rs = np.array(rs)
    if not len(rs):
        return {"n": 0, "win": None, "avgR": None}
    return {"n": len(rs), "win": round(float((rs > 0).mean()), 3), "avgR": round(float(rs.mean()), 2)}


def monte_carlo(bars, entry, stop, target, n=N_PATHS, seed=0):
    """Bootstrap n paths of MAX_DAYS bars from the last MC_LOOKBACK daily bars, each bar taken as its
    open/high/low/close relative to the previous close, then run the rule-based exit on every path.
    ponytail: iid bootstrap ignores volatility clustering; use a block bootstrap if odds look overconfident."""
    b = np.asarray(bars, float)[-MC_LOOKBACK - 1:]
    ratios = b[1:] / b[:-1, 3:4]
    pick = ratios[np.random.default_rng(seed).integers(0, len(ratios), (n, MAX_DAYS))]
    prev = entry * np.cumprod(np.concatenate([np.ones((n, 1)), pick[:, :-1, 3]], axis=1), axis=1)
    r, out, _ = exit_outcome(entry, stop, target, *(prev * pick[:, :, k] for k in range(4)))
    share = lambda o: round(float((out == o).mean()), 3)
    return {"pTarget": share("target"), "pStop": share("stop"), "pTime": share("time"), "expR": round(float(r.mean()), 2)}


def load_universe():
    try:
        req = urllib.request.Request(UNIVERSE_URL, headers={"User-Agent": "Mozilla/5.0"})
        raw = pd.read_csv(io.BytesIO(urllib.request.urlopen(req, timeout=30).read()))
        if len(raw) > 400:
            raw[["Symbol", "Company Name", "Industry"]].to_csv(UNIVERSE, index=False)
    except Exception as e:  # NSE blocks some cloud IPs; the committed copy is fine for months
        print("universe download failed, using committed copy:", e)
    return pd.read_csv(UNIVERSE)


def download(tickers):
    import yfinance as yf

    frames = {}
    for attempt in range(3):
        missing = [t for t in tickers if t not in frames]
        if not missing:
            break
        if attempt:
            time.sleep(30 * attempt)
        data = yf.download(missing, period="5y", interval="1d", group_by="ticker",
                           auto_adjust=True, threads=True, progress=False)
        for t in missing:
            if t in data.columns.get_level_values(0):
                df = data[t].dropna()
                if len(df):
                    frames[t] = df
    return frames


def history_files():
    return sorted(HISTORY.glob("*.json"))


def grade_history(frames):
    """Grade every recorded match on the bars that followed it. Prices are rescaled so the signal-day
    close equals the recorded entry, which keeps grading right after later splits or dividends."""
    trades = []
    for f in history_files():
        rec = json.loads(f.read_text())
        day = pd.Timestamp(rec["date"])
        for m in rec["matches"]:
            x = frames.get(m["sym"] + ".NS")
            if x is None or day not in x.index:
                continue
            after = x[x.index > day].iloc[:MAX_DAYS][OHLC] * (m["entry"] / x.at[day, "Close"])
            t = {**m, "date": rec["date"], "outcome": "open", "R": None, "exit": None}
            if len(after):
                r, out, held = exit_outcome(m["entry"], m["stop"], m["target"], *(after[k].to_numpy() for k in OHLC))
                t.update(outcome=str(out[0]), R=round(float(r[0]), 2), exit=str(after.index[held[0] - 1].date()))
            trades.append(t)
    closed = sorted((t for t in trades if t["outcome"] != "open"), key=lambda t: t["exit"])
    equity, cum = {}, 0.0
    for t in closed:
        cum += t["R"]
        equity[t["exit"]] = round(cum, 2)
    rs = np.array([t["R"] for t in closed])
    summary = {
        "closed": len(closed), "open": len(trades) - len(closed),
        "win": round(float((rs > 0).mean()), 3) if len(rs) else None,
        "avgR": round(float(rs.mean()), 2) if len(rs) else None,
        "totalR": round(float(rs.sum()), 2),
    }
    trades.sort(key=lambda t: t["date"], reverse=True)
    return {"summary": summary, "equity": [[d, v] for d, v in equity.items()], "trades": trades}


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":")))


def main():
    uni = load_universe()
    recorded = {m["sym"] for f in history_files() for m in json.loads(f.read_text())["matches"]}
    symbols = sorted(set(uni.Symbol) | recorded)
    frames = download([s + ".NS" for s in symbols] + ["^NSEI"])
    nifty = frames.pop("^NSEI", None)
    if len(frames) < 0.8 * len(symbols):
        sys.exit(f"only {len(frames)} of {len(symbols)} stocks downloaded; not publishing")
    # The most common last bar, not the newest: Yahoo sometimes ships a stray bar for a few tickers.
    bar_date = pd.Series([df.index[-1] for df in frames.values()]).mode()[0]

    matches, names = [], []
    for sym, name, industry in uni.itertuples(index=False):
        x = frames.get(sym + ".NS")
        if x is None or len(x) < WARMUP + MAX_DAYS or x.index[-1] != bar_date:
            continue  # too new, or no bar today (suspended)
        x = indicators(x)
        bars = x[OHLC].round(2).to_numpy()
        names.append([sym, name])
        write_json(SITE_DATA / "px" / f"{sym}.json",
                   [[str(d.date()), *b] for d, b in zip(x.index[-CHART_BARS:], bars[-CHART_BARS:].tolist())])
        last = x.iloc[-1]
        for setup, rule in SETUPS.items():
            sig = signals(x, rule)
            if not sig[-1]:
                continue
            entry, stop, target = (round(float(v), 2) for v in levels(last.Close, last.atr))
            bt = backtest(x, sig)
            matches.append({
                "sym": sym, "name": name, "industry": industry, "setup": setup,
                "entry": entry, "stop": stop, "target": target,
                "rsi": round(float(last.rsi), 1), "atr": round(float(last.atr), 2),
                "turnoverCr": round(float(last.turnover) / 1e7, 1),
                "bt": bt, "mc": monte_carlo(bars, entry, stop, target), "thin": bt["n"] < THIN,
            })
    matches.sort(key=lambda m: m["mc"]["expR"], reverse=True)

    day = str(bar_date.date())
    hist = HISTORY / f"{day}.json"
    if not hist.exists():  # record what the site showed that day, once
        write_json(hist, {"date": day, "matches": [{k: m[k] for k in ("sym", "setup", "entry", "stop", "target")} for m in matches]})

    regime = None
    if nifty is not None and len(nifty) > WARMUP:
        close, e200 = float(nifty.Close.iloc[-1]), float(nifty.Close.ewm(span=200, adjust=False).mean().iloc[-1])
        regime = {"nifty": round(close, 2), "ema200": round(e200, 2), "above": close > e200}

    write_json(SITE_DATA / "setups.json", {
        "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "barDate": day, "regime": regime, "matches": matches, "universe": names,
        "rules": {"stopATR": STOP_ATR, "targetATR": TARGET_ATR, "maxDays": MAX_DAYS, "cost": COST,
                  "minTurnoverCr": MIN_TURNOVER / 1e7, "paths": N_PATHS, "lookback": MC_LOOKBACK},
    })
    write_json(SITE_DATA / "track.json", grade_history(frames))
    print(f"{day}: {len(names)} stocks scanned, {len(matches)} setups matched")


if __name__ == "__main__":
    main()
