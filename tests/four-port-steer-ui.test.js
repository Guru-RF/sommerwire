// The steering readout on the page side of the four-port study (fourport-ui.js) in Node, with fakes for the page, the
// worker and the animation frame: the readout after an answer at the default elevation, one evaluation per frame for
// a burst of edits, elevation and drive edits that never start a job, the fields and not the model's sources, refused
// elevations and drives before any pattern, frames that come after a clear, a refusal, another run or a change of the
// model, an answer whose steering data cannot be read (the study's numbers stay), a failing pattern, and a change of
// the ground (εr, σ) that clears it although Y stays the same.
// Thresholds and gates: /home/ure/.hermes/cache/scratch/sw-steering-preview/PREREG.md (R2, R4, R6, R11, N11, H2).
// Run from the repository root:  node --test tests/four-port-steer-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const plain = x => JSON.parse(JSON.stringify(x));
// the page's modules in this process, with the page's own engine.js (makePattern)
['engine.js', 'fourport.js', 'fourport-ui.js'].forEach(f => require(path.join(ROOT, f)));
const { MM } = globalThis, FP = globalThis.SWFourPort, UIX = globalThis.SWFourPortUI;

// the worker script exactly as the runner makes it; its answer cloned as postMessage clones it (typed arrays kept)
const WORKER_SCRIPT = FP.instrument(read('engine.js')) + '\n' + read('fourport.js') + '\nSWFourPort.serve(self);\n';
function answer(model, f = 7.1, run = 1) {
  const out = [], scope = vm.createContext({ performance, postMessage: m => out.push(structuredClone(m)) });
  scope.self = scope;
  vm.runInContext(WORKER_SCRIPT, scope, { filename: 'four-port worker' });
  scope.onmessage({ data: { kind: 'four-port', run, model: plain(model), f } });
  return out[0];
}
const SNAP = plain(FP.SNAPSHOTS[0].model);
const D0 = [[1, 0], [3.0118, -50.89], [3.0118, -50.89], [5.0628, -81.42]];
const PORTS = ['w1b', 'w2b', 'w3b', 'w4b'];
// the bundled drive, its rows in the bundled order (w2b, w1b, w3b, w4b)
const MODEL = Object.assign({ name: '4-square vertical array, 40 m' }, SNAP, {
  sources: [1, 0, 2, 3].map(k => ({ pos: PORTS[k], mag: D0[k][0], phase: D0[k][1], ratio: 1 }))
});
const REPLY = answer(MODEL);

function harness() {
  const h = { model: plain(MODEL), f: 7.1, jobs: [], renders: 0, timers: [], frames: [], cancelled: [] };
  h.ctl = UIX.createController({
    input: () => ({ model: plain(h.model), f: h.f }),
    runner: (job, deliver) => { const j = { job, deliver, cancelled: 0 }; h.jobs.push(j); return { cancel() { j.cancelled++; } }; },
    render: () => { h.renders++; },
    setTimer: (fn, ms) => { h.timers.push({ fn, ms, cleared: false }); return h.timers.length - 1; },
    clearTimer: id => { if (h.timers[id]) h.timers[id].cleared = true; },
    frame: fn => { h.frames.push(fn); return h.frames.length; },
    cancelFrame: id => { h.cancelled.push(id); }
  });
  h.st = () => h.ctl.state();
  h.reply = (msg = REPLY, k = h.jobs.length - 1) => h.jobs[k].deliver(Object.assign({}, msg, { run: h.jobs[k].job.run }));
  // run the frames asked for so far, as the browser would before its next paint
  h.tick = () => { const fs2 = h.frames.splice(0); fs2.forEach(fn => fn()); return fs2.length; };
  return h;
}
// makePattern calls on the page, and any solve (there must be none)
function counting(fn) {
  const c = { makePattern: 0, solve: 0, analyze: 0, analyzeSolved: 0, solvedMesh: 0 }, orig = {};
  for (const k of Object.keys(c)) { orig[k] = MM[k]; MM[k] = function () { c[k]++; return orig[k].apply(this, arguments); }; }
  try { fn(c); } finally { Object.assign(MM, orig); }
  return c;
}
const direct = (rows, e) => FP.steer(REPLY.study, rows.map(([m, p]) => FP.phasor(m, p)), e);

test('after an answer: the readout of the drive in the fields at 24.5°, computed in the next frame (R4, R11)', () => {
  const h = harness();
  assert.equal(h.st().steer, null); assert.equal(h.st().elev, '');
  h.ctl.start();
  assert.equal(h.frames.length, 0, 'nothing before an answer');
  const c = counting(() => {
    h.reply();
    const st = h.st();
    assert.equal(st.phase, 'done'); assert.equal(st.steerOk, true); assert.equal(st.elev, '24.5');
    assert.equal(st.steerPending, true); assert.equal(st.steer, null); assert.equal(h.frames.length, 1);
    assert.equal(h.tick(), 1);
  });
  assert.equal(c.makePattern, 1); assert.equal(c.solve + c.analyze + c.analyzeSolved + c.solvedMesh, 0);
  const s = h.st().steer;
  assert.equal(s.state, 'figures'); assert.equal(s.el, 24.5); assert.equal(s.heading, 45);
  assert.deepEqual(s.stamp, { inputs: D0.map(r => r.map(String)), elev: '24.5' });
  assert.equal(JSON.stringify(Object.assign({}, s, { stamp: undefined })), JSON.stringify(direct(D0, 24.5)));
  assert.match(UIX.steerText(s), /^At 24\.5° elevation, in this azimuth cut: strongest at azimuth 45\.0°; front-to-back 25\.8 dB against 225\.0°; deepest null 29\.8 dB below the strongest, at 187\.4° and 262\.6°\.$/);
  assert.equal(h.jobs.length, 1);
});

test('a burst of edits is one evaluation, with the fields as they are in that frame; never a job or a solve (B3, R2)', () => {
  const h = harness();
  h.ctl.start(); h.reply(); h.tick();
  const renders = h.renders;
  const c = counting(() => {
    for (let i = 0; i < 50; i++) h.ctl.setInput(3, 'ph', String(-81.42 + i * 0.3));
    for (let i = 0; i < 10; i++) h.ctl.setElevation(String(20 + i));
    assert.equal(h.st().steerPending, true);
    assert.equal(h.frames.length, 1, 'one frame asked for the whole burst');
    assert.equal(h.tick(), 1);
  });
  assert.equal(c.makePattern, 1, 'one pattern for 60 edits');
  assert.equal(c.solve + c.analyze + c.analyzeSolved + c.solvedMesh, 0);
  assert.equal(h.jobs.length, 1, 'no job for an edit');
  const rows = [D0[0], D0[1], D0[2], [5.0628, -81.42 + 49 * 0.3]];
  const s = h.st().steer;
  assert.equal(s.el, 29); assert.deepEqual(s.stamp.inputs[3], ['5.0628', String(-81.42 + 49 * 0.3)]);
  assert.equal(JSON.stringify(Object.assign({}, s, { stamp: undefined })), JSON.stringify(direct(rows, 29)));
  assert.ok(h.renders > renders);
  // the model's drive back: one more evaluation, the fields of the model as studied
  h.ctl.resetDrive(); assert.equal(h.tick(), 1);
  assert.deepEqual(h.st().steer.stamp.inputs, D0.map(r => r.map(String)));
  assert.equal(h.st().steer.el, 29, 'the elevation stays');
});

test('the fields, not the model: a source edit in the model clears the study and its readout at once (R2, R11)', () => {
  const h = harness();
  h.ctl.start(); h.reply(); h.tick();
  h.ctl.setInput(1, 'mag', '2'); h.tick();
  assert.equal(h.st().steer.stamp.inputs[1][0], '2');
  h.model.sources[0].phase = 10;   // the model's own source table, not the study's field
  h.ctl.invalidate();
  const st = h.st();
  assert.equal(st.phase, 'idle'); assert.equal(st.steer, null); assert.equal(st.steerOk, false); assert.equal(st.steerPending, false); assert.equal(st.elev, '');
  assert.equal(h.frames.length, 0);
});

test('refused before any pattern: an elevation outside 1–80° or not a number, a drive field that is not a number (R4, R6)', () => {
  const h = harness();
  h.ctl.start(); h.reply(); h.tick();
  const c = counting(() => {
    for (const t of ['0', '0.5', '80.5', 'NaN', '', 'abc', '-5', '1e400']) {
      h.ctl.setElevation(t); h.tick();
      assert.equal(h.st().steer.state, 'bad-elevation', JSON.stringify(t));
      assert.match(UIX.steerText(h.st().steer), /^Enter an elevation from 1 to 80 degrees above the horizon/);
    }
    h.ctl.setElevation('10'); h.ctl.setInput(2, 'ph', 'x'); h.tick();
    assert.equal(h.st().steer.state, 'bad-drive');
    assert.equal(h.st().replay, null);
  });
  assert.equal(c.makePattern, 0);
  for (const t of ['1', '80', ' 60 ']) { h.ctl.setInput(2, 'ph', '-50.89'); h.ctl.setElevation(t); h.tick(); assert.equal(h.st().steer.state, 'figures', t); }
  h.ctl.setInput(0, 'mag', '0'); h.ctl.setInput(1, 'mag', '0'); h.ctl.setInput(2, 'mag', '0'); h.ctl.setInput(3, 'mag', '0'); h.tick();
  assert.equal(h.st().steer.state, 'no-drive');
  assert.equal(UIX.steerText(h.st().steer), 'No drive: all four ports at 0 V, so there is no field to read.');
});

test('a frame after a clear, a refusal, another run or a change of the model does nothing (R11)', () => {
  const c = counting(() => {
    // cleared by a change before its frame
    let h = harness(); h.ctl.start(); h.reply();
    h.model.ground.sigma = 0.03; h.ctl.invalidate();
    assert.equal(h.tick(), 1); assert.equal(h.st().steer, null); assert.equal(h.st().phase, 'idle');
    // the model changed without the page saying so: the frame checks the key, and clears
    h = harness(); h.ctl.start(); h.reply(); h.tick();
    h.ctl.setInput(0, 'ph', '5');
    h.model.ground.eps = 5;
    assert.equal(h.tick(), 1);
    assert.equal(h.st().phase, 'idle'); assert.equal(h.st().steer, null); assert.equal(h.st().result, null); assert.equal(h.st().cleared, true);
    // a new press of the same model after a clear: the old frame belongs to the old run
    h = harness(); h.ctl.start(); h.reply();
    const stale = h.frames.splice(0);
    h.model.wires[0].z2 = 10.2; h.ctl.invalidate(); h.model.wires[0].z2 = 10.13;
    h.ctl.start();
    stale.forEach(fn => fn());
    assert.equal(h.st().phase, 'running'); assert.equal(h.st().steer, null);
    h.reply(); assert.equal(h.st().elev, '24.5'); h.tick();
    assert.equal(h.st().steer.state, 'figures'); assert.equal(h.st().run, 2);
    // a refusal (the answer is not a study): no readout, no frame
    h = harness(); h.ctl.start();
    h.reply({ done: true, ok: false, refused: true, error: 'Not the supported model.' });
    assert.equal(h.st().phase, 'error'); assert.equal(h.frames.length, 0); assert.equal(h.st().steer, null);
  });
  assert.equal(c.solve + c.analyze + c.analyzeSolved + c.solvedMesh, 0);
  assert.equal(c.makePattern, 2, 'only the two current readouts were evaluated');
});

test('steering data that cannot be read: the readout is withheld with its reason, the study’s numbers stay (R1)', () => {
  for (const [label, edit] of [
    ['a JSON round trip', st => plain(st)],
    ['no steering data', st => { const x = structuredClone(st); delete x.steer; return x; }],
    ['a NaN current', st => { const x = structuredClone(st); x.steer.re[1][3] = NaN; return x; }],
    ['short arrays', st => { const x = structuredClone(st); x.steer.im = x.steer.im.map(a => a.subarray(1)); return x; }]
  ]) {
    const h = harness(); h.ctl.start();
    const c = counting(() => { h.reply(Object.assign({}, REPLY, { study: edit(REPLY.study) })); h.tick(); });
    const st = h.st();
    assert.equal(st.phase, 'done', label); assert.ok(st.replay && Number.isFinite(st.replay.total), label + ': the study’s numbers stand');
    assert.equal(st.steerOk, false, label); assert.equal(st.steer.state, 'unavailable', label);
    assert.match(UIX.steerText(st.steer), /^The steering readout is not available for this answer/);
    assert.equal(c.makePattern, 0, label);
    assert.equal(h.ctl.setElevation('30'), false, label);
    h.ctl.setInput(0, 'mag', '2'); assert.equal(h.frames.length, 0, label);
  }
  // a pattern that fails: withheld, nothing thrown into the page
  const h = harness(); h.ctl.start(); h.reply();
  const orig = MM.makePattern;
  MM.makePattern = () => { throw new Error('broken'); };
  try { h.tick(); } finally { MM.makePattern = orig; }
  assert.equal(h.st().steer.state, 'unavailable'); assert.equal(h.st().phase, 'done');
});

test('the ground: εr and σ leave Y as it was, and still clear the readout; the new study gives the new figure (N11)', () => {
  const variant = plain(MODEL); variant.ground.sigma = 0.03;
  const other = answer(variant);
  assert.equal(other.ok, false, 'the page’s admission refuses another ground');
  // a test-only relaxed admission (the page never does this), to follow one study to the next
  const admit = FP.admit;
  FP.admit = (model, f) => (FP.same(Object.assign({}, model.ground, { sigma: 0.005 }), SNAP.ground) ? { ok: true, snapshot: 'test', title: 'test', ports: FP.physicalOrder(model.sources) } : admit(model, f));
  try {
    const core = (m) => { const ctx = vm.createContext({ performance }); vm.runInContext(read('fourport.js'), ctx); vm.runInContext(FP.instrument(read('engine.js')), ctx); return structuredClone(ctx.SWFourPort.core(plain(m), 7.1, PORTS)); };
    const h = harness();
    h.ctl.start(); h.reply(); h.tick();
    const before = h.st().steer.fbDb;
    h.model.ground.sigma = 0.03; h.ctl.invalidate();
    assert.equal(h.st().steer, null, 'cleared in the same call'); assert.equal(h.st().phase, 'idle');
    assert.equal(h.ctl.start(), true);
    const study = core(h.model);
    study.Y.forEach((row, i) => row.forEach((z, j) => assert.ok(Object.is(z[0], REPLY.study.Y[i][j][0]) && Object.is(z[1], REPLY.study.Y[i][j][1]), 'Y as before')));
    h.reply({ done: true, ok: true, study: Object.assign(study, { snapshot: 'test' }) }); h.tick();
    const after = h.st().steer;
    assert.equal(after.state, 'figures');
    assert.ok(Math.abs(after.fbDb - before) > 0.01, 'F/B ' + before + ' → ' + after.fbDb);
    assert.equal(JSON.stringify(Object.assign({}, after, { stamp: undefined })), JSON.stringify(FP.steer(study, D0.map(([m, p]) => FP.phasor(m, p)), 24.5)));
  } finally { FP.admit = admit; }
});

test('the answer carries 16,320 bytes of steering data at the snapshot, typed, through the worker’s message (H2)', () => {
  const s = REPLY.study.steer;
  assert.equal(FP.steerReadable(REPLY.study), true);
  assert.equal(Object.prototype.toString.call(s.geom), '[object Float64Array]');
  assert.equal(s.geom.byteLength + s.re.concat(s.im).reduce((a, x) => a + x.byteLength, 0), 16320);
});

test('the readout’s text: azimuths 0.0–359.9° in the model frame (one that rounds to 360.0 reads 0.0), bounds and several nulls (R10)', () => {
  const fig = o => UIX.steerText(Object.assign({ state: 'figures', el: 24.5, heading: 45, backAz: 225, fbDb: 25.76, nullDepthDb: 29.78, nullAz: [187.42, 262.58], nullCount: 2 }, o));
  assert.equal(fig({ heading: 359.96, backAz: 179.96, fbDb: 12.34, nullDepthDb: 20.04, nullAz: [0.04, 359.94] }),
    'At 24.5° elevation, in this azimuth cut: strongest at azimuth 0.0°; front-to-back 12.3 dB against 180.0°; deepest null 20.0 dB below the strongest, at 0.0° and 359.9°.');
  assert.match(fig({ heading: 359.949 }), /strongest at azimuth 359\.9°;/);
  assert.match(fig({ heading: 359.95 }), /strongest at azimuth 0\.0°;/);
  assert.match(fig({ heading: 0 }), /strongest at azimuth 0\.0°;/);
  assert.doesNotMatch(fig({ heading: 359.999, nullAz: [359.97] }), /360\.0/);
  assert.equal(fig({ fbDb: null, nullDepthDb: null, nullAz: [225] }),
    'At 24.5° elevation, in this azimuth cut: strongest at azimuth 45.0°; front-to-back more than 40 dB against 225.0°; deepest null more than 40 dB below the strongest, at 225.0°.');
  assert.match(fig({ nullAz: 'several', nullCount: 3 }), /deepest null 29\.8 dB below the strongest, in several directions\.$/);
  assert.match(fig({ el: 10 }), /^At 10° elevation, /);
  for (const t of [fig({}), fig({ fbDb: null, nullDepthDb: null, nullAz: [225] }), UIX.steerText({ state: 'no-heading', why: 'flat', el: 24.5 }), UIX.steerText({ state: 'no-heading', why: 'rival', el: 24.5 })]) assert.doesNotMatch(t, /dBi|−0\.0|-0\.0/);
});
