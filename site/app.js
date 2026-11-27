'use strict';
/* =========================================================================
   NSE Swing Screener: page logic. Data comes from data/*.json, written nightly by scan.py.
   ========================================================================= */

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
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
const cssVar = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const day = (d) => new Date(d + 'T00:00:00');
const fmtDay = (d) => day(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtShort = (d) => day(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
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
const TABS = ['today', 'market', 'check', 'track'];

let S, M, T; // setups.json, market.json, track.json
const bySym = new Map();

function ago(iso) {
  const h = (Date.now() - new Date(iso)) / 36e5;
  if (h < 1) return 'within the hour';
  return h < 36 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
}

function setHash(h) { history.replaceState(null, '', '#' + h.split('/').map(encodeURIComponent).join('/')); }

/* ---------- display preferences ---------- */
const DISPLAY = { theme: 'system', text: 100, density: 'comfortable', updown: 'gr' };
const THEME_NAMES = { system: 'System', light: 'Light', dark: 'Dark', midnight: 'Midnight', paper: 'Paper', contrast: 'High contrast' };
const readJSON = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const prefs = { ...DISPLAY, overlays: { e20: true, e50: true, e200: true, vol: true }, period: 'm1', capital: 100000, risk: 1, ...readJSON('prefs', {}) };
const watch = new Set(readJSON('watchlist', []));
const savePrefs = () => localStorage.setItem('prefs', JSON.stringify(prefs));
const saveWatch = () => localStorage.setItem('watchlist', JSON.stringify([...watch]));
const darkQuery = matchMedia('(prefers-color-scheme: dark)');

function applyPrefs() {
  const d = document.documentElement;
  d.dataset.theme = prefs.theme === 'system' ? (darkQuery.matches ? 'dark' : 'light') : prefs.theme;
  d.dataset.updown = prefs.updown;
  d.dataset.density = prefs.density;
  d.style.fontSize = prefs.text + '%';
  $('meta[name="theme-color"]').content = cssVar('--bg');
  savePrefs();
  scheduleRedraw();
  fitAll();
}
darkQuery.addEventListener('change', () => prefs.theme === 'system' && applyPrefs());

function cycleTheme() {
  const order = ['light', 'dark', 'midnight', 'paper', 'contrast'];
  prefs.theme = order[(order.indexOf(document.documentElement.dataset.theme) + 1) % order.length];
  applyPrefs();
  syncSettings();
  toast(`Theme: ${THEME_NAMES[prefs.theme]}`);
}

function setText(v, announce) {
  prefs.text = Math.min(140, Math.max(80, Math.round(v / 10) * 10));
  applyPrefs();
  syncSettings();
  if (announce) toast(`Text size ${prefs.text}%`);
}

/* ---------- toast & tooltip ---------- */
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
  const last = values.at(-1);
  return `<svg class="spark ${last >= values[0] ? 'up' : 'down'}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Last 60 closes, ${signed(last / values[0] - 1)}">`
    + `<polyline points="${values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/><circle cx="${x(values.length - 1)}" cy="${y(last)}" r="2.5"/></svg>`;
}

const oddsBar = (mc, cls = '') => `<div class="odds ${cls}" role="img" aria-label="Target first ${pct(mc.pTarget)}, invalidation first ${pct(mc.pStop)}, neither ${pct(mc.pTime)}">`
  + `<span class="o-t" style="flex:${mc.pTarget}"></span><span class="o-s" style="flex:${mc.pStop}"></span><span class="o-n" style="flex:${mc.pTime}"></span></div>`;

const oddsBlock = (mc) => `${oddsBar(mc, 'big')}
  <div class="legend">
    <span><i class="o-t"></i>Target first <b>${pct(mc.pTarget)}</b></span>
    <span><i class="o-s"></i>Invalidated first <b>${pct(mc.pStop)}</b></span>
    <span><i class="o-n"></i>Neither in ${S.rules.maxDays} days <b>${pct(mc.pTime)}</b></span>
  </div>
  <p class="small muted">Average simulated result <b class="${tone(mc.expR)}">${fmtR(mc.expR)}</b> after costs, over ${S.rules.paths.toLocaleString('en-IN')} paths.</p>`;

const kpi = (label, value, sub = '', extra = '') =>
  `<div class="kpi"><span class="kpi-label">${label}</span><b class="kpi-value">${value}</b>${sub ? `<span class="kpi-sub">${sub}</span>` : ''}${extra}</div>`;
const meter = (f) => `<div class="meter" aria-hidden="true"><span style="width:${Math.round(Math.max(0, Math.min(1, f)) * 100)}%"></span></div>`;

function starBtn(sym) {
  const on = watch.has(sym);
  return `<button type="button" class="star" data-star="${esc(sym)}" aria-pressed="${on}" aria-label="${on ? 'Remove' : 'Add'} ${esc(sym)} ${on ? 'from' : 'to'} watchlist"><svg class="ic" aria-hidden="true"><use href="#i-star${on ? '-on' : ''}"/></svg></button>`;
}
const thinBadge = () => '<span class="badge" title="Fewer than 5 past trades of this setup on this stock">thin evidence</span>';
const outcome = (o) => `<span class="out out-${o}"><i></i>${OUTCOME[o] || esc(o)}</span>`;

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

function route() {
  const [tab, ...args] = location.hash.slice(1).split('/').map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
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

/* ---------- header ---------- */
function renderStatus() {
  const r = S.regime;
  $('#status').innerHTML = [
    r ? `<span class="chip ${r.above ? 'good' : 'bad'}" title="Nifty 50 at ${inr(r.nifty)}; 200-day EMA at ${inr(r.ema200)}"><span class="dot"></span>Nifty ${r.above ? 'above' : 'below'} 200-day EMA</span>` : '',
    `<span class="chip" title="Generated ${new Date(S.generated).toLocaleString('en-IN')}">Bars of ${fmtShort(S.barDate)} · updated ${ago(S.generated)}</span>`,
  ].join('');
}

/* ---------- today's setups ---------- */
const st = {
  today: { sort: 'expR', dir: -1, setup: '', sector: '', q: '', thin: false, watch: false, sel: null },
  market: { sort: prefs.period, dir: -1, sector: '', q: '', watch: false, all: false },
  track: { outcome: '' },
};
const TODAY_SORT = { sym: (m) => m.sym, pTarget: (m) => m.mc.pTarget, expR: (m) => m.mc.expR, win: (m) => m.bt.win, avgR: (m) => m.bt.avgR };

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
  const a200 = M.filter((r) => r.a200).length;
  const r = S.regime;
  $('#today-kpis').innerHTML = [
    kpi('Setups matched', n, n ? `${n - pb} breakout${n - pb === 1 ? '' : 's'} · ${pb} pullback${pb === 1 ? '' : 's'}` : 'quiet day'),
    kpi('Best simulated odds', best ? pct(best.mc.pTarget) : '–', best ? `${esc(best.sym)} reaches its target first` : 'no setups today'),
    kpi('Positive expectancy', `${positive}<small> of ${n}</small>`, 'average simulated result above 0R'),
    r ? kpi('Nifty 50', inr(r.nifty), `<span class="${tone(r.d1)}">${signed(r.d1, 2)}</span> on the day · ${r.above ? 'above' : 'below'} 200-day EMA`) : '',
    kpi('Market breadth', pct(a200 / M.length), `of ${M.length} stocks above their 200-day EMA`, meter(a200 / M.length)),
  ].join('');
}

function rowToday(m) {
  const i = S.matches.indexOf(m);
  return `<tr class="clickable" data-i="${i}" tabindex="0" aria-selected="${st.today.sel === i}">
    <td class="star-cell">${starBtn(m.sym)}</td>
    <td class="span2" data-label="Stock"><strong>${esc(m.sym)}</strong><small>${esc(m.name)}</small></td>
    <td data-label="Setup"><span class="tag">${esc(m.setup)}</span>${m.thin ? thinBadge() : ''}</td>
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
  $('#d-why').innerHTML = m.why.map(([rule, val]) => `<li><svg class="ic" aria-hidden="true"><use href="#i-check"/></svg><span>${esc(rule)}</span><b>${esc(val)}</b></li>`).join('');
  $('#d-odds').innerHTML = oddsBlock(m.mc);
  $('#d-bt').innerHTML = btBlock(m);
  renderOverlayToggles();
  setHash(`today/${m.sym}/${m.setup}`);
  if (scroll) d.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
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
  const head = ['Symbol', 'Company', 'Sector', 'Setup', 'Reference entry', 'Invalidation', 'ATR target', 'Sim target first', 'Sim invalidated first', 'Sim neither', 'Sim expected R', 'Backtest trades', 'Backtest positive', 'Backtest average R', 'Thin evidence'];
  const lines = [head, ...rows.map((m) => [m.sym, m.name, m.industry, m.setup, m.entry, m.stop, m.target, m.mc.pTarget, m.mc.pStop, m.mc.pTime, m.mc.expR, m.bt.n, m.bt.win, m.bt.avgR, m.thin ? 'yes' : 'no'])];
  const blob = new Blob(['﻿' + lines.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `nse-swing-setups-${S.barDate}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`Exported ${rows.length} setup${rows.length === 1 ? '' : 's'}`);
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
    r ? kpi('Nifty 50', inr(r.nifty), `<span class="${tone(r[p])}">${signed(r[p], 2)}</span> over ${label}`) : '',
    kpi('Advancing today', `${adv}<small> of ${n}</small>`, `${dec} declining`, meter(adv / (adv + dec || 1))),
    kpi('Above 200-day EMA', pct(a200 / n), `${a200} stocks · long-term trend`, meter(a200 / n)),
    kpi('Above 50-day EMA', pct(a50 / n), `${a50} stocks · medium-term trend`, meter(a50 / n)),
    kpi('52-week highs', hi, `${lo} at 52-week lows`),
  ].join('');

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
      <b>${esc(s.name)}</b><span class="ret">${signed(s.avg)}</span><small>${s.n} stock${s.n === 1 ? '' : 's'}</small><small>${pct(s.a200)} above 200-day EMA</small></button>`).join('');
  $('#m-scale').innerHTML = `<span>${signed(-scale)}</span><i></i><span>${signed(scale)}</span><span>average ${label} return</span>`;

  const sorted = [...valid].sort((a, b) => b[p] - a[p]);
  const mover = (x) => `<li><button type="button" data-pick="${esc(x.sym)}"><span><strong>${esc(x.sym)}</strong><small>${esc(x.name)}</small></span><span class="muted">₹${inr(x.close)}</span><span class="n ${tone(x[p])}">${signed(x[p])}</span></button></li>`;
  $('#m-up').innerHTML = sorted.slice(0, 8).map(mover).join('');
  $('#m-down').innerHTML = sorted.slice(-8).reverse().map(mover).join('');
  $('#m-up-p').textContent = $('#m-down-p').textContent = `· ${label}`;
  renderMarketTable();
}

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
      <td class="n hide-sm" data-label="Turnover">₹${inr(r.turnoverCr, 0)} cr</td>
    </tr>`).join('') || `<tr><td colspan="10" class="muted">No stocks match.</td></tr>`;
  markSort($('#t-market'), m);
  fitTable($('#t-market').closest('.table-wrap'));
  $('#m-title').textContent = `${m.sector || 'All stocks'} · ${rows.length}`;
  $('#m-clear').hidden = !m.sector;
  const more = $('#m-more');
  more.hidden = rows.length <= 50;
  more.textContent = m.all ? 'Show the first 50' : `Show all ${rows.length}`;
}

/* ---------- check a trade ---------- */
const chk = { sym: null, bars: null, lv: null, sim: null };
const field = (id) => $('#' + id);
const num = (id) => parseFloat(field(id).value);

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
  const e = num('c-entry'), s = num('c-stop'), t = num('c-target');
  $('#c-pct').textContent = s > 0 && s < e && e < t
    ? `Invalidation ${signed(s / e - 1)} · target ${signed(t / e - 1)} · reward to risk ${((t - e) / (e - s)).toFixed(2)} : 1`
    : '';
}

function runCheck() {
  if (!chk.bars) { checkMsg('Pick a stock first.', true); return; }
  const entry = num('c-entry'), stop = num('c-stop'), target = num('c-target');
  const capital = num('c-capital') || 0, risk = num('c-risk') || 0;
  if (!(stop > 0 && stop < entry && entry < target)) {
    checkMsg('Long trades only: the invalidation must be below the entry, and the target above it.', true);
    return;
  }
  prefs.capital = capital;
  prefs.risk = risk;
  savePrefs();
  const sim = Sim.simulate(chk.bars, entry, stop, target, S.rules, { samples: 30 });
  chk.sim = sim;
  chk.lv = { entry, stop, target };
  const perShare = entry - stop;
  const qty = capital > 0 && risk > 0 ? Math.max(0, Math.min(Math.floor((capital * risk) / 100 / perShare), Math.floor(capital / entry))) : 0;
  $('#c-kpis').innerHTML = [
    kpi('Target first', pct(sim.pTarget), `${pct(sim.pStop)} invalidated first · ${pct(sim.pTime)} neither in ${S.rules.maxDays} days`, oddsBar(sim)),
    kpi('Average result', `<span class="${tone(sim.expR)}">${fmtR(sim.expR)}</span>`, qty ? `about ${rupees(sim.expR * qty * perShare)} per trade` : 'after costs'),
    kpi('Position size', `${qty.toLocaleString('en-IN')}<small> shares</small>`, `${rupees(qty * entry)} at ${risk}% risk of ${rupees(capital)}`),
    kpi('If invalidated', `<span class="neg">${rupees(-qty * perShare)}</span>`, `if target: <span class="pos">+${rupees(qty * (target - entry))}</span> · before costs`),
  ].join('');
  $('#check-intro').hidden = true;
  $('#check-result').hidden = false;
  $$('#check .days').forEach((e) => { e.textContent = S.rules.maxDays; });
  draw($('#c-fan'), () => fanChart($('#c-fan'), sim, chk.lv));
  draw($('#c-hist'), () => histChart($('#c-hist'), sim));
  const bars = chk.bars, lv = chk.lv;
  draw($('#c-chart'), () => priceChart($('#c-chart'), bars, lv));
  setHash(`check/${chk.sym}/${entry}/${stop}/${target}`);
  checkMsg(`${chk.sym}: ${S.rules.paths.toLocaleString('en-IN')} paths from the last ${S.rules.lookback} daily bars. Simulated odds, not a forecast.`);
}

function goCheck(sym) {
  showTab('check');
  pickStock(sym, S.matches.find((m) => m.sym === sym));
}

function renderSuggest() {
  const picks = [...new Set([...S.matches.map((m) => m.sym), 'RELIANCE', 'HDFCBANK', 'INFY', 'TCS'])].filter((s) => bySym.has(s)).slice(0, 8);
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
  const samples = sim.samples.map((s) => {
    const end = s.path.length - 1;
    return `<polyline class="sample" points="${pts(s.path.map((v, d) => [d, v]))}"/><circle class="end-${s.out}" cx="${x(end).toFixed(1)}" cy="${y(s.path[end]).toFixed(1)}" r="2.5"/>`;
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
    const path = b.n ? `<path class="${b.from >= 0 ? 'bar-g' : 'bar-l'}" d="M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + w - r}Q${x0 + w},${top} ${x0 + w},${top + r}V${base}Z"/>` : '';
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
      const b = bins[r.dataset.i];
      const range = r.dataset.i == 0 ? `−2R or worse` : +r.dataset.i === bins.length - 1 ? `+${b.from}R or better` : `${fmtR(b.from)} to ${fmtR(b.to)}`;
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
    kpi('Matches closed', s.closed, `${s.open} still open`),
    kpi('Ended positive', pct(s.win), s.closed ? `of ${s.closed} closed matches` : 'waiting for the first close'),
    kpi('Average result', `<span class="${tone(s.avgR)}">${fmtR(s.avgR)}</span>`, 'per closed match, after costs'),
    kpi('Total', `<span class="${tone(s.totalR)}">${fmtR(s.totalR)}</span>`, 'summed across closed matches'),
    kpi('Tracking since', first ? fmtShort(first) : '–', `${trades.length} matches recorded`),
  ].join('');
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
  $('#t-track tbody').innerHTML = rows.map((t) => `<tr>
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

/* ---------- how it works ---------- */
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

/* ---------- watchlist ---------- */
function syncStars() {
  for (const b of $$('[data-star]')) {
    const sym = b.dataset.star, on = watch.has(sym);
    b.setAttribute('aria-pressed', String(on));
    if (b.id === 'd-star') {
      b.innerHTML = `<svg class="ic" aria-hidden="true"><use href="#i-star${on ? '-on' : ''}"/></svg> ${on ? 'Watching' : 'Watch'}`;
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

/* ---------- settings dialog ---------- */
function syncSettings() {
  const f = $('#settings form');
  f.elements.theme.value = prefs.theme;
  f.elements.density.value = prefs.density;
  f.elements.updown.value = prefs.updown;
  $('#set-size').value = prefs.text;
  $('#set-size-out').textContent = prefs.text + '%';
}
function openSettings() { syncSettings(); $('#settings').showModal(); }
$('#settings').addEventListener('change', (e) => {
  const { name, value } = e.target;
  if (['theme', 'density', 'updown'].includes(name)) { prefs[name] = value; applyPrefs(); }
});
$('#set-size').addEventListener('input', (e) => setText(+e.target.value));
$$('[data-size]').forEach((b) => b.addEventListener('click', () => setText(prefs.text + +b.dataset.size)));
$('#set-reset').addEventListener('click', () => { Object.assign(prefs, DISPLAY); applyPrefs(); syncSettings(); toast('Display settings reset'); });
$('#btn-settings').addEventListener('click', openSettings);
$('#btn-theme').addEventListener('click', cycleTheme);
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
  if (pick) { goCheck(pick.dataset.pick); return; }
  const sec = e.target.closest('[data-sector]');
  if (sec) {
    st.market.sector = st.market.sector === sec.dataset.sector ? '' : sec.dataset.sector;
    st.market.all = false;
    $$('#m-heat .sector').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sector === st.market.sector)));
    renderMarketTable();
    if (st.market.sector) $('#m-title').scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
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
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (e.key === 'Escape') {
    if (typing) { e.target.blur(); return; }
    if (!$('dialog[open]') && !$('#detail').hidden && !$('#today').hidden) closeDetail();
    return;
  }
  if (typing || $('dialog[open]')) return;
  const k = e.key;
  if (k >= '1' && k <= '4') showTab(TABS[+k - 1]);
  else if (k === '/') {
    const tab = TABS.find((t) => !document.getElementById(t).hidden);
    ({ today: $('#q-today'), market: $('#q-market'), check: field('c-sym') })[tab]?.focus();
  } else if (k === 't' || k === 'T') cycleTheme();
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
    renderStatus();
    renderTodayKpis();
    renderToday();
    renderMarket();
    renderTrack();
    renderHow();
    renderSuggest();
    route();
    document.documentElement.removeAttribute('data-loading');
  })
  .catch((e) => {
    console.error(e);
    const el = $('#load-error');
    el.hidden = false;
    el.textContent = `Could not load the latest scan (${e.message}). Please reload the page.`;
    $('#status').innerHTML = '<span class="chip bad">Data unavailable</span>';
  });
