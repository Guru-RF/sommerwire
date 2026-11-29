'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
require(path.join(ROOT, 'engine.js')); require(path.join(ROOT, 'structgen.js')); require(path.join(ROOT, 'efhwgen.js'));
const ctx = vm.createContext({ MM: globalThis.MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)) });
vm.runInContext(html.slice(html.indexOf('const NF_MODES'), html.indexOf('/* ---------------- worker')), ctx);
const EXAMPLES = vm.runInContext('EXAMPLES', ctx);
const WC = ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'r', 'seg'];
const EFOC17 = 'RF.Guru EFOC17 end-fed off-centre, 40/20/17/15/10 m, 4:1, flat top';
const EFOC17_BANDS = [7.1, 14.175, 18.118, 21.225, 28.5];

test('EFOC17 built-in uses the supplied model and solves exactly five default bands', () => {
  const i = EXAMPLES.findIndex(ex => ex.name === EFOC17);
  assert.ok(i >= 0, 'the canonical example is registered');
  const model = vm.runInContext('S.model = normalize(clone(EXAMPLES[' + i + ']))', ctx);
  const { name, comment, wires, ...settings } = JSON.parse(JSON.stringify(model));
  assert.deepEqual(wires.map(w => WC.map(c => Number(w[c]))), [
    [0, 0, 8, 16.8, 0, 8, 1, -1], [0, 0, 8, 0, -3.637, 5.9, 3.6, -1]
  ]);
  assert.deepEqual(settings, {
    freq: 7.1, pol: 'hv', bands: EFOC17_BANDS, material: 1, z0: 50,
    sources: [{ pos: 'w1b', phase: 0, mag: 1, ratio: 4 }],
    loads: [], tls: [], objects: [],
    ground: { type: 2, height: 0, eps: 5, sigma: 0.001, nf: 'sommerfeld' },
    seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 },
    ins: { t: 0, er: 3.5, tand: 0.02, wires: '' },
    boom: { d: 50, mount: 'none', axis: 'x' }
  });
  assert.match(comment, /4:1 unun/);
  const num = vm.runInContext('numericModel()', ctx);
  const swr = [2.113, 2.435, 11.827, 2.232, 2.089];
  for (const [i, f] of EFOC17_BANDS.entries()) {
    const out = globalThis.MM.analyze(num, f);
    assert.equal(out.approx, false);
    assert.equal(out.res.mirrorMix, false);
    assert.ok(Math.abs(out.swr - swr[i]) < 0.001, f + ' MHz SWR ' + out.swr);
  }
});
