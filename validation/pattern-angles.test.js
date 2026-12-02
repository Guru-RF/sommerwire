const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

const rad = Math.PI / 180;
const near = (a, b, tol = 1e-10) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= tol, a + ' vs ' + b);
const sin = x => Math.sin(x * rad), cos = x => Math.cos(x * rad);
function summary(gain, ground, el = 0, az = 0, extra = {}) {
  const desired = gain(el, az);
  const r = { ground, el, az, gain: MM.dB(desired.h + desired.v), ...extra };
  const scan = MM.patternSummary(r, gain);
  let step;
  do { step = scan.next(); } while (!step.done);
  return step.value;
}

test('isotropic reference over a sphere and a hemisphere, with distinct noise normalizations', () => {
  const gain = () => ({ h: 0.6, v: 0.4 });
  const free = summary(gain, 0), ground = summary(gain, 1);
  near(free.rdf.allSky.db, 0);
  near(ground.rdf.allSky.db, MM.dB(2));
  near(ground.rdf.lowAngleNoise.db, 0);
  assert.equal(ground.rdf.allSky.reference, '4pi');
  assert.equal(ground.rdf.lowAngleNoise.reference, 'domain');
  assert.deepEqual([free.low, free.high, free.rdf.lowAngleNoise], [null, null, null]);
  near(free.skyPower, 1);
  near(ground.skyPower, 0.5);
  near(ground.low.h.meanDb, MM.dB(0.6));
  near(ground.low.v.meanDb, MM.dB(0.4));
  near(ground.high.total.meanDb, 0);
  near(ground.high.total.peak.db, 0);
});

test('short vertical over a perfect ground: analytic means, directivity and null H', () => {
  const s = summary(el => ({ h: 0, v: 3 * cos(el) ** 2 }), 1);
  // u = sin(el) is uniform in solid angle. <3(1-u²)> = 3 - (a²+ab+b²).
  const mean = (a, b) => 3 - (sin(a) ** 2 + sin(a) * sin(b) + sin(b) ** 2);
  near(s.rdf.allSky.db, MM.dB(3), 0.001);
  near(s.rdf.lowAngleNoise.db, MM.dB(3 / mean(0, 30)), 0.001);
  near(s.low.v.meanDb, MM.dB(mean(5, 30)), 0.001);
  near(s.high.total.meanDb, MM.dB(mean(60, 90)), 0.002);
  near(s.low.v.peak.db, MM.dB(3 * cos(5) ** 2));
  near(s.high.total.peak.db, MM.dB(3 * cos(60) ** 2));
  assert.deepEqual([s.peaks.h, s.low.h.peak, s.low.h.meanDb], [null, null, null]);
  assert.deepEqual([s.low.el0, s.low.el1, s.low.v.peak.el], [5, 30, 5]);
  assert.deepEqual([s.high.el0, s.high.el1, s.high.total.peak.el], [60, 90, 60]);
});

test('component searches refine across north and stop at both elevation window edges', () => {
  const lobe = (el, az, aimEl, aimAz) => ((1 + sin(el) * sin(aimEl) + cos(el) * cos(aimEl) * cos(az - aimAz)) / 2) ** 12;
  const gain = (el, az) => ({ h: 2 * lobe(el, az, 3.25, 359.25), v: 4 * lobe(el, az, 40.75, 151.5) });
  const s = summary(gain, 1, 40.75, 151.5);
  assert.deepEqual(s.desired, { el: 40.75, az: 151.5 });
  near(s.peaks.h.el, 3.25); near(s.peaks.h.az, 359.25); near(s.peaks.h.db, MM.dB(2));
  near(s.peaks.v.el, 40.75); near(s.peaks.v.az, 151.5); near(s.peaks.v.db, MM.dB(4));
  near(s.low.h.peak.el, 5); near(s.low.h.peak.az, 359.25);
  near(s.low.v.peak.el, 30); near(s.low.v.peak.az, 151.5);
  near(s.low.h.peak.db, MM.dB(gain(5, 359.25).h));
  near(s.low.v.peak.db, MM.dB(gain(30, 151.5).v));
  const below = summary((el, az) => ({ h: lobe(el, az, -32.25, 2.5), v: 0 }), 0, -32.25, 2.5);
  near(below.peaks.h.el, -32.25); near(below.peaks.h.az, 2.5);
});

test('a uniform power scale shifts gains but cancels in RDF; average before converting to dB', () => {
  const pattern = k => (el, az) => ({ h: k * (az < 180 ? 1 : 9), v: k });
  const raw = summary(pattern(1), 2, 15, 180), capped = summary(pattern(0.125), 2, 15, 180, { approx: true });
  near(raw.low.h.meanDb, MM.dB(5));
  near(capped.low.h.meanDb - raw.low.h.meanDb, MM.dB(0.125));
  near(capped.peaks.h.db - raw.peaks.h.db, MM.dB(0.125));
  near(capped.rdf.allSky.db, raw.rdf.allSky.db);
  near(capped.rdf.lowAngleNoise.db, raw.rdf.lowAngleNoise.db);
  assert.ok(capped.approx && !capped.overUnity && raw.overUnity);
  const zeroNoise = summary(el => ({ h: el > 35 ? 1 : 0, v: 0 }), 1, 90);
  assert.equal(zeroNoise.rdf.lowAngleNoise.db, null);
  const narrow = summary((el, az) => ({ h: el === 0.25 && az === 359.75 ? 10 : 1, v: 0 }), 1, 0.25, 359.75);
  assert.ok(narrow.coarse);
  near(narrow.rdf.allSky.db, MM.dB(20));
});

test('the first paint precedes sky sampling and a superseded result cannot publish its readouts', () => {
  const { readFileSync } = require('node:fs'), vm = require('node:vm');
  const html = readFileSync(require.resolve('../index.html'), 'utf8');
  const code = html.slice(html.indexOf('function patternMetricsHtml'), html.indexOf('function drawPatterns()'));
  const frames = [], timers = [], sampled = [];
  const nodes = {}, S = {};
  const $ = id => nodes[id] ||= { offsetParent: true, replaceChildren() { this.innerHTML = ''; } };
  let clock = 0;
  const show = vm.runInNewContext(code + '\nshowPatternSummary', { S, $, fmt: (n, d) => n.toFixed(d), renderReadout() {},
    requestAnimationFrame: cb => frames.push(cb), setTimeout: cb => timers.push(cb), performance: { now: () => clock += 10 },
    MM: { *patternSummary(r) { sampled.push(r.f); yield; return summary(() => ({ h: 1, v: 1 }), r.ground); } } });
  const result = (f, ground) => ({ f, ground, field: {}, el: 0, gainH: 0, gainV: 0 });
  const old = S.last = result(7, 2);
  show(old);
  assert.equal(timers.length, 0, 'no scan timer before the rendering frame');
  assert.equal(frames.length, 1);
  frames.shift()(); timers.shift()();
  const free = S.last = result(14, 0);
  show(free);
  frames.shift()();
  while (timers.length) timers.shift()();
  assert.equal(old.patternSummary, undefined);
  assert.equal(free.patternSummary.rdf.lowAngleNoise, null);
  const metrics = $('#patMetrics').innerHTML;
  assert.match(metrics, /All-sky RDF/); assert.doesNotMatch(metrics, /Low-angle noise RDF|5–30°/);
  show(free);
  assert.deepEqual(sampled, [7, 14]); assert.equal(frames.length, 0);
  show({ ...free, field: undefined });
  assert.equal($('#patMetrics').innerHTML, metrics, 'a completed summary can travel without the currents');
  show(null);
  assert.equal($('#patMetrics').innerHTML, '');
  assert.equal($('#patPolDetail').textContent, '');
});
