// Reference fixtures for the energy account (engine.js: MM.power). A helper module, not a test: the builders, the
// transmission-line theory, the two-port diagnostics and the nec2c deck helpers that validation/power-*.test.js and
// validation/power/nec2c-reference.js share. Nothing here is measured data: every reference is theory or another
// program's result for the same idealised geometry. See README.md in this folder.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..', '..');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'structgen.js'));
require(path.join(ROOT, 'hexgen.js'));
require(path.join(ROOT, 'efhwgen.js'));
const MM = globalThis.MM;

const C0 = 299.792458, ETA = 376.730313668;
const SEG = { dm1: 400, dm2: 40, sc: 2, ec: 1 };
const W = (x1, y1, z1, x2, y2, z2, seg = -1, r = 0.001) => ({ x1, y1, z1, x2, y2, z2, r, seg });
const M = o => Object.assign({ wires: [], sources: [], loads: [], tls: [], seg: SEG, ground: { type: 0, height: 0 }, material: 0, z0: 50 }, o);
const src = (pos, phase = 0, mag = 1, ratio = 1) => ({ pos, phase, mag, ratio });
const R = (pos, r) => ({ pos, type: 1, R: r, X: 0 });

/* ---------- the account of one model ---------- */
// solve, pattern and account exactly as the page's finish() makes them (the angle summary's far-field figure reused)
function account(model, f) {
  const res = MM.solve(model, f), a = MM.analyzeSolved(res, model), sum = MM.patternSummary(a, model);
  return { res, a, sum, b: MM.power.budget(res, model, { sky: sum.skyPower, pat: a.pat }) };
}

/* ---------- free space and perfect ground controls ---------- */
const dipole = o => M(Object.assign({ wires: [W(0, -5, 0, 0, 5, 0)], sources: [src('w1c')] }, o));        // 10 m, 1 mm radius, automatic taper
const verticalOnPec = () => M({ wires: [W(0, 0, 0, 0, 0, 5.1)], sources: [src('w1b')], ground: { type: 1, height: 0 } });
const dipoleOverPec = h => M({ wires: [W(0, -5, h, 0, 5, h)], sources: [src('w1c')], ground: { type: 1, height: 0 } });

/* ---------- balanced, terminated two-wire line ----------
 * Two 13.4 m wires 0.2 m apart (1 mm radius) joined by a jumper at each end: the source in the middle of the near
 * jumper, 500 ohm in the middle of the far one. Free space, lossless. As a line: Z0 = (eta / pi) acosh(D / 2a). */
const LINE = { L: 13.4, D: 0.2, a: 0.001, RL: 500 };
LINE.Z0 = ETA / Math.PI * Math.acosh(LINE.D / (2 * LINE.a));
// segments: [per long wire, per jumper]; [134, 2] is 0.1 m, [-1, -1] the automatic taper
const line = (seg = [134, 2]) => M({ wires: [W(0, 0, 0, LINE.L, 0, 0, seg[0]), W(0, LINE.D, 0, LINE.L, LINE.D, 0, seg[0]), W(0, 0, 0, 0, LINE.D, 0, seg[1]), W(LINE.L, 0, 0, LINE.L, LINE.D, 0, seg[1])],
  sources: [src('w3c')], loads: [R('w4c', LINE.RL)] });
// input impedance of the lossless line with RL at its end, no end correction for the jumpers
function lineTheory(f) {
  const t = Math.tan(2 * Math.PI * f / C0 * LINE.L), { Z0, RL } = LINE, d = Z0 * Z0 + RL * RL * t * t;
  return [Z0 * (RL * Z0 + Z0 * t * RL * t) / d, Z0 * (Z0 * t * Z0 - RL * RL * t) / d];
}

/* ---------- TermiLoop approximations at 12 m (presets 38 and 39), as the page builds them ---------- */
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) { const i = html.indexOf(start), j = html.indexOf(end, i); if (i < 0 || j <= i) throw new Error('index.html section ' + start); return html.slice(i, j); }
let app = null;
function preset(name) {
  if (!app) {
    app = vm.createContext({ MM, WMStruct: globalThis.WMStruct, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, hexbeamFromTable: globalThis.hexbeamFromTable, clone: o => JSON.parse(JSON.stringify(o)) });
    vm.runInContext(section('const NF_MODES', '/* ---------------- worker'), app);
  }
  return JSON.parse(JSON.stringify(vm.runInContext('S.model = normalize(clone(' + name + ')); numericModel()', app)));
}
const termiloop = which => preset(which === 'cold' ? 'TERMILOOP_APPROXIMATION_12M_FEED_END' : 'TERMILOOP_APPROXIMATION_12M');
// the same wires, source and resistor with nothing else that can absorb: lossless wire, no ground
const freeSpaceLossless = m => Object.assign(JSON.parse(JSON.stringify(m)), { ground: { type: 0, height: 0 }, material: 0 });
/* The far-terminated geometry with a feed both programs can place at the same point: wire 1 is cut 0.2 m from the
 * junction and that 0.2 m piece is fed at its centre (0.1, 0, 12); no transformer, lossless, free space, fixed segment
 * length sl. nec: one segment on the feed piece and on the load jumper (source and load at their centres);
 * Sommerwire: two, so its centre node is the same point. */
function termiloopMatched(sl, nec) {
  const m = freeSpaceLossless(termiloop('far')), w1 = m.wires[0];
  m.wires.push(Object.assign({}, w1, { x1: 0.2 })); w1.x2 = 0.2;
  m.sources = [src('w1c')];
  for (const w of m.wires) w.seg = Math.max(1, Math.round(Math.hypot(w.x2 - w.x1, w.y2 - w.y1, w.z2 - w.z1) / sl));
  m.wires[0].seg = m.wires[4].seg = nec ? 1 : 2;
  return m;
}

/* ---------- two close parallel wires: the two-port between their centres ----------
 * Y from two solves (unit voltage on one port, zero on the other; a zero-volt source is a short). Reported:
 *   reciprocity  |Y12 - Y21| / mean(|Y12|, |Y21|), zero for a reciprocal two-port;
 *   eig          eigenvalues of the Hermitian part (Y + Y^H) / 2: a passive two-port has none below zero;
 *   weakest      the drive (source voltages) along the eigenvector of the smallest eigenvalue, of unit norm, and the
 *                solved result under it: predicted total power lmin / 2, per-source powers, warnings. */
const closeWires = (d, segs) => M({ wires: [W(-5, 0, 0, 5, 0, 0, segs[0]), W(-5, d, 0, 5, d, 0, segs[1])] });
function twoPort(model, ports, f) {
  const m = JSON.parse(JSON.stringify(model)), y = [[], []], mag = z => Math.hypot(z[0], z[1]);
  m.sources = ports.map(pos => src(pos, 0, 0));
  for (const col of [0, 1]) {
    m.sources.forEach((s, i) => { s.mag = Number(i === col); });
    MM.solve(m, f).sources.forEach((s, i) => { y[i][col] = [s.Ir, s.Ii]; });
  }
  const a = y[0][0][0], b = y[1][1][0], c = [(y[0][1][0] + y[1][0][0]) / 2, (y[0][1][1] - y[1][0][1]) / 2];
  const root = Math.hypot((a - b) / 2, c[0], c[1]), lmin = (a + b) / 2 - root, lmax = (a + b) / 2 + root;
  const v = [c, [lmin - a, 0]], norm = Math.hypot(v[0][0], v[0][1], v[1][0], v[1][1]), deg = z => Math.atan2(z[1], z[0]) * 180 / Math.PI;
  const drive = v.map((p, i) => src(ports[i], deg(p), mag(p) / norm));
  m.sources = drive;
  const res = MM.solve(m, f);
  return { N: res.N, y, reciprocity: mag([y[0][1][0] - y[1][0][0], y[0][1][1] - y[1][0][1]]) / ((mag(y[0][1]) + mag(y[1][0])) / 2), eig: [lmin, lmax],
    weakest: { drive, model: m, res, predicted: lmin / 2, accepted: res.Pin, sources: res.sources.map(s => s.P), warnings: res.warnings.slice() } };
}

/* ---------- nec2c decks: the same geometry, segments, feed and load in both programs ----------
 * deck(): NEC cards for a Sommerwire numeric model with fixed segment counts. feed: [wire number, segment] of the
 * EX card; loads: LD cards as text; the pattern card covers the whole sphere (free space) or the sky, 2 x 5 degrees.
 * fromDeck(): the Sommerwire model of an archived deck (GW, GN, EX on segment 1 of a wire = the wire's begin).
 * readOut(): from nec2c's output, the feed impedance and input power, the structure loss it prints, and the far-field
 * integral over the pattern it prints (trapezoid in theta, as validation/nec2c/scripts/necbal.js).
 *   balance = radiated / input + structure loss / input: 1 for a consistent solution;
 *   normalised impedance = raw impedance x balance (a balance of c with unchanged currents means the effective source
 *   voltage was c times the nominal one). A normalisation hypothesis for comparing programs, not a calibration. */
function deck(model, f, feed, loads, title) {
  const g = (model.ground || {}).type | 0;
  return ['CM ' + (title || 'sommerwire power fixture'), 'CE',
    ...model.wires.map((w, i) => 'GW ' + [i + 1, w.seg, w.x1, w.y1, w.z1, w.x2, w.y2, w.z2, w.r].join(' ')),
    'GE ' + (g ? 1 : 0), ...(g === 1 ? ['GN 1'] : g === 2 ? ['GN 2 0 0 0 ' + model.ground.eps + ' ' + model.ground.sigma] : []),
    ...(loads || []), 'EX 0 ' + feed[0] + ' ' + feed[1] + ' 0 1 0', 'FR 0 1 0 0 ' + f + ' 0', 'RP 0 ' + (g ? 46 : 91) + ' 73 1000 0 0 2 5', 'EN'].join('\n') + '\n';
}
function fromDeck(text) {
  const m = M({}); let f = null, feed = null;
  for (const l of text.split('\n')) {
    const c = l.trim().split(/\s+/);
    if (c[0] === 'GW') m.wires.push({ x1: +c[3], y1: +c[4], z1: +c[5], x2: +c[6], y2: +c[7], z2: +c[8], r: +c[9], seg: +c[2] });
    else if (c[0] === 'GN') m.ground = +c[1] === 1 ? { type: 1, height: 0 } : { type: 2, height: 0, eps: +c[5], sigma: +c[6], nf: 'sommerfeld' };
    else if (c[0] === 'EX') { if (+c[3] !== 1) throw new Error('fromDeck: only a source on segment 1 of a wire is supported'); feed = +c[2]; m.sources.push(src('w' + c[2] + 'b')); }
    else if (c[0] === 'LD') throw new Error('fromDeck: loads are not supported');
    else if (c[0] === 'FR') f = +c[5];
  }
  return { model: m, f, feed };
}
function readOut(text, feedTag) {
  const lines = text.split('\n'), at = lines.findIndex(s => s.includes('ANTENNA INPUT PARAMETERS'));
  const row = lines.slice(at + 1, at + 12).map(s => s.trim().split(/\s+/).map(Number)).find(v => v.length >= 11 && v[0] === feedTag);
  if (!row) throw new Error('nec2c output: no input parameters for tag ' + feedTag);
  const pat = lines.slice(lines.findIndex(s => s.includes('RADIATION PATTERNS')) + 1).map(s => s.trim().split(/\s+/).map(Number)).filter(v => v.length >= 8 && Number.isFinite(v[4]) && v[0] >= 0 && v[1] >= 0 && v[1] < 360);
  const top = Math.max(...pat.map(v => v[0]));   // 90 over ground, 180 in free space
  let sum = 0; for (const v of pat) sum += (v[0] === 0 || v[0] === top ? 0.5 : 1) * Math.pow(10, v[4] / 10) * Math.sin(v[0] * Math.PI / 180) * (2 * Math.PI / 180) * (5 * Math.PI / 180);
  if (pat.length !== (top / 2 + 1) * 72) throw new Error('nec2c output: ' + pat.length + ' pattern points');
  const lossLine = lines.find(l => l.includes('STRUCTURE LOSS=')), loss = lossLine ? Number(lossLine.match(/=\s*([0-9.E+-]+)/)[1]) : 0;
  const rad = sum / (4 * Math.PI), lossFrac = loss / row[10];
  return { z: [row[6], row[7]], inputW: row[10], lossFrac, radFrac: rad, balance: rad + lossFrac, points: pat.length };
}
const normalised = n => n.z.map(x => x * n.balance);

// the pinned reference program (validation/nec2c/README.md has the build line; the binary is not in the repository)
const NEC2C = { program: 'nec2c 1.3', repository: 'https://github.com/KJ7LNW/nec2c', commit: '55be1e0e3fe5ee9dad4ce6050711450d19c562fd',
  kind: 'program comparison, not measurement' };

module.exports = { MM, ROOT, C0, ETA, SEG, W, M, src, R, account, dipole, verticalOnPec, dipoleOverPec, LINE, line, lineTheory, termiloop, freeSpaceLossless, termiloopMatched,
  closeWires, twoPort, deck, fromDeck, readOut, normalised, NEC2C };
