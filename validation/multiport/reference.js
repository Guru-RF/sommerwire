/* Multiport qualification: the reference (PREREG §3 in the lane's scratch). One fresh ordinary solve per state, through
 * the unmodified production engine (require('engine.js'): MM.solve, MM.makePattern, MM.power), with the exact state
 * translation of fixtures.js stockModel(): every port is a stock series source (a drive with its magnitude and phase, a
 * short or a loaded port as a zero-volt probe), a loaded port's impedance is a stock load (type 1) in the same gap. An
 * open gap has no stock representation and is never solved here. Validation only. */
'use strict';
const path = require('path');
const F = require('./fixtures.js');

require(path.join(F.ROOT, 'engine.js'));
const MM = globalThis.MM;

const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cabs = z => Math.hypot(z[0], z[1]);

// what G6 compares of a mesh: per segment its wire, length, radius and end points; the number of unknowns
function meshSummary(mesh) {
  return { N: mesh.bases.length, halves: mesh.halves.length, segs: mesh.segs.map(s => [s.wire, s.len, s.a, s.p0[0], s.p0[1], s.p0[2], s.p1[0], s.p1[1], s.p1[2]]) };
}

const cache = new Map();
// one state: terms in the fixture's port order. o.dirs: the far-field directions [el, az] (degrees) to evaluate.
function solveState(fx, terms, o = {}) {
  const key = fx.id + '|' + JSON.stringify(fx.model.wires) + '|' + JSON.stringify(fx.ports.map(p => [p.at, p.dir])) + '|' + JSON.stringify(terms) + '|' + JSON.stringify(o.dirs || null);
  if (cache.has(key)) return cache.get(key);
  if (terms.some(t => t.kind === 'open')) throw new Error('an open gap has no stock representation');
  const model = F.stockModel(fx, terms);
  const t0 = performance.now();
  const res = MM.solve(model, fx.f);
  const ms = performance.now() - t0;
  const nModel = (fx.model.loads || []).length;
  const budget = MM.power.budget(res, model);
  let loadOrdinal = 0;
  const ports = fx.ports.map((p, k) => {
    const t = terms[k], s = res.sources.find(x => x.spec === p.at);
    if (!s) throw new Error('the stock solve has no source at ' + p.at);
    const I = [s.Ir, s.Ii];
    const out = { spec: p.at, kind: t.kind, I, P: s.P, R: s.R, X: s.X, V: t.kind === 'drive' ? F.phasor(t) : [0, 0], WL: null, ZL: null, stamped: null };
    if (t.kind === 'load') {
      const index = nModel + loadOrdinal++;
      const item = budget.loads.items.find(it => it.index === index), st = res.powerTerms.loads.find(l => l.index === index);
      out.ZL = [t.R, t.X];
      out.V = cmul(out.ZL, I).map(x => -x);    // the voltage across the load, V = -Z_L I (the probe adds 0 V)
      out.WL = item ? item.power : null;
      out.stamped = st ? { half: st.half, zr: st.zr, zi: st.zi, on: st.on } : null;
    }
    return out;
  });
  const fixed = res.powerTerms.loads.filter(l => l.index < nModel).map(l => ({ index: l.index, half: l.half, R: l.zr, X: l.zi, on: !!l.on }));
  const fixedWork = budget.loads.items.filter(it => it.index < nModel).map(it => it.power);
  const apparent = ports.reduce((a, p) => a + cabs(p.V) * cabs(p.I) / 2, 0);
  const out = { model, ports, Pin: res.Pin, N: res.N, warnings: res.warnings.slice(), mesh: meshSummary(res.mesh), halfGeom: res.mesh.halves.map(h => ({ mid: h.mid.slice(), dir: h.seg.dir.slice(), wire: h.seg.wire })),
    halves: { re: Float64Array.from(res.halfRe), im: Float64Array.from(res.halfIm) }, segMag: res.segCur.map(c => c.mag), fixed, fixedWork, apparent, ms,
    budgetRadiated: null, pattern: null, flux: null };
  const zero = terms.every(t => t.kind !== 'drive' || (F.phasor(t)[0] === 0 && F.phasor(t)[1] === 0));
  if (o.dirs && !zero && (model.ground.type | 0) !== 2) {
    // raw radiation intensity U = gain/(4π) of a pattern made with a reference input power of 1 W (it cancels), and
    // the page's normalized gain (MM.makePattern of the solve as it is: gain = 4πU/Pin)
    const one = Object.assign({}, res, { Pin: 1 }), pat1 = MM.makePattern(one, model), pat = MM.makePattern(res, model);
    out.pattern = { U: o.dirs.map(([el, az]) => pat1.gain(el, az).tot / (4 * Math.PI)), gain: o.dirs.map(([el, az]) => pat.gain(el, az).tot) };
    const r = MM.power.radiated(one, model, { pat: pat1 });
    out.flux = r.power;
  }
  cache.set(key, out);
  return out;
}

// the reference's own unit solves: +1 V at one port, 0 V probes at the others; Y[p][q] = current at p for 1 V at q
function units(fx) {
  const n = fx.ports.length, solves = [];
  for (let q = 0; q < n; q++) solves.push(solveState(fx, fx.ports.map((_, k) => (k === q ? F.drv(1, 0) : F.SHORT))));
  const Y = fx.ports.map((_, p) => solves.map(s => s.ports[p].I.slice()));
  return { Y, solves };
}

/* The terminal impedance at port p for a state: +1 V at p, every other drive and short a 0 V probe, every other load as
 * in the state. null when another port is open (no stock representation). */
function terminal(fx, terms, p) {
  if (terms.some((t, k) => k !== p && t.kind === 'open')) return null;
  const tt = terms.map((t, k) => (k === p ? F.drv(1, 0) : t.kind === 'load' ? t : F.SHORT));
  const s = solveState(fx, tt);
  const port = s.ports[p];
  return { terms: tt, Z: [port.R, port.X], I: port.I, peakI: Math.max(...s.ports.map(x => cabs(x.I))), cls: tt.some(t => t.kind === 'load') ? 'load' : 'drive' };
}

module.exports = { MM, solveState, units, terminal, meshSummary, clear: () => cache.clear() };
