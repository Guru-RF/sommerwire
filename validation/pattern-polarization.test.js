// Display polarization is the solid-angle integral of the two local components.
const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
require('../engine.js');

const rad = Math.PI / 180;
function summarize(result, gain) {
  const scan = MM.patternSummary(result, gain);
  let step;
  do { step = scan.next(); } while (!step.done);
  return step.value;
}

test('the azimuth seam is sampled once, including all local bases at each pole', () => {
  const seen = new Set();
  const result = { ground: 0, el: 90, az: 0, gain: 0 };
  // Short horizontal dipole along X. At this maximum only theta is present.
  const scan = MM.patternSummary(result, (el, az) => {
    const key = [el, az].join(',');
    assert.ok(az >= 0 && az < 360);
    seen.add(key);
    return { h: Math.sin(az * rad) ** 2, v: (Math.sin(el * rad) * Math.cos(az * rad)) ** 2 };
  });
  assert.equal(seen.size, 0, 'requesting the optional scan does no sampling');
  const first = scan.next();
  assert.ok(!first.done && seen.size > 0 && seen.size < 181 * 90, 'yields before the sky is complete');
  let step;
  do { step = scan.next(); } while (!step.done);
  for (const el of [-90, 0, 90]) for (let az = 0; az < 360; az += 4) assert.ok(seen.has(el + ',' + az));
  assert.equal(step.value.polarization.label, 'Mostly H');
  assert.ok(Math.abs(step.value.polarization.hFraction - 0.75) < 0.0001);
  assert.ok(Math.abs(step.value.polarization.vFraction - 0.25) < 0.0001);
});

test('mixed, mostly and single-component labels follow the integrated power ratio', () => {
  for (const [h, v, label] of [[1, 1, 'Mixed H+V'], [1, 10 ** 0.29, 'Mixed H+V'],
    [1, 10 ** 0.3, 'Mostly V'], [100, 1, 'Horizontal'], [0, 1, 'Vertical']]) {
    const result = { ground: 1, el: 0, az: 0, gain: MM.dB(h + v) };
    const s = summarize(result, () => ({ h, v }));
    assert.equal(s.polarization.label, label);
    assert.ok(Math.abs(s.polarization.hFraction - h / (h + v)) < 1e-12);
  }
  for (const v of [0, -1, NaN, Infinity]) {
    assert.equal(summarize({ ground: 1, el: 0, az: 0, gain: -300 }, () => ({ h: 0, v })), null);
  }
});

test('a packed far field can be sampled again with its original gain cap', () => {
  const model = { wires: [{ x1: 0, y1: -5, z1: 0.1, x2: 0, y2: 5, z2: 0.1, r: 0.001, seg: 21 }],
    sources: [{ pos: 'w1c', mag: 1, phase: 0 }], ground: { type: 2, nf: 'perfect', eps: 13, sigma: 0.005 } };
  const a = MM.analyze(model, 14.15);
  assert.ok(a.capDb > 0);
  const gain = MM.patternGain(structuredClone(a.pat.field));
  for (const [el, az] of [[0, 0], [3.25, 359.75], [30, 180], [90, 45]]) {
    assert.deepEqual(gain(el, az), a.pat.gain(el, az));
  }
});

test('H/V overlay has two distinct traces; legacy cuts, held total and references keep their meanings', () => {
  const html = readFileSync(require.resolve('../index.html'), 'utf8');
  const menu = html.match(/<select id="polSel"[^>]*>([\s\S]*?)<\/select>/)[1];
  assert.deepEqual([...menu.matchAll(/value="([^"]+)"/g)].map(m => m[1]), ['tot', 'h', 'v', 'all', 'hv']);
  const plotting = html.slice(html.indexOf('function drawPatterns()'), html.indexOf("$('#polSel').onchange"));
  const nodes = {}, calls = [];
  const $ = id => nodes[id] ||= { offsetParent: true };
  const r = { f: 14, ground: 1, el: 30, az: 2, gain: 6, fb: 8, cutAz: [[0, 1, 2, 3]], cutEl: [[90, 4, 5, 6]] };
  const held = { gain: 8, label: 'reference', cutAz: [[0, 7, 8, 9]], cutEl: [[90, 10, 11, 12]] };
  const draw = vm.runInNewContext(plotting + '\ndrawPatterns', { $, S: { last: r, held }, css: x => x, fmt: String,
    drawFF3D() {}, showPatternSummary() {}, drawPolar(cv, series, half, ref) { calls.push({ series, half, ref }); } });
  for (const [mode, cols] of Object.entries({ tot: [1], h: [2], v: [3], all: [1, 2, 3], hv: [2, 3] })) {
    $('#polSel').value = mode;
    calls.length = 0;
    draw();
    for (const [i, call] of calls.entries()) {
      const colOffset = i * 3;
      assert.deepEqual(Array.from(call.series, s => s.pts[0][1]), [7, ...cols].map(x => x + colOffset));
      assert.ok(call.series[0].dash);
      assert.equal(call.half, i === 1);
      assert.equal(call.ref, 8);
    }
    assert.equal(calls.length, 2);
    if (mode === 'hv') {
      assert.deepEqual(Array.from(calls[0].series.slice(1), s => s.color), ['--trace2', '--trace3']);
      assert.match($('#patLegend').innerHTML, /Horizontal.*Vertical/);
      assert.doesNotMatch($('#patLegend').innerHTML, /Total|Mixed/);
    }
  }
});
