// Self-checks for the browser simulation in site/sim.js. Run: node test_sim.js
const assert = require('assert');
const Sim = require('./site/sim.js');

const rules = { maxDays: 20, cost: 0.0025, lookback: 250, paths: 10000 };

// Daily bars where each day's open/high/low/close is a fixed ratio of the previous close.
function bars(ratios) {
  const out = [['d0', 100, 100, 100, 100]];
  let c = 100;
  ratios.forEach(([o, h, l, cl], i) => { out.push([`d${i + 1}`, c * o, c * h, c * l, c * cl]); c *= cl; });
  return out;
}
const up = [1, 1.01, 1, 1.01], down = [1, 1, 0.99, 0.99];

// Symmetric +-1% days with symmetric levels (3 net moves either way): about half reach the target first.
let s = Sim.simulate(bars(Array(150).fill([up, down]).flat()), 100, 97.05, 103, rules);
assert(s.pTarget > 0.4 && s.pTarget < 0.6 && Math.abs(s.pTarget - s.pStop) < 0.06, JSON.stringify(s.pTarget));

// Every day rises 1%: every path reaches the target, and the price fan only rises.
s = Sim.simulate(bars(Array(300).fill(up)), 100, 97, 103, rules, { samples: 5 });
assert.strictEqual(s.pTarget, 1);
assert(s.fan.every((f, d) => d === 0 || f[2] > s.fan[d - 1][2]));
assert.strictEqual(s.samples.length, 5);
assert(s.samples.every((p) => p.out === 'target' && p.path.length === p.held + 1 && p.path.at(-1) >= 103));

// Every day opens 5% lower than the last close and keeps falling: the stop fills at the gap-down open.
s = Sim.simulate(bars(Array(300).fill([0.95, 0.95, 0.94, 0.95])), 100, 97, 110, rules);
assert.strictEqual(s.pStop, 1);
assert(Math.abs(s.expR - ((95 - 100) / 3 - 0.0025 * 100 / 3)) < 1e-9, String(s.expR));

// Same inputs, same answer; fan percentiles stay ordered; histogram keeps every path.
const b = bars(Array(150).fill([up, down]).flat());
assert.strictEqual(Sim.simulate(b, 100, 97.05, 103, rules).pTarget, Sim.simulate(b, 100, 97.05, 103, rules).pTarget);
assert(Sim.simulate(b, 100, 97.05, 103, rules).fan.every((f) => f.every((v, i) => i === 0 || v >= f[i - 1])));
assert.strictEqual(Sim.histogram(Sim.simulate(b, 100, 97.05, 103, rules).R).reduce((n, x) => n + x.n, 0), rules.paths);

// ATR of constant 2-point ranges with no gaps is 2.
assert(Math.abs(Sim.atr(Array.from({ length: 50 }, (_, i) => [i, 100, 101, 99, 100])) - 2) < 1e-9);

console.log('all checks passed');
