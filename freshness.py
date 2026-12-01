"""Decide whether the site needs an update. Run by the workflow every 30 minutes; standard library only.

The site is updated when the live data is behind the newest trading day NSE has published, or when the
live data is not yet verified against NSE. Updates are driven by the data, not by the clock, so a run that
GitHub delays or drops is simply caught up by the next check.
Prints the reasoning; writes run=true/false to $GITHUB_OUTPUT when it is set.
"""
import datetime as dt
import json
import os
import time
import urllib.error
import urllib.request

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
SITE = os.environ.get("SITE_URL", "https://nseswingscreener.duckdns.org").rstrip("/")
BHAV = "https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_{:%Y%m%d}_F_0000.csv.zip"
UA = {"User-Agent": "Mozilla/5.0 (compatible; nse-swing-screener)"}


def http_ok(url, tries=3):
    """True if the URL answers 200, False on 404, None if it cannot be reached."""
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA, method="HEAD"), timeout=15) as r:
                return r.status == 200
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return False  # a 403 means NSE is refusing us: treat it as unreachable, not as "no file"
        except Exception:
            pass
        time.sleep(2 * (attempt + 1))
    return None


def latest_nse_day(now):
    """Newest weekday (up to a week back) whose NSE end-of-day file exists, or None if NSE is unreachable."""
    unreachable = 0
    for back in range(8):
        day = (now - dt.timedelta(days=back)).date()
        if day.weekday() >= 5:
            continue
        ok = http_ok(BHAV.format(day))
        if ok:
            return day
        unreachable += ok is None
        if unreachable >= 2:
            return None
    return None


def expected_day(now):
    """Without NSE: the latest weekday whose close should be published by now (after 19:30 IST)."""
    day = now.date() if now.hour * 60 + now.minute >= 19 * 60 + 30 else now.date() - dt.timedelta(days=1)
    while day.weekday() >= 5:
        day -= dt.timedelta(days=1)
    return day


def live_state():
    """The trading day the live site shows and whether it is verified against NSE, or None."""
    for path in ("data/version.json", "data/setups.json"):
        try:
            url = f"{SITE}/{path}?t={int(time.time())}"
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20) as r:
                data = json.load(r)
            verified = data.get("verified", data.get("meta", {}).get("nse", {}).get("latest") == data.get("barDate"))
            return dt.date.fromisoformat(data["barDate"]), bool(verified)
        except Exception:
            continue
    return None


def decide(now, nse_day, live):
    if live is None:
        return True, "the live site's data could not be read"
    live_day, verified = live
    if nse_day is None:
        want = expected_day(now)
        return live_day < want, f"NSE unreachable; site shows {live_day}, expected about {want}"
    if live_day < nse_day:
        return True, f"NSE has published {nse_day}; the site still shows {live_day}"
    if not verified:
        return True, f"the site shows {live_day} but it is not verified against NSE yet"
    return False, f"up to date: the site shows {live_day}, NSE's newest file is {nse_day}"


if __name__ == "__main__":
    now = dt.datetime.now(IST)
    if os.environ.get("GITHUB_EVENT_NAME", "schedule") != "schedule":
        run, why = True, "manual or push run"
    else:
        run, why = decide(now, latest_nse_day(now), live_state())
    print(f"{now:%Y-%m-%d %H:%M} IST: {'update' if run else 'skip'} ({why})")
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write(f"run={'true' if run else 'false'}\n")
