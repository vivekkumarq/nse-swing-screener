# NSE Swing Screener

**Live site: https://nseswingscreener.duckdns.org**

An educational screener for Nifty 500 stocks. After every NSE trading day it lists the stocks that matched one of two rule-based swing setups, and shows the evidence for each one:

- a **5-year backtest** of the same setup on the same stock, trade by trade,
- **10,000 simulated futures** (Monte Carlo) showing how often the target came before the invalidation level,
- the **latest headlines** about the company, tagged for tone and events,
- a public **track record** that grades every match the site has ever shown. Nothing is removed.

Prices come from Yahoo Finance and are **checked against NSE's official end-of-day files** on every run.

> **Not investment advice.** This is an educational screener and is not registered with SEBI as a research analyst or investment adviser. The levels it shows are outputs of fixed rules, not recommendations to buy or sell. Simulations and backtests describe the past and a model of it; they do not predict the future.

![Today's setups on a desktop](docs/desktop.png)

<p align="center"><img src="docs/phone.png" alt="The site on a phone" width="300"></p>

## What's on the site

| Tab | What it shows |
|---|---|
| **Today's setups** | A summary of the day with a market-breadth gauge, then every match with its levels, simulated odds, backtest, 60-day sparkline and headline count. Filter by setup, sector, thin evidence or watchlist, sort any column, export CSV. Opening a match shows a candlestick chart with EMA 20/50/200 and volume, the rules it passed with their values, the odds breakdown, every past trade and the latest headlines. |
| **Market** | Nifty 50, advancers and decliners, stocks above their 50- and 200-day EMA, 52-week highs and lows, a sector heatmap for 1 day, week, month or year, top gainers and losers, market headlines, and a sortable table of all Nifty 500 stocks. |
| **Check a trade** | Your own entry, invalidation and target on any Nifty 500 stock, run through 10,000 simulated paths in your browser: a price fan chart, the distribution of results in R, and position sizing from your capital and risk per trade. Every check has a shareable link. |
| **Track record** | Cumulative result in R, results by setup, and every recorded match with its outcome. |
| **Guide** | How to start, how it works, **live data status** (when the data was fetched, NSE verification, coverage, news, run time, next scheduled scan and a link to the run log), questions and answers, the algorithms, the rules, a glossary and the disclaimer. |

**Also:**
- **Ctrl K** command palette to jump to any stock, sector, tab, theme or typeface.
- A scrolling ticker of the day's biggest moves.
- Keyboard shortcuts (press **?**).
- On phones, an app-style bottom tab bar, with tables that turn into cards.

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

## How it works

```mermaid
flowchart LR
    Y[Yahoo Finance<br>5 years of daily prices] --> S
    N[NSE official files<br>bhavcopy + index closes] -->|verify and fill<br>the latest days| S
    S[scan.py on GitHub Actions<br>weekdays 7:07 PM IST] --> G[Google News<br>headlines for each match]
    G --> J[JSON files]
    S --> J
    J --> P[GitHub Pages<br>static site]
    P --> B[Your browser<br>charts, filters, simulations]
```

1. **Download.** `scan.py` downloads 5 years of daily bars for the Nifty 500 (plus the Nifty 50 index) from Yahoo Finance in one threaded batch. Prices are adjusted for splits and dividends. The Nifty 500 list itself comes from NSE.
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

### Is the data always correct and up to date?

**It is as correct as free data allows, and the site tells you when it isn't.**
- **Source.** Yahoo Finance is free but sometimes late or wrong for Indian stocks. Its bar for 27 Nov 2026, for example, arrived empty. That is why every run cross-checks against NSE's official files and corrects to them.
- **Shown on the site.** The header chip says **Verified with NSE** when every price for the latest trading day matches, or comes from, NSE's own file. The Guide tab shows the exact counts.
- **End-of-day only.** It is not live: it updates once per trading day after NSE publishes its files (about 6–7 PM IST).
- **Timing.** GitHub's free scheduler can start a run hours late, so the workflow retries until about 11:30 PM IST. A trading day is only used once NSE has published its official file, so a run that starts during the next day's market hours never shows half-finished intraday prices. The site always shows when the data was fetched.
- **Bad days don't publish.** A run is refused if fewer than 80% of stocks download.

## Rules

| | |
|---|---|
| Universe | Nifty 500, average daily turnover above ₹10 crore |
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
| Track record | Each match graded once, rescaled so later splits can't break it | O(matches × 20) |
| Browser simulation | The same algorithm in JavaScript (`site/sim.js`) with seeded random numbers | tens of ms |

The same exit function decides the backtest, the Monte Carlo and the track record, so all three measure exactly the same thing. A typical run takes about a minute; scanning and simulating all ~490 stocks takes about 10 seconds of it. The rest is downloading.

## Tests

| Check | What it covers |
|---|---|
| `test_scan.py` | Exit logic (target, stop, same-day touch, gap fills, time exit), Monte Carlo odds on known paths, the NSE merge (fill, check, correct), headline tone, event tags and company names |
| `test_sim.js` | The browser simulation: symmetric odds, rising paths, gap fills, determinism, fan percentiles and histogram |
| `test_site.py` | Playwright drives the built site on a desktop and on a phone (dark, reduced motion): every tab, the detail panel, watchlist, filters, sorting, CSV, simulations, error messages, the command palette, keyboard shortcuts, all 12 themes, all 10 typefaces and every display option, at normal and 140% text. Fails on any JavaScript error or sideways scrolling. |

All three run in GitHub Actions before anything is published.

## Project layout

| Path | Role |
|---|---|
| `scan.py` | Download, NSE verification, indicators, setups, backtest, Monte Carlo, news, track record, JSON |
| `site/index.html`, `site/app.js`, `site/style.css` | The website |
| `site/sim.js` | The simulation used by the browser |
| `site/vendor/` | TradingView Lightweight Charts (Apache-2.0), served from the site itself |
| `data/history/` | One file per trading day with the matches the site showed |
| `universe.csv` | Copy of the Nifty 500 list, used if NSE is unreachable |
| `.github/workflows/scan.yml` | Schedule, tests, scan, commit and deploy |

## Run locally

```sh
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt playwright      # .venv/bin/pip on Linux/macOS
.venv/Scripts/python -m playwright install chromium
.venv/Scripts/python test_scan.py && node test_sim.js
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
