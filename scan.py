"""Nightly NSE swing-setup screener for the Nifty 750.

Finds stocks that matched two rule-based swing setups on the latest daily bar, then attaches evidence:
a backtest of the same setup on that stock, a 10,000-path Monte Carlo of the rule-based levels, recent
news headlines, and a forward track record of every earlier match. Prices come from Yahoo Finance; the
latest days are checked against, and corrected to, NSE's official end-of-day files.
Educational screener only, not investment advice.
"""
import datetime as dt
import email.utils
import io
import json
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd

import fundamentals as F
import ipo

ROOT = Path(__file__).parent
SITE_DATA = ROOT / "site" / "data"
HISTORY = ROOT / "data" / "history"
FUNDAMENTALS = ROOT / "data" / "fundamentals.json"
IPO_CACHE = ROOT / "data" / "ipo.json"
TOP5_LOG = ROOT / "data" / "top5.json"   # the daily top 5, kept for a rolling 365 days
UNIVERSE = ROOT / "universe.csv"
UNIVERSE_URL = "https://nsearchives.nseindia.com/content/indices/ind_niftytotalmarket_list.csv"
NSE_BHAV_URL = "https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_{:%Y%m%d}_F_0000.csv.zip"
NSE_INDEX_URL = "https://nsearchives.nseindia.com/content/indices/ind_close_all_{:%d%m%Y}.csv"
NEWS_URL = "https://news.google.com/rss/search?q={}&hl=en-IN&gl=IN&ceid=IN:en"
UA = {"User-Agent": "Mozilla/5.0 (compatible; nse-swing-screener)"}
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
OHLC = ["Open", "High", "Low", "Close"]

STOP_ATR, TARGET_ATR = 2.0, 3.0  # invalidation 2 ATR below the close, target 3 ATR above (1.5R)
MAX_DAYS = 20                    # time exit after 20 trading days
COST = 0.0025                    # ponytail: flat 0.25% round trip; model real STT/brokerage if it matters
MIN_TURNOVER = 10e7              # Rs 10 crore average daily turnover
WARMUP = 200                     # bars before the 200 EMA is trusted
N_PATHS, MC_LOOKBACK = 10_000, 250
CHART_BARS = 260
THIN = 5                         # fewer past trades than this = thin evidence
REPLAY_FROM = pd.Timestamp("1990-01-01")  # past days are replayed from here up to the first logged top 5;
                                          # free NSE prices only start in 1996, so the first picks come then
HISTORY_START = "1990-01-01"
REPLAY_PATHS = 2000             # ponytail: replay ranking uses 2,000 simulated paths (live uses 10,000) to keep CI fast
LT_CHECKS = (250, 500)
TOP_N = 5                        # picks a day, at most
ZONE_ATR = 0.5                   # buy zone: from the close down to 0.5 ATR below it, so reward:risk never drops under 1.5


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


def setups(x):
    """Each setup as its rules: (rule text, boolean Series over all bars, value text at the last bar).
    A bar matches a setup when every rule holds; the value texts become the site's "why it matched" list."""
    r, p = x.iloc[-1], x.iloc[-2]
    hi55 = x.High.rolling(55).max().shift()
    vol20 = x.Volume.rolling(20).mean().shift()
    liquid = ("Average daily turnover above ₹10 crore", x.turnover >= MIN_TURNOVER, f"₹{r.turnover / 1e7:,.0f} cr")
    return {
        "Trend pullback": [
            ("Close above the 200-day EMA", x.Close > x.ema200, f"{r.Close:,.2f} vs {r.ema200:,.2f}"),
            ("20-day EMA above the 50-day EMA", x.ema20 > x.ema50, f"{r.ema20:,.2f} vs {r.ema50:,.2f}"),
            ("RSI(14) crossed back above 40", (x.rsi.shift() < 40) & (x.rsi >= 40), f"{p.rsi:.1f} → {r.rsi:.1f}"),
            liquid,
        ],
        "Breakout": [
            ("Close above the previous 55-day high", x.Close > hi55, f"{r.Close:,.2f} vs {hi55.iloc[-1]:,.2f}"),
            ("Volume above 1.5× its 20-day average", x.Volume > 1.5 * vol20, f"{r.Volume / vol20.iloc[-1]:.1f}×"),
            liquid,
        ],
    }


def signals(rules):
    sig = np.logical_and.reduce([s.to_numpy() for _, s, _ in rules])
    sig[:WARMUP] = False
    return sig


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
    trades, free = [], 0
    for i in np.flatnonzero(sig[: len(x) - MAX_DAYS]):
        if i < free:
            continue
        w = slice(i + 1, i + 1 + MAX_DAYS)
        r, out, held = exit_outcome(*levels(C[i], A[i]), O[w], H[w], L[w], C[w])
        trades.append([str(x.index[i].date()), round(float(r[0]), 2), str(out[0]), int(held[0])])
        free = i + 1 + held[0]
    rs = np.array([t[1] for t in trades])
    if not len(rs):
        return {"n": 0, "win": None, "avgR": None, "trades": []}
    return {"n": len(rs), "win": round(float((rs > 0).mean()), 3), "avgR": round(float(rs.mean()), 2), "trades": trades[::-1]}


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


def change(close, n):
    return round(float(close.iloc[-1] / close.iloc[-1 - n] - 1), 4) if len(close) > n else None


def stock_summary(x, sym, name, industry):
    """One row of the Market tab: returns over 1 day/week/month/year, trend and 52-week extremes."""
    r, year = x.iloc[-1], x.iloc[-250:]
    return {
        "sym": sym, "name": name, "industry": industry, "close": round(float(r.Close), 2),
        "d1": change(x.Close, 1), "w1": change(x.Close, 5), "m1": change(x.Close, 21), "y1": change(x.Close, 250),
        "rsi": round(float(r.rsi), 1), "a50": bool(r.Close > r.ema50), "a200": bool(r.Close > r.ema200),
        "hi52": bool(r.High >= year.High.max()), "lo52": bool(r.Low <= year.Low.min()),
        "turnoverCr": round(float(r.turnover) / 1e7, 1),
    }


def fetch(url, timeout=30):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read()


def load_universe():
    """Today's Nifty 750 list from NSE, or the committed copy if NSE is unreachable."""
    try:
        raw = pd.read_csv(io.BytesIO(fetch(UNIVERSE_URL)))
        if len(raw) > 650:
            raw[["Symbol", "Company Name", "Industry"]].to_csv(UNIVERSE, index=False)
            return pd.read_csv(UNIVERSE), "NSE"
    except Exception as e:  # NSE blocks some cloud IPs; the committed copy is fine for months
        print("universe download failed, using committed copy:", e)
    return pd.read_csv(UNIVERSE), "committed copy"


def fetch_nse(url, tries=3):
    """fetch() with retries: NSE's archive sometimes times out or briefly refuses cloud IPs. A 404 (no file
    for that date: a holiday, or not published yet) is final. Failures other than 404 are logged."""
    for attempt in range(tries):
        try:
            return fetch(url)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise
            last = e
        except Exception as e:
            last = e
        time.sleep(3 * (attempt + 1))
    print(f"NSE unreachable after {tries} tries ({type(last).__name__}: {last}): {url}")
    raise last


def nse_stocks(day):
    """NSE's official end-of-day file (bhavcopy) for one date: {symbol: [open, high, low, close, volume]},
    or None when there is none (holiday, weekend, not published yet, or NSE unreachable)."""
    try:
        z = zipfile.ZipFile(io.BytesIO(fetch_nse(NSE_BHAV_URL.format(day))))
        rows = pd.read_csv(z.open(z.namelist()[0]))
    except Exception:
        return None
    rows = rows[rows.SctySrs.isin(["EQ", "BE"])].sort_values("SctySrs", key=lambda s: s.eq("EQ"))  # EQ wins
    return {r.TckrSymb: [r.OpnPric, r.HghPric, r.LwPric, r.ClsPric, r.TtlTradgVol] for r in rows.itertuples()}


def nse_nifty(day):
    """Nifty 50 open/high/low/close/volume for one date from NSE's index close file, or None."""
    try:
        rows = pd.read_csv(io.BytesIO(fetch_nse(NSE_INDEX_URL.format(day))))
        r = rows[rows["Index Name"].str.strip().str.lower() == "nifty 50"].iloc[0]
        return [float(r["Open Index Value"]), float(r["High Index Value"]), float(r["Low Index Value"]),
                float(r["Closing Index Value"]), float(r["Volume"])]
    except Exception:
        return None


def merge_official(frames, official, nifty_official=None, tolerance=0.005):
    """Bring the last few days in line with NSE's official files. A day Yahoo lacks (it is often late, or
    ships an empty bar) is filled from NSE. On the newest official day every Yahoo close is checked
    against NSE and NSE's bar replaces it. `official` is [(date, {symbol: bar})] oldest first.
    Returns a report for the site's Guide tab."""
    report = {"days": [str(d) for d, _ in official], "latest": str(official[-1][0]) if official else None,
              "checked": 0, "matched": 0, "filled": 0, "corrected": [], "nifty": False}
    cols = ["Open", "High", "Low", "Close", "Volume"]

    def apply(key, x, bars_by_day, count):
        new = {}
        for i, (d, bar) in enumerate(bars_by_day):
            ts, latest = pd.Timestamp(d), i == len(bars_by_day) - 1
            if bar is None:
                continue
            if ts not in x.index:
                new[ts] = bar
                report["filled"] += count
            elif latest:
                old = float(x.at[ts, "Close"])
                if count:
                    report["checked"] += 1
                    if abs(old / bar[3] - 1) <= tolerance:
                        report["matched"] += 1
                    else:
                        report["corrected"].append([key, round(old, 2), round(float(bar[3]), 2)])
                new[ts] = bar
        if not new:
            return x
        add = pd.DataFrame(list(new.values()), index=pd.DatetimeIndex(list(new.keys())), columns=cols, dtype=float)
        return pd.concat([x[~x.index.isin(add.index)], add]).sort_index()

    for t in [t for t in frames if t != "^NSEI"]:
        sym = t.removesuffix(".NS")
        frames[t] = apply(sym, frames[t], [(d, b.get(sym)) for d, b in official], 1)
    if nifty_official and "^NSEI" in frames:
        frames["^NSEI"] = apply("NIFTY 50", frames["^NSEI"], nifty_official, 0)
        report["nifty"] = True
    return report


def drop_unfinished_day(frames, official_days, now):
    """Remove today's bar until NSE has published today's official file. A run that starts during market
    hours (GitHub can start the evening run many hours late) would otherwise treat Yahoo's half-finished
    intraday bar as a full day. If NSE is unreachable altogether, today's bar is kept after 4 PM IST.
    Returns the date dropped, or None."""
    today = now.date()
    if today in official_days or (not official_days and now.hour >= 16):
        return None
    cut = pd.Timestamp(today)
    dropped = False
    for t, x in frames.items():
        if len(x) and x.index[-1] >= cut:
            frames[t] = x[x.index < cut]
            dropped = True
    return str(today) if dropped else None


POSITIVE = set("""surge surges surged surging soar soars soared soaring jump jumps jumped rally rallies rallied rallying gain
gains gained gaining rise rises upside
rose climb climbs climbed higher record beat beats upgrade upgrades upgraded bullish strong growth wins win won bags
secures approval approves expansion outperform outperforms boost boosts boosted rebound rebounds rebounded recovers
recovery""".split())
NEGATIVE = set("""fall falls fell falling drop drops dropped slump slumps slumped plunge plunges plunged crash crashes
crashed decline declines declined slide slides slid tumble tumbles tumbled sink sinks sank dip dips dipped tank tanks
tanked shed sheds drag drags dragged down lower loss losses weak weakness downgrade downgrades downgraded bearish cut
cuts misses probe penalty fraud raid default defaults lawsuit resigns resignation selloff warning warns slips slip""".split())
GENERIC = set("""india indian limited ltd the and company corporation corp industries bank finance financial services
holdings investment investments enterprises international technologies technology power energy capital motors pharma
pharmaceuticals life insurance general products systems solutions infra global housing new""".split())
EVENTS = {
    "Results": ("results", "result", "earnings", "q1", "q2", "q3", "q4", "quarterly"),
    "Dividend": ("dividend",),
    "Corporate action": ("bonus", "split", "buyback", "merger", "acquisition", "acquire", "acquires", "demerger", "stake", "ofs"),
    "Regulatory": ("sebi", "rbi", "probe", "penalty", "raid", "ban", "court", "nclt", "notice"),
}


def headline_tone(title):
    """+1, 0 or -1 from a count of positive and negative market words. A rough tag, not analysis."""
    words = re.findall(r"[a-z0-9]+", title.lower())
    score = sum(w in POSITIVE for w in words) - sum(w in NEGATIVE for w in words)
    return (score > 0) - (score < 0)


def headline_events(title):
    words = set(re.findall(r"[a-z0-9]+", title.lower()))
    return [name for name, keys in EVENTS.items() if words.intersection(keys)]


def news(query, days=7, limit=6, keep=lambda title: True):
    """Recent headlines for a search from Google News, newest first, with tone and event tags.
    `keep` drops headlines that are not really about the company (search results are fuzzy)."""
    root = ET.fromstring(fetch(NEWS_URL.format(urllib.parse.quote(f"{query} when:{days}d")), timeout=20))
    items, seen = [], set()
    for it in root.iter("item"):
        title, src = (it.findtext("title") or "").strip(), (it.findtext("source") or "").strip()
        if src and title.endswith(" - " + src):
            title = title[: -len(src) - 3]
        key = re.sub(r"\W+", "", title.lower())[:50]
        if not title or key in seen or not keep(title):
            continue
        seen.add(key)
        when = email.utils.parsedate_to_datetime(it.findtext("pubDate"))
        items.append({"t": title, "src": src, "url": it.findtext("link"), "ts": when.isoformat(timespec="minutes"),
                      "tone": headline_tone(title), "events": headline_events(title)})
    items.sort(key=lambda i: i["ts"], reverse=True)
    return items[:limit]


def company_query(name):
    """'Multi Commodity Exchange of India Ltd.' -> '"Multi Commodity Exchange of India"'."""
    return '"' + re.sub(r"\s+(Ltd\.?|Limited)$", "", name.strip()).strip() + '"'


def about_company(sym, name):
    """A test for headlines: mentions the symbol (J&KBANK, or J&K for a ...BANK symbol), or both of the
    first two distinctive words of the company name ("Multi Commodity", "Torrent")."""
    has = lambda title, term: re.search(r"(?<![a-z0-9&])" + re.escape(term.lower()) + r"(?![a-z0-9&])", title.lower())
    syms = {sym, sym[:-4]} if sym.endswith("BANK") and len(sym) > 6 else {sym}
    words = [w for w in re.findall(r"[A-Za-z0-9&]+", name) if len(w) >= 3 and w.lower() not in GENERIC][:2]
    return lambda title: any(has(title, s) for s in syms) or (bool(words) and all(has(title, w) for w in words))


def news_summary(items):
    return {"items": items, "pos": sum(i["tone"] > 0 for i in items), "neg": sum(i["tone"] < 0 for i in items),
            "events": sorted({e for i in items for e in i["events"]})}


def download(tickers):
    import yfinance as yf

    frames = {}
    for attempt in range(3):
        missing = [t for t in tickers if t not in frames]
        if not missing or (attempt and len(missing) <= 5):  # a few new listings Yahoo lacks: don't wait on them
            break
        if attempt:
            time.sleep(30 * attempt)
        data = yf.download(missing, start=HISTORY_START, interval="1d", group_by="ticker",
                           auto_adjust=True, threads=True, progress=False)
        for t in missing:
            if t in data.columns.get_level_values(0):
                df = data[t].dropna()
                if len(df):
                    frames[t] = df
    return frames


def history_files():
    return sorted(HISTORY.glob("*.json"))


def nifty_change(nc, start, end=None):
    """Nifty 50 % change from the close of `start` to the close of `end` (default: the latest), or None."""
    if nc is None or not len(nc):
        return None
    a, b = nc.asof(pd.Timestamp(start)), nc.iloc[-1] if end is None else nc.asof(pd.Timestamp(end))
    return None if pd.isna(a) or pd.isna(b) else round(float(b / a - 1) * 100, 2)


def pct_return(R, entry, stop):
    """A result in R as the % return on the money put in (after the same costs)."""
    return R * (entry - stop) / entry


def replay_candidates(x, sig, lo, hi, n=REPLAY_PATHS):
    """Every day in [lo, hi) a setup matched, with its levels and the simulated result as it stood that day,
    from prices up to that day only: [(day, entry, stop, target, expR)]."""
    bars, C, A = x[OHLC].to_numpy(), x.Close.to_numpy(), x.atr.to_numpy()
    out = []
    for i in np.flatnonzero(sig):
        if lo <= x.index[i] < hi:
            entry, stop, target = (round(float(v), 2) for v in levels(C[i], A[i]))
            out.append((x.index[i], entry, stop, target, monte_carlo(bars[:i + 1], entry, stop, target, n=n)["expR"]))
    return out


REPLAY_COLS = ["date", "sym", "setup", "entry", "exit", "px", "outcome", "ret", "nifty",
               "stop", "target", "expR", "rank", "now", "nowRet", "how", "of"]


def replay_top(cands, frames, days, nc=None):
    """The daily top 5 replayed: on each trading day, the matches with a positive simulated result, best first,
    at most TOP_N, each graded like a live pick. A day where nothing qualifies has no picks.
    cands: [(sym, setup, day, entry, stop, target, expR)]. Returns rows in REPLAY_COLS order, newest first.
    Fundamentals and headlines are not applied: there is no free record of them as they stood each day."""
    by_day = {}
    for c in cands:
        if c[6] > 0:
            by_day.setdefault(c[2], []).append(c)
    rows = []
    for d in days:
        ranked = sorted(by_day.get(d, []), key=lambda c: -c[6])
        for k, (sym, setup, _, entry, stop, target, expR) in enumerate(ranked[:TOP_N], 1):
            g = grade_pick(frames.get(sym + ".NS"), d, {"entry": entry, "stop": stop, "target": target}, nc) or {}
            rows.append([str(d.date()), sym, setup, entry, g.get("exit"), g.get("px"), g.get("outcome", "open"), g.get("ret"),
                         g.get("nifty"), stop, target, expR, k, g.get("now"), g.get("nowRet"), g.get("how"), len(ranked)])
    return sorted(rows, key=lambda r: (r[0], -r[12]), reverse=True)  # newest day first, rank 1 first


def compounder(c):
    """Long-run record of a price series: yearly growth (CAGR), years that ended up, worst fall, volatility."""
    yrs = (c.index[-1] - c.index[0]).days / 365.25
    yearly = [c.iloc[-1 - 250 * k] / c.iloc[-1 - 250 * (k + 1)] - 1 for k in range(int(yrs)) if 250 * (k + 1) < len(c)]
    return {"cagr": float((c.iloc[-1] / c.iloc[0]) ** (1 / yrs) - 1), "yrs": yrs, "up": int(sum(y > 0 for y in yearly)),
            "n": len(yearly), "dd": float((c / c.cummax() - 1).min()), "vol": float(c.pct_change().std() * 250 ** 0.5)}


def steady(st, bench_cagr):
    """The long-term screen: grew faster than Nifty, rose in all but at most one year, never fell more than 45%."""
    return st["n"] >= 2 and st["cagr"] > bench_cagr and st["up"] >= st["n"] - 1 and st["dd"] > -0.45


def long_term_report(stocks, nc):
    """stocks: {sym: (name, industry, frame with Close, ema200, turnover)}. The steady-compounder screen today,
    and the same screen as it stood 1 and 2 years ago with what its picks did next, against Nifty 50."""
    def screen(cut, min_years):
        picks, everyone = [], []
        for sym, (name, industry, x) in stocks.items():
            y = x.iloc[:len(x) - cut] if cut else x
            if len(y) < 2 or (y.index[-1] - y.index[0]).days / 365.25 < min_years:
                continue
            later = float(x.Close.iloc[-1] / y.Close.iloc[-1] - 1) if cut else None
            everyone.append(later)
            st, last = compounder(y.Close), y.iloc[-1]
            if steady(st, compounder(nc.loc[y.index[0]:y.index[-1]])["cagr"]) and last.Close > last.ema200 \
                    and last.turnover >= MIN_TURNOVER:
                picks.append((sym, name, industry, st, float(y.Close.iloc[-1] / y.Close.iloc[0]), later))
        return picks, everyone

    now, _ = screen(0, 4.5)
    rows = sorted(({"sym": s, "name": n, "industry": i, "cagr": round(st["cagr"] * 100, 1), "up": st["up"], "years": st["n"],
                    "dd": round(st["dd"] * 100, 1), "vol": round(st["vol"] * 100, 1), "grew": round(g, 2),
                    "score": round(st["cagr"] / st["vol"], 2)} for s, n, i, st, g, _ in now), key=lambda r: -r["score"])
    checks = []
    for cut in LT_CHECKS:
        picks, everyone = screen(cut, 2.5)
        if not picks:
            continue
        on = nc.index[nc.index <= stocks[picks[0][0]][2].index[-1 - cut]][-1]
        fwd = [p[5] for p in picks]
        checks.append({
            "date": str(on.date()), "picks": len(picks), "avg": round(float(np.mean(fwd)) * 100, 1),
            "nifty": nifty_change(nc, on), "all": round(float(np.mean(everyone)) * 100, 1),
            "beat": round(float(np.mean([f * 100 > (nifty_change(nc, on) or 0) for f in fwd])), 3),
            "list": sorted(([p[0], round(p[5] * 100, 1)] for p in picks), key=lambda q: -q[1]),
        })
    n5 = compounder(nc)
    months = nc.groupby(nc.index.to_period("M")).head(1).iloc[-60:]  # first close of each of the last 60 months
    return {"stocks": rows, "checks": checks,
            "nifty": {"cagr": round(n5["cagr"] * 100, 1), "dd": round(n5["dd"] * 100, 1), "years": round(n5["yrs"], 1),
                      "up": n5["up"], "n": n5["n"], "from": str(nc.index[0].date())},
            "sip": {"monthly": 5000, "months": len(months), "from": str(months.index[0].date()),
                    "invested": 5000 * len(months), "value": round(float((5000 / months).sum() * nc.iloc[-1]))}}


def grade_pick(x, day, m, nc=None):
    """What happened to one pick after the day it was shown. Prices are rescaled so the signal-day close
    equals the recorded entry, which keeps grading right after later splits or dividends. Adds the rule's
    exit (target, stop, 20-day time exit or still open), whether a stop or target was crossed at the close
    or only intraday, today's price, and Nifty 50's % change over the same days. None if the day is missing."""
    if x is None or day not in x.index:
        return None
    scale = m["entry"] / x.at[day, "Close"]
    after = x[x.index > day].iloc[:MAX_DAYS][OHLC] * scale
    now = round(float(x.Close.iloc[-1] * scale), 2)
    t = {"outcome": "open", "R": None, "exit": None, "px": None, "ret": None, "nifty": None, "how": None,
         "now": now, "nowRet": round((now / m["entry"] - 1) * 100, 2)}
    if len(after):
        r, out, held = exit_outcome(m["entry"], m["stop"], m["target"], *(after[k].to_numpy() for k in OHLC))
        end, ret, out = after.index[held[0] - 1], pct_return(float(r[0]), m["entry"], m["stop"]), str(out[0])
        close = float(after.Close.iloc[held[0] - 1])
        t.update(outcome=out, R=round(float(r[0]), 2), exit=str(end.date()),
                 px=round(m["entry"] * (1 + ret + COST), 2), ret=round(ret * 100, 2),
                 nifty=nifty_change(nc, str(day.date()), end),
                 how=("close" if close <= m["stop"] else "intraday") if out == "stop"
                 else ("close" if close >= m["target"] else "intraday") if out == "target" else None)
    return t


def grade_history(frames, nc=None):
    """Grade every recorded match (see grade_pick) and sum up the closed ones."""
    trades = []
    for f in history_files():
        rec = json.loads(f.read_text())
        day = pd.Timestamp(rec["date"])
        for m in rec["matches"]:
            g = grade_pick(frames.get(m["sym"] + ".NS"), day, m, nc)
            if g is not None:
                trades.append({**m, "date": rec["date"], **g})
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


def top_five(matches):
    """Step 2 of the daily top 5. From matches already ranked by simulated result, keep those that passed
    every fundamental check, have a positive simulated expectancy and no regulator headline this week.
    Never padded: a day with 2 valid picks shows 2. Returns the picks and the counts behind them."""
    regulatory = lambda m: any("Regulatory" in i["events"] for i in m.get("news", {}).get("items", []))
    fund = [m for m in matches if m["fund"]["ok"]]
    edge = [m for m in fund if m["mc"]["expR"] > 0]
    picks = [m for m in edge if not regulatory(m)][:TOP_N]
    return picks, {"matches": len(matches), "fund": len(fund), "edge": len(edge),
                   "flagged": [m["sym"] for m in edge if regulatory(m)], "picks": [m["sym"] for m in picks]}


def log_entry(m):
    """A top-5 pick as saved for good: its levels plus the evidence behind it, so "Why?" can be shown later."""
    return {"sym": m["sym"], "name": m["name"], "setup": m["setup"], "entry": m["entry"], "zoneLow": m["zoneLow"],
            "stop": m["stop"], "target": m["target"], "fund": f'{m["fund"]["passed"]}/{m["fund"]["of"]}',
            "why": m.get("why"), "checks": m["fund"].get("checks"),
            "mc": {k: m["mc"][k] for k in ("pTarget", "pStop", "expR")} if "mc" in m else None,
            "bt": {k: m["bt"][k] for k in ("n", "win", "avgR")} if "bt" in m else None,
            "news": [{k: i[k] for k in ("t", "src", "url", "ts")} for i in m.get("news", {}).get("items", [])[:3]]}


def benchmark(nifty, sensex):
    """Nifty 50 closes, extended back before Yahoo's Nifty history (17 Sep 2007) with the Sensex, rescaled to
    meet Nifty on Nifty's first day. Both track Indian large caps closely; the page labels the Sensex part."""
    if sensex is None or not len(sensex):
        return nifty
    if nifty is None or not len(nifty):
        return sensex
    early = sensex[sensex.index < nifty.index[0]] * (nifty.iloc[0] / sensex.asof(nifty.index[0]))
    return pd.concat([early, nifty])


def sig4(values):
    """Closes to 4 significant figures (0.05% at most): old split-adjusted prices can be a few paise."""
    return [None if pd.isna(v) else float(f"{v:.4g}") for v in values]


def update_log(log, day, picks, today):
    """Add a day's top 5 once (a recorded day never changes). Nothing is ever dropped."""
    if day not in log:
        log[day] = [log_entry(m) for m in picks]
    return dict(sorted(log.items()))


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":")))


def main():
    started, timings = time.perf_counter(), {}

    def lap(name, t0):
        timings[name] = round(time.perf_counter() - t0, 1)
        return time.perf_counter()

    t = time.perf_counter()
    uni, uni_source = load_universe()
    recorded = {m["sym"] for f in history_files() for m in json.loads(f.read_text())["matches"]}
    symbols = sorted(set(uni.Symbol) | recorded)
    frames = download([s + ".NS" for s in symbols] + ["^NSEI", "^BSESN"])
    sensex = frames.pop("^BSESN", None)
    downloaded = len(frames) - ("^NSEI" in frames)
    t = lap("download", t)

    # Step 1 figures: refreshed weekly in slices; the cached copy is used if Yahoo refuses.
    try:
        fund, fund_report = F.refresh(list(uni.Symbol), FUNDAMENTALS)
    except Exception as e:
        print("fundamentals refresh failed, using the cache:", e)
        fund, fund_report = (json.loads(FUNDAMENTALS.read_text()) if FUNDAMENTALS.exists() else {}), {"error": str(e)}
    t = lap("fundamentals", t)

    # Last 8 weekdays of NSE's official files: fill what Yahoo lacks and correct the newest day to NSE.
    today = dt.datetime.now(IST).date()
    days = [d for d in (today - dt.timedelta(n) for n in range(11, -1, -1)) if d.weekday() < 5][-8:]
    with ThreadPoolExecutor(8) as pool:
        stock_files = list(pool.map(nse_stocks, days))
        index_files = list(pool.map(nse_nifty, days))
    official = [(d, b) for d, b in zip(days, stock_files) if b]
    nifty_official = [(d, b) for d, b in zip(days, index_files) if b]
    nse = merge_official(frames, official, nifty_official)
    nse["droppedPartial"] = drop_unfinished_day(frames, {d for d, _ in official}, dt.datetime.now(IST))
    t = lap("nse", t)

    nifty = frames.pop("^NSEI", None)
    if downloaded < 0.8 * len(symbols):
        sys.exit(f"only {downloaded} of {len(symbols)} stocks downloaded; not publishing")
    # The most common last bar, not the newest: Yahoo sometimes ships a stray bar for a few tickers.
    bar_date = pd.Series([df.index[-1] for df in frames.values()]).mode()[0]

    matches, market, replay, long_term = [], [], [], {}
    nc = nifty.Close if nifty is not None else None
    bench = benchmark(nc, sensex.Close if sensex is not None else None)
    log5 = json.loads(TOP5_LOG.read_text()) if TOP5_LOG.exists() else {}
    replay_to = pd.Timestamp(min(log5)) if log5 else bar_date + pd.Timedelta(days=1)
    five_years = bar_date - pd.DateOffset(years=5)
    for sym, name, industry in uni.itertuples(index=False):
        x = frames.get(sym + ".NS")
        if x is None or len(x) < WARMUP + MAX_DAYS or x.index[-1] != bar_date:
            continue  # too new, or no bar today (suspended)
        x = indicators(x)
        bars = x[OHLC].round(2).to_numpy()
        chart = x.iloc[-CHART_BARS:]
        write_json(SITE_DATA / "px" / f"{sym}.json", [  # date, open, high, low, close, volume, EMA 20/50/200
            [str(d.date()), *b, int(v), *e]
            for d, b, v, e in zip(chart.index, bars[-CHART_BARS:].tolist(), chart.Volume,
                                  chart[["ema20", "ema50", "ema200"]].round(2).to_numpy().tolist())])
        last = x.iloc[-1]
        market.append(stock_summary(x, sym, name, industry))
        recent = x.index >= five_years  # the backtest and the long-term screen look at the last 5 years
        long_term[sym] = (name, industry, x.loc[recent, ["Close", "ema200", "turnover"]])
        for setup, rules in setups(x).items():
            sig = signals(rules)
            replay += [(sym, setup, *c) for c in replay_candidates(x, sig, REPLAY_FROM, replay_to)]
            if not sig[-1]:
                continue
            entry, stop, target = (round(float(v), 2) for v in levels(last.Close, last.atr))
            bt = backtest(x[recent], sig[recent])
            matches.append({
                "sym": sym, "name": name, "industry": industry, "setup": setup,
                "entry": entry, "stop": stop, "target": target,
                "rsi": round(float(last.rsi), 1), "atr": round(float(last.atr), 2),
                "turnoverCr": round(float(last.turnover) / 1e7, 1),
                "why": [[rule, value] for rule, _, value in rules],
                "spark": x.Close.iloc[-60:].round(2).tolist(),
                "bt": bt, "mc": monte_carlo(bars, entry, stop, target), "thin": bt["n"] < THIN,
                "zoneLow": round(float(last.Close - ZONE_ATR * last.atr), 2),
                "fund": F.assess(fund.get(sym), entry, industry),
            })
    matches.sort(key=lambda m: m["mc"]["expR"], reverse=True)
    t = lap("scan", t)

    # Headlines for every matched stock, plus the market. News never changes a match or its ranking.
    queries = [(company_query(m["name"]), 7, about_company(m["sym"], m["name"])) for m in matches]
    queries.append(("Nifty OR Sensex stock market", 2, lambda title: True))

    def safe_news(q):
        try:
            return news(q[0], days=q[1], keep=q[2])
        except Exception as e:
            print("news failed for", q[0], e)
            return None

    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(safe_news, queries))
    for m, items in zip(matches, results):
        m["news"] = news_summary(items or [])
    market_news = results[-1] or []
    news_report = {"queries": len(queries), "ok": sum(r is not None for r in results),
                   "headlines": sum(len(r or []) for r in results)}
    t = lap("news", t)

    # Trading days come from the stocks themselves (Nifty's own history is shorter), from the first replay match.
    calendar = pd.DatetimeIndex(sorted(set().union(*(x.index for x in frames.values()))))
    first = min((c[2] for c in replay), default=replay_to)
    replay_days = calendar[(calendar >= first) & (calendar < replay_to)]
    replay = replay_top(replay, frames, replay_days, bench)
    t = lap("replay", t)

    picks, top_report = top_five(matches)
    for k, m in enumerate(picks, 1):
        m["top"] = k

    day = str(bar_date.date())
    hist = HISTORY / f"{day}.json"
    # Record a day once, and only from trustworthy data: verified by NSE, or Yahoo alone covering 95% of
    # stocks. Otherwise a later run (with NSE reachable, or Yahoo caught up) records it.
    with_bar = sum(df.index[-1] == bar_date for df in frames.values())
    trusted = nse["latest"] == day or with_bar >= 0.95 * len(frames)
    if trusted and not hist.exists():
        write_json(hist, {"date": day, "matches": [{k: m[k] for k in ("sym", "setup", "entry", "stop", "target")} for m in matches]})
    recorded = hist.exists()
    if trusted:
        log = json.loads(TOP5_LOG.read_text()) if TOP5_LOG.exists() else {}
        write_json(TOP5_LOG, update_log(log, day, picks, dt.datetime.now(IST).date()))

    regime = None
    if nifty is not None and len(nifty) > WARMUP:
        c = nifty.Close
        close, e200 = float(c.iloc[-1]), float(c.ewm(span=200, adjust=False).mean().iloc[-1])
        regime = {"nifty": round(close, 2), "ema200": round(e200, 2), "above": close > e200, "date": str(c.index[-1].date()),
                  "d1": change(c, 1), "w1": change(c, 5), "m1": change(c, 21), "y1": change(c, 250)}

    track = grade_history(frames, nc)
    timings["total"] = round(time.perf_counter() - started, 1)
    # One id for this update, written into every data file, so the page can prove they belong together.
    build = (f"{os.environ['GITHUB_RUN_ID']}-{os.environ.get('GITHUB_RUN_ATTEMPT', '1')}" if os.environ.get("GITHUB_RUN_ID")
             else dt.datetime.now(dt.timezone.utc).strftime("local-%Y%m%d%H%M%S"))
    track["build"] = build
    top5 = []
    for d, entries in (json.loads(TOP5_LOG.read_text()) if TOP5_LOG.exists() else {}).items():
        for k, m in enumerate(entries, 1):
            g = grade_pick(frames.get(m["sym"] + ".NS"), pd.Timestamp(d), m, nc)
            top5.append({**m, "date": d, "rank": k, **(g or {"outcome": "open", "now": None, "nowRet": None})})
    top5.sort(key=lambda t: (t["date"], -t["rank"]), reverse=True)
    import yfinance
    meta = {
        "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "barDate": day,
        "build": build,
        "timings": timings,
        "sources": {"prices": f"Yahoo Finance daily bars (yfinance {yfinance.__version__}), split- and dividend-adjusted",
                    "official": "NSE end-of-day bhavcopy and index close files", "news": "Google News search (RSS)",
                    "universe": f"Nifty Total Market list, 750 stocks ({uni_source})"},
        "coverage": {"universe": len(uni), "requested": len(symbols), "downloaded": downloaded, "scanned": len(market),
                     "missing": sorted(s for s in symbols if s + ".NS" not in frames)[:40]},
        "nse": nse,
        "recorded": recorded,
        "news": news_report,
        "fundamentals": fund_report,
        "run": {k: os.environ.get(v) for k, v in
                (("id", "GITHUB_RUN_ID"), ("repo", "GITHUB_REPOSITORY"), ("event", "GITHUB_EVENT_NAME"), ("sha", "GITHUB_SHA"))},
    }
    write_json(SITE_DATA / "setups.json", {
        "generated": meta["generated"], "barDate": day, "regime": regime, "matches": matches, "news": market_news, "meta": meta,
        "rules": {"stopATR": STOP_ATR, "targetATR": TARGET_ATR, "maxDays": MAX_DAYS, "cost": COST,
                  "minTurnoverCr": MIN_TURNOVER / 1e7, "paths": N_PATHS, "lookback": MC_LOOKBACK,
                  "zoneATR": ZONE_ATR, "topN": TOP_N, "replayFrom": str(REPLAY_FROM.date()), "fund": F.RULES},
        "top": top_report,
    })
    write_json(SITE_DATA / "market.json", market)
    write_json(SITE_DATA / "track.json", track)
    write_json(SITE_DATA / "replay.json", {"build": build, "from": str(REPLAY_FROM.date()), "to": str(replay_to.date()),
                                           "days": [str(d.date()) for d in replay_days],
                                           "cols": REPLAY_COLS,
                                           "trades": replay})
    lt = long_term_report(long_term, nc[nc.index >= five_years]) if nc is not None else {}
    for r in lt.get("stocks", []):
        f = F.assess(fund.get(r["sym"]), float(long_term[r["sym"]][2].Close.iloc[-1]), r["industry"])
        r["fund"] = [f["passed"], f["of"], f["ok"]]
    write_json(SITE_DATA / "longterm.json", {"build": build, **lt})
    write_json(SITE_DATA / "top5.json", {"build": build, "picks": top5})
    try:
        ipos = ipo.refresh(IPO_CACHE)
    except Exception as e:  # never let the IPO tab stop the scan
        print("ipo failed:", e)
        ipos = {"enabled": False, "error": str(e)[:200]}
    write_json(SITE_DATA / "ipo.json", {"build": build, **{k: v for k, v in ipos.items() if k not in ("day", "calls")}})
    # Returns vs Nifty: the page builds each day's curve itself from one close file per stock, all on one
    # shared calendar of trading days, plus the benchmark on that calendar.
    days = calendar[calendar >= (replay_days[0] if len(replay_days) else bar_date)]
    shutil.rmtree(SITE_DATA / "c", ignore_errors=True)
    for sym in {r[1] for r in replay} | {m["sym"] for e in log5.values() for m in e} | {m["sym"] for m in matches}:
        x = frames.get(sym + ".NS")
        if x is not None:
            c = x.Close.reindex(days).ffill()
            k = int(c.notna().to_numpy().argmax())
            write_json(SITE_DATA / "c" / f"{sym}.json", {"i": k, "c": sig4(c.iloc[k:])})
    b = bench.reindex(days).ffill() if bench is not None else pd.Series(np.nan, index=days)
    write_json(SITE_DATA / "compare.json", {"build": build, "days": [str(d.date()) for d in days], "bench": sig4(b),
                                            "niftyFrom": str(nc.index[0].date()) if nc is not None else None})
    # Written last: the page reads this first, then loads every data file of this one build together, so it
    # never mixes files from two runs, and an open page notices new builds and refreshes itself.
    write_json(SITE_DATA / "version.json", {
        "build": build,
        "app": os.environ.get("APP_VERSION") or "local",
        "barDate": day, "generated": meta["generated"], "verified": nse["latest"] == day,
    })
    print(f"{day}: {len(market)} stocks scanned, {len(matches)} setups matched; NSE {nse['latest']}: "
          f"{nse['matched']}/{nse['checked']} closes matched, {nse['filled']} bars filled; "
          f"{news_report['headlines']} headlines; {'recorded' if recorded else 'NOT recorded (data not trustworthy yet)'}; "
          f"timings {timings}")


if __name__ == "__main__":
    main()
