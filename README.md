# NSE Swing Screener

**Live:** https://nseswingscreener.duckdns.org

An educational screener for Nifty 500 stocks. After every trading day it lists the stocks that matched one of two rule-based swing setups, and shows the evidence for each match:

- **Backtest:** how the same setup did on the same stock over the last 5 years, trade by trade.
- **Monte Carlo:** in 10,000 simulated 20-day paths built from the stock's last year of daily bars, how often the target was reached before the invalidation level.
- **Track record:** every match the site has shown, graded on the bars that came after it. Nothing is removed.

> **Not investment advice.** This is an educational screener and is not SEBI-registered. The levels it shows are outputs of fixed rules, not recommendations to trade. Past results do not guarantee future returns.

## What's on the site

| Tab | What it shows |
|---|---|
| Today's setups | Every match with its levels, simulated odds, backtest and 60-day sparkline. Filter by setup, sector, thin evidence or watchlist, sort any column, export CSV. Open a match for a candlestick chart with EMA 20/50/200 and volume, the rules it passed, the odds breakdown and every past trade. |
| Market | Nifty 50 and breadth (advancers, stocks above their 50- and 200-day EMA, 52-week highs and lows), a sector heatmap for 1D/1W/1M/1Y, top gainers and losers, and a sortable table of all Nifty 500 stocks. |
| Check a trade | Your own entry, invalidation and target on any stock, run through 10,000 simulated paths in the browser: a price fan chart, the distribution of results, and position sizing from your capital and risk per trade. Shareable link. |
| Track record | Cumulative result in R, results by setup, and every recorded match with its outcome. |

Display settings: six themes (System, Light, Dark, Midnight, Paper, High contrast), text size from 80% to 140%, comfortable or compact density, and green/red or colour-blind friendly blue/orange for up and down. Tables turn into cards whenever they would not fit. Keyboard shortcuts are listed under **?**. Watchlist and settings stay in your browser.

## Rules

| | |
|---|---|
| Universe | Nifty 500, average daily turnover above ₹10 crore |
| Trend pullback | Close above the 200-day EMA, 20-day EMA above the 50-day EMA, RSI(14) crossing back above 40 |
| Breakout | Close above the previous 55-day high, volume above 1.5× its 20-day average |
| Levels | Entry at the close, invalidation 2×ATR(14) below, target 3×ATR above, time exit after 20 trading days |
| Costs | Flat 0.25% round trip |

Results are in **R**, where 1R is the distance from entry to invalidation. A day that touches both levels counts as invalidated, and a gap through a level fills at that day's open.

## How it runs

`.github/workflows/scan.yml` runs on weekdays after the NSE close. It tests the code, runs `scan.py` (daily bars from Yahoo Finance), writes the site's data to `site/data/`, commits the day's matches to `data/history/`, and deploys `site/` to GitHub Pages. No server and no database are involved.

| File | Role |
|---|---|
| `scan.py` | Indicators, setups, backtest, Monte Carlo, track-record grading, JSON for the site |
| `site/sim.js` | The same simulation for the browser's Check a trade tab |
| `site/index.html`, `site/app.js`, `site/style.css` | The page |
| `test_scan.py`, `test_sim.js` | Self-checks for the exit logic and both simulations |

## Run locally

```sh
python -m venv .venv && .venv/Scripts/pip install -r requirements.txt   # .venv/bin/pip on Linux/macOS
.venv/Scripts/python test_scan.py && node test_sim.js
.venv/Scripts/python scan.py
.venv/Scripts/python -m http.server -d site
```

Then open http://localhost:8000.
