'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const inr = (v) => (v == null ? '–' : v.toLocaleString('en-IN', { maximumFractionDigits: 2 }));
const rupees = (v) => '₹' + Math.round(v).toLocaleString('en-IN');
const pct = (v) => (v == null ? '–' : Math.round(v * 100) + '%');
const fmtR = (v) => (v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(2) + 'R');
const tone = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const load = (p) => fetch(p, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${p} (${r.status})`))));
const loadBars = (sym) => load(`data/px/${encodeURIComponent(sym)}.json`); // rows of [date, open, high, low, close]
const OUTCOME = { target: 'Target', stop: 'Invalidated', time: 'Time exit', open: 'Open' };

let S, T; // setups.json, track.json

/* ---------- charts ---------- */
function makeChart(el) {
  el.hidden = false;
  el.replaceChildren();
  const css = getComputedStyle(document.documentElement);
  const v = (k) => css.getPropertyValue(k).trim();
  return LightweightCharts.createChart(el, {
    autoSize: true,
    layout: { background: { color: 'transparent' }, textColor: v('--muted'), attributionLogo: true },
    grid: { vertLines: { visible: false }, horzLines: { color: v('--line') } },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false },
  });
}

function candles(el, bars, lv) {
  const css = getComputedStyle(document.documentElement);
  const up = css.getPropertyValue('--pos').trim(), down = css.getPropertyValue('--neg').trim();
  const chart = makeChart(el);
  const s = chart.addSeries(LightweightCharts.CandlestickSeries, { upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false, lastValueVisible: false, priceLineVisible: false });
  s.setData(bars.map(([time, open, high, low, close]) => ({ time, open, high, low, close })));
  if (lv) {
    [['Entry', lv.entry, css.getPropertyValue('--muted').trim()], ['Invalidation', lv.stop, down], ['Target', lv.target, up]]
      .forEach(([title, price, color]) => s.createPriceLine({ price, color, title, lineWidth: 1, lineStyle: 2 }));
  }
  chart.timeScale().fitContent();
}

/* ---------- tabs ---------- */
const tabs = [...document.querySelectorAll('[role=tab]')];
function openTab(id) {
  if (!tabs.some((t) => t.dataset.tab === id)) id = 'today';
  tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === id)));
  document.querySelectorAll('[role=tabpanel]').forEach((p) => (p.hidden = p.id !== id));
  if (id === 'track') drawTrackChart();
  history.replaceState(null, '', '#' + id);
}
tabs.forEach((t) => (t.onclick = () => openTab(t.dataset.tab)));

/* ---------- today's setups ---------- */
let sortKey = 'expR';
const SORT = {
  sym: (m) => m.sym,
  pTarget: (m) => m.mc.pTarget,
  expR: (m) => m.mc.expR,
  win: (m) => m.bt.win ?? -1,
  avgR: (m) => m.bt.avgR ?? -99,
};

function renderToday() {
  const { regime, matches, barDate } = S;
  const reg = $('#regime');
  if (regime) {
    reg.className = 'regime' + (regime.above ? '' : ' warn');
    reg.textContent = `Nifty 50 closed at ${inr(regime.nifty)}, ${regime.above ? 'above' : 'below'} its 200-day EMA (${inr(regime.ema200)})`
      + (regime.above ? '.' : ': by this measure the broad market is in a downtrend, so read every setup with extra caution.');
  }
  const empty = !matches.length;
  $('#today-empty').hidden = !empty;
  $('#today-empty').textContent = `No Nifty 500 stock matched either setup on ${barDate}. Quiet days are normal.`;
  const key = SORT[sortKey];
  const rows = [...matches].sort((a, b) => (sortKey === 'sym' ? key(a).localeCompare(key(b)) : key(b) - key(a)));
  $('#today-body').innerHTML = rows.map((m) => `
    <tr tabindex="0" data-i="${matches.indexOf(m)}">
      <td><strong>${esc(m.sym)}</strong><small>${esc(m.name)}</small></td>
      <td>${esc(m.setup)}${m.thin ? '<span class="badge" title="Fewer than 5 past trades of this setup on this stock">thin evidence</span>' : ''}</td>
      <td class="n">${inr(m.entry)}</td>
      <td class="n">${inr(m.stop)}</td>
      <td class="n">${inr(m.target)}</td>
      <td class="n">${pct(m.mc.pTarget)}</td>
      <td class="n ${tone(m.mc.expR)}">${fmtR(m.mc.expR)}</td>
      <td class="n">${pct(m.bt.win)} <small>(${m.bt.n})</small></td>
      <td class="n ${tone(m.bt.avgR)}">${fmtR(m.bt.avgR)}</td>
    </tr>`).join('');
  document.querySelectorAll('[data-sort]').forEach((b) => (b.dataset.sort === sortKey ? b.setAttribute('aria-sort', sortKey === 'sym' ? 'ascending' : 'descending') : b.removeAttribute('aria-sort')));
}

document.querySelectorAll('[data-sort]').forEach((b) => (b.onclick = () => { sortKey = b.dataset.sort; renderToday(); }));

let selected;
async function showDetail(m, row) {
  selected = m;
  document.querySelectorAll('#today-body tr').forEach((r) => r.setAttribute('aria-selected', String(r === row)));
  $('#detail').hidden = false;
  $('#detail-title').textContent = `${m.sym} · ${m.setup}`;
  const { mc, bt } = m, days = S.rules.maxDays;
  $('#detail-text').textContent =
    `In ${S.rules.paths.toLocaleString('en-IN')} simulated ${days}-day paths, the target came first in ${pct(mc.pTarget)}, the invalidation in ${pct(mc.pStop)}, `
    + `and neither in ${pct(mc.pTime)}, for an average of ${fmtR(mc.expR)} after costs. `
    + (bt.n ? `On this stock the same setup appeared ${bt.n} times in 5 years: ${pct(bt.win)} ended positive, averaging ${fmtR(bt.avgR)}.` : 'This setup has not appeared on this stock in the last 5 years.')
    + ` RSI ${m.rsi}, ATR ${inr(m.atr)}, average turnover ₹${inr(m.turnoverCr)} cr a day.`;
  try {
    candles($('#detail-chart'), await loadBars(m.sym), m);
  } catch (e) {
    $('#detail-chart').textContent = 'Chart unavailable: ' + e.message;
  }
}

$('#today-body').addEventListener('click', (e) => {
  const row = e.target.closest('tr');
  if (row) showDetail(S.matches[row.dataset.i], row);
});
$('#today-body').addEventListener('keydown', (e) => {
  const row = e.target.closest('tr');
  if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showDetail(S.matches[row.dataset.i], row); }
});
$('#detail-check').onclick = () => { openTab('check'); pickStock(selected.sym, selected); };

/* ---------- check a trade ---------- */
let checkBars, checkSym;

function atr(bars, n = 14) { // Wilder ATR, same smoothing as scan.py
  let a = null;
  for (let i = 1; i < bars.length; i++) {
    const [, , hi, lo] = bars[i], pc = bars[i - 1][4];
    const tr = Math.max(hi - lo, Math.abs(hi - pc), Math.abs(lo - pc));
    a = a == null ? tr : a + (tr - a) / n;
  }
  return a;
}

// Mirrors monte_carlo() + exit_outcome() in scan.py: stop is checked before target on the same day,
// and a gap through either level fills at that day's open.
function simulate(bars, entry, stop, target) {
  const { maxDays, cost, lookback, paths } = S.rules;
  const r = [];
  for (let i = Math.max(1, bars.length - lookback); i < bars.length; i++) {
    const p = bars[i - 1][4];
    r.push([bars[i][1] / p, bars[i][2] / p, bars[i][3] / p, bars[i][4] / p]);
  }
  const risk = entry - stop, count = { target: 0, stop: 0, time: 0 };
  let sum = 0;
  for (let k = 0; k < paths; k++) {
    let prev = entry, px = 0, out = 'time';
    for (let d = 0; d < maxDays; d++) {
      const [ro, rh, rl, rc] = r[(Math.random() * r.length) | 0];
      if (prev * rl <= stop) { px = Math.min(stop, prev * ro); out = 'stop'; break; }
      if (prev * rh >= target) { px = Math.max(target, prev * ro); out = 'target'; break; }
      prev *= rc;
    }
    if (out === 'time') px = prev;
    count[out]++;
    sum += (px - entry) / risk - (cost * entry) / risk;
  }
  return { pTarget: count.target / paths, pStop: count.stop / paths, pTime: count.time / paths, expR: sum / paths };
}

const field = (id) => $('#' + id);
const round2 = (v) => Math.round(v * 100) / 100;

async function pickStock(sym, lv) {
  sym = sym.trim().toUpperCase();
  if (!S.universe.some(([s]) => s === sym)) { $('#check-msg').textContent = `${sym || 'That'} is not in today's Nifty 500 scan.`; return; }
  field('c-sym').value = sym;
  $('#check-msg').textContent = 'Loading prices…';
  try {
    checkBars = await loadBars(sym);
  } catch (e) {
    $('#check-msg').textContent = 'Could not load prices: ' + e.message;
    return;
  }
  checkSym = sym;
  const close = checkBars.at(-1)[4], a = atr(checkBars);
  const v = lv || { entry: close, stop: close - S.rules.stopATR * a, target: close + S.rules.targetATR * a };
  field('c-entry').value = round2(v.entry);
  field('c-stop').value = round2(v.stop);
  field('c-target').value = round2(v.target);
  $('#check-msg').textContent = `Last close ${inr(close)} on ${checkBars.at(-1)[0]}. Levels prefilled with the screener's ATR rule; change them freely.`;
  $('#check-result').hidden = true;
  candles($('#check-chart'), checkBars, v);
}

field('c-sym').addEventListener('change', (e) => pickStock(e.target.value));

const saved = JSON.parse(localStorage.getItem('sizing') || '{}');
if (saved.capital) field('c-capital').value = saved.capital;
if (saved.risk) field('c-risk').value = saved.risk;

$('#check-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const sym = field('c-sym').value.trim().toUpperCase();
  if (sym !== checkSym) {
    const keep = ['c-entry', 'c-stop', 'c-target'].map((id) => field(id).value);
    await pickStock(sym);
    if (sym !== checkSym) return;
    if (keep.every(Boolean)) ['c-entry', 'c-stop', 'c-target'].forEach((id, i) => (field(id).value = keep[i]));
  }
  const [entry, stop, target, capital, risk] = ['c-entry', 'c-stop', 'c-target', 'c-capital', 'c-risk'].map((id) => Number(field(id).value));
  if (!(stop > 0 && stop < entry && entry < target)) {
    $('#check-msg').textContent = 'Long trades only: the invalidation must be below the entry, and the target above it.';
    $('#check-result').hidden = true;
    return;
  }
  localStorage.setItem('sizing', JSON.stringify({ capital, risk }));
  const mc = simulate(checkBars, entry, stop, target);
  const perShare = entry - stop;
  const qty = Math.max(0, Math.min(Math.floor((capital * risk) / 100 / perShare), Math.floor(capital / entry)));
  const tiles = [
    [pct(mc.pTarget), 'target hit first'],
    [pct(mc.pStop), 'invalidation hit first'],
    [pct(mc.pTime), `neither within ${S.rules.maxDays} days`],
    [fmtR(mc.expR), 'average result after costs'],
    [`${((target - entry) / perShare).toFixed(2)} : 1`, 'reward to risk'],
    [qty.toLocaleString('en-IN'), `shares at ${risk}% risk of ${rupees(capital)}`],
    [rupees(qty * entry), 'capital used'],
    [rupees(qty * perShare), 'loss at invalidation, before costs'],
  ];
  $('#check-result').innerHTML = tiles.map(([b, s]) => `<div class="tile"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
  $('#check-result').hidden = false;
  $('#check-msg').textContent = `${checkSym}: ${S.rules.paths.toLocaleString('en-IN')} paths from the last ${S.rules.lookback} daily bars. Simulated odds, not a forecast.`;
  candles($('#check-chart'), checkBars, { entry, stop, target });
});

/* ---------- track record ---------- */
function renderTrack() {
  const { summary: s, trades } = T;
  const tiles = [
    [s.closed, 'matches closed'],
    [pct(s.win), 'ended positive'],
    [fmtR(s.avgR), 'average result'],
    [fmtR(s.totalR), 'total, summed in R'],
    [s.open, 'still open'],
  ];
  $('#track-tiles').innerHTML = tiles.map(([b, t]) => `<div class="tile"><b>${esc(b)}</b><span>${esc(t)}</span></div>`).join('');
  $('#track-empty').hidden = s.closed > 0;
  $('#track-empty').textContent = 'No match has closed yet. A match closes when it reaches its target or invalidation, or after 20 trading days.';
  $('#track-body').innerHTML = trades.map((t) => `
    <tr>
      <td>${esc(t.date)}</td><td><strong>${esc(t.sym)}</strong></td><td>${esc(t.setup)}</td>
      <td class="n">${inr(t.entry)}</td><td class="n">${inr(t.stop)}</td><td class="n">${inr(t.target)}</td>
      <td>${OUTCOME[t.outcome] || esc(t.outcome)}</td>
      <td class="n ${t.outcome === 'open' ? '' : tone(t.R)}">${t.outcome === 'open' ? (t.R == null ? '–' : fmtR(t.R) + ' <small>so far</small>') : fmtR(t.R)}</td>
      <td>${t.outcome === 'open' ? '' : esc(t.exit)}</td>
    </tr>`).join('');
}

let trackDrawn = false;
function drawTrackChart() {
  if (trackDrawn || !T || !T.equity.length) return;
  trackDrawn = true;
  const chart = makeChart($('#track-chart'));
  const line = chart.addSeries(LightweightCharts.LineSeries, { color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), lineWidth: 2 });
  line.setData(T.equity.map(([time, value]) => ({ time, value })));
  chart.timeScale().fitContent();
}

/* ---------- boot ---------- */
function ago(iso) {
  const h = (Date.now() - new Date(iso)) / 36e5;
  return h < 1 ? 'less than an hour ago' : h < 36 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`;
}

function renderHow() {
  const r = S.rules;
  $('#how').innerHTML = `<ul>
    <li><b>Universe:</b> Nifty 500 stocks with average daily turnover above ₹${r.minTurnoverCr} crore.</li>
    <li><b>Trend pullback:</b> close above the 200-day EMA, 20-day EMA above the 50-day EMA, and RSI(14) crossing back above 40.</li>
    <li><b>Breakout:</b> close above the highest high of the previous 55 days, on volume above 1.5× its 20-day average.</li>
    <li><b>Levels:</b> reference entry at the close, invalidation ${r.stopATR}×ATR(14) below it, target ${r.targetATR}×ATR above it, and a time exit after ${r.maxDays} trading days. A day touching both counts as invalidated.</li>
    <li><b>Results</b> are in R, where 1R is the distance from entry to invalidation. A flat ${(r.cost * 100).toFixed(2)}% round-trip cost is deducted.</li>
    <li><b>Monte Carlo:</b> ${r.paths.toLocaleString('en-IN')} paths of ${r.maxDays} days, each day drawn at random from the stock's last ${r.lookback} daily bars.</li>
    <li><b>Backtest:</b> every past, non-overlapping occurrence of the same setup on the same stock over 5 years.</li>
    <li><b>Track record:</b> every match is saved on the day it appears and graded on the bars that follow.</li>
  </ul>`;
}

Promise.all([load('data/setups.json'), load('data/track.json')])
  .then(([s, t]) => {
    S = s; T = t;
    $('#updated').textContent = `Daily bars of ${S.barDate} · ${S.universe.length} stocks scanned · updated ${ago(S.generated)}`;
    $('#stocks').innerHTML = S.universe.map(([sym, name]) => `<option value="${esc(sym)}">${esc(name)}</option>`).join('');
    renderToday();
    renderTrack();
    renderHow();
    openTab(location.hash.slice(1));
  })
  .catch((e) => { $('#updated').textContent = 'Could not load the latest scan: ' + e.message; });
