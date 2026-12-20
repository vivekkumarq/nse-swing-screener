"""End-to-end checks of the built site in a real browser (Playwright + Chromium).

Run after scan.py has written site/data:  python test_site.py
It serves site/ locally, then on a desktop and a phone screen it opens every section, drives the main
interactions, checks that the page and its data stay in sync (including picking up a new build while
open), switches every theme and typeface, and fails on any JavaScript error or a page wider than the screen.
"""
import functools
import http.server
import json
import re
import sys
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

SITE = Path(__file__).parent / "site"
S = json.loads((SITE / "data/setups.json").read_text(encoding="utf-8"))
M = json.loads((SITE / "data/market.json").read_text(encoding="utf-8"))
T = json.loads((SITE / "data/track.json").read_text(encoding="utf-8"))
V = json.loads((SITE / "data/version.json").read_text(encoding="utf-8"))
REPLAY = json.loads((SITE / "data/replay.json").read_text(encoding="utf-8"))
LONG = json.loads((SITE / "data/longterm.json").read_text(encoding="utf-8"))
TOP5 = json.loads((SITE / "data/top5.json").read_text(encoding="utf-8"))
CMP = json.loads((SITE / "data/compare.json").read_text(encoding="utf-8"))
THEMES = ["system", "light", "dark", "midnight", "ocean", "forest", "sunset", "graphite", "paper", "rose", "arctic", "contrast"]
FONTS = ["system", "inter", "manrope", "grotesk", "plex", "nunito", "serif", "lexend", "atkinson", "mono"]
TABS = ["today", "market", "long", "check", "track", "compare", "guide"]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(SITE)))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}/"
passed = 0


def pick_day(page, root, d):
    """Choose a day in a calendar picker: open it, page through months to the day's month, click the day."""
    if page.locator(f"{root} .cal").is_hidden():
        page.locator(f"{root} .cal-toggle").click()
    for _ in range(30):
        ym = page.locator(f"{root} .cal").get_attribute("data-ym")
        if ym == d[:7]:
            break
        page.locator(f"{root} [data-month='{-1 if d[:7] < ym else 1}']").click()
    page.locator(f"{root} [data-day='{d}']").click()
    expect(page.locator(f"{root} .cal")).to_be_hidden()
    expect(page.locator(f"{root} [aria-expanded=false]")).to_have_count(1)


def check(cond, what):
    global passed
    if not cond:
        raise AssertionError(what)
    passed += 1


def no_sideways_scroll(page, where):
    # Compare with the real screen: a phone browser widens the whole layout when anything is too wide.
    width = page.evaluate("Math.max(document.documentElement.scrollWidth, innerWidth) - Math.min(innerWidth, screen.width)")
    check(width <= 1, f"{where}: page is {width}px wider than the screen")


def run(page, label, mobile):
    errors = []
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: m.type == "error" and "fonts.g" not in m.text and errors.append(f"console: {m.text}"))
    page.goto(URL)
    page.wait_for_selector("html:not([data-loading])")

    # Sync: the page shows exactly the build that version.json names.
    check(page.evaluate("ver.build") == V["build"], "page data is the build named in version.json")
    check(page.locator("#count-today").inner_text() == (str(len(S["matches"])) if S["matches"] else ""), "setup count badge")

    # Today: header, KPIs, one card per match, top picks.
    expect(page.locator("#today-head h2")).to_be_visible()
    check(page.locator("#today-kpis .kpi").count() == 4, "four KPI tiles on Today")
    cards = page.locator("#today-cards .scard")
    expect(cards).to_have_count(len(S["matches"]))  # cards arrive in idle-time batches
    check(page.evaluate("typeof LightweightCharts") == "undefined", "chart library not loaded before a chart is needed")
    # Top 5: only stocks passing every fundamental check, each showing fundamentals before its levels.
    top = [m for m in S["matches"] if m.get("top")]
    check(all(m["fund"]["ok"] for m in top) and len(top) <= 5 and [m["sym"] for m in top] == S["top"]["picks"], "top 5 passes step 1")
    expect(page.locator("#picks .tcard")).to_have_count(len(top))
    if top:
        card = page.locator("#picks .tcard").first
        check(card.locator(".fund li").count() == len(top[0]["fund"]["checks"]), "every fundamental check listed")
        check(card.locator("h4").first.inner_text().startswith("1"), "fundamentals come first")
    page.locator("#f-fund").check()
    expect(cards).to_have_count(sum(m["fund"]["ok"] for m in S["matches"]))
    page.locator("#f-fund").uncheck()
    expect(cards).to_have_count(len(S["matches"]))
    no_sideways_scroll(page, f"{label} today")
    if S["matches"]:
        m = S["matches"][0]
        cards.first.locator(".scard-open").click()
        expect(page.locator("#drawer")).to_be_visible()
        page.wait_for_selector("#d-chart canvas")
        sym = page.locator("#d-title").inner_text().split()[0]
        match = next(x for x in S["matches"] if x["sym"] == sym)
        check(page.locator("#d-why li").count() == len(match["why"]), "every rule listed under Why it matched")
        check(page.locator("#d-fund .fund li").count() == len(match["fund"]["checks"]), "fundamentals in the detail panel")
        check(page.locator("#d-news li").count() == len(match["news"]["items"]), "every headline listed")
        check(re.search(r"#today/", page.url) is not None, "detail has its own link")
        page.locator("#d-star").click()
        check(sym in page.evaluate("JSON.parse(localStorage.getItem('watchlist'))"), "star adds to the watchlist")
        page.locator("#d-overlays [data-overlay=e200]").click()
        check(page.evaluate("JSON.parse(localStorage.getItem('prefs')).overlays.e200") is False, "overlay toggle is saved")
        page.locator("#d-overlays [data-overlay=e200]").click()
        if len(S["matches"]) > 1:
            page.locator("#d-next").click()
            expect(page.locator("#d-pos")).to_contain_text("2 of")
        page.keyboard.press("Escape")
        expect(page.locator("#drawer")).to_be_hidden()
        page.locator("#f-watch-today").check()
        check(cards.count() >= 1, "watchlist filter keeps the starred setup")
        page.locator("#f-watch-today").uncheck()
        page.fill("#q-today", "zzzz-no-such-stock")
        expect(page.locator("#today-empty")).to_be_visible()
        page.fill("#q-today", "")
        page.locator("#f-view [data-v=table]").click()
        expect(page.locator("#today-table")).to_be_visible()
        check(page.locator("#t-today tbody tr").count() == len(S["matches"]), "table view lists every match")
        page.select_option("#f-sort", "sym")
        syms = page.locator("#t-today tbody tr td:nth-child(2) strong").all_inner_texts()
        check(syms == sorted(syms), "sorting by stock name")
        page.locator("#f-view [data-v=cards]").click()
        expect(page.locator("#today-cards")).to_be_visible()
        with page.expect_download() as dl:
            page.locator("#btn-csv").click()
        check(dl.value.suggested_filename.startswith("nse-swing-setups-"), "CSV download")
        cards.first.locator(".scard-open").click()
        page.locator("#d-check").click()
        page.wait_for_selector("#c-fan svg")
        check(page.locator("#c-kpis .kpi").count() == 4, "simulation KPIs")
        check(page.locator("#c-hist path").count() > 0, "result histogram drawn")
        expect(page.locator("#check-msg")).to_contain_text("in the background")

    # Market: KPIs, treemap with one box per sector, period switch, sector filter, news, table.
    page.locator("#tab-market").click()
    sectors = {r["industry"] for r in M if r["m1"] is not None}  # a fresh visitor sees the 1-month view
    check(page.locator("#m-tree .tm").count() == len(sectors), "one treemap box per sector")
    page.locator("#m-period button[data-v=d1]").click()
    expect(page.locator("#m-period button[data-v=d1]")).to_have_attribute("aria-pressed", "true")
    first = page.locator("#m-tree .tm").first
    name = first.get_attribute("data-sector")
    first.click()
    check(page.locator("#t-market tbody tr").count() == min(50, sum(r["industry"] == name for r in M)), "sector filter")
    page.locator("#m-clear").click()
    check(page.locator("#m-news li").count() == len(S["news"]), "market headlines")
    no_sideways_scroll(page, f"{label} market")

    # Check a trade: any stock by name, then a bad set of levels.
    page.locator("#tab-check").click()
    sym = M[0]["sym"]
    page.fill("#c-sym", sym)
    page.locator("#c-sym").press("Enter")
    expect(page.locator("#check-msg")).to_contain_text(f"{sym}:")
    page.wait_for_selector("#c-fan svg")
    page.fill("#c-stop", "99999999")
    page.locator("#check-form button[type=submit]").click()
    expect(page.locator("#check-msg")).to_have_class(re.compile("error"))
    page.fill("#c-sym", "NOTASTOCK")
    page.locator("#c-sym").press("Enter")
    expect(page.locator("#check-msg")).to_contain_text("not in today's Nifty 750 scan")
    no_sideways_scroll(page, f"{label} check")

    # Long term: yardstick, the screen re-checked on past dates, today's list (top 25, then all).
    page.locator("#tab-long").click()
    expect(page.locator("#l-kpis .kpi")).to_have_count(3)
    expect(page.locator("#l-checks .check-card")).to_have_count(len(LONG["checks"]))
    expect(page.locator("#t-long tbody tr")).to_have_count(min(25, len(LONG["stocks"])))
    if len(LONG["stocks"]) > 25:
        page.locator("#l-more").click()
        expect(page.locator("#t-long tbody tr")).to_have_count(len(LONG["stocks"]))
    no_sideways_scroll(page, f"{label} long term")

    # Past picks: every live pick in rupees, the amount control, and the replay of the year before launch.
    page.locator("#tab-track").click()
    # Look up a date: the newest day, then each logged top-5 day lists exactly its picks.
    dates = sorted({p["date"] for p in TOP5["picks"]} | {t["date"] for t in T["trades"]}, reverse=True)
    page.locator("#t-date .cal-toggle").click()
    expect(page.locator("#t-date .cal-day")).to_have_count(sum(d[:7] == dates[0][:7] for d in dates))
    expect(page.locator("#t-date .cal-day[aria-pressed=true]")).to_have_attribute("data-day", dates[0])
    page.keyboard.press("Escape")
    expect(page.locator("#t-date .cal")).to_be_hidden()
    for d in sorted({p["date"] for p in TOP5["picks"]})[-2:]:
        pick_day(page, "#t-date", d)
        expect(page.locator("#t-date-table tbody tr")).to_have_count(sum(p["date"] == d for p in TOP5["picks"]))
    if T["trades"]:
        d = T["trades"][-1]["date"]
        pick_day(page, "#t-date", d)
        expect(page.locator("#t-date-table tbody tr")).to_have_count(sum(t["date"] == d for t in T["trades"]) if d not in {p["date"] for p in TOP5["picks"]} else sum(p["date"] == d for p in TOP5["picks"]))
    with page.expect_download() as dl:
        page.locator("#t-csv").click()
    check(dl.value.suggested_filename.startswith("nse-top5-log-"), "365-day log downloads as CSV")
    expect(page.locator("#t-track tbody tr")).to_have_count(min(20, len(T["trades"])))
    if len(T["trades"]) > 20:
        page.locator("#t-more").click()
        expect(page.locator("#t-track tbody tr")).to_have_count(len(T["trades"]))
    expect(page.locator("#r-kpis .kpi")).to_have_count(5)
    months = {r[0][:7] for r in REPLAY["trades"]}
    expect(page.locator("#r-months tbody tr")).to_have_count(len(months))
    pl = lambda: page.locator("#r-kpis .kpi").nth(2).locator(".kpi-value").inner_text()
    before = pl()
    page.fill("#t-amount", "20000")
    page.locator("#t-amount").press("Enter")
    page.wait_for_function("JSON.parse(localStorage.getItem('pickAmount')) === 20000")
    expect(page.locator("#r-kpis .kpi").nth(2).locator(".kpi-value")).not_to_have_text(before)
    no_sideways_scroll(page, f"{label} past picks")
    # Returns vs Nifty: one option per pick day, the chart, and the combined return of the chosen day.
    page.locator("#tab-compare").click()
    cdays = sorted(CMP["picks"], reverse=True)
    page.locator("#v-date .cal-toggle").click()
    expect(page.locator("#v-date .cal-day")).to_have_count(sum(d[:7] == cdays[0][:7] for d in cdays))
    page.mouse.click(5, 5)                                              # a click outside closes it
    expect(page.locator("#v-date .cal")).to_be_hidden()
    page.locator("#v-date [data-step='1']").click()                     # one pick day earlier
    expect(page.locator("#v-date .cal-toggle")).to_contain_text(page.evaluate("d => new Date(d + 'T00:00').toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'})", cdays[1]))
    for d in [cdays[0], cdays[-1]]:
        pick_day(page, "#v-date", d)
        if page.viewport_size["width"] < 700:
            page.locator("#v-date .cal-toggle").click()
            no_sideways_scroll(page, f"{label} open calendar")
            page.keyboard.press("Escape")
        P = CMP["picks"][d]
        expect(page.locator("#v-kpis .kpi")).to_have_count(4)
        expect(page.locator("#v-kpis .kpi").first.locator(".kpi-value")).to_contain_text(f"{abs(P['p'][-1]):.2f}")
        expect(page.locator("#v-note")).to_contain_text(P["syms"][0])
        expect(page.locator("#v-chart canvas").first).to_be_visible()
    no_sideways_scroll(page, f"{label} returns vs Nifty")
    page.locator("#tab-guide").click()
    check(page.locator("#g-status .kpi").count() == 7, "data status tiles")
    expect(page.locator("#g-status")).to_contain_text(re.compile(r"Verified|Partly verified|Unavailable"))
    check(page.locator("#g-faq-list details").count() == 10, "questions")
    check(page.locator("#g-algo-table tbody tr").count() == 11, "algorithm table")
    page.locator("#bench").click()
    expect(page.locator("#bench-out")).to_contain_text("ms")
    no_sideways_scroll(page, f"{label} guide")

    # A new build published while the page is open is picked up in place (same code, new data build).
    page.route("**/data/version.json*", lambda route: route.fulfill(status=200, content_type="application/json",
                                                                     body=json.dumps({**V, "build": "test-new-build"})))
    page.keyboard.press("u")
    page.wait_for_function("ver.build === 'test-new-build'")
    check(page.locator("#tab-guide").get_attribute("aria-selected") == "true", "update keeps the open section")
    page.unroute("**/data/version.json*")

    # Command palette and keyboard shortcuts (desktop).
    if not mobile:
        page.keyboard.press("Control+K")
        expect(page.locator("#palette")).to_be_visible()
        page.fill("#pal-q", sym.lower())
        page.keyboard.press("Enter")
        expect(page.locator("#palette")).to_be_hidden()
        page.wait_for_function("location.hash.length > 1")
        page.keyboard.press("Escape")
        page.keyboard.press("2")
        expect(page.locator("#tab-market")).to_have_attribute("aria-selected", "true")
        page.keyboard.press("?")
        expect(page.locator("#keys")).to_be_visible()
        page.keyboard.press("Escape")

    # Display settings: every theme, accent, typeface and text option.
    page.locator("[data-action=settings]:visible").first.click()
    expect(page.locator("#settings")).to_be_visible()
    pick = lambda name, value: page.locator(f"#set-form label:has(input[name={name}][value={value}])").click()
    for theme in THEMES:
        pick("theme", theme)
        want = theme if theme != "system" else ("dark" if page.evaluate("matchMedia('(prefers-color-scheme: dark)').matches") else "light")
        page.wait_for_function(f"document.documentElement.dataset.theme === '{want}'")
    for font in FONTS:
        pick("font", font)
        check(page.evaluate("document.documentElement.dataset.font") == font, f"typeface {font}")
    for name, values in {"accent": ["violet", "theme"], "bg": ["grid", "plain", "glow"], "cards": ["glass", "flat", "elevated"],
                         "radius": ["sharp", "round", "rounded"], "lh": ["relaxed", "normal"], "ls": ["wide", "normal"],
                         "weight": ["bold", "regular"], "density": ["compact", "comfortable"], "width": ["full", "standard"],
                         "updown": ["cb", "gr"], "motion": ["reduced", "auto"]}.items():
        for v in values:
            pick(name, v)  # theme and accent apply after the reveal animation starts, so wait for them
            page.wait_for_function(f"JSON.parse(localStorage.getItem('prefs'))['{name}'] === '{v}'", timeout=5000)
    page.locator("[data-size='10']").click()
    page.locator("[data-size='10']").click()
    check(page.evaluate("document.documentElement.style.fontSize") == "120%", "text size control")
    page.locator("#set-reset").click()
    check(page.evaluate("document.documentElement.style.fontSize") == "100%", "reset restores text size")
    page.locator("#settings button[value=close]").first.click()

    # Largest text on every section must still fit the screen.
    page.evaluate("localStorage.setItem('prefs', JSON.stringify({...JSON.parse(localStorage.getItem('prefs')), text: 140}))")
    page.reload()
    page.wait_for_selector("html:not([data-loading])")
    for tab in TABS:
        page.locator(f"#tab-{tab}").click()
        no_sideways_scroll(page, f"{label} {tab} at 140% text")
    if mobile:  # and on a small 360px phone
        page.set_viewport_size({"width": 360, "height": 780})
        for tab in TABS:
            page.locator(f"#tab-{tab}").click()
            no_sideways_scroll(page, f"360px phone {tab} at 140% text")

    check(not errors, f"{label}: no JavaScript errors: {errors}")
    print(f"  {label}: ok")


with sync_playwright() as p:
    browser = p.chromium.launch()
    for label, opts, mobile in [
        ("desktop", {"viewport": {"width": 1440, "height": 900}, "accept_downloads": True}, False),
        ("phone", {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2,
                   "color_scheme": "dark", "reduced_motion": "reduce", "accept_downloads": True}, True),
    ]:
        context = browser.new_context(**opts)
        run(context.new_page(), label, mobile)
        context.close()
    browser.close()

server.shutdown()
print(f"all checks passed ({passed} assertions)")
sys.exit(0)
