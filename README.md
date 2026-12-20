# NSE Swing Screener

**Live site: https://nseswingscreener.duckdns.org**

An educational screener for the 750 stocks of NSE's **Nifty Total Market** index (the Nifty 500 plus the Nifty Microcap 250), called Nifty 750 below. After every NSE trading day it lists the stocks that matched one of two rule-based swing setups, and shows the evidence for each one:

- a **5-year backtest** of the same setup on the same stock, trade by trade,
- **10,000 simulated futures** (Monte Carlo) showing how often the target came before the invalidation level,
- the **latest headlines** about the company, tagged for tone and events,
- a public **Past picks** report that grades every match the site has ever shown, in rupees and against Nifty 50 over the same days, plus the same rules replayed on every trading day since 1 Jan 1990 (at most 5 picks a day, some days none). Nothing is removed,
- a **Long term** screen of steady compounders, checked against what the same screen's picks did when run 1 and 2 years ago.

Prices come from Yahoo Finance and are **checked against NSE's official end-of-day files** on every run.

> **Not investment advice.** This is an educational screener and is not registered with SEBI as a research analyst or investment adviser. The levels it shows are outputs of fixed rules, not recommendations to buy or sell. Simulations and backtests describe the past and a model of it; they do not predict the future.

![Today's setups on a desktop](docs/desktop.png)

<p align="center"><img src="docs/phone.png" alt="The site on a phone" width="300"></p>

## What's on the site

| Tab | What it shows |
|---|---|
| **Today's setups** | A summary of the day, KPI tiles with a market-breadth gauge, the three setups with the strongest simulated edge, then every match as a card (odds ring, 60-day sparkline, levels, backtest, headline count) or as a table. Filter by setup, sector, thin evidence or watchlist, sort, export CSV. Opening a match slides in a detail panel: candlestick chart with EMA 20/50/200 and volume, the rules it passed with their values, the odds breakdown, every past trade and the latest headlines, with next/previous navigation. |
| **Market** | Nifty 50, advancers and decliners, stocks above their 50- and 200-day EMA, 52-week highs and lows, a sector treemap (size = number of stocks, colour = average return) for 1 day, week, month or year, top gainers and losers, market headlines, and a sortable table of all Nifty 750 stocks. |
| **Check a trade** | Your own entry, invalidation and target on any Nifty 750 stock, run through 10,000 simulated paths in your browser: a price fan chart, the distribution of results in R, and position sizing from your capital and risk per trade. Every check has a shareable link. |
| **Today's top 5** (on Today's setups) | Two steps, always in this order. **Step 1, fundamentals:** eight fixed checks on yearly figures (sales growth, profit growth, last 12 months' profit, debt to equity under 1, interest cover of 3×, positive operating cash flow, return on equity of 12%+, P/E between 0 and 80; lenders skip the debt, interest and cash-flow checks). **Step 2, technicals:** of the stocks that pass, those with a positive simulated result and no regulator headline this week, best five by simulated result, each with an entry zone, stop loss, target, reward:risk, simulated odds and a position size. Never padded: a day with 3 valid picks shows 3. |
| **Long term** | Nifty 50 growth per year and a ₹5,000-a-month index SIP as the yardstick; the steady-compounder screen re-run as of 1 and 2 years ago and what its picks did next (including when they did worse); today's list ranked by growth per unit of swing. |
| **Past picks: look up a date** | Pick any day since 1 Jan 1990 on a calendar (year buttons, month arrows, only trading days clickable): its top 5 (live, or replayed before the live log began; never more than 5, sometimes none) with entry zone, stop, target, today's price, return now in % and ₹, and status: target hit or stop loss hit (at the close or only intraday, with the date) or active (distance to target, buffer above the stop). Download the full log as a CSV. Nothing is ever dropped. |
| **IPOs** | Open IPOs ranked by the chance that one retail application gets a lot (SEBI's lottery rule: about 1 in the times retail was subscribed, 100% if not oversubscribed), with the family-of-3 chance, NII chance, price band, lot and the unofficial grey market premium; upcoming issues; and a calculator that works without the feed. The list needs a free [IPO Guru](https://www.ipoguru.in/) key in the `IPO_API_KEY` secret (10 requests a day, so it refreshes with the daily scan). |
| **Returns vs Nifty** | Choose any pick day since 1 Jan 1990 on the calendar and see a chart of that day's picks combined (equal money in each, bought at that day's close and held to today) against the same money in Nifty 50, for every trading day since, with both returns in % and ₹. |
| **Past picks** | Every live pick with the price it was shown at, where it was sold (or today's price), the outcome, return and profit or loss for an amount you choose, next to Nifty 50 over the same days. Below it, the same rules replayed since 1 Jan 1990, top 5 a day: totals, month by month, best and worst picks, and the caveats. |
| **Guide** | How to start, how it works, **live data status** (when the data was fetched, NSE verification, coverage, news, run time, auto-update status and a link to the run log), questions and answers, the algorithms, the rules, a glossary and the disclaimer. |

**Also:**
- **Ctrl K** command palette to jump to any stock, sector, tab, theme or typeface.
- A scrolling ticker of the day's biggest moves.
- Keyboard shortcuts (press **?**).
- A desktop sidebar with your watchlist and a live data-status card (**Check now** for new data).
- On phones, an app-style bottom bar, card layouts and a full-screen detail panel.

**Display settings**, all kept in your browser only:

| Setting | Options |
|---|---|
| Theme | System, Light, Dark, Midnight, Ocean, Forest, Sunset, Graphite, Paper, Rose, Arctic, High contrast |
| Accent colour | Theme default, blue, violet, teal, green, amber, orange, pink, red |
| Background | Glow, dot grid, plain |
| Cards | Elevated, flat, glass |
| Corners | Sharp, rounded, extra round |
| Typeface | System, Inter, Manrope, Space Grotesk, IBM Plex Sans, Nunito, Source Serif, Lexend (easy reading), Atkinson Hyperlegible (low vision), JetBrains Mono |
| Text | Size 80–140%, line spacing (tight, normal, relaxed), letter spacing (normal, wide), weight (regular, bolder) |
| Layout | Density (comfortable, compact), page width (standard, wide, full screen) |
| Colours and motion | Green/red or colour-blind friendly blue/orange for up and down; motion follows your device, always smooth, or reduced |

## Replayed days

Days before the live top 5 began (11 Dec 2026) are replayed from 1 Jan 1990 (free NSE price data starts in 1996, so the first picks are from October 1996) with the same fixed rules on prices up to each day. Fundamentals and headlines are not applied there, because no free source records them as they stood each day. The universe is today's Nifty 750, so companies that left the index are missing (survivorship bias), which flatters the replay.

Returns vs Nifty compares against Nifty 50 from 17 Sep 2007 (where Yahoo's Nifty history starts) and the Sensex before that, from 1 Jul 1997, rescaled to meet Nifty. Each pick in Past picks and Returns vs Nifty has a **Why?** button: the chart rules it met, its simulated odds and rank that day, its levels, and for live picks its fundamentals checks and headlines.

## Fundamentals

`fundamentals.py` fetches each stock's yearly and last-12-month figures from Yahoo Finance's free fundamentals feed (one request per stock), caches them in `data/fundamentals.json` and refreshes stocks older than a week, up to 300 per run, so a run never depends on 750 requests succeeding. Not checked, because no free feed provides them reliably: promoter pledging, governance and business quality. Yahoo's figures can differ from a company's own reports.

## How it works

```mermaid
flowchart LR
    Y[Yahoo Finance<br>daily prices since 1996] --> S
    N[NSE official files<br>bhavcopy + index closes] -->|verify and fill<br>the latest days| S
    F[clock: freshness.py every 30 min<br>is the site behind NSE?] -->|yes| S
    S[scan.py on GitHub Actions] --> G[Google News<br>headlines for each match]
    G --> J[JSON files]
    S --> J
    J --> P[GitHub Pages<br>static site, one versioned build]
    P --> B[Your browser<br>checks for new builds every 2 min]
```

1. **Download.** `scan.py` downloads every daily bar since 1990 (Yahoo's NSE data starts in 1996) for the Nifty 750 (plus the Nifty 50 index) from Yahoo Finance in one threaded batch. Prices are adjusted for splits and dividends. The Nifty 750 list itself comes from NSE.
2. **Verify against NSE.** It downloads NSE's official end-of-day files (bhavcopy and index closes) for the last 8 trading days:
   - any bar Yahoo is missing is filled from NSE;
   - on the newest day, every Yahoo close is compared with NSE's (0.5% tolerance), and NSE's bar replaces it.

   The counts are published on the site.
3. **Scan.** For every stock:
   - compute EMA 20/50/200, Wilder RSI(14) and ATR(14) and test both setups;
   - for each match, backtest the same setup on that stock's past and run a 10,000-path Monte Carlo of its levels.
4. **News.** Search Google News for every matched company over the last 7 days, plus market headlines. Headlines that don't name the company are dropped. Each headline gets a tone tag (a positive/negative word count) and event tags (Results, Dividend, Corporate action, Regulatory). **News never changes which stocks match or their ranking.**
5. **Record and grade.** Today's matches are saved in `data/history/`, and every earlier match is graded on the bars that followed it.
6. **Test and publish.** The workflow runs the unit checks and the browser test suite, commits the day's history, and deploys `site/` to GitHub Pages. There is no server and no database.

### How it stays fresh and in sync

- **Updates follow the data, and the site keeps its own clock.** GitHub's free scheduler is best-effort: on 30 Nov and 1 Dec 2026 it started scheduled runs about 14 hours late. So the site does not depend on it.
  - The `clock` workflow waits 30 minutes on an environment wait timer (no runner is held while waiting), runs the check, then starts its own next run. GitHub's cron only restarts this chain if it ever stops, and if two chains overlap only the newest continues.
  - Each check runs `freshness.py`, which asks NSE for its newest end-of-day file and reads the trading day and code version the live site shows.
  - If NSE is ahead, the site's newest day is not yet verified against NSE, or the site runs older code than the repository, the full update runs. Otherwise the check ends in seconds.
  - A delayed or dropped run, or a deploy that GitHub fails to publish, is caught up by the next check. The deploy also retries once by itself after 90 seconds.
- **A day counts only when it's finished.** `scan.py` ignores today's bar until NSE has published today's official file. A run during market hours can never show half-finished intraday prices.
- **History is recorded only from trustworthy data:** the day must be verified by NSE, or Yahoo alone must cover 95% of stocks.
- **One build at a time.** Every update writes `data/version.json` last.
  - Every data file also carries its build id. The page loads `version.json` and the data in parallel (revalidated, so never stale) and checks that all the ids match. If a deploy landed mid-load, it fetches exactly that build again (`?v=<build>`), so it can never show files from two updates.
  - The code is stamped with a hash of its own content, so a page always runs code and data from the same release.
- **Open pages update themselves.** The page checks `version.json` every 2 minutes and whenever you return to the tab.
  - New data is swapped in place, keeping your section and open setup. New code reloads the page once.
  - A banner says when NSE's next file is due.

### Is the data always correct and up to date?

**It is as correct as free data allows, and the site tells you when it isn't.**
- **Source.** Yahoo Finance is free but sometimes late or wrong for Indian stocks. Its bar for 27 Nov 2026, for example, arrived empty. That is why every run cross-checks against NSE's official files and corrects to them.
- **Shown on the site.** The header chip says **Verified with NSE** when every price for the latest trading day matches, or comes from, NSE's own file. The Guide tab shows the exact counts.
- **End-of-day only.** It is not live: it updates once per trading day after NSE publishes its files (about 6–7 PM IST).
- **Timing.** The site updates within about 30 minutes of NSE publishing (see *How it stays fresh and in sync*). It always shows when the data was fetched, and a banner appears when a newer trading day is due.
- **Bad days don't publish.** A run is refused if fewer than 80% of stocks download.

## Rules

| | |
|---|---|
| Universe | Nifty Total Market (750 stocks: Nifty 500 + Microcap 250), average daily turnover above ₹10 crore |
| Trend pullback | Close above the 200-day EMA, 20-day EMA above the 50-day EMA, RSI(14) crossing back above 40 |
| Breakout | Close above the previous 55-day high, volume above 1.5× its 20-day average |
| Levels | Reference entry at the close, invalidation 2×ATR(14) below, target 3×ATR above, time exit after 20 trading days |
| Costs | Flat 0.25% round trip |

Results are in **R**, where 1R is the distance from entry to invalidation. A day that touches both levels counts as invalidated, and a gap through a level fills at that day's open.

## Algorithms and speed

| Step | Method | Cost |
|---|---|---|
| Download | One threaded batch request to Yahoo; missing stocks retried | network-bound, most of the run |
| NSE verification | 8 official files fetched in parallel; one pass per stock | ~2 s |
| Indicators | EMA and Wilder smoothing as vectorised pandas operations | O(n) per stock |
| Setup detection | Each rule is a boolean vector over all bars; a setup is their AND | O(n) per stock |
| Backtest | Only past signal bars, non-overlapping, one shared exit function | O(signals × 20) |
| Monte Carlo | 10,000 × 20 bootstrap in one NumPy array, exits found with vectorised `argmax` | a few ms per setup |
| News | 8 Google News searches at a time | ~1 s |
| Freshness check | A few HEAD requests to NSE and one read of the live site | ~5 s, every 30 min |
| Past picks | Each match graded once, rescaled so later splits can't break it; every day since 1 Jan 1990 replayed: matches with a positive simulated result (2,000 paths, prices up to that day), best 5 a day, graded with the same exit rule | O(matches × 20) |
| Long term | 5-year growth, years up, worst fall and swings per stock; the screen re-run as of 1 and 2 years ago | O(n) per stock |
| Browser simulation | The same algorithm in JavaScript (`site/sim.js`) with seeded random numbers | tens of ms |

The same exit function decides the backtest, the Monte Carlo and the track record, so all three measure exactly the same thing. A typical run takes about a minute; scanning and simulating all ~490 stocks takes about 10 seconds of it. The rest is downloading.

## Tests

| Check | What it covers |
|---|---|
| `test_scan.py` | Exit logic (target, stop, same-day touch, gap fills, time exit), Monte Carlo odds on known paths, the NSE merge (fill, check, correct), headline tone, event tags and company names |
| `test_freshness.py` | The update decision: NSE ahead of the site, in sync, unverified, older code live, NSE unreachable morning and evening, weekends |
| `test_sim.js` | The browser simulation: symmetric odds, rising paths, gap fills, determinism, fan percentiles and histogram |
| `test_site.py` | Playwright drives the built site on a desktop and on a phone (dark, reduced motion): every section, cards and table views, the detail panel and its navigation, watchlist, filters, sorting, CSV, simulations, error messages, the command palette, keyboard shortcuts, all 12 themes, all 10 typefaces and every display option, at normal and 140% text and on a 360px phone. It also checks that the page shows exactly the build `version.json` names, and that a new build is picked up while the page is open. Fails on any JavaScript error or sideways scrolling. |

All three run in GitHub Actions before anything is published.

## Project layout

| Path | Role |
|---|---|
| `scan.py` | Download, NSE verification, indicators, setups, backtest, Monte Carlo, news, track record, JSON |
| `site/index.html`, `site/app.js`, `site/style.css` | The website |
| `freshness.py` | Decides whether the live site is behind NSE or runs older code; also defines the code version |
| `.github/workflows/clock.yml` | The self-restarting 30-minute clock that runs `freshness.py` and starts the scan |
| `site/sim.js`, `site/sim-worker.js` | The simulation used by the browser, run in a background worker |
| `site/vendor/` | TradingView Lightweight Charts (Apache-2.0), served from the site itself |
| `data/history/` | One file per trading day with the matches the site showed |
| `universe.csv` | Copy of the Nifty 750 list, used if NSE is unreachable |
| `.github/workflows/scan.yml` | Schedule, tests, scan, commit and deploy |

## Run locally

```sh
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt playwright      # .venv/bin/pip on Linux/macOS
.venv/Scripts/python -m playwright install chromium
.venv/Scripts/python test_scan.py && .venv/Scripts/python test_freshness.py && node test_sim.js
.venv/Scripts/python scan.py
.venv/Scripts/python test_site.py
.venv/Scripts/python -m http.server -d site
```

Then open http://localhost:8000.

## Credits

- Prices: Yahoo Finance via [yfinance](https://github.com/ranaroussi/yfinance), verified with NSE's public end-of-day files.
- Headlines: Google News search.
- Charts: [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts).
- Typefaces: Google Fonts, loaded only when chosen.
