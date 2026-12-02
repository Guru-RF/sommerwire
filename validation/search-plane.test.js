const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
require('../engine.js');

const dipole = {
  freq: 14.1, ground: { type: 0 }, material: 0, z0: 50,
  wires: [{ x1: 0, y1: -5, z1: 10, x2: 0, y2: 5, z2: 10, r: 0.001, seg: 21 }],
  sources: [{ pos: 'w1c', mag: 1, phase: 0, ratio: 4 }], loads: [],
  feed: { cable: 'RG-58', len: 10 }
};
const xfmr = MM.XFMR_PRESETS.find(x => x.topo === 'guanella');
const tuner = { type: 'L', qL: 30, qC: 200, cmax: 2000, lmax: 25 };
const goals = { swr: { w: 1, target: 1 }, jx: { w: 0 }, gain: { w: 0 }, fb: { w: 0, cap: 30 }, el: { w: 0, target: 10 } };
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const src = html.match(/const WORKER_SRC = `([\s\S]*?)`;/)[1];
const fallbackSrc = html.slice(html.indexOf('// main-thread fallback mirrors the worker'), html.indexOf('/* ---------------- status / readout'));

function resonance(model, path) {
  const msg = { kind: 'res', id: 1, model, f: model.freq };
  if (path === 'worker') {
    let reply;
    const self = { postMessage(m) { reply = m; } };
    vm.runInNewContext(src, { MM, self });
    self.onmessage({ data: msg });
    assert.ok(reply.ok, reply.error);
    return reply.data;
  }
  const ctx = { WORKER_SRC: src, MM, S: { seq: 0 }, worker: null, setTimeout };
  vm.runInNewContext(fallbackSrc, ctx);
  return ctx.job(msg);
}

for (const [label, network] of [
  ['ideal ratio', {}], ['Guanella', { xfmr }],
  ['Guanella and antenna tuner', { xfmr, tuner: { ...tuner, at: 'antenna' } }],
  ['Guanella and radio tuner', { xfmr, tuner: { ...tuner, at: 'radio' } }]
]) {
  const m = { ...dipole, ...network };
  test(label + ': both optimizer paths score the feed-point columns of Calculate', () => {
    const freqs = [m.freq, 14.3];
    for (const withGain of [false, true]) {
      const g = { ...goals, gain: { w: +withGain } };
      const { per, cost } = MM.evalGoals(m, freqs, g);
      let expectedCost = 0;
      for (const [i, f] of freqs.entries()) {
        const a = MM.analyze(m, f);
        assert.notEqual(a.swr, a.feed.swr);
        assert.deepEqual([per[i].R, per[i].X, per[i].swr], [a.R, a.X, a.swr]);
        if (network.xfmr) assert.deepEqual([a.R, a.X], [a.xfmr.R, a.xfmr.X]);
        if (withGain) assert.equal(per[i].gain, a.gain);
        else assert.ok(Number.isNaN(per[i].gain));
        expectedCost += a.swr - 1 - (withGain ? a.gain / 3 : 0);
      }
      assert.equal(cost, expectedCost / freqs.length);
    }
  });

  for (const path of ['worker', 'fallback']) {
    test(label + ': ' + path + ' finds zero reactance at the reported feed point', async () => {
      const result = await resonance(m, path);
      const a = MM.analyze(m, result.f);
      assert.equal(result.X, a.X);
      assert.ok(Math.abs(a.X) <= 0.01, 'feed-point X = ' + a.X);
      // Check the crossing independently on both sides, using the full Calculate path.
      assert.ok(MM.analyze(m, result.f - 0.002).X < 0);
      assert.ok(MM.analyze(m, result.f + 0.002).X > 0);
    });
  }
}
