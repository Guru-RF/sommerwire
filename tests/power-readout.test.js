/* The power box under the geometry box (index.html: #powerSum, powerHtml; the [power] line in finish()).
 * Run from the repository root:  node --test tests/
 * 1. The worker result carries the account of the same solve (MM.power.budget), the far-field figure of the angle
 *    summary reused; staged and one-piece results still agree, and a result whose pattern summary fails still gets one.
 * 2. The box: one compact line of shares, in words that say what each figure is. Ground loss is never shown as a
 *    figure of its own; a non-passive result shows no shares; mirror currents are not shown as an energy balance.
 * 3. The page: the box sits after the geometry box, is drawn by renderReadout from the result on show, dims with the
 *    readout, and is outside the embed whitelist. Nothing is added inside the readout strip. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'structgen.js'));
require(path.join(ROOT, 'hexgen.js'));
require(path.join(ROOT, 'efhwgen.js'));
const MM = globalThis.MM;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return html.slice(i, j);
}
const app = vm.createContext({ MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, hexbeamFromTable: globalThis.hexbeamFromTable, clone: o => JSON.parse(JSON.stringify(o)) });
vm.runInContext(section('const NF_MODES', '/* ---------------- worker'), app);
const preset = name => vm.runInContext('S.model = normalize(clone(' + name + ')); numericModel()', app);
const workerSrc = section('const WORKER_SRC = `', '`;\nlet worker').replace('const WORKER_SRC = `', '');
const { pack, packZ, finish } = new Function('self', 'MM', workerSrc + '; return { pack, packZ, finish };')({ postMessage() {} }, MM);
const fmt = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–');
const powerHtml = r => { const ctx = { fmt }; vm.runInNewContext(html.match(/^const esc = .*;$/m)[0] + '\n' + section('function powerHtml', 'function renderReadout') + '; out = powerHtml(r);', Object.assign(ctx, { r })); return ctx.out; };
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').replace(/ ([,.;:)])/g, '$1').replace(/\( /g, '(').trim();

const SEG = { dm1: 400, dm2: 40, sc: 2, ec: 1 };
const W = (x1, y1, z1, x2, y2, z2, seg = -1, r = 0.001) => ({ x1, y1, z1, x2, y2, z2, r, seg });
const M = o => Object.assign({ wires: [], sources: [], loads: [], tls: [], seg: SEG, ground: { type: 0, height: 0 }, material: 0, z0: 50 }, o);
const src = (pos, phase = 0, mag = 1, ratio = 1) => ({ pos, phase, mag, ratio });
const R = (pos, r) => ({ pos, type: 1, R: r, X: 0 });
const dipole = o => M(Object.assign({ wires: [W(0, -5, 0, 0, 5, 0)], sources: [src('w1c')] }, o));
const done = (m, f) => pack(m, f);

/* ---------- 1. the worker result ---------- */
test('worker: a finished result carries the account of the same solve, with the far-field figure of the angle summary', () => {
  const m = preset('TERMILOOP_APPROXIMATION_12M'), r = done(m, 7.1);
  const res = MM.solve(m, 7.1), a = MM.analyzeSolved(res, m), sum = MM.patternSummary(a, m);
  assert.deepEqual(structuredClone(r.power), structuredClone(MM.power.budget(res, m, { sky: sum.skyPower, pat: a.pat })));
  // the same figures the result already shows: nothing integrated a second time
  assert.equal(r.power.radiated.share, r.sum.skyPower); assert.equal(r.power.accepted, r.Pin);
  // impedance first: the early message has no account, the finished one adds only this field to what it had
  const z = packZ(res, m, 7.1);
  assert.equal(z.power, undefined);
  const again = MM.solve(m, 7.1), late = finish(packZ(again, m, 7.1), again, m, null, null);
  assert.deepEqual(structuredClone(late.power), structuredClone(r.power));
  assert.deepEqual(structuredClone(late), structuredClone((({ cutAz, cutEl, grid, ...rest }) => rest)(r)), 'staged result = one-piece result without its cuts and grid');
});

test('worker: a result with no pattern summary still gets its account, integrated from the pattern', () => {
  // the close-wire case: the sources accept negative power, so the gains are negative and the summary refuses them
  const m = M({ wires: [W(-5, 0, 0, 5, 0, 0, 20), W(-5, 0.05, 0, 5, 0.05, 0, 80)], sources: [src('w1c', -0.6285055, 0.7184189767), src('w2c', 180, 0.6956106482)] });
  const r = done(m, 14.175);
  assert.equal(r.sum, null);
  assert.ok(r.warnings.some(w => /^No angle summary or RDF/.test(w)));
  assert.equal(r.power.passive, false);
  assert.ok(r.power.radiated.power > 0 && r.power.accepted < 0);
  assert.deepEqual(r.power.flags, ['non-passive']);
});

/* ---------- 2. the box ---------- */
test('box: before a calculation, while the far field is pending, and for a result without an account', () => {
  assert.match(text(powerHtml(null)), /^Power · share of the power the sources accept Calculate to see where the accepted power goes\.$/);
  assert.match(text(powerHtml({ stage: 'z', f: 14, R: 50, X: 0 })), /Computing the far field of this solve…$/);
  assert.match(text(powerHtml({ stage: 'z', detailError: 'lost' })), /Not available: lost$/);
  assert.match(text(powerHtml({ stage: 'done', gain: 2 })), /Not available for this result\.$/);
});

test('box: the TermiLoop approximation at 12 m, 7.1 MHz: resistor, copper, sky, and ground only by difference', () => {
  const t = text(powerHtml(done(preset('TERMILOOP_APPROXIMATION_12M'), 7.1)));
  assert.match(t, /Radiated to the sky 45\.1 % \(−3\.46 dB\)/);
  assert.match(t, /Load w5c 28\.7 %/);
  assert.match(t, /Wire 0\.81 %/);
  assert.match(t, /Ground and unresolved 25\.3 % \(by difference\)/);
  assert.match(t, /Feed transformer: ideal in this model, its loss is not included\./);
  // ground loss has no figure of its own, and no row claims one
  assert.doesNotMatch(t, /Ground loss \d|Ground \d/);
  // the cold-side termination takes most of the power
  const cold = text(powerHtml(done(preset('TERMILOOP_APPROXIMATION_12M_FEED_END'), 7.1)));
  assert.match(cold, /Load w4c 90\.4 %/); assert.match(cold, /Radiated to the sky 5\.42 % \(−12\.66 dB\)/);
});

test('box: free space says "Radiated" and "Unresolved (numerical)"; lossless wire and no loads add no rows', () => {
  const t = text(powerHtml(done(dipole({}), 14.175)));
  assert.match(t, /^Power · share of the power the sources accept Radiated 99\.9 % \(−0\.00 dB\) · Unresolved 0\.06 % \(numerical\)$/);
  const lossy = text(powerHtml(done(dipole({ material: 4, loads: [R('w1c', 50)], ins: { t: 1, er: 3, tand: 0.05 } }), 14.175)));
  assert.match(lossy, /Radiated \d+\.\d % \(−\d+\.\d\d dB\) · Load w1c \d+\.\d % · Wire \d+\.\d % · Insulation \d\.\d\d % · Unresolved/);
});

test('box: a lossy line is listed by its number; a lossless line is not listed', () => {
  const line = (loss) => M({ wires: [W(0, 0, 0, 0.2, 0, 0, 2), W(5, 0, 0, 5.1, 0, 0, 2), W(5.1, 0, 0, 5.1, 0.1, 0, 2), W(5.1, 0.1, 0, 5, 0.1, 0, 2), W(5, 0.1, 0, 5, 0, 0, 2)],
    sources: [src('w1c')], loads: [R('w4c', 50)], tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len: 100, rev: false, loss, lossF: 0 }] });
  assert.match(text(powerHtml(done(line(3), 0.1))), /Load w4c 50\.1 % · TL1 49\.9 %/);
  assert.doesNotMatch(text(powerHtml(done(line(0), 0.1))), /TL1/);
});

test('box: several sources are listed with their sign, and a source that takes power is said to', () => {
  const m = M({ wires: [0, 1].map(i => W(2.6 * i, -5.05, 0, 2.6 * i, 5.05, 0, 40)), sources: [src('w1c'), src('w2c', 135)] });
  const t = text(powerHtml(done(m, 14.175)));
  assert.match(t, /Sources w1c 100\.6 % · w2c −0\.64 % \(takes power\)/);
  assert.match(t, /Source w2c takes power out of the system instead of supplying it\./);
  assert.match(t, /Radiated 100\.0 %/);
  // one source: no sources row
  assert.doesNotMatch(text(powerHtml(done(dipole({}), 14.175))), /Sources/);
  // a total the far field does not confirm (two close wires, 80 and 160 segments): the row gives the solved figures
  // and says the split is not reliable; no source is said to take power
  const odd = M({ wires: [W(-5, 0, 0, 5, 0, 0, 80), W(-5, 0.05, 0, 5, 0.05, 0, 160)], sources: [src('w1c', -0.072332954, 0.7122751829), src('w2c', 180, 0.7019003232)] });
  const u = text(powerHtml(done(odd, 14.175)));
  assert.match(u, /Sources w1c 298\.5 % · w2c −198\.5 % \(split not reliable\)/);
  assert.doesNotMatch(u, /\(takes power\)/);
  assert.match(u, /Radiated 109\.0 %/); assert.match(u, /Unresolved −9\.00 % \(numerical\)/);
});

test('box: a result that is not passive shows the total in watts and no share at all', () => {
  const m = M({ wires: [W(-5, 0, 0, 5, 0, 0, 20), W(-5, 0.05, 0, 5, 0.05, 0, 80)], sources: [src('w1c', -0.6285055, 0.7184189767), src('w2c', 180, 0.6956106482)] });
  const t = text(powerHtml(done(m, 14.175)));
  assert.match(t, /Not passive: the sources together accept −1\.57 µW\. No shares are given\./);
  assert.match(t, /give such wires the same number of segments/);
  assert.doesNotMatch(t, /%/);
  assert.doesNotMatch(t, /Radiated|Unresolved \d/);
});

test('box: mirror currents with a real-ground pattern are not shown as an energy balance', () => {
  const m = M({ wires: [W(0, 0, 0, 0, 0, 5.1)], sources: [src('w1b')], loads: [R('w1b', 20)], ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' } });
  const t = text(powerHtml(done(m, 14.175)));
  assert.match(t, /Load w1b 36\.2 %/);
  assert.match(t, /Far field 18\.5 % of the accepted power \(not an energy balance: mirror currents with a real-ground pattern\)/);
  assert.doesNotMatch(t, /Radiated|Ground and unresolved|by difference/);
});

test('box: loads that do nothing are named, house earth resistors are told apart, many loads become one figure', () => {
  // a choke at a free wire end
  const idle = text(powerHtml(done(dipole({ loads: [R('w1e', 1000), R('w1c', 10)] }), 14.175)));
  assert.match(idle, /Load w1c \d+\.\d %/);
  assert.match(idle, /Load at w1e sits on a free wire end and carries no current: it has no effect on this result\./);
  assert.doesNotMatch(idle, /Load w1e \d/);
  // the page appends a resistor per house downpipe after the user's wires: geom.count tells which wires are the user's
  const m = M({ wires: [W(0, -5, 8, 0, 5, 8), W(12, 0, 0, 12, 0, 6)], sources: [src('w1c')], loads: [R('w1c', 5), R('w2b', 30)], ground: { type: 1, height: 0 } });
  const r = done(m, 14.175); r.geom = { count: 1 };
  const house = text(powerHtml(r));
  assert.match(house, /Load w1c \d+\.\d\d? %/); assert.match(house, /House earth \(1\) \d+\.\d\d %|House earth \(1\) < 0\.01 %/);
  // 40 loads: one total and the largest
  const n = 40, wires = Array.from({ length: n }, (_, i) => W(0, i * 0.5, 0, 0, (i + 1) * 0.5, 0, 2));
  const many = text(powerHtml(done(M({ wires, sources: [src('w20e')], loads: wires.map((_, i) => R('w' + (i + 1) + 'c', 1 + i % 3)) }), 14.175)));
  assert.match(many, /Loads \(40\) \d+\.\d\d? %, largest w\d+c \d+\.\d\d %/);
  assert.equal((many.match(/w\d+c/g) || []).length, 1, many);
});

test('box: positions are escaped', () => {
  const m = dipole({ sources: [src('w1c<img src=x onerror=alert(1)>')], loads: [R('w1c<b>', 50)] });
  const h = powerHtml(done(m, 14.175));
  assert.doesNotMatch(h, /<img|<b>/);
  assert.match(h, /Load w1c&lt;b> /);
});

/* ---------- 3. the page ---------- */
test('page: the box sits after the geometry box, outside the readout strip and outside the embed whitelist', () => {
  assert.match(html, /<section class="geomsum" id="geomSum" aria-label="Geometry of the calculated model"><\/section>\n  <section class="geomsum powersum" id="powerSum" aria-label="Where the accepted power goes"><\/section>\n  <section class="geomsum powersum syssum" id="systemSum" aria-label="From the radio to the sky" hidden><\/section>\n  <div id="embedHeader" hidden>/);
  // the readout strip is as it was: 14 tiles, the phone layout orders them by position; the radio-end tile of a radio
  // side ([system lane]) is the one more, hidden until a result has one
  const strip = section('<section class="readout"', '</section>');
  assert.equal((strip.match(/<div class="ro/g) || []).length, 15);
  assert.deepEqual(strip.match(/<div class="ro[^"]*"[^>]* hidden>/g), ['<div class="ro wide" id="roRadioBox" hidden>']);
  const style = section('<style>', '</style>');
  assert.match(style, /html\.embed \.wrap > :not\(#bandRes\):not\(#embedHeader\):not\(#embedBandResult\):not\(#shareNote\):not\(\[data-panel="view"\]\) \{ display: none !important; \}/);
  assert.doesNotMatch(style, /:not\(#powerSum\)/); assert.doesNotMatch(style, /:not\(#systemSum\)/);
});

test('page: renderReadout draws the box from the result on show; setStatus dims it with the readout', () => {
  assert.match(section('function renderReadout', '/* ---------------- tables'), /\$\('#powerSum'\)\.innerHTML = powerHtml\(r\);/);
  assert.match(section('function setStatus', 'function swrClass'), /#powerSum/);
  const nodeSet = () => { const nodes = {}; const $ = id => nodes[id] ||= { textContent: '', innerHTML: '', title: '', className: '', classList: { on: new Set(), toggle(c, f) { f ? this.on.add(c) : this.on.delete(c); } } }; return { nodes, $ }; };
  const run = (last, dirty) => { const { nodes, $ } = nodeSet(), ctx = { $, $$: () => [], S: { last, dirty }, fmt, isEmbed: () => false };
    vm.runInNewContext(html.match(/^const esc = .*;$/m)[0] + '\n' + section('function patSummaryHtml', "$('#polSel').onchange") + section('function setStatus', '/* ---------------- tables'), ctx);
    ctx.renderReadout(); ctx.setStatus(dirty ? 'stale' : 'ok', ''); return nodes; };
  const r = done(dipole({ loads: [R('w1c', 50)] }), 14.175);
  const fresh = run(r, false), old = run(r, true);
  assert.match(text(fresh['#powerSum'].innerHTML), /Radiated 57\.0 % \(−2\.44 dB\) · Load w1c 43\.0 %/);
  assert.equal(fresh['#powerSum'].classList.on.has('stale'), false); assert.equal(fresh['#powerSum'].title, '');
  assert.equal(old['#powerSum'].classList.on.has('stale'), true);
  assert.match(old['#powerSum'].title, /last calculation/);
  assert.match(text(run(null, false)['#powerSum'].innerHTML), /Calculate to see where the accepted power goes/);
});
