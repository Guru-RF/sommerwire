// Close parallel wires whose segment ends do not line up (closemesh.js) in a real headless Chromium: one warning in the
// warning list of the Calculate tab after the solver's own, counted in the status line, with the result as solved; no
// warning for wires whose segment ends line up; the same on a phone, without a worker, and per band; nothing of it in
// ?embed=1; a model that cannot be solved is an error, as before, and not this warning.
// Run from the repository root:  node --test tests/   (skips without Chromium; see tests/chromium.js)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { launch, skip } = require('./chromium.js');
const A = require('./fixtures/integration-app');
require(path.join(__dirname, '..', 'closemesh.js'));
const { MM, SWShare, SWCloseMesh } = globalThis;

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });
const opts = { skip: skip(), timeout: 180000 };

// two 10 m wires 10 m up, gap apart, a segments on the fed one and b on the other (as the page edits them: r in mm)
const w = (x1, y1, z1, x2, y2, z2, seg) => ({ x1: String(x1), y1: String(y1), z1: String(z1), x2: String(x2), y2: String(y2), z2: String(z2), r: '1', seg: String(seg) });
const pair = (a, b, gap, extra) => Object.assign({ name: 'Close pair ' + a + '/' + b, freq: 14.175, wires: [w(-5, 0, 10, 5, 0, 10, a), w(-5, gap, 10, 5, gap, 10, b)],
  sources: [{ pos: 'w1c', phase: 0, mag: 1 }], loads: [], tls: [], ground: { type: 0, height: 0 }, material: 0, z0: 50, bands: [] }, extra || {});
const link = (model, f) => SWShare.encode({ model, calcFreq: f || model.freq, view: {} });   // a promise of the '#sw=…' hash
// the impedance as the readout shows it, from the engine here
const zOf = (model, f) => { const s = MM.solve(A.numeric(model), f || model.freq).sources[0]; return s.R.toFixed(1) + (s.X >= 0 ? ' + j' : ' − j') + Math.abs(s.X).toFixed(1); };
const PAIR = /^Close parallel wires: w1 and w2 \(0\.05 m apart, 20 and 80 segments\) run side by side closer than half a segment, and their segment ends do not line up there\./;

const DONE = `(() => { const p = document.querySelector('#status .pill'); return !!p && /^(Calculated|Error)$/.test(p.textContent) && !document.querySelector('#bandRes [aria-busy="true"]'); })()`;
const NO_WORKER = async send => send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(window, 'Worker', { value: undefined, configurable: true, writable: true });" });
const STATE = `(() => { const t = e => e ? e.textContent.replace(/\\s+/g, ' ').trim() : null, li = c => [...document.querySelectorAll('#warnList li' + c)].map(t);
  return { pill: t(document.querySelector('#status .pill')), pillClass: document.querySelector('#status .pill').className, status: t(document.querySelector('#status span:last-child')),
    all: li(''), solver: li(':not([class])'), topo: li('.topo'), mesh: li('.mesh'), notes: li('.note'), z: t(document.querySelector('#roZ')),
    sw: document.documentElement.scrollWidth, vw: innerWidth }; })()`;
const count = s => { const m = /(\d+) warning\(s\) on the Calculate tab/.exec(s.status); return m ? +m[1] : 0; };
const onCalcTab = p => p.evaluate(`(document.querySelector('[data-tab="calc"]').click(), true)`);
const LOOK = `(() => { const li = document.querySelector('#warnList li.mesh'), l = document.querySelector('#warnList'), b = li.getBoundingClientRect(), lb = l.getBoundingClientRect();
  return { visible: b.width > 0 && b.height > 0, right: Math.round(lb.right), colour: getComputedStyle(li).color, list: getComputedStyle(l).color,
    err: (() => { const x = document.createElement('span'); x.className = 'pill err'; document.body.appendChild(x); const c = getComputedStyle(x).color; x.remove(); return c; })(),
    sw: document.documentElement.scrollWidth, vw: innerWidth }; })()`;

test('desktop: 20 and 80 segments 50 mm apart are one warning after the solver\'s, counted in the status, the result as solved', opts, async () => {
  const m = pair(20, 80, 0.05), p = await browser.page({ width: 1440, height: 900, url: await link(m), fresh: true });
  try {
    await p.until(`${DONE} && document.querySelectorAll('#warnList li.mesh').length === 1`, 90000);
    const s = await p.evaluate(STATE);
    assert.equal(s.pill, 'Calculated'); assert.match(s.pillClass, /\bok\b/, 'not an error');
    assert.equal(s.mesh.length, 1); assert.match(s.mesh[0], PAIR);
    assert.match(s.mesh[0], /This is a warning about the mesh, not an error: the result is as solved and nothing was changed\./);
    assert.deepEqual(s.all, s.solver.concat(s.topo, s.mesh, s.notes), 'after the solver\'s and the junction warnings, before the notes');
    assert.equal(count(s), s.solver.length + s.topo.length + 1, 'counted once with the other warnings');
    assert.equal(s.z, zOf(m), 'the impedance the engine gives');
    assert.equal(s.z, '16.8 − j69.3');
    await onCalcTab(p);
    const look = await p.evaluate(LOOK);
    assert.equal(look.visible, true);
    assert.equal(look.colour, look.list, 'in the warning colour of the list'); assert.notEqual(look.colour, look.err, 'not the colour of an error');
    assert.ok(look.sw <= look.vw && look.right <= look.vw, JSON.stringify(look));
  } finally { await p.close(); }
});

test('desktop: segment ends that line up (80 and 80, 20 and 20) give no warning, and the status counts none of it', opts, async () => {
  for (const [a, b, z] of [[80, 80, '17.6 − j69.6'], [20, 20, null]]) {
    const m = pair(a, b, 0.05), p = await browser.page({ width: 1440, height: 900, url: await link(m), fresh: true });
    try {
      await p.until(DONE, 90000);
      const s = await p.evaluate(STATE);
      assert.equal(s.pill, 'Calculated');
      assert.deepEqual(s.mesh, [], a + '/' + b);
      assert.ok(!s.all.some(x => /Close parallel/.test(x)), a + '/' + b);
      assert.equal(count(s), s.solver.length + s.topo.length);
      assert.equal(s.z, zOf(m)); if (z) assert.equal(s.z, z);
    } finally { await p.close(); }
  }
});

test('phone: the warning wraps inside the page', opts, async () => {
  const p = await browser.page({ width: 360, height: 780, mobile: true, url: await link(pair(20, 80, 0.05)), fresh: true });
  try {
    await p.until(`${DONE} && document.querySelectorAll('#warnList li.mesh').length === 1`, 90000);
    await onCalcTab(p);
    const look = await p.evaluate(LOOK);
    assert.equal(look.visible, true);
    assert.ok(look.sw <= look.vw && look.right <= look.vw, JSON.stringify(look));
  } finally { await p.close(); }
});

test('without a worker (the page solves on its own thread): the same warning and the same impedance', opts, async () => {
  const m = pair(20, 80, 0.05), p = await browser.page({ width: 1280, height: 900, url: await link(m), fresh: true, setup: NO_WORKER });
  try {
    await p.until(`${DONE} && document.querySelectorAll('#warnList li.mesh').length === 1`, 90000);
    assert.equal(await p.evaluate(`typeof Worker`), 'undefined');
    const s = await p.evaluate(STATE);
    assert.equal(s.pill, 'Calculated'); assert.match(s.mesh[0], PAIR); assert.equal(s.z, zOf(m));
  } finally { await p.close(); }
});

test('per band: a pair at 1.85 MHz (λ/50 3.2 m) is no pair at 28.5 MHz (λ/50 0.21 m); the warning follows the band picked', opts, async () => {
  const m = pair(4, 6, 0.3, { freq: 1.85, bands: [1.85, 28.5] }), p = await browser.page({ width: 1440, height: 900, url: await link(m, 1.85), fresh: true });
  try {
    await p.until(`${DONE} && document.querySelectorAll('#bandRes [data-band]').length === 2 && document.querySelectorAll('#warnList li.mesh').length === 1`, 90000);
    let s = await p.evaluate(STATE);
    assert.match(s.mesh[0], /^Close parallel wires: w1 and w2 \(0\.3 m apart, 4 and 6 segments\)/);
    await p.evaluate(`(document.querySelector('#bandRes [data-band="28.5"]').click(), true)`);
    await p.until(`${DONE} && document.querySelector('#roZ').textContent.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(zOf(m, 28.5))}`, 90000);
    s = await p.evaluate(STATE);
    assert.deepEqual(s.mesh, [], 'none at 28.5 MHz'); assert.equal(count(s), s.solver.length + s.topo.length);
    await p.evaluate(`(document.querySelector('#bandRes [data-band="1.85"]').click(), true)`);
    await p.until(`${DONE} && document.querySelectorAll('#warnList li.mesh').length === 1`, 90000);
    s = await p.evaluate(STATE);
    assert.equal(s.z, zOf(m, 1.85));
  } finally { await p.close(); }
});

test('a model that cannot be solved is an error, as before, and not this warning', opts, async () => {
  // the same pair below the ground: the check would find it, the solver refuses the model
  const m = pair(20, 80, 0.05, { wires: [w(-5, 0, -1, 5, 0, -1, 20), w(-5, 0.05, -1, 5, 0.05, -1, 80)], ground: { type: 1, height: 0 } });
  assert.equal(SWCloseMesh.analyze(A.numeric(m), 14.175, { userWires: 2 }).count, 1);
  assert.throws(() => MM.solve(A.numeric(m), 14.175), /extends below ground/);
  const p = await browser.page({ width: 1440, height: 900, url: await link(m), fresh: true });
  try {
    await p.until(`document.querySelector('#status .pill') && document.querySelector('#status .pill').textContent === 'Error'`, 90000);
    const s = await p.evaluate(STATE);
    assert.match(s.pillClass, /\berr\b/);
    assert.match(s.status, /^Wire 1 extends below ground after the height offset\./);
    assert.doesNotMatch(s.status, /Close parallel|segment ends/);
    assert.deepEqual(s.mesh, [], 'no result, so no warning about its mesh');
  } finally { await p.close(); }
});

test('?embed=1: no warning list, the band result as before', opts, async () => {
  const m = pair(20, 80, 0.05), p = await browser.page({ width: 600, height: 247, url: '?embed=1' + await link(m), fresh: true });
  try {
    await p.until(`!!document.querySelector('#embedBandResult') && /MHz/.test(document.querySelector('#embedBandResult').textContent) && !/Calculating/.test(document.querySelector('#embedBandResult').textContent)`, 90000);
    const s = await p.evaluate(`({ mesh: document.querySelectorAll('#warnList li.mesh').length, result: document.querySelector('#embedBandResult').textContent.replace(/\\s+/g, ' ').trim(), sw: document.documentElement.scrollWidth, vw: innerWidth })`);
    assert.equal(s.mesh, 0);
    assert.match(s.result, /^14\.175 MHz · SWR /);
    assert.ok(s.sw <= s.vw);
  } finally { await p.close(); }
});
