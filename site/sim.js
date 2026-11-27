/* Pure simulation helpers, shared by the page (window.Sim) and test_sim.js (require). */
(function (root) {
  'use strict';

  // Small seeded generator (mulberry32), so the same trade always shows the same odds.
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  // Wilder ATR(14), the same smoothing as scan.py. Bars are [date, open, high, low, close, ...].
  function atr(bars, n = 14) {
    let a = null;
    for (let i = 1; i < bars.length; i++) {
      const hi = bars[i][2], lo = bars[i][3], pc = bars[i - 1][4];
      const tr = Math.max(hi - lo, Math.abs(hi - pc), Math.abs(lo - pc));
      a = a == null ? tr : a + (tr - a) / n;
    }
    return a;
  }

  // Mirrors monte_carlo() + exit_outcome() in scan.py: each path draws maxDays bars at random from the
  // last `lookback` bars (as ratios to the previous close). A day touching both levels counts as the
  // stop, and a gap through a level fills at that day's open. Paths keep running after an exit only to
  // build the unconditional price fan.
  function simulate(bars, entry, stop, target, rules, opts = {}) {
    const { maxDays, cost, lookback, paths } = rules;
    const random = opts.random || rng(hash(`${bars.length}|${bars[bars.length - 1][0]}|${entry}|${stop}|${target}`));
    const keep = opts.samples || 0;
    const r = [];
    for (let i = Math.max(1, bars.length - lookback); i < bars.length; i++) {
      const p = bars[i - 1][4];
      r.push([bars[i][1] / p, bars[i][2] / p, bars[i][3] / p, bars[i][4] / p]);
    }
    const risk = entry - stop;
    const count = { target: 0, stop: 0, time: 0 };
    const R = new Float64Array(paths);
    const closes = new Float64Array(paths * maxDays);
    const samples = [];
    let sum = 0;
    for (let k = 0; k < paths; k++) {
      let prev = entry, px = 0, out = null, held = maxDays;
      const path = k < keep ? [entry] : null;
      for (let d = 0; d < maxDays; d++) {
        const [ro, rh, rl, rc] = r[(random() * r.length) | 0];
        let exitNow = false;
        if (!out) {
          if (prev * rl <= stop) { px = Math.min(stop, prev * ro); out = 'stop'; exitNow = true; }
          else if (prev * rh >= target) { px = Math.max(target, prev * ro); out = 'target'; exitNow = true; }
          if (exitNow) held = d + 1;
        }
        const close = prev * rc;
        if (path && (exitNow || !out)) path.push(exitNow ? px : close);
        prev = close;
        closes[k * maxDays + d] = close;
      }
      if (!out) { out = 'time'; px = prev; }
      count[out]++;
      R[k] = (px - entry) / risk - (cost * entry) / risk;
      sum += R[k];
      if (path) samples.push({ path, out, held });
    }
    const fan = [[entry, entry, entry, entry, entry]];
    const col = new Float64Array(paths);
    for (let d = 0; d < maxDays; d++) {
      for (let k = 0; k < paths; k++) col[k] = closes[k * maxDays + d];
      col.sort();
      fan.push([0.1, 0.25, 0.5, 0.75, 0.9].map((q) => col[Math.round(q * (paths - 1))]));
    }
    return { pTarget: count.target / paths, pStop: count.stop / paths, pTime: count.time / paths, expR: sum / paths, R, fan, samples };
  }

  // Bins of `step` R from lo to hi; values beyond either end land in the edge bins.
  function histogram(values, step = 0.25, lo = -2, hi = 3) {
    const bins = [];
    for (let x = lo; x < hi - 1e-9; x += step) bins.push({ from: x, to: x + step, n: 0 });
    for (const v of values) {
      const i = Math.min(bins.length - 1, Math.max(0, Math.floor((v - lo) / step)));
      bins[i].n++;
    }
    return bins;
  }

  const api = { rng, hash, atr, simulate, histogram };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Sim = api;
})(this);
