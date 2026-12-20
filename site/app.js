'use strict';
/* =========================================================================
   NSE Swing Screener: page logic.
   Data: data/version.json names the current build, and every data file carries that build id; the page only ever
   shows files whose ids match (see the loader in index.html).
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
const money = (v) => (v == null ? '–' : (v > 0 ? '+' : '') + rupees(v)); // signed rupees, whole
const FUND_LABEL = { sales: 'Sales growth', profit: 'Profit growth', recent: 'Last 12 months', debt: 'Debt to equity', cover: 'Interest cover', cash: 'Operating cash flow', roe: 'Return on equity', pe: 'Price to earnings' };
const FUND_MARK = { pass: ['check', 'pos', 'passes'], fail: ['x', 'neg', 'fails'], skip: ['', 'muted', 'does not apply'], none: ['', 'muted', 'figure missing'] };
const fundBadge = (f) => (f ? `<span class="fbadge ${f.ok ? 'ok' : 'no'}" title="${f.ok ? 'Passes every fundamental check' : 'Fails at least one fundamental check'}">${f.ok ? icon('check') : ''}Fundamentals ${f.passed}/${f.of}</span>` : '');
function fundList(f) {
  if (!f?.checks?.length) return `<p class="muted small">${esc(f?.note || 'No figures available')}: this stock cannot pass step 1.</p>`;
  const rules = S.rules.fund || {};
  return `<ul class="fund">${f.checks.map(([k, s, v]) => { const [ic, cls, word] = FUND_MARK[s];
    return `<li class="${cls}" title="${esc(rules[k] || '')}: ${word}"><span class="fmark">${ic ? icon(ic) : s === 'skip' ? '–' : '?'}</span><span>${FUND_LABEL[k] || esc(k)}</span><b>${esc(v)}</b></li>`; }).join('')}</ul>
    <p class="small muted">${f.ok ? 'Passes' : 'Fails'} ${f.ok ? 'every check that applies' : `${f.of - f.passed} of ${f.of} checks`}${f.fy ? ` · yearly figures to FY${f.fy.slice(2, 4)}` : ''}${f.steady ? ' · return on equity above 15% for 3 years running' : ''}.</p>`;
}
const pctPts = (v, d = 1) => (v == null ? '–' : sign(v) + Math.abs(v).toFixed(d) + '%'); // v already in %
let compactFmt = null; // created on first use: building it loads locale data, which is slow on phones
const compact = (v) => (compactFmt ||= new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 })).format(v);
const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const round2 = (v) => Math.round(v * 100) / 100;
const px = (v) => inr(v, v >= 10000 ? 0 : 2); // compact prices for small boxes: no paise above ₹10,000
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
const load = (p) => fetch(p).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${p.split('?')[0]} (${r.status})`))));
const OUTCOME = { target: 'Target', stop: 'Invalidated', time: 'Time exit', open: 'Open' };
const PERIOD = { d1: '1 day', w1: '1 week', m1: '1 month', y1: '1 year' };
const TABS = ['today', 'market', 'long', 'check', 'track', 'compare', 'ipo', 'guide'];
const TAB_NAME = { today: "Today's setups", market: 'Market', long: 'Long term', check: 'Check a trade', track: 'Past picks', compare: 'Returns vs Nifty', ipo: 'IPOs', guide: 'Guide' };
const TAB_ICON = { today: 'today', market: 'market', long: 'trend', check: 'flask', track: 'check', compare: 'trend', ipo: 'sparkles', guide: 'book' };
const PAGE_BUILD = document.querySelector('meta[name="build"]')?.content || '__BUILD__';

let S, M, T; // setups.json, market.json, track.json
const bySym = new Map();
const ver = { build: null, app: null, checked: 0 }; // the data build on screen
const barsCache = new Map(); // rows of [date, open, high, low, close, volume, ema20, ema50, ema200]
const loadBars = (sym) => {
  if (!barsCache.has(sym)) {
    const q = ver.build ? `?v=${encodeURIComponent(ver.build)}` : '';
    barsCache.set(sym, load(`data/px/${encodeURIComponent(sym)}.json${q}`).catch((e) => { barsCache.delete(sym); throw e; }));
  }
  return barsCache.get(sym);
};

// Files only some sections need, loaded the first time they are opened, always for the build on screen.
const extraCache = new Map();
const loadExtra = (name) => {
  const key = `${name}@${ver.build}`;
  if (!extraCache.has(key)) {
    const q = ver.build ? `?v=${encodeURIComponent(ver.build)}` : '';
    extraCache.set(key, load(`data/${name}.json${q}`).catch((e) => { extraCache.delete(key); throw e; }));
  }
  return extraCache.get(key);
};

function ago(iso) {
  const m = (Date.now() - new Date(iso)) / 6e4;
  if (m < 2) return 'just now';
  if (m < 60) return `${Math.round(m)} min ago`;
  return m < 36 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}
function setHash(h) { history.replaceState(null, '', '#' + h.split('/').map(encodeURIComponent).join('/')); }

// The latest weekday whose close NSE should have published by now (after 19:30 IST). Holidays are not known
// here, so the banner that uses it is worded as "due", never as an error.
function expectedDay() {
  const now = new Date(Date.now() + (330 + new Date().getTimezoneOffset()) * 6e4); // IST wall clock
  const d = new Date(now);
  if (now.getHours() * 60 + now.getMinutes() < 19 * 60 + 30) d.setDate(d.getDate() - 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ---------- display preferences ---------- */
const DISPLAY = {
  theme: 'system', accent: 'theme', bg: 'glow', cards: 'elevated', radius: 'rounded',
  font: 'system', text: 100, lh: 'normal', ls: 'normal', weight: 'regular',
  density: 'comfortable', width: 'standard', updown: 'gr', motion: 'auto',
};
const THEME_NAMES = { system: 'System', light: 'Light', dark: 'Dark', midnight: 'Midnight', ocean: 'Ocean', forest: 'Forest', sunset: 'Sunset', graphite: 'Graphite', paper: 'Paper', rose: 'Rose', arctic: 'Arctic', contrast: 'High contrast' };
const THEME_ORDER = ['light', 'dark', 'midnight', 'ocean', 'forest', 'sunset', 'graphite', 'paper', 'rose', 'arctic', 'contrast'];
const LIGHT_THEMES = new Set(['light', 'paper', 'rose', 'arctic']);
const FONTS = {
  system: ['System', null], inter: ['Inter', 'Inter:wght@400;500;600;700;800'], manrope: ['Manrope', 'Manrope:wght@400;500;600;700;800'],
  grotesk: ['Space Grotesk', 'Space+Grotesk:wght@400;500;600;700'], plex: ['IBM Plex Sans', 'IBM+Plex+Sans:wght@400;500;600;700'],
  nunito: ['Nunito', 'Nunito:wght@400;500;600;700;800'], serif: ['Source Serif', 'Source+Serif+4:wght@400;500;600;700;800'],
  lexend: ['Lexend', 'Lexend:wght@400;500;600;700;800'], atkinson: ['Atkinson Hyperlegible', 'Atkinson+Hyperlegible:wght@400;700'],
  mono: ['JetBrains Mono', 'JetBrains+Mono:wght@400;500;600;700;800'],
};
const readJSON = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const prefs = { ...DISPLAY, overlays: { e20: true, e50: true, e200: true, vol: true }, period: 'm1', capital: 100000, risk: 1, view: 'cards', ...readJSON('prefs', {}) };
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
    const b = e?.target?.closest?.('button')?.getBoundingClientRect();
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
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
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
// KPI numbers are written once. (An animated count-up changed text every frame, and each change forced a
// full-page layout: a measurable stutter on phones.)
const countUp = () => {};
const num = (n, fmt = 'int', extra = '') => `${FMT[fmt](n)}${extra}`;

/* ---------- charts: the library loads only when a chart is first needed ---------- */
let chartsLib = null;
function loadCharts() {
  if (window.LightweightCharts) return Promise.resolve(window.LightweightCharts);
  return chartsLib ||= new Promise((resolve, reject) => {
    const s = Object.assign(document.createElement('script'), { src: 'vendor/lightweight-charts.standalone.production.js' });
    s.onload = () => resolve(window.LightweightCharts);
    s.onerror = () => { chartsLib = null; reject(new Error('the chart library did not load')); };
    document.head.append(s);
  });
}
const charts = new Map(); // element id -> chart instance
const redraws = new Map(); // element id -> draw function
const isShown = (el) => !!el && el.isConnected && !el.closest('[hidden]') && !el.closest('dialog:not([open])');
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

async function makeChart(el) {
  const LC = await loadCharts();
  charts.get(el.id)?.remove();
  el.replaceChildren();
  const chart = LC.createChart(el, {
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

async function priceChart(el, bars, lv) {
  const up = cssVar('--up'), down = cssVar('--down'), ov = prefs.overlays;
  const chart = await makeChart(el);
  const LC = window.LightweightCharts;
  const candles = chart.addSeries(LC.CandlestickSeries, {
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
    const s = chart.addSeries(LC.LineSeries, { color: cssVar(col), lineWidth: 2, title, priceLineVisible: false, crosshairMarkerVisible: false });
    s.setData(bars.map((b) => ({ time: b[0], value: b[idx] })));
  }
  if (ov.vol && bars[0].length > 5) {
    const v = chart.addSeries(LC.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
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

/* ---------- simulation: runs in a background worker so the page never freezes ---------- */
let worker = null, workerSeq = 0;
const pendingSims = new Map();
function simulateAsync(bars, entry, stop, target, samples) {
  try {
    if (!worker) {
      worker = new Worker(`sim-worker.js?v=${PAGE_BUILD}`);
      worker.onmessage = (e) => { const p = pendingSims.get(e.data.id); pendingSims.delete(e.data.id); p?.resolve({ ...e.data.result, ms: e.data.ms }); };
      worker.onerror = () => { for (const p of pendingSims.values()) p.fallback(); pendingSims.clear(); worker = null; };
    }
    return new Promise((resolve) => {
      const id = ++workerSeq;
      const fallback = () => resolve(simulateHere(bars, entry, stop, target, samples));
      pendingSims.set(id, { resolve, fallback });
      worker.postMessage({ id, bars, entry, stop, target, rules: S.rules, samples });
    });
  } catch {
    return Promise.resolve(simulateHere(bars, entry, stop, target, samples));
  }
}
function simulateHere(bars, entry, stop, target, samples) {
  const t0 = performance.now();
  const r = Sim.simulate(bars, entry, stop, target, S.rules, { samples });
  return { ...r, ms: performance.now() - t0 };
}

/* ---------- small inline graphics ---------- */
function sparkline(values, wide = false) {
  const w = wide ? 300 : 96, h = wide ? 54 : 28, min = Math.min(...values), max = Math.max(...values);
  const x = (i) => ((i / (values.length - 1)) * (w - 4)).toFixed(1);
  const y = (v) => (h - 3 - ((v - min) / (max - min || 1)) * (h - 6)).toFixed(1);
  const last = values.at(-1), pts = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return `<svg class="spark ${last >= values[0] ? 'up' : 'down'}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Last 60 closes, ${signed(last / values[0] - 1)}">`
    + `<polygon class="area" points="0,${h} ${pts} ${x(values.length - 1)},${h}"/><polyline points="${pts}"/></svg>`;
}

// Donut of the simulated outcomes: target first, invalidated first, neither.
function ring(mc) {
  const t = mc.pTarget * 100, s = mc.pStop * 100, n = mc.pTime * 100;
  const seg = (cls, len, off) => (len > 1.2 ? `<circle class="${cls}" r="15.9155" cx="20" cy="20" stroke-dasharray="${(len - 1.2).toFixed(2)} ${(101.2 - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>` : '');
  return `<div class="ring ring-wrap" role="img" aria-label="Target first ${pct(mc.pTarget)}, invalidated first ${pct(mc.pStop)}, neither ${pct(mc.pTime)}">
    <svg viewBox="0 0 40 40"><circle class="r-bg" r="15.9155" cx="20" cy="20"/>${seg('r-t', t, 0)}${seg('r-s', s, t)}${seg('r-n', n, t + s)}</svg><b>${Math.round(t)}%</b></div>`;
}

function gauge(f, label) {
  const len = Math.PI * 80, off = len * (1 - Math.max(0, Math.min(1, f)));
  return `<div class="gauge"><svg viewBox="0 0 200 112" role="img" aria-label="${Math.round(f * 100)}% ${label}">
    <path class="track" d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke-width="18" stroke-linecap="round"/>
    <path class="val" d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke-width="18" stroke-linecap="round" stroke-dasharray="${len.toFixed(1)}" stroke-dashoffset="${motionOn() ? len.toFixed(1) : off.toFixed(1)}" data-off="${off.toFixed(1)}"/>
    <text x="100" y="98" text-anchor="middle">${Math.round(f * 100)}%</text></svg></div>`;
}
const settleGauges = (root) => requestAnimationFrame(() => requestAnimationFrame(() => $$('.gauge .val', root).forEach((p) => p.setAttribute('stroke-dashoffset', p.dataset.off))));

const oddsBar = (mc, cls = '') => `<div class="odds ${cls}" role="img" aria-label="Target first ${pct(mc.pTarget)}, invalidation first ${pct(mc.pStop)}, neither ${pct(mc.pTime)}">`
  + `<span class="o-t" style="flex:${mc.pTarget}"></span><span class="o-s" style="flex:${mc.pStop}"></span><span class="o-n" style="flex:${mc.pTime}"></span></div>`;

const oddsBlock = (mc) => `<div class="odds-block">${ring(mc)}
  <div class="legend">
    <span><i class="o-t"></i>Target first <b>${pct(mc.pTarget)}</b></span>
    <span><i class="o-s"></i>Invalidated first <b>${pct(mc.pStop)}</b></span>
    <span><i class="o-n"></i>Neither in ${S.rules.maxDays} days <b>${pct(mc.pTime)}</b></span>
  </div></div>
  <p class="small muted">Average simulated result <b class="${tone(mc.expR)}">${fmtR(mc.expR)}</b> after costs, over ${S.rules.paths.toLocaleString('en-IN')} paths.</p>`;

const kpi = (label, value, sub = '', extra = '', ic = '', cls = '') =>
  `<div class="kpi ${cls}"><div><span class="kpi-label">${ic ? icon(ic) : ''}${label}</span><b class="kpi-value">${value}</b>${sub ? `<span class="kpi-sub">${sub}</span>` : ''}${extra}</div></div>`;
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

function newsLine(m) {
  const n = m.news;
  if (!n || !n.items.length) return '<span class="newsline">No headlines this week</span>';
  return `<span class="newsline">${icon('news')} ${plural(n.items.length, 'headline')}${n.pos ? ` · <span class="pos">${n.pos}▲</span>` : ''}${n.neg ? ` · <span class="neg">${n.neg}▼</span>` : ''}${n.events.length ? ` · ${esc(n.events.join(', '))}` : ''}</span>`;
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

/* ---------- sections: each one is built the first time it is opened ---------- */
const tabs = $$('[role="tab"]');
const rendered = new Set();
const RENDER = {};
const currentTab = () => TABS.find((t) => !document.getElementById(t).hidden) || 'today';
function ensureRendered(id) {
  if (!S || rendered.has(id)) return;
  rendered.add(id);
  RENDER[id]();
}
function showTab(id, { hash = true, focus = false } = {}) {
  if (!TABS.includes(id)) id = 'today';
  if ($('#drawer').open && id !== 'today') $('#drawer').close();
  if (document.getElementById(id).hidden) scrollTo({ top: 0 });
  for (const t of tabs) {
    const on = t.dataset.tab === id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  }
  for (const p of $$('[role="tabpanel"]')) p.hidden = p.id !== id;
  $('#page-title').textContent = TAB_NAME[id];
  document.title = `${TAB_NAME[id]} · NSE Swing Screener`;
  if (hash) setHash(id);
  tipHide();
  ensureRendered(id);
  const panel = document.getElementById(id);
  for (const [cid, fn] of redraws) if (panel.contains(document.getElementById(cid))) fn();
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => showTab(t.dataset.tab));
  t.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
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

/* ---------- chrome: status, sidebar, ticker, freshness banner ---------- */
function renderChrome() {
  const verified = S.meta?.nse?.latest === S.barDate;
  const stale = Date.now() - new Date(S.generated) > 4 * 864e5;
  $('#status').innerHTML = [
    verified ? `<span class="chip good" title="Every price for ${fmtDay(S.barDate)} matches NSE's official end-of-day file">${icon('shield')}Verified with NSE · ${fmtShort(S.barDate)}</span>`
      : `<span class="chip bad" title="The latest prices could not be checked against NSE yet">${icon('info')}${fmtShort(S.barDate)} · not yet verified</span>`,
    `<span class="chip ${stale ? 'bad' : ''}" title="Updated ${istFull(S.generated)} IST">${icon('clock')}Updated ${ago(S.generated)}</span>`,
  ].join('');
  renderSideStatus();
  renderSideWatch();
  renderTicker();
  renderBanner();
  $('#count-today').textContent = S.matches.length || '';
}

function renderSideStatus() {
  if (!S) return;
  const verified = S.meta?.nse?.latest === S.barDate;
  const card = $('#side-status');
  card.className = 'status-card' + (verified ? '' : ' warn');
  card.innerHTML = `<div class="row1">${icon(verified ? 'shield' : 'info')}${verified ? 'Verified with NSE' : 'Not yet verified'}</div>
    <p>Data of ${fmtShort(S.barDate)} · updated ${istTime(S.generated)} IST (${ago(S.generated)})</p>
    <p>Checks for new data every 30 min${ver.checked ? ` · last check ${ago(new Date(ver.checked).toISOString())}` : ''}</p>
    <button class="btn small" type="button" data-action="update">${icon('refresh')} Check now</button>`;
}

function renderSideWatch() {
  const list = [...watch].map((s) => bySym.get(s)).filter(Boolean);
  $('#side-watch').innerHTML = list.length
    ? list.map((r) => `<li><button type="button" data-pick="${esc(r.sym)}"><span><b>${esc(r.sym)}</b></span><span class="${tone(r.d1)}">${signed(r.d1)}</span></button></li>`).join('')
    : '<li class="empty-note">Star a stock to keep it here.</li>';
}

function renderTicker() {
  const movers = M.filter((x) => x.d1 != null).sort((a, b) => Math.abs(b.d1) - Math.abs(a.d1)).slice(0, 16).sort((a, b) => b.d1 - a.d1);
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
// Pause the ticker while it is scrolled out of view: no work for frames nobody sees.
new IntersectionObserver(([e]) => $('#ticker').classList.toggle('paused', !e.isIntersecting)).observe($('#ticker'));

function renderBanner() {
  const expect = expectedDay(), el = $('#fresh');
  el.hidden = !(expect > S.barDate);
  if (!el.hidden) {
    el.innerHTML = `<div>${icon('clock')}<span>NSE's closing prices for <b>${fmtShort(expect)}</b> are due (it publishes them around 6–7 PM IST). This page updates itself within about 30 minutes of that; until then it shows ${fmtShort(S.barDate)}. If ${fmtShort(expect)} was an NSE holiday, there is nothing new.</span><button class="btn small" type="button" data-action="update">${icon('refresh')} Check now</button></div>`;
  }
}

/* ---------- today's setups ---------- */
const st = {
  today: { sort: 'expR', dir: -1, setup: '', sector: '', q: '', thin: false, fund: false, watch: false, sel: null },
  market: { sort: prefs.period, dir: -1, sector: '', q: '', watch: false, all: false },
  track: { outcome: '', all: false, date: null, amount: Math.max(1000, +localStorage.getItem('pickAmount') || 10000) },
  long: { all: false },
  compare: { date: null },
};
const TODAY_SORT = { sym: (m) => m.sym, pTarget: (m) => m.mc.pTarget, expR: (m) => m.mc.expR, avgR: (m) => m.bt.avgR, news: (m) => m.news?.items.length ?? 0 };

function todayRows() {
  const t = st.today, q = t.q.trim().toLowerCase();
  return S.matches
    .filter((m) => (!t.setup || m.setup === t.setup) && (!t.sector || m.industry === t.sector) && (!t.thin || !m.thin) && (!t.fund || m.fund?.ok)
      && (!t.watch || watch.has(m.sym)) && (!q || `${m.sym} ${m.name} ${m.industry}`.toLowerCase().includes(q)))
    .sort(cmp(TODAY_SORT[t.sort], t.dir));
}

RENDER.today = () => {
  const n = S.matches.length, verified = S.meta?.nse?.latest === S.barDate;
  $('#today-head').innerHTML = `
    <div>
      <p class="eyebrow">${fmtLong(S.barDate)} · NSE close</p>
      <h2>${n ? `<span class="grad">${plural(n, 'swing setup')}</span> matched` : 'No setups matched'}</h2>
      <p class="lead">${n ? 'Each comes with a 5-year backtest on the same stock, 10,000 simulated futures and the latest headlines.' : 'Quiet days are normal. Explore the market, or test any stock in the simulator.'} ${M.length} Nifty 750 stocks scanned.</p>
      <div class="pills">
        <a class="pill ${verified ? 'ok' : 'warn'}" href="#guide/data">${icon('shield')} ${verified ? 'Prices verified with NSE' : 'Latest prices not yet verified'}</a>
        <span class="pill">${icon('clock')} Updated ${istTime(S.generated)} IST · ${ago(S.generated)}</span>
        <span class="pill">${icon('news')} ${S.meta?.news?.headlines ?? 0} headlines checked</span>
      </div>
    </div>
    <div class="pagehead-actions">
      <a class="btn primary" href="#guide/start">${icon('sparkles')} How to start</a>
      <button class="btn" type="button" data-go="check">${icon('flask')} Test any trade</button>
    </div>`;
  $('#start').hidden = !!localStorage.getItem('introSeen');
  renderTodayKpis();
  syncTodayControls();
  // Let the header and summary paint first; the cards follow on the next frame.
  requestAnimationFrame(() => setTimeout(() => { renderPicks(); renderTodayList(); markSelected(); }, 0));
};

function renderTodayKpis() {
  const ms = S.matches, n = ms.length, r = S.regime;
  const pb = ms.filter((m) => m.setup === 'Trend pullback').length;
  const best = [...ms].sort((a, b) => b.mc.pTarget - a.mc.pTarget)[0];
  const positive = ms.filter((m) => m.mc.expR > 0).length;
  const f = M.filter((x) => x.a200).length / M.length;
  $('#today-kpis').innerHTML = [
    kpi('Setups matched', num(n), n ? `${plural(n - pb, 'breakout')} · ${plural(pb, 'pullback')}` : 'quiet day', '', 'today'),
    kpi('Best simulated odds', best ? num(best.mc.pTarget, 'pct') : '–', best ? `${esc(best.sym)} reaches its target first` : 'no setups today', best ? oddsBar(best.mc) : '', 'flask'),
    kpi('Positive expectancy', `${num(positive)}<small> of ${n}</small>`, 'average simulated result above 0R', '', 'trend'),
    `<div class="kpi gauge-kpi">${gauge(f, 'of Nifty 750 stocks above their 200-day EMA')}<div><span class="kpi-label">${icon('market')}Market breadth</span><b class="kpi-value">${r ? inr(r.nifty) : '–'}</b><span class="kpi-sub">Nifty 50 <span class="${tone(r?.d1)}">${signed(r?.d1, 2)}</span> · ${pct(f)} of stocks above 200-day EMA</span></div></div>`,
  ].join('');
  countUp($('#today-kpis'));
  settleGauges($('#today-kpis'));
}

function setupCard(m, rank = 0) {
  const i = S.matches.indexOf(m), rr = (m.target - m.entry) / (m.entry - m.stop);
  return `<div class="scard${rank ? ' feature' : ''}" data-i="${i}" aria-current="${st.today.sel === i}">
    ${rank ? `<span class="rank">#${rank}</span>` : ''}
    <div class="scard-top">
      <div><strong><button type="button" class="scard-open" data-open="${i}">${esc(m.sym)}</button></strong> <span class="tag">${esc(m.setup)}</span>${m.thin ? thinBadge() : ''}${m.top ? `<span class="tag top-tag">Top ${m.top}</span>` : ''}<small>${esc(m.name)} · ${esc(m.industry)}</small>${fundBadge(m.fund)}</div>
      ${starBtn(m.sym)}
    </div>
    ${sparkline(m.spark, true)}
    <div class="scard-mid">${ring(m.mc)}
      <div class="stats">
        <div><span>Expected</span><b class="${tone(m.mc.expR)}">${fmtR(m.mc.expR)}</b></div>
        <div><span>Backtest</span><b class="${tone(m.bt.avgR)}">${fmtR(m.bt.avgR)}</b><small>${m.bt.n ? `${pct(m.bt.win)} of ${m.bt.n}` : 'no history'}</small></div>
        <div><span>Reward : risk</span><b>${rr.toFixed(1)} : 1</b></div>
        <div><span>RSI</span><b>${m.rsi}</b></div>
      </div>
    </div>
    <div class="lv"><div class="l-entry"><span>Entry</span><b>${px(m.entry)}</b></div><div class="l-stop"><span>Stop ${signed(m.stop / m.entry - 1)}</span><b>${px(m.stop)}</b></div><div class="l-target"><span>Target ${signed(m.target / m.entry - 1)}</span><b>${px(m.target)}</b></div></div>
    <div class="scard-foot">${newsLine(m)}</div>
  </div>`;
}

function renderPicks() {
  const picks = S.matches.filter((m) => m.top).sort((a, b) => a.top - b.top), r = S.top || { matches: 0, fund: 0, edge: 0, flagged: [] };
  $('#top-title').textContent = picks.length ? `Today's top ${picks.length}` : "Today's top 5";
  const why = `Step 1: of ${plural(r.matches, 'setup')} that matched, <b>${r.fund}</b> passed every fundamental check. Step 2: <b>${r.edge}</b> of those had a positive simulated result${r.flagged.length ? `, and ${r.flagged.map(esc).join(', ')} had a regulator headline this week so ${r.flagged.length > 1 ? 'were' : 'was'} left out` : ''}.`;
  $('#top-how').innerHTML = picks.length < (S.rules.topN || 5)
    ? `${why} So ${picks.length ? `only ${plural(picks.length, 'stock')} made it` : 'no stock made it'} today; the list is never filled with weaker names.`
    : `${why} The best five by simulated result are shown.`;
  $('#picks').innerHTML = picks.map(topCard).join('') || '<p class="empty">No setup passed both steps today. That is normal; check again after the next close.</p>';
}

function topCard(m) {
  const i = S.matches.indexOf(m), risk = m.entry - m.stop, rr = (m.target - m.entry) / risk, rrLow = (m.target - m.zoneLow) / (m.zoneLow - m.stop);
  const qty = prefs.capital > 0 ? Math.max(0, Math.min(Math.floor((prefs.capital * prefs.risk) / 100 / risk), Math.floor(prefs.capital / m.entry))) : 0;
  return `<article class="tcard" data-i="${i}" aria-current="${st.today.sel === i}">
    <header class="tcard-top">
      <span class="rank">#${m.top}</span>
      <div><strong><button type="button" class="scard-open" data-open="${i}">${esc(m.sym)}</button></strong> <span class="tag">${esc(m.setup)}</span>${m.thin ? thinBadge() : ''}<small>${esc(m.name)} · ${esc(m.industry)}</small></div>
      ${starBtn(m.sym)}
    </header>
    <div class="tcard-body">
      <section><h4>1 · Fundamentals</h4>${fundList(m.fund)}</section>
      <section><h4>2 · Technicals and levels</h4>
        <dl class="plan">
          <div><dt>Suggested on</dt><dd>${fmtDay(S.barDate)}</dd></div>
          <div><dt>Entry zone</dt><dd>₹${px(m.zoneLow)} – ₹${px(m.entry)}</dd></div>
          <div class="l-stop"><dt>Stop loss</dt><dd>₹${px(m.stop)} <small class="neg">${signed(m.stop / m.entry - 1)}</small></dd></div>
          <div class="l-target"><dt>Target</dt><dd>₹${px(m.target)} <small class="pos">${signed(m.target / m.entry - 1)}</small></dd></div>
          <div><dt>Reward : risk</dt><dd>${rr.toFixed(1)} – ${rrLow.toFixed(1)} : 1</dd></div>
          <div><dt>Simulated odds</dt><dd>${pct(m.mc.pTarget)} target first <small>· expected ${fmtR(m.mc.expR)}</small></dd></div>
          <div><dt>Size at ${prefs.risk}% risk</dt><dd>${qty ? `${num(qty)} shares` : '–'} <small>of ${rupees(prefs.capital)}; change it in Simulate</small></dd></div>
          <div><dt>Time limit</dt><dd>${S.rules.maxDays} trading days</dd></div>
        </dl>
        <ul class="why-mini">${m.why.map(([rule, val]) => `<li>${icon('check')}${esc(rule)} <b>${esc(val)}</b></li>`).join('')}</ul>
      </section>
    </div>
    <div class="scard-foot">${newsLine(m)}</div>
  </article>`;
}

function rowToday(m) {
  const i = S.matches.indexOf(m);
  return `<tr class="clickable" data-i="${i}" tabindex="0" aria-current="${st.today.sel === i}">
    <td class="star-cell">${starBtn(m.sym)}</td>
    <td class="span2"><strong>${esc(m.sym)}</strong><small>${esc(m.name)}</small></td>
    <td><span class="tag">${esc(m.setup)}</span>${m.thin ? thinBadge() : ''}${fundBadge(m.fund)}${newsLine(m)}</td>
    <td>${sparkline(m.spark)}</td>
    <td class="n">${inr(m.entry)}</td>
    <td class="n">${inr(m.stop)}<small>${signed(m.stop / m.entry - 1)}</small></td>
    <td class="n">${inr(m.target)}<small>${signed(m.target / m.entry - 1)}</small></td>
    <td><div class="odds-cell"><b>${pct(m.mc.pTarget)}</b>${oddsBar(m.mc)}</div></td>
    <td class="n ${tone(m.mc.expR)}">${fmtR(m.mc.expR)}</td>
    <td class="n"><span class="${tone(m.bt.avgR)}">${fmtR(m.bt.avgR)}</span><small>${m.bt.n ? `${pct(m.bt.win)} of ${m.bt.n} positive` : 'no history'}</small></td>
  </tr>`;
}

function syncTodayControls() {
  $('#f-sort').value = st.today.sort;
  $$('#f-view button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === prefs.view)));
}

function renderTodayList() {
  const rows = todayRows(), cards = prefs.view !== 'table';
  $('#today-cards').hidden = !cards || !rows.length;
  $('#today-table').hidden = cards || !rows.length;
  if (cards) renderCardsInBatches(rows);
  else {
    $('#t-today tbody').innerHTML = rows.map(rowToday).join('');
    markSort($('#t-today'), st.today);
  }
  const empty = $('#today-empty');
  empty.hidden = rows.length > 0;
  empty.textContent = S.matches.length
    ? 'No setups match these filters.'
    : `No Nifty 750 stock matched either setup on ${fmtShort(S.barDate)}. Quiet days are normal; the Market section still shows what moved.`;
}

// The first cards paint at once; the rest are added in small batches when the browser is idle, so the page
// becomes visible and responsive before every card is built.
let cardJob = 0;
function renderCardsInBatches(rows) {
  const box = $('#today-cards'), job = ++cardJob, first = 8, size = 8;
  box.innerHTML = rows.slice(0, first).map((m) => setupCard(m)).join('');
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 32));
  const more = (from) => idle(() => {
    if (job !== cardJob || from >= rows.length) return;
    box.insertAdjacentHTML('beforeend', rows.slice(from, from + size).map((m) => setupCard(m)).join(''));
    more(from + size);
  });
  more(first);
}

function setView(v) {
  prefs.view = v;
  savePrefs();
  if (S && rendered.has('today')) { syncTodayControls(); renderTodayList(); }
  toast(v === 'table' ? 'Table view' : 'Card view');
}

/* ---------- detail panel ---------- */
let detailSym = null;
function markSelected() {
  $$('#today [data-i]').forEach((el) => el.setAttribute('aria-current', String(+el.dataset.i === st.today.sel)));
}
async function openDetail(i) {
  const m = S.matches[i];
  if (!m) return;
  ensureRendered('today');
  st.today.sel = i;
  detailSym = m.sym;
  markSelected();
  const rows = todayRows(), at = rows.indexOf(m);
  $('#d-pos').textContent = at >= 0 ? `${at + 1} of ${rows.length}` : '';
  $('#d-title').innerHTML = `${esc(m.sym)} <span class="tag">${esc(m.setup)}</span>${m.thin ? thinBadge() : ''}`;
  $('#d-sub').textContent = `${m.name} · ${m.industry} · RSI ${m.rsi} · ATR ₹${inr(m.atr)} · turnover ₹${inr(m.turnoverCr, 0)} cr a day`;
  $('#d-star').dataset.star = m.sym;
  syncStars();
  $('#d-fund').innerHTML = fundList(m.fund);
  $('#d-levels').innerHTML = levelsHtml(m);
  $('#d-why').innerHTML = m.why.map(([rule, val]) => `<li>${icon('check')}<span>${esc(rule)}</span><b>${esc(val)}</b></li>`).join('');
  $('#d-odds').innerHTML = oddsBlock(m.mc);
  $('#d-bt').innerHTML = btBlock(m);
  $('#d-news').innerHTML = newsList(m.news?.items, `No headlines about ${esc(m.name)} in the last 7 days.`)
    + '<p class="news-note">Headlines from Google News, filtered to this company. The dot is a rough tone tag from a word count. News does not change the setup or its ranking.</p>';
  renderOverlayToggles();
  setHash(`today/${m.sym}/${m.setup}`);
  const dlg = $('#drawer');
  if (!dlg.open) dlg.showModal();
  $('.drawer-in').scrollTop = 0;
  const el = $('#d-chart');
  charts.get(el.id)?.remove();
  charts.delete(el.id);
  el.innerHTML = '<div class="loading">Loading chart…</div>';
  try {
    const bars = await loadBars(m.sym);
    if (st.today.sel === i && dlg.open) draw(el, () => priceChart(el, bars, m));
  } catch (e) {
    el.innerHTML = `<div class="loading">Chart unavailable: ${esc(e.message)}</div>`;
  }
}
function stepDetail(step) {
  ensureRendered('today');
  const rows = todayRows();
  if (!rows.length) return;
  const cur = S.matches[st.today.sel], at = rows.indexOf(cur);
  const next = rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length];
  if ($('#today').hidden) showTab('today', { hash: false });
  openDetail(S.matches.indexOf(next));
}
$('#drawer').addEventListener('close', () => {
  st.today.sel = null;
  detailSym = null;
  redraws.delete('d-chart');
  markSelected();
  if (location.hash.startsWith('#today/')) setHash('today');
});
$('#drawer').addEventListener('click', (e) => { if (e.target === $('#drawer')) $('#drawer').close(); });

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

function exportCsv() {
  const rows = todayRows();
  const head = ['Symbol', 'Company', 'Sector', 'Setup', 'Reference entry', 'Invalidation', 'ATR target', 'Sim target first', 'Sim invalidated first', 'Sim neither', 'Sim expected R', 'Backtest trades', 'Backtest positive', 'Backtest average R', 'Thin evidence', 'Headlines (7 days)', 'Positive headlines', 'Negative headlines'];
  const lines = [head, ...rows.map((m) => [m.sym, m.name, m.industry, m.setup, m.entry, m.stop, m.target, m.mc.pTarget, m.mc.pStop, m.mc.pTime, m.mc.expR, m.bt.n, m.bt.win, m.bt.avgR, m.thin ? 'yes' : 'no', m.news?.items.length ?? 0, m.news?.pos ?? 0, m.news?.neg ?? 0])];
  downloadCsv(`nse-swing-setups-${S.barDate}.csv`, lines);
  toast(`Exported ${plural(rows.length, 'setup')}`);
}

function downloadCsv(name, lines) {
  const q = (v) => { const s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob(['﻿' + lines.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- market ---------- */
const MARKET_SORT = { sym: (r) => r.sym, close: (r) => r.close, d1: (r) => r.d1, w1: (r) => r.w1, m1: (r) => r.m1, y1: (r) => r.y1, rsi: (r) => r.rsi, turnoverCr: (r) => r.turnoverCr };

// Squarified treemap: rows of rectangles kept as close to square as possible (Bruls, Huizing, van Wijk).
function squarify(values, W, H) {
  const total = values.reduce((s, v) => s + v, 0), scale = (W * H) / total, out = [];
  let x = 0, y = 0, w = W, h = H, rest = values.map((v, i) => ({ i, a: v * scale }));
  const worst = (row, side) => {
    const s = row.reduce((a, r) => a + r.a, 0), mx = Math.max(...row.map((r) => r.a)), mn = Math.min(...row.map((r) => r.a));
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  while (rest.length) {
    const side = Math.min(w, h);
    let row = [rest[0]], best = worst(row, side);
    while (row.length < rest.length) {
      const next = [...row, rest[row.length]], wv = worst(next, side);
      if (wv > best) break;
      row = next; best = wv;
    }
    const sum = row.reduce((a, r) => a + r.a, 0);
    if (w >= h) { const cw = sum / h; let cy = y; for (const r of row) { const rh = r.a / cw; out[r.i] = { x, y: cy, w: cw, h: rh }; cy += rh; } x += cw; w -= cw; }
    else { const rh = sum / w; let cx = x; for (const r of row) { const rw = r.a / rh; out[r.i] = { x: cx, y, w: rw, h: rh }; cx += rw; } y += rh; h -= rh; }
    rest = rest.slice(row.length);
  }
  return out;
}

let marketSecs = [];
function renderTreemap() {
  const box = $('#m-tree'), W = box.clientWidth, H = box.clientHeight, p = prefs.period, label = PERIOD[p];
  if (!W || !H || !marketSecs.length) return;
  const secs = [...marketSecs].sort((a, b) => b.n - a.n);
  const rects = squarify(secs.map((s) => s.n), W, H);
  const scale = Math.max(0.005, ...secs.map((s) => Math.abs(s.avg)));
  box.innerHTML = secs.map((s, k) => {
    const r = rects[k], size = r.w < 84 || r.h < 48 ? 'tiny' : r.w * r.h < 17000 || r.h < 84 ? 'small' : '';
    return `<button type="button" class="tm ${s.avg >= 0 ? 'pos' : 'neg'} ${size}" data-sector="${esc(s.name)}" aria-pressed="${st.market.sector === s.name}"
      style="left:${(r.x / W) * 100}%;top:${(r.y / H) * 100}%;width:${(r.w / W) * 100}%;height:${(r.h / H) * 100}%;--tint:${Math.round(Math.min(1, Math.abs(s.avg) / scale) * 55)}%"
      title="${esc(s.name)}: ${s.n} stocks, average ${signed(s.avg)} over ${label}; ${pct(s.a200)} above the 200-day EMA. Best: ${esc(s.best.sym)} ${signed(s.best[p])}.">
      <b>${esc(s.name)}</b><span class="ret">${signed(s.avg)}</span><small>${plural(s.n, 'stock')} · ${pct(s.a200)} above 200 EMA</small></button>`;
  }).join('');
  $('#m-scale').innerHTML = `<span>${signed(-scale)}</span><i></i><span>${signed(scale)}</span><span>average ${label} return</span>`;
}
let treeW = 0;
new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w !== treeW) { treeW = w; if (rendered.has('market')) renderTreemap(); } }).observe($('#m-tree'));

RENDER.market = () => {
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
  marketSecs = [...groups].map(([name, list]) => ({
    name, n: list.length, avg: mean(list.map((x) => x[p])), a200: list.filter((x) => x.a200).length / list.length,
    best: list.reduce((a, b) => (b[p] > a[p] ? b : a)),
  }));
  renderTreemap();

  const sorted = [...valid].sort((a, b) => b[p] - a[p]);
  const mover = (x) => `<li><button type="button" data-pick="${esc(x.sym)}"><span><strong>${esc(x.sym)}</strong><small>${esc(x.name)}</small></span><span class="muted">₹${inr(x.close)}</span><span class="n ${tone(x[p])}">${signed(x[p])}</span></button></li>`;
  $('#m-up').innerHTML = sorted.slice(0, 8).map(mover).join('');
  $('#m-down').innerHTML = sorted.slice(-8).reverse().map(mover).join('');
  $('#m-up-p').textContent = $('#m-down-p').textContent = `· ${label}`;
  $('#m-news').innerHTML = newsList(S.news, 'No market headlines were fetched in the last update.');
  renderMarketTable();
};

function renderMarketTable() {
  const m = st.market, q = m.q.trim().toLowerCase();
  const rows = M.filter((r) => (!m.sector || r.industry === m.sector) && (!m.watch || watch.has(r.sym)) && (!q || `${r.sym} ${r.name}`.toLowerCase().includes(q)))
    .sort(cmp(MARKET_SORT[m.sort], m.dir));
  const shown = m.all ? rows : rows.slice(0, 50);
  const ch = (r, k, label) => `<td class="n ${tone(r[k])}" data-label="${label}">${signed(r[k])}</td>`;
  $('#t-market tbody').innerHTML = shown.map((r) => `<tr class="clickable" data-sym="${esc(r.sym)}" tabindex="0">
      <td class="star-cell">${starBtn(r.sym)}</td>
      <td class="span2" data-label="Stock"><strong>${esc(r.sym)}</strong><small>${esc(r.name)} · ${esc(r.industry)}</small></td>
      <td class="n" data-label="Close">₹${inr(r.close)}</td>
      ${ch(r, 'd1', '1D')}${ch(r, 'w1', '1W')}${ch(r, 'm1', '1M')}${ch(r, 'y1', '1Y')}
      <td class="n" data-label="RSI">${r.rsi}</td>
      <td data-label="Above EMA"><span class="trend" title="Close above the 50-day and 200-day EMA"><span class="${r.a50 ? 'on' : ''}">50</span><span class="${r.a200 ? 'on' : ''}">200</span></span>${r.hi52 ? '<span class="badge">52w high</span>' : r.lo52 ? '<span class="badge">52w low</span>' : ''}</td>
      <td class="n" data-label="Turnover">₹${inr(r.turnoverCr, 0)} cr</td>
    </tr>`).join('') || '<tr><td colspan="10" class="muted">No stocks match.</td></tr>';
  markSort($('#t-market'), m);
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

RENDER.check = () => {
  $('#stocks').innerHTML = M.map((r) => `<option value="${esc(r.sym)}">${esc(r.name)}</option>`).join('');
  const picks = [...new Set([...S.matches.map((m) => m.sym), ...watch, 'RELIANCE', 'HDFCBANK', 'INFY', 'TCS'])].filter((s) => bySym.has(s)).slice(0, 10);
  $('#check-suggest').innerHTML = picks.map((s) => `<button type="button" class="btn small" data-pick-check="${esc(s)}">${esc(s)}</button>`).join('');
  field('c-capital').value = prefs.capital;
  field('c-risk').value = prefs.risk;
};

async function pickStock(sym, lv, { run = true } = {}) {
  ensureRendered('check');
  sym = String(sym || '').trim().toUpperCase();
  if (!bySym.has(sym)) {
    checkMsg(`${sym || 'That'} is not in today's Nifty 750 scan. Pick a name from the list.`, true);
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
  if (run) await runCheck();
  return true;
}

function updatePct() {
  const e = numIn('c-entry'), s = numIn('c-stop'), t = numIn('c-target');
  $('#c-pct').textContent = s > 0 && s < e && e < t
    ? `Invalidation ${signed(s / e - 1)} · target ${signed(t / e - 1)} · reward to risk ${((t - e) / (e - s)).toFixed(2)} : 1`
    : '';
}

async function runCheck() {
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
  checkMsg('Running 10,000 simulations…');
  const sym = chk.sym, bars = chk.bars;
  const sim = await simulateAsync(bars, entry, stop, target, 30);
  if (sym !== chk.sym) return; // a newer pick replaced this one meanwhile
  chk.ms = Math.round(sim.ms);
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
  const lv = chk.lv;
  draw($('#c-chart'), () => priceChart($('#c-chart'), bars, lv));
  setHash(`check/${chk.sym}/${entry}/${stop}/${target}`);
  checkMsg(`${chk.sym}: ${S.rules.paths.toLocaleString('en-IN')} paths from the last ${S.rules.lookback} daily bars, simulated in ${chk.ms} ms in the background. Simulated odds, not a forecast.`);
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

/* ---------- past picks: every live pick and a replay of the rules, in rupees ---------- */
// rows: picks with ret (% after costs, open ones at today's price) and nifty (% over the same days).
function pickStats(rows, amount) {
  const priced = rows.filter((t) => t.ret != null), closed = priced.filter((t) => t.outcome !== 'open');
  return {
    n: rows.length, priced: priced.length, closed: closed.length, open: rows.length - closed.length,
    win: closed.length ? closed.filter((t) => t.ret > 0).length / closed.length : null,
    pl: priced.reduce((a, t) => a + (amount * t.ret) / 100, 0),
    nifty: priced.reduce((a, t) => a + (amount * (t.nifty ?? 0)) / 100, 0),
  };
}
const plKpis = (s, amount, sub) => [
  kpi('In profit', s.win == null ? '–' : pct(s.win), s.closed ? `of ${plural(s.closed, 'closed pick')}${s.open ? ` · ${s.open} still open` : ''}` : `${s.open} open, none closed yet`, '', 'check'),
  kpi('Profit or loss', `<span class="${tone(s.pl)}">${money(s.pl)}</span>`, `₹${inr(amount, 0)} in each of ${plural(s.priced, 'pick')}${sub}`, '', 'trend'),
  kpi('Same money in Nifty 50', `<span class="${tone(s.nifty)}">${money(s.nifty)}</span>`, 'bought and sold on the same days as each pick', '', 'market'),
];

function renderTrack() {
  const amount = st.track.amount, trades = T.trades, first = trades.length ? trades.at(-1).date : null, s = pickStats(trades, amount);
  $('#t-amount').value = amount;
  $('#t-since').textContent = first ? `since ${fmtDay(first)}` : '';
  $('#t-kpis').innerHTML = [
    kpi('Picks shown', num(s.n), first ? `on ${new Set(trades.map((t) => t.date)).size} trading days` : 'none yet', '', 'today'),
    ...plKpis(s, amount, '; open picks at today\'s price'),
  ].join('');
  const setups = [...new Set(trades.map((t) => t.setup))];
  $('#t-setups-card').hidden = !trades.length;
  $('#t-setups tbody').innerHTML = setups.map((name) => {
    const x = pickStats(trades.filter((t) => t.setup === name), amount);
    return `<tr><td>${esc(name)}</td><td class="n">${x.n}</td><td class="n">${x.win == null ? '–' : pct(x.win)}</td><td class="n narrow-hide ${tone(x.pl)}">${x.priced ? money(x.pl / x.priced) : '–'}</td><td class="n ${tone(x.pl)}">${money(x.pl)}</td><td class="n narrow-hide">${x.open}</td></tr>`;
  }).join('');
  renderTrackTable();
  renderLookup();
  renderReplay();
}

function renderTrackTable() {
  const o = st.track.outcome, amount = st.track.amount, all = T.trades.filter((t) => !o || t.outcome === o);
  const rows = st.track.all ? all : all.slice(0, 20);
  $$('#f-outcome button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === o)));
  $('#t-track tbody').innerHTML = rows.map((t, k) => `<tr style="--i:${Math.min(k, 16)}">
      <td data-label="Shown on">${fmtDay(t.date)}</td>
      <td class="span2" data-label="Stock"><strong>${esc(t.sym)}</strong><small>${esc(bySym.get(t.sym)?.name || '')}</small></td>
      <td data-label="Setup">${esc(t.setup)}</td>
      <td class="n" data-label="Bought at">₹${inr(t.entry)}</td>
      <td class="n" data-label="Sold at / today">${t.px == null ? '–' : `₹${inr(t.px)}`}<small>${t.outcome === 'open' ? 'today' : t.exit ? fmtDay(t.exit) : ''}</small></td>
      <td data-label="Outcome">${outcome(t.outcome)}</td>
      <td class="n ${tone(t.ret)}" data-label="Return">${pctPts(t.ret)}</td>
      <td class="n ${tone(t.ret)}" data-label="Profit or loss"><b>${t.ret == null ? '–' : money((amount * t.ret) / 100)}</b></td>
      <td class="n" data-label="Nifty 50, same days">${pctPts(t.nifty)}</td>
    </tr>`).join('');
  $('#t-track').closest('.tbl').hidden = !rows.length;
  $('#t-more').hidden = all.length <= 20;
  $('#t-more').textContent = st.track.all ? 'Show the latest 20' : `Show all ${all.length} picks`;
  const empty = $('#track-empty');
  empty.hidden = rows.length > 0;
  empty.textContent = T.trades.length ? 'No picks with this outcome yet.' : 'No picks recorded yet.';
}

async function renderReplay() {
  let R;
  try { R = await loadExtra('replay'); } catch (e) { $('#r-kpis').innerHTML = `<p class="empty">The replay could not be loaded (${esc(e.message)}).</p>`; return; }
  const amount = st.track.amount;
  const rows = R.trades.map(([date, sym, setup, entry, exit, px, outcome, ret, nifty]) => ({ date, sym, setup, entry, exit, px, outcome, ret, nifty }));
  const s = pickStats(rows, amount);
  $('#r-range').textContent = `${fmtDay(R.from)} – ${fmtDay(R.to)}`;
  $('#r-live').textContent = fmtDay(R.to);
  $('#r-kpis').innerHTML = [
    kpi('Picks in the replay', num(s.n), `${rows.filter((t) => t.setup === 'Breakout').length} breakouts · ${rows.filter((t) => t.setup === 'Trend pullback').length} pullbacks`, '', 'today'),
    ...plKpis(s, amount, ''),
    kpi('Average per pick', `<span class="${tone(s.pl)}">${s.priced ? money(s.pl / s.priced) : '–'}</span>`, `${pctPts(s.priced ? mean(rows.map((t) => t.ret)) : null, 2)} per pick, against ${pctPts(s.priced ? mean(rows.map((t) => t.nifty ?? 0)) : null, 2)} for Nifty 50`, '', 'zap'),
  ].join('');
  const months = new Map();
  for (const t of [...rows].reverse()) {
    const m = t.date.slice(0, 7);
    if (!months.has(m)) months.set(m, []);
    months.get(m).push(t);
  }
  const stats = [...months].map(([m, list]) => [m, pickStats(list, amount)]);
  const top = Math.max(1, ...stats.map(([, x]) => Math.abs(x.pl)), ...stats.map(([, x]) => Math.abs(x.nifty)));
  const bar = (v) => `<i class="bar ${tone(v)}" style="--w:${((Math.abs(v) / top) * 100).toFixed(1)}"></i>`;
  $('#r-months tbody').innerHTML = stats.map(([m, x]) => `<tr>
      <td>${new Date(m + '-01T00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</td>
      <td class="n narrow-hide">${x.n}</td><td class="n">${x.win == null ? '–' : pct(x.win)}</td>
      <td class="n ${tone(x.pl)}"><span class="barcell">${bar(x.pl)}${money(x.pl)}</span></td>
      <td class="n ${tone(x.nifty)}">${money(x.nifty)}</td></tr>`).join('');
  const byRet = rows.filter((t) => t.ret != null).sort((a, b) => b.ret - a.ret);
  const li = (t) => `<li><span><b>${esc(t.sym)}</b> <small>${esc(t.setup)} · ${fmtDay(t.date)}</small></span><span class="n ${tone(t.ret)}">${pctPts(t.ret)} · ${money((amount * t.ret) / 100)}</span></li>`;
  $('#r-best').innerHTML = byRet.slice(0, 5).map(li).join('');
  $('#r-worst').innerHTML = byRet.slice(-5).reverse().map(li).join('');
}

/* ---------- look up a date: the top 5 of any day since 1 Jan 1990, against today's price ---------- */
function pickStatus(t) {
  if (t.outcome === 'target') return `<b class="pos">Target hit</b><small>${fmtDay(t.exit)} · ${t.how === 'close' ? 'closed above it' : 'intraday high only'}</small>`;
  if (t.outcome === 'stop') return `<b class="neg">Stop loss hit</b><small>${fmtDay(t.exit)} · ${t.how === 'close' ? 'closed below it' : 'intraday low only, closed above'}</small>`;
  if (t.outcome === 'time') return `<b>Time exit</b><small>${S.rules.maxDays} trading days passed on ${fmtDay(t.exit)}, at ₹${px(t.px)}</small>`;
  if (t.now == null) return '<b>Active</b><small>no price yet</small>';
  return `<b class="accent-text">Active</b><small>${pctPts((t.target / t.now - 1) * 100)} to target · ${pctPts((t.now / t.stop - 1) * 100)} above the stop</small>`;
}

// Every pick day since 1 Jan 1990: the replayed top 5 until the live log began, then the live top 5.
const replayRows = (R) => R.trades.map((r) => Object.fromEntries(R.cols.map((c, k) => [c, r[k]])));
async function pickLog() {
  const [L, R] = await Promise.all([loadExtra('top5').catch(() => ({ picks: [] })), loadExtra('replay')]);
  const live = L.picks.map((t) => ({ ...t, live: true }));
  const days = new Map(R.days.map((d) => [d, []]));
  for (const t of replayRows(R)) days.get(t.date)?.push(t);
  for (const d of new Set(live.map((t) => t.date))) days.set(d, live.filter((t) => t.date === d).sort((a, b) => a.rank - b.rank));
  return { days, dates: [...days.keys()].sort().reverse() };
}

async function renderLookup() {
  let P;
  try { P = await pickLog(); } catch (e) { $('#t-date-note').textContent = `The pick log could not be loaded (${e.message}).`; return; }
  const { days, dates } = P;
  if (!dates.includes(st.track.date)) st.track.date = dates[0];
  const d = st.track.date, rows = days.get(d) || [];
  datePicker($('#t-date'), dates, d, (x) => dayKind(days.get(x)), (x) => { st.track.date = x; renderLookup(); });
  const amount = st.track.amount;
  $('#t-date-note').textContent = !d ? 'No picks recorded yet.'
    : !rows.length ? `No stock qualified on ${fmtDay(d)}, so there were no picks that day. Some days have none, and that is by design.`
    : rows[0].live ? `The live top ${rows.length} shown on ${fmtDay(d)}${rows.length < 5 ? `: only ${rows.length} passed both steps that day` : ''}. Status follows the rule: the first of target or stop loss, or a time exit after ${S.rules.maxDays} trading days. "Return now" compares today's price with the top of the entry zone.`
    : `Replayed top ${rows.length} for ${fmtDay(d)}: the same fixed rules run on prices up to that day, at most 5 a day, ranked by simulated result. Fundamentals and headlines are not applied to replayed days (no free record of them as they stood then). Nobody saw these picks at the time.`;
  const n = (o) => rows.filter((t) => t.outcome === o).length, rets = rows.filter((t) => t.nowRet != null).map((t) => t.nowRet);
  $('#t-date-kpis').innerHTML = rows.length ? [
    kpi('Picks', num(rows.length), `${fmtDay(d)} · ${rows[0].live ? 'live' : 'replayed'}`, '', 'today'),
    kpi('Target hit', num(n('target')), `${n('stop')} stop loss · ${n('time')} time exit`, '', 'check'),
    kpi('Still active', num(n('open')), 'within the 20-day window', '', 'clock'),
    kpi('Average return now', `<span class="${tone(mean(rets))}">${pctPts(rets.length ? mean(rets) : null, 2)}</span>`, `${money(rets.reduce((a, r) => a + (amount * r) / 100, 0))} on ₹${inr(amount, 0)} each`, '', 'trend'),
  ].join('') : '';
  $('#t-date-table tbody').innerHTML = rows.map((t, k) => `<tr>
      <td class="span2" data-label="Stock"><strong>#${t.rank} ${esc(t.sym)}</strong><small>${esc(t.name || bySym.get(t.sym)?.name || '')} · ${esc(t.setup)}${t.fund ? ` · fundamentals ${esc(t.fund)}` : ''}</small>${whyButton(k)}</td>
      <td class="n" data-label="Entry zone">${t.zoneLow ? `₹${px(t.zoneLow)} – ` : ''}₹${px(t.entry)}</td>
      <td class="n" data-label="Stop loss">₹${px(t.stop)}<small>${signed(t.stop / t.entry - 1)}</small></td>
      <td class="n" data-label="Target">₹${px(t.target)}<small>${signed(t.target / t.entry - 1)}</small></td>
      <td class="n" data-label="Price now">${t.now == null ? '–' : `₹${px(t.now)}`}</td>
      <td class="n ${tone(t.nowRet)}" data-label="Return now"><b>${pctPts(t.nowRet, 2)}</b><small>${t.nowRet == null ? '' : money((amount * t.nowRet) / 100)}</small></td>
      <td class="status" data-label="Status">${pickStatus(t)}</td>
    </tr><tr class="why-row" hidden><td colspan="7">${whyHtml(t)}</td></tr>`).join('');
  $('#t-date-table').closest('.tbl').hidden = !rows.length;
}
// "Why?" for one pick: the evidence the rules used that day. Live picks carry what was saved with them;
// replayed picks have the rules, levels and simulation, but no fundamentals or news (no record from then).
const SETUP_RULES = {
  'Trend pullback': ['Close above the 200-day EMA', '20-day EMA above the 50-day EMA', 'RSI(14) crossed back above 40', 'Average daily turnover above ₹10 crore'],
  Breakout: ['Close above the previous 55-day high', 'Volume above 1.5× its 20-day average', 'Average daily turnover above ₹10 crore'],
};
function whyHtml(t) {
  const r = S.rules, atr = (t.entry - t.stop) / r.stopATR, live = !!t.live;
  const rules = (t.why || (SETUP_RULES[t.setup] || []).map((x) => [x, ''])).map(([x, v]) => `<li class="pos"><span class="fmark">${icon('check')}</span><span>${esc(x)}</span><b>${esc(v)}</b></li>`).join('');
  const fund = t.checks ? fundList({ checks: t.checks, ok: true, passed: +String(t.fund).split('/')[0], of: +String(t.fund).split('/')[1] })
    : live ? `<p class="small">Passed ${esc(t.fund || '–')} fundamental checks. The figures behind them were saved only from 21 Dec 2026 on.</p>`
    : '<p class="small muted">Not applied: there is no free record of company figures as they stood on that day.</p>';
  const news = t.news?.length ? `<ul class="why-news">${t.news.map((n) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.t)}</a><small>${esc(n.src || '')}${n.ts ? ` · ${fmtDay(n.ts.slice(0, 10))}` : ''}</small></li>`).join('')}</ul>`
    : `<p class="small muted">${live ? (t.why ? 'No headlines about the company that week; none flagged a regulator.' : 'Headlines were saved only from 21 Dec 2026 on.') : 'Not applied: there is no free news archive for that day.'}</p>`;
  const sim = t.mc ? `${pct(t.mc.pTarget)} of 10,000 simulated paths hit the target first and ${pct(t.mc.pStop)} the stop loss; average result ${signedR(t.mc.expR)}.`
    : t.expR != null ? `Average result ${signedR(t.expR)} over 2,000 simulated 20-day paths built from the 250 trading days before.` : 'Not saved for this pick.';
  return `<div class="why-box">
    <section><h4>1 · Chart rules it met on ${fmtDay(t.date)}</h4><ul class="fund">${rules}</ul><p class="small muted">${esc(t.setup)} setup${t.why ? ', with the values that day' : ''}. A pick needs every rule to hold.</p></section>
    <section><h4>2 · Simulated odds and rank</h4><p class="small">${sim}</p><p class="small">${t.of ? `Ranked #${t.rank} of ${plural(t.of, 'stock')} that qualified that day (only the best ${r.topN} are picked).` : `Ranked #${t.rank} that day by simulated result.`}${t.bt ? ` On this stock the same setup appeared ${plural(t.bt.n, 'time')} in the last 5 years, won ${pct(t.bt.win)}, average ${signedR(t.bt.avgR)}.` : ''}</p></section>
    <section><h4>3 · Levels</h4><p class="small">Entry at the close ₹${px(t.entry)}. Stop loss ₹${px(t.stop)} = close − ${r.stopATR} × ATR (₹${px(atr)}, the average daily range). Target ₹${px(t.target)} = close + ${r.targetATR} × ATR. Time exit after ${r.maxDays} trading days.</p></section>
    <section><h4>4 · Fundamentals</h4>${fund}</section>
    <section><h4>5 · News</h4>${news}</section>
    <p class="small muted">Fixed rules, not a recommendation. Educational only.</p>
  </div>`;
}
const signedR = (v) => (v == null ? '–' : `${v > 0 ? '+' : ''}${(+v).toFixed(2)} R`);
const whyButton = (k) => `<button type="button" class="why-btn" data-why="${k}" aria-expanded="false">${icon('info')} Why?</button>`;
function toggleWhy(e) {
  const b = e.target.closest('[data-why]');
  if (!b) return;
  const row = b.closest('tr').nextElementSibling, open = row.hidden;
  row.hidden = !open;
  b.setAttribute('aria-expanded', String(open));
}

const dayKind = (rows) => (!rows?.length ? { cls: 'none', text: 'no picks' }
  : rows[0].live ? { cls: 'top5', text: `live top 5, ${plural(rows.length, 'pick')}` } : { cls: 'replay', text: `replayed, ${plural(rows.length, 'pick')}` });

async function exportLog() {
  let P;
  try { P = await pickLog(); } catch (e) { toast('The log could not be loaded'); return; }
  const head = ['Date', 'Source', 'Rank', 'Symbol', 'Company', 'Setup', 'Entry zone low', 'Entry zone high', 'Stop loss', 'Target', 'Risk %', 'Reward %', 'Fundamentals passed', 'Price now', 'Return now %', 'Status', 'Status date', 'Crossed at'];
  const word = { target: 'Target hit', stop: 'Stop loss hit', time: 'Time exit', open: 'Active' };
  const rows = P.dates.flatMap((d) => (P.days.get(d).length ? P.days.get(d).map((t) => [t.date, t.live ? 'live' : 'replayed', t.rank, t.sym, t.name || bySym.get(t.sym)?.name || '', t.setup, t.zoneLow ?? '', t.entry, t.stop, t.target,
    round2((1 - t.stop / t.entry) * 100), round2((t.target / t.entry - 1) * 100), t.fund ?? '', t.now, t.nowRet, word[t.outcome], t.outcome === 'open' ? '' : t.exit, t.how || ''])
    : [[d, 'replayed', '', '', 'No picks this day']]));
  downloadCsv(`nse-top5-log-${S.barDate}.csv`, [head, ...rows]);
}

/* ---------- date picker: year, month and day dropdowns, then OK ---------- */
// dates: every pick day, newest first. describe(date) -> { cls, text }. onPick(date) is called on OK.
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FIRST_YEAR = 1990;
function datePicker(root, dates, value, describe, onPick) {
  const p = root._dp ||= {};
  if (p.value !== value) Object.assign(p, { value, y: (value || dates[0] || '').slice(0, 4), m: (value || dates[0] || '').slice(5, 7), d: value });
  if (!dates.length) { root.innerHTML = '<p class="muted">No pick days yet.</p>'; return; }
  const years = new Set(dates.map((x) => x.slice(0, 4))), months = new Set(dates.map((x) => x.slice(0, 7)));
  const inMonth = dates.filter((x) => x.startsWith(`${p.y}-${p.m}`)).reverse();
  if (!inMonth.includes(p.d)) p.d = inMonth.find((x) => x.slice(8) === (value || '').slice(8)) || inMonth[0] || null;
  const at = dates.indexOf(value), last = +dates[0].slice(0, 4);
  const opt = (v, text, on, none) => `<option value="${v}"${on ? ' selected' : ''}>${text}${none ? ' (no data)' : ''}</option>`;
  const yearOpts = Array.from({ length: last - FIRST_YEAR + 1 }, (_, k) => String(last - k)).map((yr) => opt(yr, yr, yr === p.y, !years.has(yr))).join('');
  const monthOpts = MONTH_NAMES.map((name, k) => { const mm = String(k + 1).padStart(2, '0'); return opt(mm, name, mm === p.m, !months.has(`${p.y}-${mm}`)); }).join('');
  const dayOpts = inMonth.length ? inMonth.map((x) => opt(x, `${+x.slice(8)} ${day(x).toLocaleDateString('en-IN', { weekday: 'short' })} · ${esc(describe(x).text)}`, x === p.d)).join('') : '<option value="">No data</option>';
  const why = +p.y < 1996 ? 'Free NSE price data starts in 1996 (NSE itself opened in November 1994), so the first picks are from late 1996.' : 'There is no price data for that month; choose another.';
  root.innerHTML = `<form class="dsel" novalidate>
      <button type="button" class="btn dsel-step" data-step="1" aria-label="Earlier pick day"${at >= dates.length - 1 ? ' disabled' : ''}>‹</button>
      <label><span>Year</span><select data-part="y">${yearOpts}</select></label>
      <label><span>Month</span><select data-part="m">${monthOpts}</select></label>
      <label class="dsel-day"><span>Day</span><select data-part="d"${inMonth.length ? '' : ' disabled'}>${dayOpts}</select></label>
      <button type="submit" class="btn primary dsel-ok"${p.d ? '' : ' disabled'}>OK</button>
      <button type="button" class="btn dsel-step" data-step="-1" aria-label="Later pick day"${at <= 0 ? ' disabled' : ''}>›</button>
    </form>
    <p class="small dsel-msg">${inMonth.length ? `Showing <b>${value ? fmtDay(value) : '–'}</b>${value ? ` · ${esc(describe(value).text)}` : ''}${p.d && p.d !== value ? '. Press OK to show the chosen day.' : ''}` : `<b>No data for ${MONTH_NAMES[+p.m - 1]} ${p.y}.</b> ${why}`}</p>`;
  if (p.focus) { root.querySelector(p.focus)?.focus(); p.focus = null; }
  const rerender = (focus) => { p.focus = focus; datePicker(root, dates, value, describe, onPick); };
  root.onchange = (e) => {
    const part = e.target.dataset.part;
    if (part === 'd') { p.d = e.target.value; return rerender('[data-part="d"]'); }
    p[part] = e.target.value;
    if (part === 'y' && years.has(p.y) && !months.has(`${p.y}-${p.m}`)) p.m = [...months].filter((x) => x.startsWith(p.y)).sort()[0].slice(5); // the year's first month with data
    p.d = null;
    rerender(`[data-part="${part}"]`);
  };
  root.onsubmit = (e) => { e.preventDefault(); if (p.d) { p.focus = '.dsel-ok'; onPick(p.d); } };
  root.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('select')) { e.preventDefault(); root.querySelector('form').requestSubmit(); } };
  root.onclick = (e) => {
    const b = e.target.closest('[data-step]');
    if (b && !b.disabled) { p.focus = `[data-step="${b.dataset.step}"]`; onPick(dates[at + +b.dataset.step]); }
  };
}

/* ---------- returns vs Nifty: one day's picks held to today, next to Nifty 50 ---------- */
async function renderCompare() {
  let C, P;
  try { [C, P] = await Promise.all([loadExtra('compare'), pickLog()]); } catch (e) { $('#v-kpis').innerHTML = `<p class="empty">The comparison could not be loaded (${esc(e.message)}).</p>`; return; }
  const dates = P.dates;
  if (!dates.includes(st.compare.date)) st.compare.date = dates.find((x) => P.days.get(x).length && x < C.days.at(-1)) || dates[0]; // the newest day with a line to draw
  const d = st.compare.date, rows = P.days.get(d) || [];
  datePicker($('#v-date'), dates, d, (x) => dayKind(P.days.get(x)), (x) => { st.compare.date = x; renderCompare(); });
  const hide = (msg) => { $('#v-note').textContent = msg; $('#v-kpis').innerHTML = ''; $('#v-chart').closest('.card').hidden = true; $('#v-picks tbody').innerHTML = ''; };
  if (!d) return hide('No picks recorded yet.');
  if (!rows.length) return hide(`No stock qualified on ${fmtDay(d)}, so there were no picks and the money would have stayed in cash. Choose another day.`);
  const syms = [...new Set(rows.map((t) => t.sym))];
  const files = await Promise.all(syms.map((x) => loadExtra(`c/${x}`).catch(() => null)));
  if (st.compare.date !== d) return; // another day was chosen while the prices loaded
  const i0 = C.days.indexOf(d), days = C.days.slice(Math.max(i0, 0));
  // Equal money in each pick at that day's close, held to the latest close.
  const lines = files.map((f) => (f && i0 - f.i >= 0 && f.c[i0 - f.i] ? f.c.slice(i0 - f.i).map((v) => v / f.c[i0 - f.i]) : null)).filter(Boolean);
  if (i0 < 0 || !lines.length) return hide(`No prices are available for the picks of ${fmtDay(d)}.`);
  const mineAll = days.map((_, k) => round2((mean(lines.map((l) => l[k])) - 1) * 100));
  const b0 = C.bench[i0], benchAll = b0 ? days.map((_, k) => (C.bench[i0 + k] == null ? null : round2((C.bench[i0 + k] / b0 - 1) * 100))) : null;
  const sensex = d < C.niftyFrom, idxName = sensex ? 'Nifty 50 (Sensex before 17 Sep 2007)' : 'Nifty 50';
  const mine = mineAll.at(-1), idx = benchAll?.at(-1), gap = idx == null ? null : mine - idx, amount = st.track.amount, total = amount * lines.length;
  $('#v-note').innerHTML = `${rows[0].live ? 'The live top 5' : 'The replayed top 5 (same rules on prices up to that day; fundamentals and headlines not applied)'} had ${plural(rows.length, 'pick')} on ${fmtDay(d)}: ${syms.map(esc).join(', ')}.${sensex && b0 ? ' Nifty 50 data on Yahoo starts on 17 Sep 2007, so the Sensex stands in before that.' : ''}`;
  $('#v-kpis').innerHTML = [
    kpi('Picks combined', `<span class="${tone(mine)}">${pctPts(mine, 2)}</span>`, `${money((total * mine) / 100)} on ₹${inr(amount, 0)} in each`, '', 'today'),
    kpi(idxName, idx == null ? '–' : `<span class="${tone(idx)}">${pctPts(idx, 2)}</span>`, idx == null ? 'No free index data before 1 Jul 1997' : `${money((total * idx) / 100)} on the same ₹${inr(total, 0)}`, '', 'market'),
    kpi(gap == null ? 'Picks against the index' : gap >= 0 ? 'Picks ahead by' : 'Picks behind by', gap == null ? '–' : `<span class="${tone(gap)}">${Math.abs(gap).toFixed(2)} pts</span>`, `percentage points, ${fmtDay(d)} to ${fmtDay(days.at(-1))}`, '', 'trend'),
    kpi('Trading days', num(days.length - 1), days.length < 2 ? 'picked on the latest day: the line starts tomorrow' : benchAll ? `ahead of the index on ${num(mineAll.filter((v, k) => k && benchAll[k] != null && v > benchAll[k]).length)} of them` : 'since the pick day', '', 'clock'),
  ].join('');
  $('#v-bench-name').textContent = idxName;
  $('#v-picks tbody').innerHTML = rows.map((t, k) => {
    const f = files[syms.indexOf(t.sym)], j = f ? i0 - f.i : -1, r = f && j >= 0 && f.c[j] ? (f.c.at(-1) / f.c[j] - 1) * 100 : null;
    return `<tr><td data-label="Stock"><strong>#${t.rank} ${esc(t.sym)}</strong><small>${esc(t.name || bySym.get(t.sym)?.name || '')} · ${esc(t.setup)}</small>${whyButton(k)}</td>
      <td class="n" data-label="Bought at">₹${px(t.entry)}</td><td class="n ${tone(r)}" data-label="Held to today"><b>${pctPts(r, 2)}</b><small>${r == null ? '' : money((amount * r) / 100)}</small></td></tr>
      <tr class="why-row" hidden><td colspan="3">${whyHtml(t)}</td></tr>`;
  }).join('');
  const el = $('#v-chart');
  el.closest('.card').hidden = false;
  draw(el, async () => {
    const chart = await makeChart(el), LC = window.LightweightCharts;
    // minBarSpacing lets decades of daily points fit the width
    chart.applyOptions({ localization: { priceFormatter: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%` }, timeScale: { minBarSpacing: 0.01 } });
    const line = (data, color, title) => {
      const s = chart.addSeries(LC.LineSeries, { color, lineWidth: 2, title, priceLineVisible: false });
      s.setData(days.map((t, k) => (data[k] == null ? { time: t } : { time: t, value: data[k] })));
      return s;
    };
    line(mineAll, cssVar('--accent'), 'Picks').createPriceLine({ price: 0, color: cssVar('--muted'), lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
    if (benchAll) line(benchAll, cssVar('--muted'), sensex ? 'Index' : 'Nifty 50');
    chart.timeScale().fitContent();
  });
}

/* ---------- IPOs: what is open, and the chance of an allotment ---------- */
// SEBI's rule for an oversubscribed retail (or SME individual, or NII) category: as many applicants as possible
// get the minimum lot, chosen by lottery, so the chance per application = lots on offer / valid applications.
// From the subscription multiple alone that is at least 1 / times (applicants who bid for more lots only make the
// real figure higher). Not oversubscribed: everyone gets what they bid. Several PANs: 1 - (1 - p)^n.
function allotChance(times, pans = 1) {
  if (times == null || !(times >= 0)) return null;
  const p = times <= 1 ? 1 : 1 / times;
  return { p, household: 1 - (1 - p) ** Math.max(1, pans), oneIn: times <= 1 ? 1 : Math.round(times) };
}
const chanceText = (c) => (!c ? '–' : c.p >= 1 ? '100%' : `${c.p < 0.1 ? (c.p * 100).toFixed(1) : Math.round(c.p * 100)}%`);
async function renderIpo() {
  let I;
  try { I = await loadExtra('ipo'); } catch (e) { I = { enabled: false }; }
  const open = (I.open || []).map((x) => ({ ...x, retail: allotChance(x.sub?.retail ?? x.sub?.total), nii: allotChance(x.sub?.nii) }))
    .sort((a, b) => (b.retail?.p ?? -1) - (a.retail?.p ?? -1));
  $('#ipo-off').hidden = !!I.enabled;
  $('#ipo-live').hidden = !I.enabled;
  if (I.enabled) {
    $('#ipo-asof').textContent = I.at ? `Updated ${ist(I.at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} IST${I.error ? ' (the last refresh failed, so this is the previous copy)' : ''}. Subscription keeps rising until the issue closes, usually most on the last day, so chances shown for an issue still open will fall.` : '';
    $('#ipo-kpis').innerHTML = [
      kpi('Open now', num(open.length), `${open.filter((x) => x.type === 'SME').length} SME · ${open.filter((x) => x.type !== 'SME').length} mainboard`, '', 'sparkles'),
      kpi('Best retail chance', open[0]?.retail ? chanceText(open[0].retail) : '–', open[0] ? esc(open[0].name) : 'no open IPO', '', 'check'),
      kpi('Upcoming', num((I.upcoming || []).length), 'dates announced or expected', '', 'clock'),
    ].join('');
    $('#ipo-list').innerHTML = open.length ? open.map((x, k) => {
      const s = x.sub || {}, rt = s.retail ?? s.total;
      return `<article class="card ipo-card">
        <header><span class="top-tag">#${k + 1}</span><div><h3>${esc(x.name)}</h3><small>${esc(x.type || '')}${x.sector ? ` · ${esc(x.sector)}` : ''} · closes ${x.close ? fmtDay(x.close) : '–'}${x.allot ? ` · allotment ${fmtDay(x.allot)}` : ''}</small></div></header>
        <div class="ipo-chance"><b class="${x.retail?.p >= 0.5 ? 'pos' : x.retail?.p >= 0.1 ? '' : 'neg'}">${chanceText(x.retail)}</b><span>chance of allotment for one ${x.type === 'SME' ? 'individual' : 'retail'} application${x.retail && x.retail.p < 1 ? `, about 1 in ${num(x.retail.oneIn)}` : ''}${s.retail == null && s.total != null ? ' (from the overall subscription; the retail figure was not available)' : ''}</span></div>
        <dl class="ipo-facts">
          <div><dt>Price band</dt><dd>₹${esc(x.band || '–')}</dd></div>
          <div><dt>Lot</dt><dd>${x.lot ? `${num(x.lot)} shares` : '–'}${x.minInv ? ` · ₹${inr(x.minInv, 0)}` : ''}</dd></div>
          <div><dt>Subscribed</dt><dd>${s.total != null ? `${s.total}× overall` : '–'}${rt != null && s.retail != null ? ` · retail ${s.retail}×` : ''}${s.nii != null ? ` · NII ${s.nii}×` : ''}${s.qib != null ? ` · QIB ${s.qib}×` : ''}</dd></div>
          <div><dt>Family of 3 PANs</dt><dd>${x.retail ? chanceText({ p: allotChance(rt, 3).household }) : '–'} that at least one gets a lot</dd></div>
          <div><dt>NII (above ₹2 lakh)</dt><dd>${x.nii ? `${chanceText(x.nii)} at the minimum NII bid` : '–'}</dd></div>
          <div><dt>Grey market premium</dt><dd>${x.gmp ? `₹${x.gmp.price} (${x.gmp.pct}%) · unofficial and unregulated` : '–'}</dd></div>
        </dl>
        ${x.url ? `<p class="small"><a href="${esc(x.url)}" target="_blank" rel="noopener">Details on IPO Guru</a></p>` : ''}
      </article>`;
    }).join('') : '<p class="empty">No IPO is open for bidding right now.</p>';
    $('#ipo-upcoming tbody').innerHTML = (I.upcoming || []).map((x) => `<tr><td data-label="IPO"><strong>${esc(x.name)}</strong><small>${esc(x.type || '')}</small></td>
      <td data-label="Opens">${x.open ? fmtDay(x.open) : 'to be announced'}</td><td data-label="Price band">${x.band ? `₹${esc(x.band)}` : '–'}</td>
      <td class="n" data-label="Lot">${x.lot ? num(x.lot) : '–'}</td></tr>`).join('');
    $('#ipo-upcoming').closest('.tbl').hidden = !(I.upcoming || []).length;
  }
  renderIpoCalc();
}
function renderIpoCalc() {
  const times = +$('#ipo-times').value, pans = Math.min(20, Math.max(1, Math.round(+$('#ipo-pans').value || 1)));
  const c = allotChance(times > 0 ? times : null, pans);
  $('#ipo-result').innerHTML = !c ? 'Enter how many times the category was subscribed.'
    : c.p >= 1 ? 'Not oversubscribed: every valid application gets what it bid for.'
    : `One application: <b>${chanceText(c)}</b> (about 1 in ${num(c.oneIn)}).${pans > 1 ? ` With ${pans} PANs in the family applying: <b>${chanceText({ p: c.household })}</b> that at least one gets a lot.` : ''} Bidding for more lots does not raise a retail applicant's chance.`;
}

/* ---------- long term: steady compounders, checked against what happened next ---------- */
async function renderLong() {
  let L;
  try { L = await loadExtra('longterm'); } catch (e) { $('#l-kpis').innerHTML = `<p class="empty">The long-term data could not be loaded (${esc(e.message)}).</p>`; return; }
  if (!L.nifty) { $('#l-kpis').innerHTML = '<p class="empty">Nifty 50 data was missing in this update, so the long-term view is unavailable.</p>'; return; }
  const n = L.nifty, sip = L.sip;
  $('#l-kpis').innerHTML = [
    kpi('Nifty 50, growth a year', `<span class="${tone(n.cagr)}">${pctPts(n.cagr)}</span>`, `over ${n.years} years since ${fmtDay(n.from)} · worst fall on the way ${pctPts(n.dd)}`, '', 'market'),
    kpi(`₹${inr(sip.monthly, 0)} every month into Nifty 50`, `₹${inr(sip.value, 0)}`, `₹${inr(sip.invested, 0)} put in over ${sip.months} months since ${fmtDay(sip.from)} (${pctPts((sip.value / sip.invested - 1) * 100)})`, '', 'clock'),
    kpi('Stocks passing the screen', num(L.stocks.length), 'of the Nifty 750 today, listed below', '', 'shield'),
  ].join('');
  $('#l-checks').innerHTML = L.checks.map((c) => {
    const verdict = c.avg > (c.nifty ?? 0) && c.avg > c.all ? 'Its picks beat both Nifty 50 and the average Nifty 750 stock.'
      : c.avg > (c.nifty ?? 0) ? 'Its picks beat Nifty 50, but not the average Nifty 750 stock.' : 'Its picks did worse than Nifty 50.';
    const top = Math.max(1, Math.abs(c.avg), Math.abs(c.nifty ?? 0), Math.abs(c.all));
    const row = (label, v) => `<div class="cmp-row"><span>${label}</span><b class="n ${tone(v)}">${pctPts(v)}</b><i class="bar ${tone(v)}" style="--w:${((Math.abs(v ?? 0) / top) * 100).toFixed(1)}"></i></div>`;
    const names = (list) => list.map(([sym, r]) => `${esc(sym)} <span class="${tone(r)}">${pctPts(r, 0)}</span>`).join(', ');
    return `<div class="card check-card">
      <h3>Screen run on ${fmtDay(c.date)}</h3>
      <p class="small muted">${plural(c.picks, 'stock')} passed. Their average return from then to ${fmtDay(S.barDate)}:</p>
      ${row('Its picks', c.avg)}${row('Nifty 50', c.nifty)}${row('Average Nifty 750 stock', c.all)}
      <p><b>${verdict}</b> ${pct(c.beat)} of its picks beat Nifty 50.</p>
      <p class="small">Best: ${names(c.list.slice(0, 3))}<br>Worst: ${names(c.list.slice(-3).reverse())}</p>
    </div>`;
  }).join('') || '<p class="empty">Not enough history to re-run the screen yet.</p>';
  $('#l-rules').innerHTML = `The screen, using 5 years of prices: grew faster per year than Nifty 50 (${pctPts(n.cagr)}), ended up in every year but at most one, never fell more than 45% from a high, is above its 200-day average today, and trades over ₹${S.rules.minTurnoverCr} crore a day. Ranked by growth for each unit of swing (steadier first).`;
  renderLongTable(L);
}

function renderLongTable(L) {
  const rows = st.long.all ? L.stocks : L.stocks.slice(0, 25);
  $('#t-long tbody').innerHTML = rows.map((r, k) => `<tr style="--i:${Math.min(k, 16)}">
      <td class="n" data-label="Rank">${k + 1}</td>
      <td class="span2" data-label="Stock"><strong>${esc(r.sym)}</strong><small>${esc(r.name)}</small></td>
      <td data-label="Sector">${esc(r.industry)}</td>
      <td class="n ${tone(r.cagr)}" data-label="Yearly growth">${pctPts(r.cagr)}</td>
      <td class="n" data-label="Years up">${r.up} of ${r.years}</td>
      <td class="n neg" data-label="Worst fall">${pctPts(r.dd)}</td>
      <td class="n" data-label="Yearly swings">${r.vol.toFixed(0)}%</td>
      <td class="n" data-label="₹10,000 became"><b>₹${inr(10000 * r.grew, 0)}</b></td>
      <td class="n ${r.fund?.[2] ? 'pos' : ''}" data-label="Fundamentals">${r.fund ? `${r.fund[2] ? '✓ ' : ''}${r.fund[0]}/${r.fund[1]}` : '–'}</td>
    </tr>`).join('');
  const more = $('#l-more');
  more.hidden = L.stocks.length <= 25;
  more.textContent = st.long.all ? 'Show the top 25' : `Show all ${L.stocks.length}`;
}

/* ---------- guide ---------- */
function renderGuide() {
  const meta = S.meta || {}, nse = meta.nse || {}, cov = meta.coverage || {}, news = meta.news || {}, tm = meta.timings || {};
  const verified = nse.latest === S.barDate, run = meta.run || {}, corrected = nse.corrected || [], expect = expectedDay();
  const runLink = run.id && run.repo ? `<a href="https://github.com/${esc(run.repo)}/actions/runs/${esc(run.id)}" target="_blank" rel="noopener">Open the run log</a>` : 'Run locally';
  $('#g-status').innerHTML = [
    kpi('Last fetched', `${istTime(S.generated)} <small>IST</small>`, `${istFull(S.generated)} · ${ago(S.generated)}`, '', 'clock'),
    kpi('Latest trading day', fmtShort(S.barDate), `Nifty 50 bar of ${S.regime?.date ? fmtShort(S.regime.date) : '–'}`, '', 'today'),
    kpi('NSE verification', verified ? 'Verified' : nse.latest ? 'Partly verified' : 'Unavailable',
      nse.latest ? `${nse.matched}/${nse.checked} Yahoo closes matched NSE · ${plural(nse.filled, 'bar')} filled from NSE · ${corrected.length} corrected${corrected.length ? ` (${corrected.slice(0, 4).map((c) => esc(c[0])).join(', ')})` : ''}` : 'NSE files could not be fetched this run; Yahoo data only', '', 'shield'),
    kpi('Coverage', `${num(cov.scanned ?? 0)}<small> of ${cov.universe ?? '–'}</small>`, cov.missing?.length ? `Not on Yahoo: ${cov.missing.map(esc).join(', ')}` : 'every Nifty 750 stock downloaded', meter((cov.scanned ?? 0) / (cov.universe || 1)), 'db'),
    kpi('News', `${num(news.headlines ?? 0)}<small> headlines</small>`, `${news.ok ?? 0} of ${news.queries ?? 0} searches answered · Google News`, '', 'news'),
    kpi('Auto-update', 'Every 30 min', expect > S.barDate ? `NSE's ${fmtShort(expect)} file is due; it appears here within about 30 min of NSE publishing` : 'checks NSE for a newer trading day and updates as soon as one appears', '', 'zap'),
  ].join('') + `<div class="kpi"><span class="kpi-label">${icon('code')}Sources</span><span class="kpi-sub">${esc(meta.sources?.prices || '')}<br>${esc(meta.sources?.official || '')}<br>${esc(meta.sources?.universe || '')}<br>${runLink}</span></div>`;
  countUp($('#g-status'));
  const stages = [['download', 'Yahoo download'], ['nse', 'NSE check'], ['scan', 'Scan & simulate'], ['news', 'News']];
  const total = tm.total || 1;
  $('#g-timing').innerHTML = stages.map(([k, label]) => `<div class="stage"><span>${label}</span><i style="width:${Math.max(1, ((tm[k] || 0) / total) * 100)}%"></i><b class="n">${tm[k] ?? '–'} s</b></div>`).join('')
    + `<p class="small muted">Total ${tm.total ?? '–'} s ${run.id ? 'on a GitHub-hosted runner' : 'on the machine that ran it'}. Downloading is the slow part; all the maths for ${M.length} stocks takes about ${tm.scan ?? '–'} s.</p>`;

  $('#g-faq-list').innerHTML = [
    ['Is the data always correct and up to date?', `<p>As correct as free data allows, and the site tells you when it is not. Prices come from Yahoo Finance, which is sometimes late or wrong for Indian stocks. So every update also downloads NSE's own end-of-day files for the last 8 trading days: missing bars are filled from NSE, and on the newest day every closing price is checked against NSE and replaced with NSE's. A trading day is used only once NSE has published its official file, so half-finished intraday prices never appear.</p><p>Last update: <b>${nse.matched ?? 0} of ${nse.checked ?? 0}</b> Yahoo closes matched NSE, <b>${nse.filled ?? 0}</b> bars came from NSE and <b>${corrected.length}</b> were corrected. An update is refused if fewer than 80% of stocks download, and a day is only recorded in Past picks when NSE verified it.</p><p>It is <b>end-of-day</b> data, not live prices.</p>`],
    ['How does the site stay in sync and never show stale data?', `<p>Updates are driven by the data, not by the clock. Every 30 minutes a small check asks NSE for its newest end-of-day file and compares it with the trading day this site shows. If NSE has something newer, or the site's latest day is not verified yet, a full update runs at once. GitHub's free scheduler sometimes starts runs hours late or skips them, so no single run matters: the next check simply catches up.</p><p>Each update has its own version. This page loads every file of one version together, so it never mixes old and new data, and while it is open it looks for a newer version every two minutes and refreshes itself, code included. If NSE's file for the latest day is due but not out yet, a banner at the top says so.</p>`],
    ['Does it read the news? Do headlines change the picks?', `<p>Yes, it reads them, and no, they never change the picks. Each run searches Google News for every matched company over the last 7 days and drops headlines that do not name the company. Each headline gets a rough tone tag from a word list (rises, rallies, falls, probe…) and event tags such as Results, Dividend, Corporate action or Regulatory. A headline that mentions results or a regulator is a reason to read closely before acting.</p><p>News does not change which stocks match or their order, because word-count tone has no proven edge. The rules and Past picks decide; the headlines are context.</p>`],
    ['How is the daily top 5 chosen?', `<p>In two steps, always in this order.</p><p><b>Step 1, fundamentals.</b> Every matched stock is checked against fixed rules on its yearly figures from Yahoo Finance: ${Object.values(S.rules.fund || {}).map(esc).join('; ')}. Lenders skip the debt, interest and cash-flow checks, because borrowing is their business. A stock must pass every check that applies; a missing figure counts as a fail. A stock that fails is never in the top 5, however good its chart looks.</p><p><b>Step 2, technicals.</b> Of the stocks that pass, those with a positive simulated result are ranked by it, and the best five are shown with an entry zone (from the close down to ${S.rules.zoneATR} ATR below it, so reward to risk stays at least 1.5 : 1), a stop loss, a target and a ${S.rules.maxDays}-day time limit. A stock with a regulator headline (SEBI, RBI, a probe, a penalty, a court case) this week is left out. If fewer than five qualify, fewer are shown.</p><p>Each day's top 5 is saved and never removed. Days before the live log began (back to 1 Jan 1990; free price data starts in 1996) are replayed with the same rules on prices only. In <b>Past picks → Look up a date</b> you can see how any day's picks did, and download the whole log as a CSV.</p><p><b>Not checked:</b> promoter pledging, governance and business quality (moat) need annual reports and filings that no free data feed provides reliably. Yahoo's figures can also differ from a company's own reports. Read the annual report before relying on any name.</p>`],
    ['Why should I trust the picks?', '<p>You should not trust them blindly, and you do not have to. <b>Past picks</b> shows every stock the site has listed, what it did next and what ₹10,000 (or any amount you choose) would have made or lost, next to the same money in Nifty 50. Because the live record is short, the same fixed rules are also replayed on every trading day since 1 Jan 1990, at most 5 picks a day. If the numbers there are not convincing, that is your answer. For long-term investing, the <b>Long term</b> tab shows how its screen did when run 1 and 2 years ago.</p>'],
    ['Is this a buy or sell recommendation?', '<p>No. It is an educational screener that lists stocks matching fixed, published rules. It is not registered with SEBI and gives no advice. The levels are where the rule would enter, be proven wrong, or take profit; they are not instructions.</p>'],
    ['When does it update?', `<p>On every NSE trading day, within about 30 minutes of NSE publishing its official end-of-day files (usually 6–7 PM IST). The page you have open refreshes itself; you can also press <b>Check now</b> in the status panel or the <kbd>U</kbd> key.</p>`],
    ['Why do the backtest and the simulation disagree?', '<p>They answer different questions. The backtest replays the exact rule on that stock\'s past (often only 5–20 trades, so it is noisy). The simulation builds 10,000 futures from the stock\'s last year of daily moves, so it reflects recent volatility but ignores trends and news. When both are positive the evidence is stronger; when they disagree, be careful.</p>'],
    ['Does it work on my phone?', '<p>Yes. On a phone the sections move to a bottom bar, setups appear as cards, details slide up as a full-screen panel and charts resize. Text size, typeface, themes and motion can all be changed in display settings.</p>'],
    ['Where are my watchlist and settings stored?', '<p>Only in this browser (local storage). Nothing is sent anywhere and there is no account or tracking. Choosing a typeface other than System loads it from Google Fonts.</p>'],
  ].map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary>${q}</summary>${a}</details>`).join('');

  const algo = [
    ['Download', 'One threaded batch request to Yahoo Finance for all daily bars since 1990 (data starts in 1996); missing stocks retried', `${tm.download ?? '–'} s, network-bound`],
    ['NSE verification', '8 official NSE files fetched in parallel; one pass per stock fills missing bars and checks the newest close', `${tm.nse ?? '–'} s`],
    ['Indicators', 'EMA 20/50/200, Wilder RSI(14) and ATR(14) as vectorised exponential smoothing (pandas)', 'O(n) per stock'],
    ['Setup detection', 'Each rule is a boolean vector over all bars; a setup is the AND of its rules', 'O(n) per stock'],
    ['Backtest', 'Only past signal bars, non-overlapping trades, one shared exit function for stop, target and time exit', 'O(signals × 20)'],
    ['Monte Carlo', '10,000 × 20 bootstrap in one NumPy array; exits found with vectorised argmax, no Python loops', 'a few ms per setup'],
    ['News', 'Google News searches run 8 at a time; relevance filter, word-list tone and event tags', `${tm.news ?? '–'} s`],
    ['Top 5', 'Eight fixed fundamental checks on cached yearly figures (refreshed weekly), then ranking by simulated result; at most 5 a day, every day kept', 'O(matches)'],
    ['Past picks', 'Each recorded pick graded once on the bars after it, rescaled so later splits cannot break it; every day since 1 Jan 1990 replayed with the same rules, top 5 a day by simulated result (2,000 paths)', 'O(picks × 20)'],
    ['Long term', '5-year growth, years up, worst fall and swings per stock; the screen re-run as of 1 and 2 years ago and graded on what followed', 'O(n) per stock'],
    ['Your browser', 'The same simulation in JavaScript, run in a background worker so the page never freezes, with seeded random numbers so a trade always shows the same odds', `<button class="btn small" type="button" id="bench">Measure on this device</button> <span id="bench-out" class="muted"></span>`],
  ];
  $('#g-algo-table tbody').innerHTML = algo.map(([a, b, c]) => `<tr><td class="span2" data-label="Step"><b>${a}</b></td><td class="span2" data-label="Method">${b}</td><td class="span2" data-label="Cost">${c}</td></tr>`).join('');
  renderHow();
}

function renderHow() {
  const r = S.rules;
  $('#how').innerHTML = `<ul>
    <li><b>Universe:</b> the 750 stocks of NSE's Nifty Total Market index (Nifty 500 plus the Microcap 250) with average daily turnover above ₹${r.minTurnoverCr} crore.</li>
    <li><b>Trend pullback:</b> close above the 200-day EMA, 20-day EMA above the 50-day EMA, and RSI(14) crossing back above 40.</li>
    <li><b>Breakout:</b> close above the highest high of the previous 55 days, on volume above 1.5× its 20-day average.</li>
    <li><b>Levels:</b> reference entry at the close, invalidation ${r.stopATR}×ATR(14) below it, target ${r.targetATR}×ATR above it, and a time exit after ${r.maxDays} trading days. A day touching both counts as invalidated; a gap through a level fills at the open.</li>
    <li><b>Results</b> are in R, where 1R is the distance from entry to invalidation. A flat ${(r.cost * 100).toFixed(2)}% round-trip cost is deducted.</li>
    <li><b>Simulation:</b> ${r.paths.toLocaleString('en-IN')} paths of ${r.maxDays} days, each day drawn at random from the stock's last ${r.lookback} daily bars.</li>
    <li><b>Backtest:</b> every past, non-overlapping occurrence of the same setup on the same stock over 5 years.</li>
    <li><b>Past picks:</b> every pick is saved on the day it appears and graded on the bars that follow, in rupees and against Nifty 50.</li>
  </ul>`;
}

async function bench() {
  const out = $('#bench-out');
  out.textContent = 'Running…';
  const sym = S.matches[0]?.sym || M[0].sym;
  const bars = await loadBars(sym), close = bars.at(-1)[4], a = Sim.atr(bars);
  const r = await simulateAsync(bars, close, close - 2 * a, close + 3 * a, 0);
  out.textContent = `${S.rules.paths.toLocaleString('en-IN')} paths in ${Math.round(r.ms)} ms, off the main thread`;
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
    { icon: 'refresh', label: 'Check for new data now', run: () => checkUpdate(true) },
    { icon: 'grid', label: 'Show setups as cards', run: () => setView('cards') },
    { icon: 'list', label: 'Show setups as a table', run: () => setView('table') },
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

RENDER.track = renderTrack;
RENDER.long = renderLong;
RENDER.compare = renderCompare;
RENDER.ipo = renderIpo;
RENDER.guide = renderGuide;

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
  renderSideWatch();
  if (st.today.watch && rendered.has('today')) renderTodayList();
  if (st.market.watch && rendered.has('market')) renderMarketTable();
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
  if (!SETTING_KEYS.includes(name)) return;
  if (name === 'theme' || name === 'accent') setPref(name, value, false);
  else { prefs[name] = value; applyPrefs(); }
});
$('#set-size').addEventListener('input', (e) => setText(+e.target.value));
$$('[data-size]').forEach((b) => b.addEventListener('click', () => setText(prefs.text + +b.dataset.size)));
$('#set-reset').addEventListener('click', () => { Object.assign(prefs, DISPLAY); applyPrefs(); syncSettings(); toast('Display settings reset'); });
for (const id of ['settings', 'keys', 'palette']) $('#' + id).addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

/* ---------- data: load one build, keep the open page in sync with new builds ---------- */
function applyData({ v, s, m, t }) {
  S = s; M = m; T = t;
  ver.build = v?.build ?? null;
  ver.app = v?.app ?? null;
  bySym.clear();
  for (const r of M) bySym.set(r.sym, r);
  barsCache.clear();
  const sectors = [...new Set(S.matches.map((x) => x.industry))].sort();
  const keep = st.today.sector;
  $('#f-sector').innerHTML = '<option value="">All sectors</option>' + sectors.map((x) => `<option>${esc(x)}</option>`).join('');
  st.today.sector = sectors.includes(keep) ? keep : '';
  $('#f-sector').value = st.today.sector;
  rendered.clear();
  renderChrome();
}

let checking = false;
async function checkUpdate(manual) {
  if (checking) return;
  checking = true;
  try {
    const v = await fetch(`data/version.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    ver.checked = Date.now();
    if (!v) { if (manual) toast('Could not reach the site to check for new data'); return; }
    if (v.build === ver.build) { renderSideStatus(); if (manual) toast(`Up to date: data of ${fmtShort(S.barDate)}`); return; }
    if (reloadForNewCode(v)) return;
    const q = `?v=${encodeURIComponent(v.build)}`;
    const [s, m, t] = await Promise.all(['setups', 'market', 'track'].map((n) => load(`data/${n}.json${q}`)));
    const tab = currentTab(), openSym = detailSym, before = S.barDate;
    applyData({ v, s, m, t });
    showTab(tab, { hash: false });
    if (openSym) { const i = S.matches.findIndex((x) => x.sym === openSym); i >= 0 ? openDetail(i) : $('#drawer').close(); }
    toast(S.barDate !== before ? `New data: ${fmtShort(S.barDate)} is here` : 'Data refreshed');
  } catch (e) {
    if (manual) toast('Update failed: ' + e.message);
  } finally {
    checking = false;
  }
}
// New code was deployed: fetch the page itself fresh (bypassing the 10-minute cache) and reload, once.
function reloadForNewCode(v) {
  if (!v?.app || v.app === 'local' || PAGE_BUILD === '__BUILD__' || v.app === PAGE_BUILD) return false;
  if (sessionStorage.getItem('reloadedFor') === v.app) return false;
  sessionStorage.setItem('reloadedFor', v.app);
  fetch(location.pathname, { cache: 'reload' }).catch(() => {}).finally(() => location.reload());
  return true;
}
setInterval(() => { if (document.visibilityState === 'visible' && S) checkUpdate(false); }, 120000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S && Date.now() - ver.checked > 60000) checkUpdate(false);
});

/* ---------- events ---------- */
document.addEventListener('click', (e) => {
  const star = e.target.closest('[data-star]');
  if (star) { toggleWatch(star.dataset.star); return; }
  const act = e.target.closest('[data-action]');
  if (act) {
    ({ theme: () => cycle('theme', THEME_ORDER, e), settings: openSettings, keys: () => $('#keys').showModal(), palette: openPalette, update: () => checkUpdate(true) })[act.dataset.action]?.();
    return;
  }
  const ov = e.target.closest('[data-overlay]');
  if (ov) {
    prefs.overlays[ov.dataset.overlay] = !prefs.overlays[ov.dataset.overlay];
    savePrefs();
    renderOverlayToggles();
    for (const id of ['d-chart', 'c-chart']) if (isShown(document.getElementById(id))) redraws.get(id)?.();
    return;
  }
  const open = e.target.closest('[data-open]');
  if (open) { openDetail(+open.dataset.open); return; }
  const card = e.target.closest('.scard');
  if (card && !e.target.closest('button, a')) { openDetail(+card.dataset.i); return; }
  const pickCheck = e.target.closest('[data-pick-check]');
  if (pickCheck) { const s = pickCheck.dataset.pickCheck; pickStock(s, S.matches.find((m) => m.sym === s)); return; }
  const pick = e.target.closest('[data-pick]');
  if (pick) { goStock(pick.dataset.pick); return; }
  const go = e.target.closest('[data-go]');
  if (go) { showTab(go.dataset.go); return; }
  if (e.target.closest('#bench')) { bench(); return; }
  const sec = e.target.closest('[data-sector]');
  if (sec) {
    st.market.sector = st.market.sector === sec.dataset.sector ? '' : sec.dataset.sector;
    st.market.all = false;
    $$('#m-tree [data-sector]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sector === st.market.sector)));
    renderMarketTable();
    if (st.market.sector) $('#m-title').scrollIntoView({ block: 'start' });
    return;
  }
  // In-page links (#today, #guide/data …) work even when the hash is already the same.
  const a = e.target.closest('a[href^="#"]');
  if (a && S && TABS.includes(a.getAttribute('href').slice(1).split('/')[0])) {
    e.preventDefault();
    if ($('#drawer').open) $('#drawer').close();
    history.pushState(null, '', a.getAttribute('href'));
    route();
  }
});

$('#t-today tbody').addEventListener('click', (e) => { const r = e.target.closest('tr[data-i]'); if (r && !e.target.closest('button')) openDetail(+r.dataset.i); });
$('#t-market tbody').addEventListener('click', (e) => { const r = e.target.closest('tr[data-sym]'); if (r && !e.target.closest('button')) goCheck(r.dataset.sym); });
for (const id of ['t-today', 't-market']) {
  $(`#${id} tbody`).addEventListener('keydown', (e) => {
    const r = e.target.closest('tr');
    if (r && e.target === r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); }
  });
}

$('#q-today').addEventListener('input', (e) => { st.today.q = e.target.value; renderTodayList(); });
$('#f-sector').addEventListener('change', (e) => { st.today.sector = e.target.value; renderTodayList(); });
$('#f-sort').addEventListener('change', (e) => { st.today.sort = e.target.value; st.today.dir = e.target.value === 'sym' ? 1 : -1; renderTodayList(); });
$('#f-thin').addEventListener('change', (e) => { st.today.thin = e.target.checked; renderTodayList(); });
$('#f-fund').addEventListener('change', (e) => { st.today.fund = e.target.checked; renderTodayList(); });
$('#f-watch-today').addEventListener('change', (e) => { st.today.watch = e.target.checked; renderTodayList(); });
$('#f-setup').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  st.today.setup = b.dataset.v;
  $$('#f-setup button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderTodayList();
});
$('#f-view').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setView(b.dataset.v); });
$('#btn-csv').addEventListener('click', exportCsv);
$('#d-close').addEventListener('click', () => $('#drawer').close());
$('#d-prev').addEventListener('click', () => stepDetail(-1));
$('#d-next').addEventListener('click', () => stepDetail(1));
$('#d-link').addEventListener('click', copyLink);
$('#d-check').addEventListener('click', () => { const m = S.matches[st.today.sel]; if (m) { $('#drawer').close(); showTab('check'); pickStock(m.sym, m); } });
$('#start-ok').addEventListener('click', () => { localStorage.setItem('introSeen', '1'); $('#start').hidden = true; });

$('#m-period').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  prefs.period = b.dataset.v;
  st.market.sort = prefs.period;
  st.market.dir = -1;
  savePrefs();
  RENDER.market();
});
$('#q-market').addEventListener('input', (e) => { st.market.q = e.target.value; renderMarketTable(); });
$('#f-watch-market').addEventListener('change', (e) => { st.market.watch = e.target.checked; renderMarketTable(); });
$('#m-clear').addEventListener('click', () => { st.market.sector = ''; $$('#m-tree [data-sector]').forEach((b) => b.setAttribute('aria-pressed', 'false')); renderMarketTable(); });
$('#m-more').addEventListener('click', () => { st.market.all = !st.market.all; renderMarketTable(); });

$('#f-outcome').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { st.track.outcome = b.dataset.v; renderTrackTable(); } });
$('#t-amount').addEventListener('change', (e) => {
  const v = Math.round(+e.target.value);
  st.track.amount = Number.isFinite(v) && v >= 1000 ? Math.min(v, 1e7) : 10000;
  localStorage.setItem('pickAmount', String(st.track.amount));
  renderTrack();
});
$('#t-csv').addEventListener('click', exportLog);
$('#ipo-calc').addEventListener('input', renderIpoCalc);
$('#t-date-table').addEventListener('click', toggleWhy);
$('#v-picks').addEventListener('click', toggleWhy);
$('#t-more').addEventListener('click', () => { st.track.all = !st.track.all; renderTrackTable(); });
$('#l-more').addEventListener('click', () => { st.long.all = !st.long.all; loadExtra('longterm').then(renderLongTable); });

$('#check-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const sym = field('c-sym').value.trim().toUpperCase();
  if (sym && sym !== chk.sym) pickStock(sym);
  else runCheck();
});
field('c-sym').addEventListener('change', (e) => { const s = e.target.value.trim().toUpperCase(); if (s && s !== chk.sym) pickStock(s); });
['c-entry', 'c-stop', 'c-target'].forEach((id) => field(id).addEventListener('input', updatePct));
$('#c-link').addEventListener('click', copyLink);

bindSort($('#t-today'), st.today, () => { syncTodayControls(); renderTodayList(); });
bindSort($('#t-market'), st.market, renderMarketTable);

/* ---------- keyboard ---------- */
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#palette').open ? $('#palette').close() : openPalette(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (e.key === 'Escape' && typing) { e.target.blur(); return; }
  const drawerOpen = $('#drawer').open;
  if (typing || $$('dialog[open]').some((d) => d.id !== 'drawer')) return;
  const k = e.key;
  if (drawerOpen && (k === 'j' || k === 'k' || k === 'ArrowDown' || k === 'ArrowUp')) stepDetail(k === 'j' || k === 'ArrowDown' ? 1 : -1);
  else if (drawerOpen && (k === 'w' || k === 'W') && detailSym) toggleWatch(detailSym);
  else if (k >= '1' && k <= '8') showTab(TABS[+k - 1]);
  else if (k === '/') { const box = { today: $('#q-today'), market: $('#q-market'), check: field('c-sym') }[currentTab()]; box ? box.focus() : openPalette(); }
  else if (k === 't' || k === 'T') cycle('theme', THEME_ORDER);
  else if (k === 'f' || k === 'F') cycle('font', Object.keys(FONTS));
  else if (k === 'v' || k === 'V') setView(prefs.view === 'table' ? 'cards' : 'table');
  else if (k === 'u' || k === 'U') checkUpdate(true);
  else if (k === '+' || k === '=') setText(prefs.text + 10, true);
  else if (k === '-' || k === '_') setText(prefs.text - 10, true);
  else if (k === '0') setText(100, true);
  else if (k === 's' || k === 'S') openSettings();
  else if (k === '?') $('#keys').showModal();
  else if (k === 'j' || k === 'k') stepDetail(k === 'j' ? 1 : -1);
  else return;
  e.preventDefault();
});

/* ---------- boot ---------- */
// Sticky offsets follow the real header height (it changes with text size, and on phones).
new ResizeObserver(([e]) => document.documentElement.style.setProperty('--header-h', Math.round(e.target.getBoundingClientRect().height) + 'px')).observe($('.top'));
applyPrefs();
(window.__boot || Promise.reject(new Error('boot script missing')))
  .then((d) => {
    if (reloadForNewCode(d.v)) return;
    ver.checked = Date.now();
    applyData(d);
    document.documentElement.removeAttribute('data-loading');
    route();
  })
  .catch((e) => {
    console.error(e);
    document.documentElement.removeAttribute('data-loading');
    const el = $('#load-error');
    el.hidden = false;
    el.textContent = `Could not load the latest data (${e.message}). Please reload the page.`;
    $('#status').innerHTML = '<span class="chip bad">Data unavailable</span>';
  });
