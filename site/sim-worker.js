/* Runs the 10,000-path simulation off the main thread, so the page stays smooth while it computes. */
importScripts('sim.js');
self.onmessage = (e) => {
  const { id, bars, entry, stop, target, rules, samples } = e.data;
  const t0 = performance.now();
  const r = Sim.simulate(bars, entry, stop, target, rules, { samples });
  self.postMessage({ id, ms: performance.now() - t0, result: r }, [r.R.buffer]);
};
