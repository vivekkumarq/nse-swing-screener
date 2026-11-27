# NSE Swing Screener

An educational screener for Nifty 500 stocks. After every trading day it lists the stocks that matched one of two rule-based swing setups, and shows the evidence for each match:

- **Backtest:** how the same setup did on the same stock over the last 5 years.
- **Monte Carlo:** in 10,000 simulated 20-day paths built from the stock's last year of daily bars, how often the target was reached before the invalidation level.
- **Track record:** every match the site has shown, graded on the bars that came after it. Nothing is removed.

The **Check a trade** tab runs the same simulation in your browser on any Nifty 500 stock, using levels you choose, and sizes the position from your capital and risk per trade.

> **Not investment advice.** This is an educational screener and is not SEBI-registered. The levels it shows are outputs of fixed rules, not recommendations to trade. Past results do not guarantee future returns.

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

`.github/workflows/scan.yml` runs `scan.py` on weekdays after the NSE close. The script downloads daily bars from Yahoo Finance, writes the site's data to `site/data/`, commits the day's matches to `data/history/`, and deploys `site/` to GitHub Pages. No server and no database are involved.

## Run locally

```sh
python -m venv .venv && .venv/Scripts/pip install -r requirements.txt   # .venv/bin/pip on Linux/macOS
.venv/Scripts/python test_scan.py
.venv/Scripts/python scan.py
.venv/Scripts/python -m http.server -d site
```

Then open http://localhost:8000.
