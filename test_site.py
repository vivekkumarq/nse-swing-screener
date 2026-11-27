"""End-to-end checks of the built site in a real browser (Playwright + Chromium).

Run after scan.py has written site/data:  python test_site.py
It serves site/ locally, then on a desktop and a phone screen it opens every tab, drives the main
interactions, switches every theme and typeface, and fails on any JavaScript error or on a page that
scrolls sideways.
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
THEMES = ["system", "light", "dark", "midnight", "ocean", "forest", "sunset", "graphite", "paper", "rose", "arctic", "contrast"]
FONTS = ["system", "inter", "manrope", "grotesk", "plex", "nunito", "serif", "lexend", "atkinson", "mono"]
TABS = ["today", "market", "check", "track", "guide"]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(SITE)))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}/"
passed = 0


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

    # Today: hero, KPIs, one row per match, detail panel with chart, news and backtest.
    expect(page.locator("#hero h1")).to_be_visible()
    check(page.locator("#today-kpis .kpi").count() == 4, "four KPI tiles on Today")
    rows = page.locator("#t-today tbody tr")
    check(rows.count() == len(S["matches"]), "one row per match")
    no_sideways_scroll(page, f"{label} today")
    if S["matches"]:
        m = S["matches"][0]
        rows.first.locator("td").nth(1).click()
        expect(page.locator("#detail")).to_be_visible()
        page.wait_for_selector("#d-chart canvas")
        check(page.locator("#d-why li").count() == len(m["why"]), "every rule listed under Why it matched")
        check(page.locator("#d-news li").count() == len(m["news"]["items"]), "every headline listed")
        check(re.search(r"#today/", page.url) is not None, "detail has its own link")
        page.locator("#d-star").click()
        check(m["sym"] in page.evaluate("JSON.parse(localStorage.getItem('watchlist'))"), "star adds to the watchlist")
        page.locator("#f-watch-today").check()
        check(rows.count() >= 1, "watchlist filter keeps the starred setup")
        page.locator("#f-watch-today").uncheck()
        page.locator("#d-overlays [data-overlay=e200]").click()
        check(page.evaluate("JSON.parse(localStorage.getItem('prefs')).overlays.e200") is False, "overlay toggle is saved")
        page.locator("#d-overlays [data-overlay=e200]").click()
        page.fill("#q-today", "zzzz-no-such-stock")
        expect(page.locator("#today-empty")).to_be_visible()
        page.fill("#q-today", "")
        if page.locator("#t-today th button[data-sort=sym]").is_visible():  # table layout (cards have no headers)
            page.locator("#t-today th button[data-sort=sym]").click()
            syms = page.locator("#t-today tbody tr td:nth-child(2) strong").all_inner_texts()
            check(syms == sorted(syms), "sorting by stock name")
        with page.expect_download() as dl:
            page.locator("#btn-csv").click()
        check(dl.value.suggested_filename.startswith("nse-swing-setups-"), "CSV download")
        page.locator("#d-check").click()
        page.wait_for_selector("#c-fan svg")
        check(page.locator("#c-kpis .kpi").count() == 4, "simulation KPIs")
        check(page.locator("#c-hist path").count() > 0, "result histogram drawn")

    # Market: KPIs, one tile per sector, period switch, sector filter, news, table.
    page.locator("#tab-market").click()
    sectors = {r["industry"] for r in M if r["m1"] is not None}  # a fresh visitor sees the 1-month view
    check(page.locator("#m-heat .sector").count() == len(sectors), "one tile per sector")
    page.locator("#m-period button[data-v=d1]").click()
    expect(page.locator("#m-period button[data-v=d1]")).to_have_attribute("aria-pressed", "true")
    first = page.locator("#m-heat .sector").first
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
    expect(page.locator("#check-msg")).to_contain_text(sym)
    page.wait_for_selector("#c-fan svg")
    page.fill("#c-stop", "99999999")
    page.locator("#check-form button[type=submit]").click()
    expect(page.locator("#check-msg")).to_have_class(re.compile("error"))
    page.fill("#c-sym", "NOTASTOCK")
    page.locator("#c-sym").press("Enter")
    expect(page.locator("#check-msg")).to_contain_text("not in today's Nifty 500 scan")
    no_sideways_scroll(page, f"{label} check")

    # Track record and Guide.
    page.locator("#tab-track").click()
    check(page.locator("#t-track tbody tr").count() == len(T["trades"]), "one row per recorded match")
    page.locator("#tab-guide").click()
    check(page.locator("#g-status .kpi").count() == 7, "data status tiles")
    expect(page.locator("#g-status")).to_contain_text(re.compile(r"Verified|Partly verified|Unavailable"))
    check(page.locator("#g-faq-list details").count() == 7, "questions")
    check(page.locator("#g-algo-table tbody tr").count() == 9, "algorithm table")
    page.locator("#bench").click()
    expect(page.locator("#bench-out")).to_contain_text("ms")
    no_sideways_scroll(page, f"{label} guide")

    # Command palette and keyboard shortcuts (desktop).
    if not mobile:
        page.keyboard.press("Control+K")
        expect(page.locator("#palette")).to_be_visible()
        page.fill("#pal-q", sym.lower())
        page.keyboard.press("Enter")
        expect(page.locator("#palette")).to_be_hidden()
        page.wait_for_function("location.hash.length > 1")
        page.keyboard.press("2")
        expect(page.locator("#tab-market")).to_have_attribute("aria-selected", "true")
        page.keyboard.press("?")
        expect(page.locator("#keys")).to_be_visible()
        page.keyboard.press("Escape")

    # Display settings: every theme, accent, typeface and text option.
    page.locator("#btn-settings").click()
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
            check(page.evaluate(f"document.documentElement.dataset['{name}'] ?? '{v}'") in (v, "full", "reduced"), f"{name} = {v} applied")
    page.locator("[data-size='10']").click()
    page.locator("[data-size='10']").click()
    check(page.evaluate("document.documentElement.style.fontSize") == "120%", "text size control")
    page.locator("#set-reset").click()
    check(page.evaluate("document.documentElement.style.fontSize") == "100%", "reset restores text size")
    page.locator("#settings button[value=close]").first.click()

    # Largest text on every tab must still fit the screen (tables turn into cards).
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
