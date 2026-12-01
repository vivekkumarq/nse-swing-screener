'use strict';
/* =========================================================================
   NSE Swing Screener: page logic. Data comes from data/*.json, written nightly by scan.py.
   ========================================================================= */

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inr = (v, d = 2) => (v == null ? '–' : v.toLocaleString('en-IN', { maximumFractionDigits: d }));
const rupees = (v) => (v < 0 ? '−₹' : '₹') + Math.abs(Math.round(v)).toLocaleString('en-IN');
const pct = (v, d = 0) => (v == null ? '–' : (v * 100).toFixed(d) + '%');
const sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '');
const signed = (v, d = 1) => (v == null ? '–' : sign(v) + Math.abs(v * 100).toFixed(d) + '%');
const fmtR = (v) => (v == null ? '–' : sign(v) + Math.abs(v).toFixed(2) + 'R');
const tone = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const compactFmt = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const compact = (v) => compactFmt.format(v);
const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const round2 = (v) => Math.round(v * 100) / 100;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const cssVar = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
const motionOn = () => document.documentElement.dataset.motion === 'full';
const day = (d) => new Date(d + 'T00:00:00');
const fmtDay = (d) => day(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtShort = (d) => day(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtLong = (d) => day(d).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const ist = (iso, opts) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...opts });
const istTime = (iso) => ist(iso, { hour: 'numeric', minute: '2-digit' });
const istFull = (iso) => ist(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const safeUrl = (u) => (/^https:\/\//.test(u || '') ? u : '#');
const icon = (name) => `<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const hexA = (hex, a) => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
const load = (p) => fetch(p, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${p} (${r.status})`))));
const barsCache = new Map(); // rows of [date, open, high, low, close, volume, ema20, ema50, ema200]
const loadBars = (sym) => {
  if (!barsCache.has(sym)) barsCache.set(sym, load(`data/px/${encodeURIComponent(sym)}.json`).catch((e) => { barsCache.delete(sym); throw e; }));
  return barsCache.get(sym);
};
const OUTCOME = { target: 'Target', stop: 'Invalidated', time: 'Time exit', open: 'Open' };
const PERIOD = { d1: '1 day', w1: '1 week', m1: '1 month', y1: '1 year' };
const TABS = ['today', 'market', 'check', 'track', 'guide'];
const TAB_NAME = { today: "Today's setups", market: 'Market', check: 'Check a trade', track: 'Track record', guide: 'Guide' };
const TAB_ICON = { today: 'today', market: 'market', check: 'flask', track: 'trend', guide: 'book' };

let S, M, T; // setups.json, market.json, track.json
const bySym = new Map();

function ago(iso) {
  const m = (Date.now() - new Date(iso)) / 6e4;
  if (m < 2) return 'just now';
  if (m < 60) return `${Math.round(m)} min ago`;
  return m < 36 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}
function setHash(h) { history.replaceState(null, '', '#' + h.split('/').map(encodeURIComponent).join('/')); }

/* ---------- display preferences ---------- */
const DISPLAY = {
  theme: 'system', accent: 'theme', bg: 'glow', cards: 'elevated', radius: 'rounded',
  font: 'system', text: 100, lh: 'normal', ls: 'normal', weight: 'regular',
  density: 'comfortable', width: 'standard', updown: 'gr', motion: 'auto',
};
const THEME_NAMES = { system: 'System', light: 'Light', dark: 'Dark', midnight: 'Midnight', ocean: 'Ocean', forest: 'Forest', sunset: 'Sunset', graphite: 'Graphite', paper: 'Paper', rose: 'Rose', arctic: 'Arctic', contrast: 'High contrast' };
const LIGHT_THEMES = new Set(['light', 'paper', 'rose', 'arctic']);
const FONTS = {
  system: ['System', null], inter: ['Inter', 'Inter:wght@400;500;600;700;800'], manrope: ['Manrope', 'Manrope:wght@400;500;600;700;800'],
  grotesk: ['Space Grotesk', 'Space+Grotesk:wght@400;500;600;700'], plex: ['IBM Plex Sans', 'IBM+Plex+Sans:wght@400;500;600;700'],
  nunito: ['Nunito', 'Nunito:wght@400;500;600;700;800'], serif: ['Source Serif', 'Source+Serif+4:wght@400;500;600;700;800'],
  lexend: ['Lexend', 'Lexend:wght@400;500;600;700;800'], atkinson: ['Atkinson Hyperlegible', 'Atkinson+Hyperlegible:wght@400;700'],
  mono: ['JetBrains Mono', 'JetBrains+Mono:wght@400;500;600;700;800'],
};
const readJSON = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const prefs = { ...DISPLAY, overlays: { e20: true, e50: true, e200: true, vol: true }, period: 'm1', capital: 100000, risk: 1, ...readJSON('prefs', {}) };
const watch = new Set(readJSON('watchlist', []));
const savePrefs = () => localStorage.setItem('prefs', JSON.stringify(prefs));
const saveWatch = () => localStorage.setItem('watchlist', JSON.stringify([...watch]));
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
const fontUrl = (families) => `https://fonts.googleapis.com/css2?${families.map((f) => 'family=' + f).join('&')}&display=swap`;

function ensureFont(key) {
  const fam = FONTS[key]?.[1];
  if (!fam) return;
  let link = $('#font-css');
  if (!link) { link = Object.assign(document.createElement('link'), { rel: 'stylesheet', id: 'font-css' }); document.head.append(link); }
  const href = fontUrl([fam]);
  if (link.href !== href) link.href = href;
}
function loadAllFonts() { // for the typeface previews in the settings panel
  if ($('#font-all')) return;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', id: 'font-all', href: fontUrl(Object.values(FONTS).map((f) => f[1]).filter(Boolean)) }));
}

function applyPrefs() {
  const d = document.documentElement;
  const theme = prefs.theme === 'system' ? (darkQuery.matches ? 'dark' : 'light') : prefs.theme;
  d.dataset.theme = theme;
  d.dataset.mode = LIGHT_THEMES.has(theme) ? 'light' : 'dark';
  d.dataset.motion = prefs.motion === 'auto' ? (motionQuery.matches ? 'reduced' : 'full') : prefs.motion;
  for (const k of ['accent', 'bg', 'cards', 'radius', 'font', 'lh', 'ls', 'weight', 'density', 'width', 'updown']) d.dataset[k] = prefs[k];
  d.style.fontSize = prefs.text + '%';
  ensureFont(prefs.font);
  $('meta[name="theme-color"]').content = cssVar('--bg');
  savePrefs();
  scheduleRedraw();
  fitAll();
}
darkQuery.addEventListener('change', () => prefs.theme === 'system' && applyPrefs());
motionQuery.addEventListener('change', () => prefs.motion === 'auto' && applyPrefs());

// A circular reveal from the point that changed the theme, where the browser supports view transitions.
function withReveal(fn, x = innerWidth - 60, y = 30) {
  if (!document.startViewTransition || !motionOn()) { fn(); return; }
  const d = document.documentElement;
  d.style.setProperty('--vx', x + 'px');
  d.style.setProperty('--vy', y + 'px');
  d.classList.add('theme-switch');
  document.startViewTransition(fn).finished.finally(() => d.classList.remove('theme-switch'));
}

function setPref(key, value, announce = true) {
  const run = () => { prefs[key] = value; applyPrefs(); syncSettings(); };
  if (key === 'theme' || key === 'accent') withReveal(run, innerWidth / 2, 0); else run();
  if (!announce) return;
  const label = { theme: THEME_NAMES[value], font: FONTS[value]?.[0] }[key] || value;
  toast(`${{ theme: 'Theme', font: 'Typeface', accent: 'Accent' }[key] || key}: ${label}`);
}

function cycle(key, order, e) {
  const current = key === 'theme' ? document.documentElement.dataset.theme : prefs[key];
  const next = order[(order.indexOf(current) + 1) % order.length];
  if (key === 'theme') {
    const b = e?.currentTarget?.getBoundingClientRect?.();
    withReveal(() => { prefs.theme = next; applyPrefs(); syncSettings(); }, b ? b.left + b.width / 2 : innerWidth - 60, b ? b.top + b.height / 2 : 30);
    toast(`Theme: ${THEME_NAMES[next]}`);
  } else setPref(key, next);
}

function setText(v, announce) {
  prefs.text = Math.min(140, Math.max(80, Math.round(v / 10) * 10));
  applyPrefs();
  syncSettings();
  if (announce) toast(`Text size ${prefs.text}%`);
}

/* ---------- toast, tooltip, count-up ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}
function tipShow(html, x, y) {
  const t = $('#tip');
  t.innerHTML = html;
  t.hidden = false;
  const r = t.getBoundingClientRect();
  let left = x + 14, top = y + 14;
  if (left + r.width > innerWidth - 8) left = x - r.width - 14;
  if (top + r.height > innerHeight - 8) top = y - r.height - 14;
  t.style.left = Math.max(8, left) + 'px';
  t.style.top = Math.max(8, top) + 'px';
}
const tipHide = () => { $('#tip').hidden = true; };

async function copyLink() {
  try { await navigator.clipboard.writeText(location.href); toast('Link copied'); }
  catch { toast('Could not copy. The address bar has the link.'); }
}

const FMT = { int: (v) => Math.round(v).toLocaleString('en-IN'), pct: (v) => pct(v), r: (v) => fmtR(v), inr: (v) => inr(v) };
// Numbers in KPI tiles count up from zero when they appear (skipped with reduced motion).
function countUp(root) {
  if (!motionOn()) return;
  for (const el of $$('[data-count]', root)) {
    const target = +el.dataset.count, fmt = FMT[el.dataset.fmt] || FMT.int, start = performance.now(), dur = 750;
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur), eased = 1 - (1 - t) ** 3;
      el.textContent = fmt(target * eased);
      if (t < 1) requestAnimationFrame(step); else el.textContent = fmt(target);
    };
    requestAnimationFrame(step);
  }
}
const num = (n, fmt = 'int', extra = '') => `<span data-count="${n}" data-fmt="${fmt}">${FMT[fmt](n)}</span>${extra}`;

/* ---------- chart registry: redraw on theme, text size and tab changes ---------- */
const charts = new Map(); // element id -> lightweight-charts instance
const redraws = new Map(); // element id -> draw function
const isShown = (el) => !!el && !el.closest('[hidden]');
let redrawQueued = false;
function scheduleRedraw() {
  if (redrawQueued) return;
  redrawQueued = true;
  requestAnimationFrame(() => {
    redrawQueued = false;
    for (const [id, fn] of redraws) if (isShown(document.getElementById(id))) fn();
  });
}
function draw(el, fn) { redraws.set(el.id, fn); if (isShown(el)) fn(); }
let lastWidth = innerWidth;
addEventListener('resize', () => { if (Math.abs(innerWidth - lastWidth) > 40) { lastWidth = innerWidth; scheduleRedraw(); } });

/* Tables switch to stacked cards whenever they would need a horizontal scrollbar. */
function fitTable(wrap) {
  wrap.classList.remove('stacked');
  if (wrap.scrollWidth > wrap.clientWidth + 1) wrap.classList.add('stacked');
}
const tableWidths = new WeakMap();
const tableObserver = new ResizeObserver((entries) => {
  for (const e of entries) {
    const w = Math.round(e.contentRect.width);
    if (tableWidths.get(e.target) !== w) { tableWidths.set(e.target, w); fitTable(e.target); }
  }
});
const fitAll = () => $$('.table-wrap').forEach((w) => { if ($('table.cards', w) && !w.closest('[hidden]')) fitTable(w); });

function makeChart(el) {
  charts.get(el.id)?.remove();
  el.replaceChildren();
  const chart = LightweightCharts.createChart(el, {
    autoSize: true,
    layout: { background: { type: 'solid', color: 'transparent' }, textColor: cssVar('--muted'), fontSize: Math.round(rootPx() * 0.75), fontFamily: getComputedStyle(document.body).fontFamily },
    grid: { vertLines: { visible: false }, horzLines: { color: cssVar('--grid') } },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false },
    crosshair: { mode: 0 },
    localization: { priceFormatter: (p) => inr(p) },
  });
  charts.set(el.id, chart);
  return chart;
}

const timeKey = (t) => (typeof t === 'string' ? t : t && typeof t === 'object' ? `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}` : typeof t === 'number' ? new Date(t * 1000).toISOString().slice(0, 10) : null);
const EMAS = [['e20', '--ema20', 'EMA 20', 6], ['e50', '--ema50', 'EMA 50', 7], ['e200', '--ema200', 'EMA 200', 8]];

function priceChart(el, bars, lv) {
  const up = cssVar('--up'), down = cssVar('--down'), ov = prefs.overlays;
  const chart = makeChart(el);
  const candles = chart.addSeries(LightweightCharts.CandlestickSeries, {
    upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false, lastValueVisible: false, priceLineVisible: false,
    // Keep the invalidation and target lines inside the visible price range.
    autoscaleInfoProvider: (base) => {
      const r = base();
      if (r && lv) { r.priceRange.minValue = Math.min(r.priceRange.minValue, lv.stop); r.priceRange.maxValue = Math.max(r.priceRange.maxValue, lv.target); }
      return r;
    },
  });
  candles.setData(bars.map((b) => ({ time: b[0], open: b[1], high: b[2], low: b[3], close: b[4] })));
  candles.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: ov.vol ? 0.24 : 0.06 } });
  for (const [k, col, title, idx] of EMAS) {
    if (!ov[k] || bars[0].length <= idx) continue;
    const s = chart.addSeries(LightweightCharts.LineSeries, { color: cssVar(col), lineWidth: 2, title, priceLineVisible: false, crosshairMarkerVisible: false });
    s.setData(bars.map((b) => ({ time: b[0], value: b[idx] })));
  }
  if (ov.vol && bars[0].length > 5) {
    const v = chart.addSeries(LightweightCharts.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    v.setData(bars.map((b) => ({ time: b[0], value: b[5], color: hexA(b[4] >= b[1] ? up : down, 0.4) })));
  }
  if (lv) {
    for (const [title, price, color] of [['Entry', lv.entry, cssVar('--muted')], ['Invalidation', lv.stop, down], ['Target', lv.target, up]]) {
      candles.createPriceLine({ price, color, title, lineWidth: 1, lineStyle: 2, axisLabelVisible: true });
    }
  }
  const legend = document.createElement('div');
  legend.className = 'chart-legend';
  el.append(legend);
  const byTime = new Map(bars.map((b) => [b[0], b]));
  const show = (b) => {
    legend.innerHTML = `<b>${fmtDay(b[0])}</b> &nbsp;O ${inr(b[1])} H ${inr(b[2])} L ${inr(b[3])} C <b>${inr(b[4])}</b>${b[5] != null ? ` &nbsp;Vol ${compact(b[5])}` : ''}`;
  };
  show(bars.at(-1));
  chart.subscribeCrosshairMove((p) => show(byTime.get(timeKey(p.time)) || bars.at(-1)));
  chart.timeScale().fitContent();
}

function equityChart(el) {
  const up = cssVar('--up'), down = cssVar('--down');
  const chart = makeChart(el);
  const s = chart.addSeries(LightweightCharts.BaselineSeries, {
    baseValue: { type: 'price', price: 0 }, lineWidth: 2,
    topLineColor: up, topFillColor1: hexA(up, 0.28), topFillColor2: hexA(up, 0.04),
    bottomLineColor: down, bottomFillColor1: hexA(down, 0.04), bottomFillColor2: hexA(down, 0.28),
    priceFormat: { type: 'custom', formatter: (v) => fmtR(v), minMove: 0.01 },
  });
  const start = T.trades.reduce((d, t) => (t.date < d ? t.date : d), T.equity[0][0]);
  const points = start < T.equity[0][0] ? [[start, 0], ...T.equity] : T.equity; // the curve starts at 0R
  s.setData(points.map(([time, value]) => ({ time, value })));
  chart.timeScale().fitContent();
}

/* ---------- small inline graphics ---------- */
function sparkline(values) {
  const w = 96, h = 28, min = Math.min(...values), max = Math.max(...values);
  const x = (i) => ((i / (values.length - 1)) * (w - 4)).toFixed(1);
  const y = (v) => (h - 3 - ((v - min) / (max - min || 1)) * (h - 6)).toFixed(1);
  const last = values.at(-1), pts = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return `<svg class="spark ${last >= values[0] ? 'up' : 'down'}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Last 60 closes, ${signed(last / values[0] - 1)}">`
    + `<polygon class="area" points="0,${h} ${pts} ${x(values.length - 1)},${h}"/><polyline points="${pts}"/><circle cx="${x(values.length - 1)}" cy="${y(last)}" r="2.5"/></svg>`;
}

function gauge(f, label) {
  const len = Math.PI * 80, off = len * (1 - Math.max(0, Math.min(1, f)));
  return `<div class="gauge"><svg viewBox="0 0 200 118" role="img" aria-label="${Math.round(f * 100)}% ${label}">
    <path class="track" d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke-width="14" stroke-linecap="round"/>
    <path class="val" d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke-width="14" stroke-linecap="round" stroke-dasharray="${len.toFixed(1)}" stroke-dashoffset="${motionOn() ? len.toFixed(1) : off.toFixed(1)}" data-off="${off.toFixed(1)}"/>
    <text class="big" x="100" y="86" text-anchor="middle">${Math.round(f * 100)}%</text>
    <text class="lbl" x="100" y="110" text-anchor="middle">${label}</text></svg></div>`;
}
const settleGauges = (root) => requestAnimationFrame(() => requestAnimationFrame(() => $$('.gauge .val', root).forEach((p) => p.setAttribute('stroke-dashoffset', p.dataset.off))));

const oddsBar = (mc, cls = '') => `<div class="odds ${cls}" role="img" aria-label="Target first ${pct(mc.pTarget)}, invalidation first ${pct(mc.pStop)}, neither ${pct(mc.pTime)}">`
  + `<span class="o-t" style="flex:${mc.pTarget}"></span><span class="o-s" style="flex:${mc.pStop}"></span><span class="o-n" style="flex:${mc.pTime}"></span></div>`;

const oddsBlock = (mc) => `${oddsBar(mc, 'big')}
  <div class="legend">
    <span><i class="o-t"></i>Target first <b>${pct(mc.pTarget)}</b></span>
    <span><i class="o-s"></i>Invalidated first <b>${pct(mc.pStop)}</b></span>
    <span><i class="o-n"></i>Neither in ${S.rules.maxDays} days <b>${pct(mc.pTime)}</b></span>
  </div>
  <p class="small muted">Average simulated result <b class="${tone(mc.expR)}">${fmtR(mc.expR)}</b> after costs, over ${S.rules.paths.toLocaleString('en-IN')} paths.</p>`;

const kpi = (label, value, sub = '', extra = '', ic = '') =>
  `<div class="kpi"><span class="kpi-label">${ic ? icon(ic) : ''}${label}</span><b class="kpi-value">${value}</b>${sub ? `<span class="kpi-sub">${sub}</span>` : ''}${extra}</div>`;
const meter = (f) => `<div class="meter" aria-hidden="true"><span style="width:${Math.round(Math.max(0, Math.min(1, f)) * 100)}%"></span></div>`;

function starBtn(sym) {
  const on = watch.has(sym);
  return `<button type="button" class="star" data-star="${esc(sym)}" aria-pressed="${on}" aria-label="${on ? 'Remove' : 'Add'} ${esc(sym)} ${on ? 'from' : 'to'} watchlist">${icon(on ? 'star-on' : 'star')}</button>`;
}
const thinBadge = () => '<span class="badge" title="Fewer than 5 past trades of this setup on this stock">thin evidence</span>';
const outcome = (o) => `<span class="out out-${o}"><i></i>${OUTCOME[o] || esc(o)}</span>`;

function newsList(items, empty) {
  if (!items?.length) return `<p class="small muted">${empty}</p>`;
  return `<ul class="news-list">${items.map((n) => `<li>
      <span class="tone t${n.tone}" title="${n.tone > 0 ? 'Positive' : n.tone < 0 ? 'Negative' : 'Neutral'} wording"></span>
      <a href="${esc(safeUrl(n.url))}" target="_blank" rel="noopener noreferrer">${esc(n.t)}</a>
      <small>${esc(n.src)} · ${ago(n.ts)}${n.events.map((e) => `<span class="ev">${esc(e)}</span>`).join('')}</small>
    </li>`).join('')}</ul>`;
}

function levelsHtml(lv) {
  const risk = lv.entry - lv.stop;
  return [
    ['l-entry', 'Reference entry', lv.entry, ''],
    ['l-stop', 'Invalidation', lv.stop, `${signed(lv.stop / lv.entry - 1)} · −1R`],
    ['l-target', 'Target', lv.target, `${signed(lv.target / lv.entry - 1)} · +${((lv.target - lv.entry) / risk).toFixed(1)}R`],
  ].map(([c, label, v, sub]) => `<div class="level ${c}"><span>${label}</span><b>₹${inr(v)}</b>${sub ? `<small>${sub}</small>` : ''}</div>`).join('');
}

/* ---------- sorting ---------- */
const cmp = (get, dir) => (a, b) => {
  const x = get(a), y = get(b);
  if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1; // blanks last
  return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir;
};
function bindSort(table, state, render) {
  $$('th button[data-sort]', table).forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.sort;
    state.dir = state.sort === k ? -state.dir : k === 'sym' ? 1 : -1;
    state.sort = k;
    render();
  }));
}
function markSort(table, state) {
  $$('th', table).forEach((th) => {
    const b = $('button[data-sort]', th);
    if (b && b.dataset.sort === state.sort) th.setAttribute('aria-sort', state.dir > 0 ? 'ascending' : 'descending');
    else th.removeAttribute('aria-sort');
  });
}

/* ---------- tabs & routing ---------- */
const tabs = $$('[role="tab"]');
const currentTab = () => TABS.find((t) => !document.getElementById(t).hidden) || 'today';
function showTab(id, { hash = true, focus = false } = {}) {
  if (!TABS.includes(id)) id = 'today';
  if (document.getElementById(id).hidden) scrollTo({ top: 0 });
  for (const t of tabs) {
    const on = t.dataset.tab === id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  }
  for (const p of $$('[role="tabpanel"]')) p.hidden = p.id !== id;
  if (hash) setHash(id);
  tipHide();
  const panel = document.getElementById(id);
  for (const [cid, fn] of redraws) if (panel.contains(document.getElementById(cid))) fn();
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => showTab(t.dataset.tab));
  t.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (step) { e.preventDefault(); showTab(TABS[(i + step + TABS.length) % TABS.length], { focus: true }); }
  });
});

function goGuide(part) {
  showTab('guide', { hash: false });
  setHash(part ? `guide/${part}` : 'guide');
  const el = part && document.getElementById('g-' + part);
  if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }));
}

function route() {
  const [tab, ...args] = location.hash.slice(1).split('/').map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  if (tab === 'guide') { goGuide(args[0]); return; }
  showTab(tab, { hash: false });
  if (tab === 'today' && args[0]) {
    const i = S.matches.findIndex((m) => m.sym === args[0] && (!args[1] || m.setup === args[1]));
    if (i >= 0) openDetail(i);
  }
  if (tab === 'check' && args[0]) {
    const [e, s, t] = args.slice(1).map(Number);
    pickStock(args[0], e > 0 && s > 0 && t > 0 ? { entry: e, stop: s, target: t } : S.matches.find((m) => m.sym === args[0]));
  }
}
addEventListener('hashchange', route);

/* ---------- header, hero, ticker ---------- */
function renderStatus() {
  const verified = S.meta?.nse?.latest === S.barDate;
  const stale = Date.now() - new Date(S.generated) > 4 * 864e5;
  $('#status').innerHTML = [
    verified ? `<span class="chip good" title="Every price for ${fmtDay(S.barDate)} matches NSE's official end-of-day file">${icon('shield')}<span class="full">Verified with NSE · ${fmtShort(S.barDate)}</span><span class="short">NSE verified</span></span>`
      : `<span class="chip bad" title="The latest prices could not be checked against NSE yet">${icon('info')}<span class="full">Prices of ${fmtShort(S.barDate)} · not yet verified</span><span class="short">Unverified</span></span>`,
    `<span class="chip ${stale ? 'bad' : ''}" title="Generated ${istFull(S.generated)} IST">${icon('clock')}Fetched ${ago(S.generated)}</span>`,
  ].join('');
}

function renderHero() {
  const r = S.regime, n = S.matches.length, f = M.filter((x) => x.a200).length / M.length;
  const verified = S.meta?.nse?.latest === S.barDate;
  $('#hero').innerHTML = `
    <div>
      <p class="eyebrow">${fmtLong(S.barDate)} · NSE close</p>
      <h1>${n ? `<span class="grad">${plural(n, 'swing setup')}</span> matched` : 'No setups matched today'}</h1>
      <p class="lead">${n ? 'Each comes with a 5-year backtest on the same stock, 10,000 simulated futures and the latest headlines.' : 'Quiet days are normal. Explore the market, or test any stock in the simulator.'} ${M.length} Nifty 500 stocks scanned.</p>
      <div class="hero-actions">
        <a class="btn primary" href="#guide/start">${icon('sparkles')} How to start</a>
        <button class="btn" type="button" data-go="check">${icon('flask')} Test any trade</button>
        <button class="btn" type="button" data-go="market">${icon('market')} Market overview</button>
      </div>
      <div class="hero-meta">
        <a class="pill ${verified ? 'ok' : 'warn'}" href="#guide/data">${icon('shield')} ${verified ? 'Prices verified with NSE' : 'Latest prices not yet verified'}</a>
        <span class="pill">${icon('clock')} Fetched ${istTime(S.generated)} IST · ${ago(S.generated)}</span>
        <span class="pill">${icon('news')} ${S.meta?.news?.headlines ?? 0} headlines checked</span>
      </div>
    </div>
    <div class="pulse">
      ${gauge(f, 'above 200-day EMA')}
      ${r ? `<div class="index-card"><span>NIFTY 50</span><b>${inr(r.nifty)}</b><span class="${tone(r.d1)}">${signed(r.d1, 2)}</span></div>` : ''}
    </div>`;
  settleGauges($('#hero'));
}

function renderTicker() {
  const movers = M.filter((x) => x.d1 != null).sort((a, b) => Math.abs(b.d1) - Math.abs(a.d1)).slice(0, 24).sort((a, b) => b.d1 - a.d1);
  const r = S.regime;
  const one = (dup) => {
    const a = dup ? ' aria-hidden="true" tabindex="-1"' : '';
    return (r ? `<button type="button" data-go="market"${a}><b>NIFTY 50</b> ${inr(r.nifty)} <span class="${tone(r.d1)}">${signed(r.d1, 2)}</span></button>` : '')
      + movers.map((x) => `<button type="button" data-pick="${esc(x.sym)}"${a}><b>${esc(x.sym)}</b> ₹${inr(x.close)} <span class="${tone(x.d1)}">${signed(x.d1)}</span></button>`).join('');
  };
  const track = $('#ticker-track');
  track.innerHTML = one(false) + one(true);
  track.style.setProperty('--tape-time', `${(movers.length + 1) * 3.2}s`);
}

/* ---------- today's setups ---------- */
const st = {
  today: { sort: 'expR', dir: -1, setup: '', sector: '', q: '', thin: false, watch: false, sel: null },
  market: { sort: prefs.period, dir: -1, sector: '', q: '', watch: false, all: false },
  track: { outcome: '' },
};
const TODAY_SORT = { sym: (m) => m.sym, pTarget: (m) => m.mc.pTarget, expR: (m) => m.mc.expR, avgR: (m) => m.bt.avgR };

function todayRows() {
  const t = st.today, q = t.q.trim().toLowerCase();
  return S.matches
    .filter((m) => (!t.setup || m.setup === t.setup) && (!t.sector || m.industry === t.sector) && (!t.thin || !m.thin)
      && (!t.watch || watch.has(m.sym)) && (!q || `${m.sym} ${m.name} ${m.industry}`.toLowerCase().includes(q)))
    .sort(cmp(TODAY_SORT[t.sort], t.dir));
}

function renderTodayKpis() {
  const ms = S.matches, n = ms.length;
  const pb = ms.filter((m) => m.setup === 'Trend pullback').length;
  const best = [...ms].sort((a, b) => b.mc.pTarget - a.mc.pTarget)[0];
  const positive = ms.filter((m) => m.mc.expR > 0).length;
  const news = ms.reduce((a, m) => ({ n: a.n + (m.news?.items.length || 0), pos: a.pos + (m.news?.pos || 0), neg: a.neg + (m.news?.neg || 0) }), { n: 0, pos: 0, neg: 0 });
  $('#today-kpis').innerHTML = [
    kpi('Setups matched', num(n), n ? `${plural(n - pb, 'breakout')} · ${plural(pb, 'pullback')}` : 'quiet day', '', 'today'),
    kpi('Best simulated odds', best ? num(best.mc.pTarget, 'pct') : '–', best ? `${esc(best.sym)} reaches its target first` : 'no setups today', best ? oddsBar(best.mc) : '', 'flask'),
    kpi('Positive expectancy', `${num(positive)}<small> of ${n}</small>`, 'average simulated result above 0R', '', 'trend'),
    kpi('Headlines this week', num(news.n), `<span class="pos">${news.pos} positive</span> · <span class="neg">${news.neg} negative</span> wording`, '', 'news'),
  ].join('');
  countUp($('#today-kpis'));
}

function newsLine(m) {
  const n = m.news;
  if (!n || !n.items.length) return '<span class="newsline">No headlines this week</span>';
  return `<span class="newsline">${icon('news')} ${plural(n.items.length, 'headline')}${n.pos ? ` · <span class="pos">${n.pos}▲</span>` : ''}${n.neg ? ` · <span class="neg">${n.neg}▼</span>` : ''}${n.events.length ? ` · ${esc(n.events.join(', '))}` : ''}</span>`;
}

function rowToday(m, k) {
  const i = S.matches.indexOf(m);
  return `<tr class="clickable" data-i="${i}" tabindex="0" aria-selected="${st.today.sel === i}" style="--i:${Math.min(k, 16)}">
    <td class="star-cell">${starBtn(m.sym)}</td>
    <td class="span2" data-label="Stock"><strong>${esc(m.sym)}</strong><small>${esc(m.name)}</small></td>
    <td data-label="Setup & news"><span class="tag">${esc(m.setup)}</span>${m.thin ? thinBadge() : ''}${newsLine(m)}</td>
    <td class="hide-sm" data-label="60 days">${sparkline(m.spark)}</td>
    <td class="n" data-label="Ref. entry">${inr(m.entry)}</td>
    <td class="n" data-label="Invalidation">${inr(m.stop)}<small>${signed(m.stop / m.entry - 1)}</small></td>
    <td class="n" data-label="Target">${inr(m.target)}<small>${signed(m.target / m.entry - 1)}</small></td>
    <td data-label="Target first (sim)"><div class="odds-cell"><b>${pct(m.mc.pTarget)}</b>${oddsBar(m.mc)}</div></td>
    <td class="n ${tone(m.mc.expR)}" data-label="Expected">${fmtR(m.mc.expR)}</td>
    <td class="n" data-label="Backtest"><span class="${tone(m.bt.avgR)}">${fmtR(m.bt.avgR)}</span><small class="block">${m.bt.n ? `${pct(m.bt.win)} of ${m.bt.n} positive` : 'no history'}</small></td>
  </tr>`;
}

function renderToday() {
  const rows = todayRows();
  $('#count-today').textContent = S.matches.length || '';
  $('#t-today tbody').innerHTML = rows.map(rowToday).join('');
  markSort($('#t-today'), st.today);
  $('#t-today').closest('.table-wrap').hidden = !rows.length;
  fitTable($('#t-today').closest('.table-wrap'));
  const empty = $('#today-empty');
  empty.hidden = rows.length > 0;
  empty.textContent = S.matches.length
    ? 'No setups match these filters.'
    : `No Nifty 500 stock matched either setup on ${fmtShort(S.barDate)}. Quiet days are normal; the Market tab still shows what moved.`;
}

let detailSym = null;
async function openDetail(i, { scroll = true } = {}) {
  const m = S.matches[i];
  if (!m) return;
  st.today.sel = i;
  detailSym = m.sym;
  $$('#t-today tbody tr').forEach((r) => r.setAttribute('aria-selected', String(+r.dataset.i === i)));
  const d = $('#detail');
  d.hidden = false;
  $('#d-title').innerHTML = `${esc(m.sym)} <span class="tag">${esc(m.setup)}</span>${m.thin ? thinBadge() : ''}`;
  $('#d-sub').textContent = `${m.name} · ${m.industry} · RSI ${m.rsi} · ATR ₹${inr(m.atr)} · turnover ₹${inr(m.turnoverCr, 0)} cr a day`;
  $('#d-star').dataset.star = m.sym;
  syncStars();
  $('#d-levels').innerHTML = levelsHtml(m);
  $('#d-why').innerHTML = m.why.map(([rule, val]) => `<li>${icon('check')}<span>${esc(rule)}</span><b>${esc(val)}</b></li>`).join('');
  $('#d-odds').innerHTML = oddsBlock(m.mc);
  $('#d-bt').innerHTML = btBlock(m);
  $('#d-news').innerHTML = newsList(m.news?.items, `No headlines about ${esc(m.name)} in the last 7 days.`)
    + '<p class="news-note">Headlines from Google News, filtered to this company. The dot is a rough tone tag from a word count. News does not change the setup or its ranking.</p>';
  renderOverlayToggles();
  setHash(`today/${m.sym}/${m.setup}`);
  if (scroll) d.scrollIntoView({ block: 'start' });
  const el = $('#d-chart');
  charts.get(el.id)?.remove();
  charts.delete(el.id);
  el.innerHTML = '<p class="muted small">Loading chart…</p>';
  try {
    const bars = await loadBars(m.sym);
    if (st.today.sel === i) draw(el, () => priceChart(el, bars, m));
  } catch (e) {
    el.textContent = 'Chart unavailable: ' + e.message;
  }
}

function closeDetail() {
  $('#detail').hidden = true;
  st.today.sel = null;
  detailSym = null;
  redraws.delete('d-chart');
  $$('#t-today tbody tr').forEach((r) => r.setAttribute('aria-selected', 'false'));
  setHash('today');
}

function btStrip(trades) {
  const t = [...trades].reverse(), W = 300, H = 56, mid = H / 2;
  const max = Math.max(1.5, ...t.map((x) => Math.abs(x[1])));
  const w = W / t.length, gap = Math.min(2, w * 0.25);
  const bars = t.map(([d, r, out], i) => {
    const h = Math.max(1.5, (Math.abs(r) / max) * (mid - 2));
    return `<rect class="${r > 0 ? 'g' : 'l'}" x="${(i * w + gap / 2).toFixed(1)}" y="${(r > 0 ? mid - h : mid).toFixed(1)}" width="${(w - gap).toFixed(1)}" height="${h.toFixed(1)}"><title>${fmtDay(d)}: ${OUTCOME[out]}, ${fmtR(r)}</title></rect>`;
  }).join('');
  return `<svg class="bt-strip" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Past trades, oldest first: gains above the line, losses below">${bars}<line x1="0" x2="${W}" y1="${mid}" y2="${mid}" vector-effect="non-scaling-stroke"/></svg>`;
}

function btBlock(m) {
  const bt = m.bt;
  if (!bt.n) return `<p class="small muted">This setup has not appeared on ${esc(m.sym)} in the last 5 years, so there is no history to judge it by.</p>`;
  return `<div class="bt-stats">
      <div><b>${bt.n}</b><span>past trades</span></div>
      <div><b>${pct(bt.win)}</b><span>ended positive</span></div>
      <div><b class="${tone(bt.avgR)}">${fmtR(bt.avgR)}</b><span>average</span></div>
    </div>
    ${btStrip(bt.trades)}
    <details class="trades"><summary>Show all ${bt.n} trades</summary>
      <table class="mini"><tbody>${bt.trades.map(([d, r, out, held]) => `<tr><td>${fmtDay(d)}</td><td>${OUTCOME[out]}</td><td>${held} d</td><td class="${tone(r)}">${fmtR(r)}</td></tr>`).join('')}</tbody></table>
    </details>`;
}

function renderOverlayToggles() {
  $('#d-overlays').innerHTML = [...EMAS.map(([k, c, label]) => [k, `var(${c})`, label]), ['vol', 'var(--neutral)', 'Volume']]
    .map(([k, col, label]) => `<button type="button" class="toggle" data-overlay="${k}" aria-pressed="${!!prefs.overlays[k]}"><i style="background:${col}"></i>${label}</button>`).join('');
}

function moveSel(step) {
  if ($('#today').hidden) showTab('today');
  const rows = $$('#t-today tbody tr');
  if (!rows.length) return;
  const at = rows.findIndex((r) => +r.dataset.i === st.today.sel);
  const next = rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, at + step))];
  next.focus({ preventScroll: true });
  openDetail(+next.dataset.i, { scroll: false });
  next.scrollIntoView({ block: 'nearest' });
}

function exportCsv() {
  const rows = todayRows();
  const q = (v) => { const s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['Symbol', 'Company', 'Sector', 'Setup', 'Reference entry', 'Invalidation', 'ATR target', 'Sim target first', 'Sim invalidated first', 'Sim neither', 'Sim expected R', 'Backtest trades', 'Backtest positive', 'Backtest average R', 'Thin evidence', 'Headlines (7 days)', 'Positive headlines', 'Negative headlines'];
  const lines = [head, ...rows.map((m) => [m.sym, m.name, m.industry, m.setup, m.entry, m.stop, m.target, m.mc.pTarget, m.mc.pStop, m.mc.pTime, m.mc.expR, m.bt.n, m.bt.win, m.bt.avgR, m.thin ? 'yes' : 'no', m.news?.items.length ?? 0, m.news?.pos ?? 0, m.news?.neg ?? 0])];
  const blob = new Blob(['﻿' + lines.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `nse-swing-setups-${S.barDate}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`Exported ${plural(rows.length, 'setup')}`);
}

/* ---------- market ---------- */
const MARKET_SORT = { sym: (r) => r.sym, close: (r) => r.close, d1: (r) => r.d1, w1: (r) => r.w1, m1: (r) => r.m1, y1: (r) => r.y1, rsi: (r) => r.rsi, turnoverCr: (r) => r.turnoverCr };

function renderMarket() {
  const p = prefs.period, label = PERIOD[p];
  $$('#m-period button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === p)));
  const n = M.length, valid = M.filter((r) => r[p] != null);
  const adv = M.filter((r) => r.d1 > 0).length, dec = M.filter((r) => r.d1 < 0).length;
  const a200 = M.filter((r) => r.a200).length, a50 = M.filter((r) => r.a50).length;
  const hi = M.filter((r) => r.hi52).length, lo = M.filter((r) => r.lo52).length;
  const r = S.regime;
  $('#m-kpis').innerHTML = [
    r ? kpi('Nifty 50', num(r.nifty, 'inr'), `<span class="${tone(r[p])}">${signed(r[p], 2)}</span> over ${label}`, '', 'market') : '',
    kpi('Advancing', `${num(adv)}<small> of ${n}</small>`, `${dec} declining on the day`, meter(adv / (adv + dec || 1)), 'trend'),
    kpi('Above 200-day EMA', num(a200 / n, 'pct'), `${a200} stocks · long-term trend`, meter(a200 / n)),
    kpi('Above 50-day EMA', num(a50 / n, 'pct'), `${a50} stocks · medium-term trend`, meter(a50 / n)),
    kpi('52-week highs', num(hi), `${lo} at 52-week lows`, '', 'zap'),
  ].join('');
  countUp($('#m-kpis'));

  const groups = new Map();
  for (const row of valid) (groups.get(row.industry) || groups.set(row.industry, []).get(row.industry)).push(row);
  const secs = [...groups].map(([name, list]) => ({
    name, n: list.length, avg: mean(list.map((x) => x[p])), a200: list.filter((x) => x.a200).length / list.length,
    best: list.reduce((a, b) => (b[p] > a[p] ? b : a)),
  })).sort((a, b) => b.avg - a.avg);
  const scale = Math.max(0.005, ...secs.map((s) => Math.abs(s.avg)));
  $('#m-heat').innerHTML = secs.map((s) => `<button type="button" class="sector ${s.avg >= 0 ? 'pos' : 'neg'}" style="--tint:${Math.round(Math.min(1, Math.abs(s.avg) / scale) * 45)}%"
      data-sector="${esc(s.name)}" aria-pressed="${st.market.sector === s.name}"
      title="${esc(s.name)}: average ${signed(s.avg)} over ${label}. Best: ${esc(s.best.sym)} ${signed(s.best[p])}.">
      <b>${esc(s.name)}</b><span class="ret">${signed(s.avg)}</span><small>${plural(s.n, 'stock')}</small><small>${pct(s.a200)} above 200-day EMA</small></button>`).join('');
  $('#m-scale').innerHTML = `<span>${signed(-scale)}</span><i></i><span>${signed(scale)}</span><span>average ${label} return</span>`;

  const sorted = [...valid].sort((a, b) => b[p] - a[p]);
  const mover = (x) => `<li><button type="button" data-pick="${esc(x.sym)}"><span><strong>${esc(x.sym)}</strong><small>${esc(x.name)}</small></span><span class="muted">₹${inr(x.close)}</span><span class="n ${tone(x[p])}">${signed(x[p])}</span></button></li>`;
  $('#m-up').innerHTML = sorted.slice(0, 8).map(mover).join('');
  $('#m-down').innerHTML = sorted.slice(-8).reverse().map(mover).join('');
  $('#m-up-p').textContent = $('#m-down-p').textContent = `· ${label}`;
  $('#m-news').innerHTML = newsList(S.news, 'No market headlines were fetched in the last run.');
  renderMarketTable();
}

function renderMarketTable() {
  const m = st.market, q = m.q.trim().toLowerCase();
  const rows = M.filter((r) => (!m.sector || r.industry === m.sector) && (!m.watch || watch.has(r.sym)) && (!q || `${r.sym} ${r.name}`.toLowerCase().includes(q)))
    .sort(cmp(MARKET_SORT[m.sort], m.dir));
  const shown = m.all ? rows : rows.slice(0, 50);
  const ch = (r, k, label) => `<td class="n ${tone(r[k])}" data-label="${label}">${signed(r[k])}</td>`;
  $('#t-market tbody').innerHTML = shown.map((r, k) => `<tr class="clickable" data-sym="${esc(r.sym)}" tabindex="0" style="--i:${Math.min(k, 16)}">
      <td class="star-cell">${starBtn(r.sym)}</td>
      <td class="span2" data-label="Stock"><strong>${esc(r.sym)}</strong><small>${esc(r.name)} · ${esc(r.industry)}</small></td>
      <td class="n" data-label="Close">₹${inr(r.close)}</td>
      ${ch(r, 'd1', '1D')}${ch(r, 'w1', '1W')}${ch(r, 'm1', '1M')}${ch(r, 'y1', '1Y')}
      <td class="n" data-label="RSI">${r.rsi}</td>
      <td data-label="Above EMA"><span class="trend" title="Close above the 50-day and 200-day EMA"><span class="${r.a50 ? 'on' : ''}">50</span><span class="${r.a200 ? 'on' : ''}">200</span></span>${r.hi52 ? '<span class="badge">52w high</span>' : r.lo52 ? '<span class="badge">52w low</span>' : ''}</td>
      <td class="n hide-sm" data-label="Turnover">₹${inr(r.turnoverCr, 0)} cr</td>
    </tr>`).join('') || '<tr><td colspan="10" class="muted">No stocks match.</td></tr>';
  markSort($('#t-market'), m);
  fitTable($('#t-market').closest('.table-wrap'));
  $('#m-title').textContent = `${m.sector || 'All stocks'} · ${rows.length}`;
  $('#m-clear').hidden = !m.sector;
  const more = $('#m-more');
  more.hidden = rows.length <= 50;
  more.textContent = m.all ? 'Show the first 50' : `Show all ${rows.length}`;
}

/* ---------- check a trade ---------- */
const chk = { sym: null, bars: null, lv: null, sim: null, ms: null };
const field = (id) => $('#' + id);
const numIn = (id) => parseFloat(field(id).value);

function checkMsg(text, error = false) {
  const el = $('#check-msg');
  el.textContent = text;
  el.classList.toggle('error', error);
}

async function pickStock(sym, lv, { run = true } = {}) {
  sym = String(sym || '').trim().toUpperCase();
  if (!bySym.has(sym)) {
    checkMsg(`${sym || 'That'} is not in today's Nifty 500 scan. Pick a name from the list.`, true);
    return false;
  }
  field('c-sym').value = sym;
  checkMsg('Loading prices…');
  let bars;
  try { bars = await loadBars(sym); } catch (e) { checkMsg('Could not load prices: ' + e.message, true); return false; }
  chk.sym = sym;
  chk.bars = bars;
  const close = bars.at(-1)[4], a = Sim.atr(bars);
  const v = lv || { entry: close, stop: close - S.rules.stopATR * a, target: close + S.rules.targetATR * a };
  field('c-entry').value = round2(v.entry);
  field('c-stop').value = round2(v.stop);
  field('c-target').value = round2(v.target);
  updatePct();
  if (run) runCheck();
  return true;
}

function updatePct() {
  const e = numIn('c-entry'), s = numIn('c-stop'), t = numIn('c-target');
  $('#c-pct').textContent = s > 0 && s < e && e < t
    ? `Invalidation ${signed(s / e - 1)} · target ${signed(t / e - 1)} · reward to risk ${((t - e) / (e - s)).toFixed(2)} : 1`
    : '';
}

function runCheck() {
  if (!chk.bars) { checkMsg('Pick a stock first.', true); return; }
  const entry = numIn('c-entry'), stop = numIn('c-stop'), target = numIn('c-target');
  const capital = numIn('c-capital') || 0, risk = numIn('c-risk') || 0;
  if (!(stop > 0 && stop < entry && entry < target)) {
    checkMsg('Long trades only: the invalidation must be below the entry, and the target above it.', true);
    return;
  }
  prefs.capital = capital;
  prefs.risk = risk;
  savePrefs();
  const t0 = performance.now();
  const sim = Sim.simulate(chk.bars, entry, stop, target, S.rules, { samples: 30 });
  chk.ms = Math.round(performance.now() - t0);
  chk.sim = sim;
  chk.lv = { entry, stop, target };
  const perShare = entry - stop;
  const qty = capital > 0 && risk > 0 ? Math.max(0, Math.min(Math.floor((capital * risk) / 100 / perShare), Math.floor(capital / entry))) : 0;
  $('#c-kpis').innerHTML = [
    kpi('Target first', num(sim.pTarget, 'pct'), `${pct(sim.pStop)} invalidated first · ${pct(sim.pTime)} neither in ${S.rules.maxDays} days`, oddsBar(sim), 'flask'),
    kpi('Average result', `<span class="${tone(sim.expR)}">${num(sim.expR, 'r')}</span>`, qty ? `about ${rupees(sim.expR * qty * perShare)} per trade` : 'after costs', '', 'trend'),
    kpi('Position size', `${num(qty)}<small> shares</small>`, `${rupees(qty * entry)} at ${risk}% risk of ${rupees(capital)}`),
    kpi('If invalidated', `<span class="neg">${rupees(-qty * perShare)}</span>`, `if target: <span class="pos">+${rupees(qty * (target - entry))}</span> · before costs`),
  ].join('');
  countUp($('#c-kpis'));
  $('#check-intro').hidden = true;
  $('#check-result').hidden = false;
  $$('#check .days').forEach((e) => { e.textContent = S.rules.maxDays; });
  draw($('#c-fan'), () => fanChart($('#c-fan'), sim, chk.lv));
  draw($('#c-hist'), () => histChart($('#c-hist'), sim));
  const bars = chk.bars, lv = chk.lv;
  draw($('#c-chart'), () => priceChart($('#c-chart'), bars, lv));
  setHash(`check/${chk.sym}/${entry}/${stop}/${target}`);
  checkMsg(`${chk.sym}: ${S.rules.paths.toLocaleString('en-IN')} paths from the last ${S.rules.lookback} daily bars, simulated in ${chk.ms} ms on this device. Simulated odds, not a forecast.`);
}

function goStock(sym) {
  const i = S.matches.findIndex((m) => m.sym === sym);
  if (i >= 0) { showTab('today', { hash: false }); openDetail(i); return; }
  goCheck(sym);
}
function goCheck(sym) {
  showTab('check');
  pickStock(sym, S.matches.find((m) => m.sym === sym));
}

function renderSuggest() {
  const picks = [...new Set([...S.matches.map((m) => m.sym), ...watch, 'RELIANCE', 'HDFCBANK', 'INFY', 'TCS'])].filter((s) => bySym.has(s)).slice(0, 10);
  $('#check-suggest').innerHTML = picks.map((s) => `<button type="button" class="btn small" data-pick="${esc(s)}">${esc(s)}</button>`).join('');
}

/* Fan chart: percentile bands of all paths, sample paths up to their exit, and the three levels. */
function fanChart(el, sim, lv) {
  const fs = rootPx(), W = Math.max(320, el.clientWidth), H = Math.round(Math.min(26 * fs, Math.max(15 * fs, W * 0.45)));
  const P = { l: 6, r: Math.round(fs * 8.5), t: Math.round(fs * 0.8), b: Math.round(fs * 2) };
  const days = sim.fan.length - 1;
  let lo = Math.min(lv.stop, ...sim.fan.map((f) => f[0])), hi = Math.max(lv.target, ...sim.fan.map((f) => f[4]));
  for (const s of sim.samples) for (const v of s.path) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const pad = (hi - lo) * 0.05;
  lo -= pad; hi += pad;
  const x = (d) => P.l + (d / days) * (W - P.l - P.r);
  const y = (v) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b);
  const pts = (arr) => arr.map(([d, v]) => `${x(d).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const band = (a, b, cls) => `<polygon class="${cls}" points="${pts(sim.fan.map((f, d) => [d, f[b]]))} ${pts(sim.fan.map((f, d) => [d, f[a]]).reverse())}"/>`;
  const samples = sim.samples.map((s, i) => {
    const end = s.path.length - 1;
    return `<g style="--i:${i}"><polyline class="sample" points="${pts(s.path.map((v, d) => [d, v]))}"/><circle class="end-${s.out}" cx="${x(end).toFixed(1)}" cy="${y(s.path[end]).toFixed(1)}" r="2.5"/></g>`;
  }).join('');
  const levels = [['target', 'Target', lv.target], ['entry', 'Entry', lv.entry], ['stop', 'Invalidation', lv.stop]].map(([k, label, v]) => ({ k, label, v, y: y(v) }));
  levels.sort((a, b) => a.y - b.y).forEach((l, i, arr) => { if (i && l.y - arr[i - 1].y < fs * 1.1) l.y = arr[i - 1].y + fs * 1.1; });
  const lines = levels.map((l) => `<line class="lvl lvl-${l.k}" x1="${P.l}" x2="${W - P.r}" y1="${y(l.v).toFixed(1)}" y2="${y(l.v).toFixed(1)}"/><text class="lbl" x="${W - P.r + 6}" y="${(l.y + fs * 0.3).toFixed(1)}">${l.label} ${inr(l.v, 0)}</text>`).join('');
  const step = W - P.l - P.r < fs * 24 ? 10 : 5; // fewer day labels on narrow screens
  const ticks = Array.from({ length: Math.floor(days / step) + 1 }, (_, i) => i * step).map((d) => `<text x="${x(d).toFixed(1)}" y="${H - fs * 0.5}" text-anchor="${d === 0 ? 'start' : d === days ? 'end' : 'middle'}">${d === 0 ? 'Today' : `Day ${d}`}</text>`).join('');
  const last = sim.fan[days];
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="After ${days} days the median simulated price is ₹${inr(last[2], 0)}; 80% of paths end between ₹${inr(last[0], 0)} and ₹${inr(last[4], 0)}.">
    ${band(0, 4, 'band-outer')}${band(1, 3, 'band-inner')}${samples}
    <polyline class="median" points="${pts(sim.fan.map((f, d) => [d, f[2]]))}"/>
    ${lines}<line class="axis" x1="${P.l}" x2="${W - P.r}" y1="${H - P.b}" y2="${H - P.b}"/>${ticks}
    <line class="cross" x1="0" x2="0" y1="${P.t}" y2="${H - P.b}" visibility="hidden"/>
    <rect class="hit" x="${P.l}" y="${P.t}" width="${W - P.l - P.r}" height="${H - P.t - P.b}" fill="transparent"/>
  </svg>
  <div class="legend"><span><i style="background:var(--accent)"></i>Median path</span><span><i style="background:color-mix(in oklab, var(--accent) 35%, transparent)"></i>Middle 50%</span><span><i style="background:color-mix(in oklab, var(--accent) 15%, transparent)"></i>Middle 80%</span><span><i class="o-t"></i>Sample hit target</span><span><i class="o-s"></i>Sample invalidated</span><span><i class="o-n"></i>Sample timed out</span></div>`;
  const svg = $('svg', el), cross = $('.cross', el);
  $('.hit', el).addEventListener('pointermove', (e) => {
    const box = svg.getBoundingClientRect(), sx = ((e.clientX - box.left) / box.width) * W;
    const d = Math.max(0, Math.min(days, Math.round(((sx - P.l) / (W - P.l - P.r)) * days)));
    cross.setAttribute('x1', x(d)); cross.setAttribute('x2', x(d)); cross.setAttribute('visibility', 'visible');
    const f = sim.fan[d];
    tipShow(`<b>${d === 0 ? 'Today' : `Day ${d}`}</b><br>Median ₹${inr(f[2], 0)}<br>Middle 50%: ₹${inr(f[1], 0)} – ₹${inr(f[3], 0)}<br>Middle 80%: ₹${inr(f[0], 0)} – ₹${inr(f[4], 0)}`, e.clientX, e.clientY);
  });
  $('.hit', el).addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); tipHide(); });
}

/* Histogram of simulated results in R. Gains and losses take the up and down colours. */
function histChart(el, sim) {
  const bins = Sim.histogram(sim.R, 0.25, -2, 3), N = sim.R.length;
  const fs = rootPx(), W = Math.max(320, el.clientWidth), H = Math.round(Math.min(17 * fs, Math.max(11 * fs, W * 0.3)));
  const P = { l: 6, r: 6, t: Math.round(fs * 1.4), b: Math.round(fs * 2) };
  const bw = (W - P.l - P.r) / bins.length, max = Math.max(1, ...bins.map((b) => b.n)), base = H - P.b;
  const y = (n) => P.t + (1 - n / max) * (base - P.t);
  const xr = (v) => P.l + ((v + 2) / 0.25) * bw;
  const tallest = (pred) => bins.reduce((best, b, i) => (pred(b) && b.n > (bins[best]?.n ?? -1) ? i : best), -1);
  const label = new Set([tallest((b) => b.from < 0), tallest((b) => b.from >= 0)]);
  const bars = bins.map((b, i) => {
    const x0 = P.l + i * bw + 1, w = Math.max(1, bw - 2), top = y(b.n), r = Math.min(4, w / 2, base - top);
    const path = b.n ? `<path class="${b.from >= 0 ? 'bar-g' : 'bar-l'}" style="animation-delay:${i * 18}ms" d="M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + w - r}Q${x0 + w},${top} ${x0 + w},${top + r}V${base}Z"/>` : '';
    const txt = label.has(i) && b.n ? `<text class="lbl" x="${x0 + w / 2}" y="${top - 4}" text-anchor="middle">${pct(b.n / N)}</text>` : '';
    return `${path}${txt}<rect class="bar-hit" data-i="${i}" x="${x0 - 1}" y="${P.t}" width="${bw}" height="${base - P.t}"/>`;
  }).join('');
  const ticks = [-2, -1, 0, 1, 2, 3].map((v) => `<text x="${xr(v)}" y="${H - fs * 0.5}" text-anchor="${v === -2 ? 'start' : v === 3 ? 'end' : 'middle'}">${v === 3 ? '≥ +3R' : v === -2 ? '≤ −2R' : `${sign(v)}${Math.abs(v)}R`}</text>`).join('');
  const meanX = xr(Math.max(-2, Math.min(3, sim.expR)));
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Distribution of ${N.toLocaleString('en-IN')} simulated results; average ${fmtR(sim.expR)}.">
    ${bars}<line class="axis" x1="${P.l}" x2="${W - P.r}" y1="${base}" y2="${base}"/>
    <line class="mean-line" x1="${meanX}" x2="${meanX}" y1="${P.t - 2}" y2="${base}"/>${ticks}
  </svg>
  <div class="legend"><span><i class="o-s"></i>Loss</span><span><i class="o-t"></i>Gain</span><span><i style="background:var(--text);width:2px"></i>Average <b class="${tone(sim.expR)}">${fmtR(sim.expR)}</b></span></div>`;
  $$('.bar-hit', el).forEach((r) => {
    r.addEventListener('pointermove', (e) => {
      const i = +r.dataset.i, b = bins[i];
      const range = i === 0 ? '−2R or worse' : i === bins.length - 1 ? `+${b.from}R or better` : `${fmtR(b.from)} to ${fmtR(b.to)}`;
      tipShow(`<b>${range}</b><br>${b.n.toLocaleString('en-IN')} paths (${pct(b.n / N, 1)})`, e.clientX, e.clientY);
    });
    r.addEventListener('pointerleave', tipHide);
  });
}

/* ---------- track record ---------- */
function renderTrack() {
  const { summary: s, trades, equity } = T;
  const first = trades.length ? trades.at(-1).date : null;
  $('#t-kpis').innerHTML = [
    kpi('Matches closed', num(s.closed), `${s.open} still open`, '', 'trend'),
    kpi('Ended positive', s.win == null ? '–' : num(s.win, 'pct'), s.closed ? `of ${s.closed} closed matches` : 'waiting for the first close'),
    kpi('Average result', `<span class="${tone(s.avgR)}">${s.avgR == null ? '–' : num(s.avgR, 'r')}</span>`, 'per closed match, after costs'),
    kpi('Total', `<span class="${tone(s.totalR)}">${fmtR(s.totalR)}</span>`, 'summed across closed matches'),
    kpi('Tracking since', first ? fmtShort(first) : '–', `${plural(trades.length, 'match')} recorded`, '', 'clock'),
  ].join('');
  countUp($('#t-kpis'));
  $('#t-equity-card').hidden = !equity.length;
  if (equity.length) draw($('#t-equity'), () => equityChart($('#t-equity')));

  const setups = [...new Set(trades.map((t) => t.setup))];
  $('#t-setups-card').hidden = !trades.length;
  $('#t-setups tbody').innerHTML = setups.map((name) => {
    const all = trades.filter((t) => t.setup === name), closed = all.filter((t) => t.outcome !== 'open'), rs = closed.map((t) => t.R);
    const avg = rs.length ? mean(rs) : null, tot = rs.reduce((a, b) => a + b, 0);
    return `<tr><td>${esc(name)}</td><td class="n">${closed.length}</td><td class="n">${rs.length ? pct(rs.filter((r) => r > 0).length / rs.length) : '–'}</td><td class="n ${tone(avg)}">${fmtR(avg)}</td><td class="n ${tone(tot)}">${rs.length ? fmtR(tot) : '–'}</td><td class="n">${all.length - closed.length}</td></tr>`;
  }).join('');
  renderTrackTable();
}

function renderTrackTable() {
  const o = st.track.outcome, rows = T.trades.filter((t) => !o || t.outcome === o);
  $$('#f-outcome button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === o)));
  $('#t-track tbody').innerHTML = rows.map((t, k) => `<tr style="--i:${Math.min(k, 16)}">
      <td data-label="Date">${fmtDay(t.date)}</td>
      <td class="span2" data-label="Stock"><strong>${esc(t.sym)}</strong><small>${esc(bySym.get(t.sym)?.name || '')}</small></td>
      <td data-label="Setup">${esc(t.setup)}</td>
      <td class="n" data-label="Entry">${inr(t.entry)}</td>
      <td class="n" data-label="Invalidation">${inr(t.stop)}</td>
      <td class="n" data-label="Target">${inr(t.target)}</td>
      <td data-label="Outcome">${outcome(t.outcome)}</td>
      <td class="n ${t.outcome === 'open' ? '' : tone(t.R)}" data-label="Result">${t.R == null ? '–' : fmtR(t.R)}${t.outcome === 'open' && t.R != null ? '<small>so far</small>' : ''}</td>
      <td data-label="Closed">${t.exit && t.outcome !== 'open' ? fmtDay(t.exit) : ''}</td>
    </tr>`).join('');
  $('#t-track').closest('.table-wrap').hidden = !rows.length;
  fitTable($('#t-track').closest('.table-wrap'));
  const empty = $('#track-empty');
  empty.hidden = rows.length > 0;
  empty.textContent = T.trades.length ? 'No matches with this outcome yet.' : 'No matches recorded yet.';
}

/* ---------- guide ---------- */
function nextScan() {
  const now = new Date();
  const wall = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 6e4); // IST wall clock
  const t = new Date(wall);
  t.setHours(19, 7, 0, 0);
  if (t <= wall) t.setDate(t.getDate() + 1);
  while (t.getDay() === 0 || t.getDay() === 6) t.setDate(t.getDate() + 1);
  const mins = Math.round((t - wall) / 6e4);
  return { label: t.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) + ', 7:07 PM IST', inText: mins < 60 ? `${mins} min` : mins < 1440 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${Math.floor(mins / 1440)} d ${Math.floor((mins % 1440) / 60)} h` };
}

function renderGuide() {
  const meta = S.meta || {}, nse = meta.nse || {}, cov = meta.coverage || {}, news = meta.news || {}, tm = meta.timings || {};
  const verified = nse.latest === S.barDate, next = nextScan(), run = meta.run || {}, corrected = nse.corrected || [];
  const runLink = run.id && run.repo ? `<a href="https://github.com/${esc(run.repo)}/actions/runs/${esc(run.id)}" target="_blank" rel="noopener">Open the run log</a>` : 'Run locally';
  $('#g-status').innerHTML = [
    kpi('Last fetched', `${istTime(S.generated)} <small>IST</small>`, `${istFull(S.generated)} · ${ago(S.generated)}`, '', 'clock'),
    kpi('Latest trading day', fmtShort(S.barDate), `Nifty 50 bar of ${S.regime?.date ? fmtShort(S.regime.date) : '–'}`, '', 'today'),
    kpi('NSE verification', verified ? 'Verified' : nse.latest ? 'Partly verified' : 'Unavailable',
      nse.latest ? `${nse.matched}/${nse.checked} Yahoo closes matched NSE · ${plural(nse.filled, 'bar')} filled from NSE · ${corrected.length} corrected${corrected.length ? ` (${corrected.slice(0, 4).map((c) => esc(c[0])).join(', ')})` : ''}` : 'NSE files could not be fetched this run; Yahoo data only', '', 'shield'),
    kpi('Coverage', `${num(cov.scanned ?? 0)}<small> of ${cov.universe ?? '–'}</small>`, cov.missing?.length ? `Not on Yahoo: ${cov.missing.map(esc).join(', ')}` : 'every Nifty 500 stock downloaded', meter((cov.scanned ?? 0) / (cov.universe || 1)), 'db'),
    kpi('News', `${num(news.headlines ?? 0)}<small> headlines</small>`, `${news.ok ?? 0} of ${news.queries ?? 0} searches answered · Google News`, '', 'news'),
    kpi('Next scan', next.label.split(',')[0], `${next.label.split(', ')[1]} · in ${next.inText}; GitHub may start it late`, '', 'zap'),
  ].join('') + `<div class="kpi"><span class="kpi-label">${icon('code')}Sources</span><span class="kpi-sub">${esc(meta.sources?.prices || '')}<br>${esc(meta.sources?.official || '')}<br>${esc(meta.sources?.universe || '')}<br>${runLink}</span></div>`;
  countUp($('#g-status'));
  const stages = [['download', 'Yahoo download'], ['nse', 'NSE check'], ['scan', 'Scan & simulate'], ['news', 'News']];
  const total = tm.total || 1;
  $('#g-timing').innerHTML = stages.map(([k, label]) => `<div class="stage"><span>${label}</span><i style="width:${Math.max(1, ((tm[k] || 0) / total) * 100)}%"></i><b class="n">${tm[k] ?? '–'} s</b></div>`).join('')
    + `<p class="small muted">Total ${tm.total ?? '–'} s ${run.id ? 'on a GitHub-hosted runner' : 'on the machine that ran it'}. Downloading is the slow part; all the maths for ${M.length} stocks takes about ${tm.scan ?? '–'} s.</p>`;

  $('#g-faq-list').innerHTML = [
    ['Is the data always correct and up to date?', `<p>As correct as free data allows, and the site tells you when it is not. Prices come from Yahoo Finance, which is sometimes late or wrong for Indian stocks: its bar for 27 Nov 2026, for example, arrived empty. So every run also downloads NSE's own end-of-day files for the last 8 trading days. Missing bars are filled from NSE, and on the newest day every closing price is checked against NSE and replaced with NSE's.</p><p>Last run: <b>${nse.matched ?? 0} of ${nse.checked ?? 0}</b> Yahoo closes matched NSE, <b>${nse.filled ?? 0}</b> bars came from NSE and <b>${corrected.length}</b> were corrected. A run is refused if fewer than 80% of stocks download, so a bad day never replaces a good one.</p><p>It is <b>end-of-day</b> data, not live prices. It updates once per trading day after NSE publishes its files (around 6–7 PM IST), and GitHub can start the run a few hours late. The header always shows when the data was fetched.</p>`],
    ['Does it read the news? Do headlines change the picks?', `<p>Yes, it reads them, and no, they never change the picks. Each run searches Google News for every matched company over the last 7 days and drops headlines that do not name the company. Each headline gets a rough tone tag from a word list (rises, rallies, falls, probe…) and event tags such as Results, Dividend, Corporate action or Regulatory. A headline that mentions results or a regulator is a reason to read closely before acting.</p><p>News does not change which stocks match or their order, because word-count tone has no proven edge. The rules and the track record decide; the headlines are context.</p>`],
    ['Is this a buy or sell recommendation?', '<p>No. It is an educational screener that lists stocks matching fixed, published rules. It is not registered with SEBI and gives no advice. The levels are where the rule would enter, be proven wrong, or take profit; they are not instructions.</p>'],
    ['When does it update?', `<p>On every NSE trading day after the close: the scan is scheduled for 7:07 PM IST, after NSE publishes its official files, with retries until about 11:30 PM. GitHub's free scheduler sometimes starts runs hours late; a day is only shown once NSE has published its official file for it, so a late run never shows half-finished intraday prices. Next scheduled scan: <b>${next.label}</b>.</p>`],
    ['Why do the backtest and the simulation disagree?', '<p>They answer different questions. The backtest replays the exact rule on that stock\'s past (often only 5–20 trades, so it is noisy). The simulation builds 10,000 futures from the stock\'s last year of daily moves, so it reflects recent volatility but ignores trends and news. When both are positive the evidence is stronger; when they disagree, be careful.</p>'],
    ['Does it work on my phone?', '<p>Yes. On a phone the tabs move to a bottom bar, tables turn into cards and charts resize. Text size, typeface, themes and motion can all be changed in display settings.</p>'],
    ['Where are my watchlist and settings stored?', '<p>Only in this browser (local storage). Nothing is sent anywhere and there is no account or tracking. Choosing a typeface other than System loads it from Google Fonts.</p>'],
  ].map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary>${q}</summary>${a}</details>`).join('');

  const algo = [
    ['Download', 'One threaded batch request to Yahoo Finance for 5 years of daily bars; missing stocks retried', `${tm.download ?? '–'} s, network-bound`],
    ['NSE verification', '8 official NSE files fetched in parallel; one pass per stock fills missing bars and checks the newest close', `${tm.nse ?? '–'} s`],
    ['Indicators', 'EMA 20/50/200, Wilder RSI(14) and ATR(14) as vectorised exponential smoothing (pandas)', 'O(n) per stock'],
    ['Setup detection', 'Each rule is a boolean vector over all bars; a setup is the AND of its rules', 'O(n) per stock'],
    ['Backtest', 'Only past signal bars, non-overlapping trades, one shared exit function for stop, target and time exit', 'O(signals × 20)'],
    ['Monte Carlo', '10,000 × 20 bootstrap in one NumPy array; exits found with vectorised argmax, no Python loops', 'a few ms per setup'],
    ['News', 'Google News searches run 8 at a time; relevance filter, word-list tone and event tags', `${tm.news ?? '–'} s`],
    ['Track record', 'Each recorded match graded once on the bars after it, rescaled so later splits cannot break it', 'O(matches × 20)'],
    ['Your browser', 'The same simulation in JavaScript with seeded random numbers, so a trade always shows the same odds', `<button class="btn small" type="button" id="bench">Measure on this device</button> <span id="bench-out" class="muted"></span>`],
  ];
  $('#g-algo-table tbody').innerHTML = algo.map(([a, b, c]) => `<tr><td class="span2" data-label="Step"><b>${a}</b></td><td class="span2" data-label="Method">${b}</td><td class="span2" data-label="Cost">${c}</td></tr>`).join('');
  fitTable($('#g-algo-table').closest('.table-wrap'));
  renderHow();
}

function renderHow() {
  const r = S.rules;
  $('#how').innerHTML = `<ul>
    <li><b>Universe:</b> Nifty 500 stocks with average daily turnover above ₹${r.minTurnoverCr} crore.</li>
    <li><b>Trend pullback:</b> close above the 200-day EMA, 20-day EMA above the 50-day EMA, and RSI(14) crossing back above 40.</li>
    <li><b>Breakout:</b> close above the highest high of the previous 55 days, on volume above 1.5× its 20-day average.</li>
    <li><b>Levels:</b> reference entry at the close, invalidation ${r.stopATR}×ATR(14) below it, target ${r.targetATR}×ATR above it, and a time exit after ${r.maxDays} trading days. A day touching both counts as invalidated; a gap through a level fills at the open.</li>
    <li><b>Results</b> are in R, where 1R is the distance from entry to invalidation. A flat ${(r.cost * 100).toFixed(2)}% round-trip cost is deducted.</li>
    <li><b>Simulation:</b> ${r.paths.toLocaleString('en-IN')} paths of ${r.maxDays} days, each day drawn at random from the stock's last ${r.lookback} daily bars.</li>
    <li><b>Backtest:</b> every past, non-overlapping occurrence of the same setup on the same stock over 5 years.</li>
    <li><b>Track record:</b> every match is saved on the day it appears and graded on the bars that follow.</li>
  </ul>`;
}

async function bench() {
  const out = $('#bench-out');
  out.textContent = 'Running…';
  const sym = S.matches[0]?.sym || M[0].sym;
  const bars = await loadBars(sym), close = bars.at(-1)[4], a = Sim.atr(bars);
  await new Promise((r) => setTimeout(r, 30));
  const t0 = performance.now();
  Sim.simulate(bars, close, close - 2 * a, close + 3 * a, S.rules, { random: Math.random });
  out.textContent = `${S.rules.paths.toLocaleString('en-IN')} paths in ${Math.round(performance.now() - t0)} ms`;
}

/* ---------- command palette ---------- */
const pal = { items: [], sel: 0 };
function paletteItems(q) {
  q = q.trim().toLowerCase();
  const out = [];
  const add = (group, list) => { if (list.length) out.push({ group }, ...list); };
  const stockItem = (r) => ({ icon: 'market', label: r.sym, sub: `${r.name} · ₹${inr(r.close)} · ${signed(r.d1)}`, run: () => goStock(r.sym) });
  const actions = [
    ...TABS.map((t) => ({ icon: TAB_ICON[t], label: `Go to ${TAB_NAME[t]}`, run: () => showTab(t) })),
    { icon: 'db', label: 'Data status: when and how the data was fetched', run: () => goGuide('data') },
    { icon: 'sparkles', label: 'How to start', run: () => goGuide('start') },
    { icon: 'gear', label: 'Open display settings', run: openSettings },
    { icon: 'download', label: "Export today's setups as CSV", run: exportCsv },
    { icon: 'keys', label: 'Keyboard shortcuts', run: () => $('#keys').showModal() },
    { icon: 'type', label: 'Text: larger', run: () => setText(prefs.text + 10, true) },
    { icon: 'type', label: 'Text: smaller', run: () => setText(prefs.text - 10, true) },
    { icon: 'type', label: 'Text: default size', run: () => setText(100, true) },
    ...Object.entries(THEME_NAMES).map(([k, v]) => ({ icon: 'theme', label: `Theme: ${v}`, run: () => setPref('theme', k) })),
    ...Object.entries(FONTS).map(([k, v]) => ({ icon: 'type', label: `Typeface: ${v[0]}`, run: () => setPref('font', k) })),
  ];
  if (!q) {
    add("Today's setups", S.matches.map((m, i) => ({ icon: 'today', label: m.sym, sub: `${m.setup} · ${pct(m.mc.pTarget)} target first`, run: () => { showTab('today', { hash: false }); openDetail(i); } })));
    add('Watchlist', [...watch].filter((s) => bySym.has(s)).map((s) => stockItem(bySym.get(s))));
    add('Actions', actions.slice(0, 9));
    return out;
  }
  const score = (r) => (r.sym.toLowerCase().startsWith(q) ? 3 : r.sym.toLowerCase().includes(q) ? 2 : r.name.toLowerCase().includes(q) ? 1 : 0);
  add('Stocks', M.map((r) => [score(r), r]).filter(([s]) => s).sort((a, b) => b[0] - a[0] || a[1].sym.localeCompare(b[1].sym)).slice(0, 12).map(([, r]) => stockItem(r)));
  add('Sectors', [...new Set(M.map((r) => r.industry))].filter((s) => s.toLowerCase().includes(q)).map((s) => ({
    icon: 'market', label: s, sub: 'sector in the Market tab', run: () => { showTab('market'); st.market.sector = s; renderMarket(); $('#m-title').scrollIntoView({ block: 'start' }); },
  })));
  add('Actions', actions.filter((a) => a.label.toLowerCase().includes(q)).slice(0, 10));
  return out;
}

function renderPalette() {
  pal.items = paletteItems($('#pal-q').value);
  const options = pal.items.filter((x) => !x.group);
  pal.sel = Math.min(pal.sel, Math.max(0, options.length - 1));
  let k = -1;
  $('#pal-list').innerHTML = pal.items.map((it) => {
    if (it.group) return `<li class="group" role="presentation">${esc(it.group)}</li>`;
    k++;
    return `<li role="option" id="pal-${k}" data-k="${k}" aria-selected="${k === pal.sel}">${icon(it.icon)}<span><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span><span class="kind">${k === pal.sel ? '↵' : ''}</span></li>`;
  }).join('') || '<li class="group" role="presentation">No matches</li>';
  $('#pal-q').setAttribute('aria-activedescendant', options.length ? `pal-${pal.sel}` : '');
  $(`#pal-${pal.sel}`)?.scrollIntoView({ block: 'nearest' });
}
function openPalette() {
  if (!S) return;
  $('#pal-q').value = '';
  pal.sel = 0;
  renderPalette();
  $('#palette').showModal();
  $('#pal-q').focus();
}
function runPalette(k) {
  const it = pal.items.filter((x) => !x.group)[k];
  if (!it) return;
  $('#palette').close();
  it.run();
}
$('#pal-q').addEventListener('input', () => { pal.sel = 0; renderPalette(); });
$('#pal-q').addEventListener('keydown', (e) => {
  const n = pal.items.filter((x) => !x.group).length;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    pal.sel = (pal.sel + (e.key === 'ArrowDown' ? 1 : -1) + n) % Math.max(1, n);
    renderPalette();
  } else if (e.key === 'Enter') { e.preventDefault(); runPalette(pal.sel); }
});
$('#pal-list').addEventListener('click', (e) => { const li = e.target.closest('[data-k]'); if (li) runPalette(+li.dataset.k); });
$('#pal-list').addEventListener('pointermove', (e) => {
  const li = e.target.closest('[data-k]');
  if (li && +li.dataset.k !== pal.sel) { pal.sel = +li.dataset.k; $$('#pal-list [data-k]').forEach((x) => x.setAttribute('aria-selected', String(x === li))); }
});
$('#palette').addEventListener('click', (e) => { if (e.target === $('#palette')) $('#palette').close(); });
$('#btn-palette').addEventListener('click', openPalette);

/* ---------- watchlist ---------- */
function syncStars() {
  for (const b of $$('[data-star]')) {
    const sym = b.dataset.star, on = watch.has(sym);
    b.setAttribute('aria-pressed', String(on));
    if (b.id === 'd-star') {
      b.innerHTML = `${icon(on ? 'star-on' : 'star')} ${on ? 'Watching' : 'Watch'}`;
      b.title = 'Watchlist (W)';
    } else {
      b.setAttribute('aria-label', `${on ? 'Remove' : 'Add'} ${sym} ${on ? 'from' : 'to'} watchlist`);
      $('use', b).setAttribute('href', `#i-star${on ? '-on' : ''}`);
    }
  }
}
function toggleWatch(sym) {
  const on = !watch.has(sym);
  on ? watch.add(sym) : watch.delete(sym);
  saveWatch();
  syncStars();
  if (st.today.watch) renderToday();
  if (st.market.watch) renderMarketTable();
  toast(on ? `${sym} added to your watchlist` : `${sym} removed from your watchlist`);
}

/* ---------- settings panel ---------- */
const SETTING_KEYS = ['theme', 'accent', 'bg', 'cards', 'radius', 'font', 'lh', 'ls', 'weight', 'density', 'width', 'updown', 'motion'];
function syncSettings() {
  const f = $('#set-form').elements;
  for (const k of SETTING_KEYS) if (f[k]) f[k].value = prefs[k];
  $('#set-size').value = prefs.text;
  $('#set-size-out').textContent = prefs.text + '%';
}
function openSettings() { loadAllFonts(); syncSettings(); $('#settings').showModal(); }
$('#settings').addEventListener('change', (e) => {
  const { name, value } = e.target;
  if (SETTING_KEYS.includes(name)) { name === 'theme' || name === 'accent' ? setPref(name, value, false) : (prefs[name] = value, applyPrefs()); }
});
$('#set-size').addEventListener('input', (e) => setText(+e.target.value));
$$('[data-size]').forEach((b) => b.addEventListener('click', () => setText(prefs.text + +b.dataset.size)));
$('#set-reset').addEventListener('click', () => { Object.assign(prefs, DISPLAY); applyPrefs(); syncSettings(); toast('Display settings reset'); });
$('#settings').addEventListener('click', (e) => { if (e.target === $('#settings')) $('#settings').close(); });
$('#btn-settings').addEventListener('click', openSettings);
$('#btn-theme').addEventListener('click', (e) => cycle('theme', ['light', 'dark', 'midnight', 'ocean', 'forest', 'sunset', 'graphite', 'paper', 'rose', 'arctic', 'contrast'], e));
$('#btn-keys').addEventListener('click', () => $('#keys').showModal());

/* ---------- events ---------- */
document.addEventListener('click', (e) => {
  const star = e.target.closest('[data-star]');
  if (star) { toggleWatch(star.dataset.star); return; }
  const ov = e.target.closest('[data-overlay]');
  if (ov) {
    prefs.overlays[ov.dataset.overlay] = !prefs.overlays[ov.dataset.overlay];
    savePrefs();
    renderOverlayToggles();
    for (const id of ['d-chart', 'c-chart']) if (isShown(document.getElementById(id))) redraws.get(id)?.();
    return;
  }
  const pick = e.target.closest('[data-pick]');
  if (pick) { goStock(pick.dataset.pick); return; }
  const go = e.target.closest('[data-go]');
  if (go) { showTab(go.dataset.go); return; }
  if (e.target.closest('#bench')) { bench(); return; }
  const sec = e.target.closest('[data-sector]');
  if (sec) {
    st.market.sector = st.market.sector === sec.dataset.sector ? '' : sec.dataset.sector;
    st.market.all = false;
    $$('#m-heat .sector').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sector === st.market.sector)));
    renderMarketTable();
    if (st.market.sector) $('#m-title').scrollIntoView({ block: 'start' });
    return;
  }
  // In-page links (#today, #guide/data …) work even when the hash is already the same.
  const a = e.target.closest('a[href^="#"]');
  if (a && S && TABS.includes(a.getAttribute('href').slice(1).split('/')[0])) {
    e.preventDefault();
    history.pushState(null, '', a.getAttribute('href'));
    route();
  }
});

const rowAction = (tbody, fn) => {
  tbody.addEventListener('click', (e) => { const r = e.target.closest('tr'); if (r && !e.target.closest('button') && (r.dataset.i != null || r.dataset.sym)) fn(r); });
  tbody.addEventListener('keydown', (e) => { const r = e.target.closest('tr'); if (r && e.target === r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fn(r); } });
};
rowAction($('#t-today tbody'), (r) => openDetail(+r.dataset.i));
rowAction($('#t-market tbody'), (r) => r.dataset.sym && goCheck(r.dataset.sym));

$('#q-today').addEventListener('input', (e) => { st.today.q = e.target.value; renderToday(); });
$('#f-sector').addEventListener('change', (e) => { st.today.sector = e.target.value; renderToday(); });
$('#f-thin').addEventListener('change', (e) => { st.today.thin = e.target.checked; renderToday(); });
$('#f-watch-today').addEventListener('change', (e) => { st.today.watch = e.target.checked; renderToday(); });
$('#f-setup').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  st.today.setup = b.dataset.v;
  $$('#f-setup button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderToday();
});
$('#btn-csv').addEventListener('click', exportCsv);
$('#d-close').addEventListener('click', closeDetail);
$('#d-link').addEventListener('click', copyLink);
$('#d-check').addEventListener('click', () => { const m = S.matches[st.today.sel]; if (m) { showTab('check'); pickStock(m.sym, m); } });
$('#start-ok').addEventListener('click', () => { localStorage.setItem('introSeen', '1'); $('#start').hidden = true; });

$('#m-period').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  prefs.period = b.dataset.v;
  st.market.sort = prefs.period;
  st.market.dir = -1;
  savePrefs();
  renderMarket();
});
$('#q-market').addEventListener('input', (e) => { st.market.q = e.target.value; renderMarketTable(); });
$('#f-watch-market').addEventListener('change', (e) => { st.market.watch = e.target.checked; renderMarketTable(); });
$('#m-clear').addEventListener('click', () => { st.market.sector = ''; renderMarket(); });
$('#m-more').addEventListener('click', () => { st.market.all = !st.market.all; renderMarketTable(); });

$('#f-outcome').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { st.track.outcome = b.dataset.v; renderTrackTable(); } });

$('#check-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const sym = field('c-sym').value.trim().toUpperCase();
  if (sym && sym !== chk.sym) pickStock(sym);
  else runCheck();
});
field('c-sym').addEventListener('change', (e) => { const s = e.target.value.trim().toUpperCase(); if (s && s !== chk.sym) pickStock(s); });
['c-entry', 'c-stop', 'c-target'].forEach((id) => field(id).addEventListener('input', updatePct));
$('#c-link').addEventListener('click', copyLink);

bindSort($('#t-today'), st.today, renderToday);
bindSort($('#t-market'), st.market, renderMarketTable);

/* ---------- keyboard ---------- */
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#palette').open ? $('#palette').close() : openPalette(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (e.key === 'Escape') {
    if (typing) { e.target.blur(); return; }
    if (!$('dialog[open]') && !$('#detail').hidden && !$('#today').hidden) closeDetail();
    return;
  }
  if (typing || $('dialog[open]')) return;
  const k = e.key;
  if (k >= '1' && k <= '5') showTab(TABS[+k - 1]);
  else if (k === '/') { const box = { today: $('#q-today'), market: $('#q-market'), check: field('c-sym') }[currentTab()]; box ? box.focus() : openPalette(); }
  else if (k === 't' || k === 'T') cycle('theme', ['light', 'dark', 'midnight', 'ocean', 'forest', 'sunset', 'graphite', 'paper', 'rose', 'arctic', 'contrast']);
  else if (k === 'f' || k === 'F') cycle('font', Object.keys(FONTS));
  else if (k === '+' || k === '=') setText(prefs.text + 10, true);
  else if (k === '-' || k === '_') setText(prefs.text - 10, true);
  else if (k === '0') setText(100, true);
  else if (k === 's' || k === 'S') openSettings();
  else if (k === '?') $('#keys').showModal();
  else if (k === 'j' || k === 'k') moveSel(k === 'j' ? 1 : -1);
  else if ((k === 'w' || k === 'W') && detailSym && !$('#detail').hidden) toggleWatch(detailSym);
  else return;
  e.preventDefault();
});

/* ---------- boot ---------- */
// Sticky offsets follow the real header height (it changes with text size, and on phones).
new ResizeObserver(([e]) => document.documentElement.style.setProperty('--header-h', Math.round(e.target.getBoundingClientRect().height) + 'px')).observe($('.top'));
$$('.table-wrap').forEach((w) => $('table.cards', w) && tableObserver.observe(w));
applyPrefs();
field('c-capital').value = prefs.capital;
field('c-risk').value = prefs.risk;
Promise.all([load('data/setups.json'), load('data/market.json'), load('data/track.json')])
  .then(([s, m, t]) => {
    S = s; M = m; T = t;
    for (const r of M) bySym.set(r.sym, r);
    const sectors = [...new Set(S.matches.map((x) => x.industry))].sort();
    $('#f-sector').insertAdjacentHTML('beforeend', sectors.map((x) => `<option>${esc(x)}</option>`).join(''));
    $('#stocks').innerHTML = M.map((r) => `<option value="${esc(r.sym)}">${esc(r.name)}</option>`).join('');
    $('#start').hidden = !!localStorage.getItem('introSeen');
    renderStatus();
    renderHero();
    renderTicker();
    renderTodayKpis();
    renderToday();
    renderMarket();
    renderTrack();
    renderGuide();
    renderSuggest();
    document.documentElement.removeAttribute('data-loading');
    route();
  })
  .catch((e) => {
    console.error(e);
    document.documentElement.removeAttribute('data-loading');
    const el = $('#load-error');
    el.hidden = false;
    el.textContent = `Could not load the latest scan (${e.message}). Please reload the page.`;
    $('#status').innerHTML = '<span class="chip bad">Data unavailable</span>';
  });
