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
IPO = json.loads((SITE / "data/ipo.json").read_text(encoding="utf-8"))
PER_DAY = {}
for r in REPLAY["trades"]:
    PER_DAY[r[0]] = PER_DAY.get(r[0], 0) + 1
THEMES = ["system", "light", "dark", "midnight", "ocean", "forest", "sunset", "graphite", "paper", "rose", "arctic", "contrast"]
FONTS = ["system", "inter", "manrope", "grotesk", "plex", "nunito", "serif", "lexend", "atkinson", "mono"]
TABS = ["today", "market", "long", "check", "track", "compare", "ipo", "guide"]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(SITE)))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}/"
passed = 0


def pick_day(page, root, d):
    """Choose a day in a date picker: year, month and day dropdowns, then OK."""
    page.select_option(f"{root} [data-part=y]", d[:4])
    page.select_option(f"{root} [data-part=m]", d[5:7])
    page.select_option(f"{root} [data-part=d]", d)
    page.locator(f"{root} .dsel-ok").click()
    expect(page.locator(f"{root} .dsel-msg")).to_contain_text(page.evaluate(
        "d => new Date(d + 'T00:00').toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'})", d))


def combined(d):
    """The picks' combined return from day d's close to the latest close, from the per-stock close files."""
    rows = [p["sym"] for p in TOP5["picks"] if p["date"] == d] or [r[1] for r in REPLAY["trades"] if r[0] == d]
    i0, vals = CMP["days"].index(d), []
    for sym in dict.fromkeys(rows):
        f = json.loads((SITE / f"data/c/{sym}.json").read_text(encoding="utf-8"))
        if i0 - f["i"] >= 0 and f["c"][i0 - f["i"]]:
            vals.append(f["c"][-1] / f["c"][i0 - f["i"]])
    return (sum(vals) / len(vals) - 1) * 100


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
    # Look up a date: every day since the first replayed pick (replayed, then live), never more than 5, zero allowed.
    check(REPLAY["from"] == "1990-01-01" and max(PER_DAY.values()) <= 5, "replay from 1 Jan 1990, at most 5 a day")
    years = page.locator("#t-date [data-part=y] option")
    expect(years).to_have_count(int(V["barDate"][:4]) - 1990 + 1)
    expect(years.last).to_have_text("1990 (no data)")
    page.select_option("#t-date [data-part=y]", "1990")
    expect(page.locator("#t-date .dsel-msg")).to_contain_text("No data for")
    expect(page.locator("#t-date .dsel-ok")).to_be_disabled()
    for d in sorted({p["date"] for p in TOP5["picks"]})[-2:]:
        pick_day(page, "#t-date", d)
        expect(page.locator("#t-date-table tbody tr:not(.why-row)")).to_have_count(sum(p["date"] == d for p in TOP5["picks"]))
    page.locator("#t-date-table [data-why='0']").click()
    expect(page.locator("#t-date-table tr.why-row").first).to_be_visible()
    expect(page.locator("#t-date-table tr.why-row").first).to_contain_text("Chart rules it met")
    full = next(d for d in REPLAY["days"] if PER_DAY.get(d) == 5)
    pick_day(page, "#t-date", full)
    expect(page.locator("#t-date-table tbody tr:not(.why-row)")).to_have_count(5)
    expect(page.locator("#t-date-table tbody tr").first).to_contain_text("#1")
    page.locator("#t-date-table [data-why='0']").click()
    expect(page.locator("#t-date-table tr.why-row").first).to_contain_text("Ranked #1 of")
    zero = next((d for d in REPLAY["days"] if d not in PER_DAY), None)
    if zero:
        pick_day(page, "#t-date", zero)
        expect(page.locator("#t-date-note")).to_contain_text("no picks that day")
        expect(page.locator("#t-date-table")).to_be_hidden()
    with page.expect_download() as dl:
        page.locator("#t-csv").click()
    check(dl.value.suggested_filename.startswith("nse-top5-log-"), "full log downloads as CSV")
    lines = open(dl.value.path(), encoding="utf-8-sig").read().strip().splitlines()
    check(len(lines) == 1 + len(REPLAY["trades"]) + len(TOP5["picks"]) + sum(d not in PER_DAY for d in REPLAY["days"]), "CSV has every pick and every empty day")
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
    # Returns vs Nifty: the picker, the combined return worked out in the browser, the index, and "Why?".
    page.locator("#tab-compare").click()
    shown = sorted({r[0] for r in REPLAY["trades"]} | {p["date"] for p in TOP5["picks"]}, reverse=True)
    expect(page.locator("#v-date .dsel-ok")).to_be_visible()
    early = next(d for d in reversed(shown) if d >= "1997-07-01" and d < CMP["niftyFrom"])
    for d in [shown[1], shown[-1], early]:
        pick_day(page, "#v-date", d)
        expect(page.locator("#v-note")).to_contain_text(page.evaluate("d => new Date(d + 'T00:00').toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'})", d))
        expect(page.locator("#v-kpis .kpi")).to_have_count(4)
        got = float(page.locator("#v-kpis .kpi").first.locator(".kpi-value").inner_text().replace("%", "").replace("−", "-").replace("+", "").replace(",", ""))
        check(abs(got - combined(d)) < 0.02, f"combined return for {d}: page {got}, files {combined(d):.2f}")
        expect(page.locator("#v-chart canvas").first).to_be_visible()
    expect(page.locator("#v-kpis .kpi").nth(1)).to_contain_text("Sensex before 17 Sep 2007")
    page.locator("#v-picks [data-why='0']").click()
    expect(page.locator("#v-picks tr.why-row").first).to_contain_text("Not applied")
    page.locator("#v-date [data-step='1']").click()                     # one pick day earlier
    expect(page.locator("#v-date .dsel-msg")).not_to_contain_text("No data")
    zero = next((d for d in REPLAY["days"] if d not in PER_DAY), None)
    if zero:
        pick_day(page, "#v-date", zero)
        expect(page.locator("#v-note")).to_contain_text("no picks")
        expect(page.locator("#v-chart")).to_be_hidden()
    no_sideways_scroll(page, f"{label} returns vs Nifty")
    # IPOs: the allotment maths, the calculator, and the list (here with no key: switched off).
    page.locator("#tab-ipo").click()
    check(page.evaluate("[allotChance(0.5).p, allotChance(25).p, +allotChance(10, 3).household.toFixed(3), allotChance(null)]") == [1, 0.04, 0.271, None], "allotment chance maths")
    page.fill("#ipo-times", "10"); page.fill("#ipo-pans", "3")
    expect(page.locator("#ipo-result")).to_contain_text("10%")
    expect(page.locator("#ipo-result")).to_contain_text("27%")
    page.fill("#ipo-times", "0.8")
    expect(page.locator("#ipo-result")).to_contain_text("Not oversubscribed")
    if not IPO.get("enabled"):
        expect(page.locator("#ipo-off")).to_be_visible()
    no_sideways_scroll(page, f"{label} IPOs")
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
    # The live IPO list, from a feed shaped like ipo.py's output: ranked by retail chance, with the credit link.
    feed = {"build": V["build"], "enabled": True, "at": "2026-12-21T18:00:00+05:30", "upcoming": [{"name": "C Ltd", "type": "Mainboard", "open": "2026-12-28", "band": "100-105", "lot": 140}],
            "open": [{"name": "Busy Ltd", "type": "Mainboard", "close": "2026-12-22", "band": "140-148", "lot": 101, "minInv": 14948, "sub": {"total": 60.0, "retail": 40.0, "nii": 90.0, "qib": 70.0}, "gmp": {"price": 7.5, "pct": 5.07}},
                     {"name": "Quiet Ltd", "type": "SME", "close": "2026-12-23", "band": "90-95", "lot": 1200, "sub": {"total": 3.0, "retail": None, "nii": None, "qib": None}}]}
    for label, vp in [("desktop", {"width": 1440, "height": 900}), ("360px phone", {"width": 360, "height": 780})]:
        page = browser.new_page(viewport=vp)
        page.route("**/data/ipo.json*", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(feed)))
        page.goto(URL + "#ipo")
        expect(page.locator("#ipo-list .ipo-card")).to_have_count(2)
        expect(page.locator("#ipo-list .ipo-card").first).to_contain_text("Quiet Ltd")      # 1 in 3 beats 1 in 40
        expect(page.locator("#ipo-list .ipo-card").first.locator(".ipo-chance b")).to_have_text("33%")
        expect(page.locator("#ipo-list .ipo-card").first).to_contain_text("from the overall subscription")
        expect(page.locator("#ipo-list .ipo-card").nth(1).locator(".ipo-chance b")).to_have_text("2.5%")
        expect(page.locator("#ipo-upcoming tbody tr")).to_have_count(1)
        expect(page.locator("#ipo-live a[href='https://www.ipoguru.in/']")).to_be_visible()
        expect(page.locator("#ipo-off")).to_be_hidden()
        no_sideways_scroll(page, f"{label} IPO list")
        page.close()
        print(f"  IPO list on {label}: ok")
    browser.close()

server.shutdown()
print(f"all checks passed ({passed} assertions)")
sys.exit(0)
