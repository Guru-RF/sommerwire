// Multiport qualification S2: the bounded D4 diagnostic (PREREG-S2.md §9 in the lane's scratch). S1 recorded (D4)
// that the stock page's worker answer and the Node ordinary solve of the same model differ in their last bits for
// three of its seven Chromium cases (≤ 5.5e-18 A), within the numerical gate. Bitwise identity is reported only, never
// gated. This file looks for where the bits part, without changing anything: per S1 case and fresh page (twice), the
// worker's answer, the job's pre-solve model (−0 included), the page's own mesh, and the page main thread's stock
// pipeline through the released tap (matrix as filled and loaded, right-hand side, LU solution, port currents),
// against the same in Node; then, for the bounded set of cases, the Math arguments of Node's pipeline evaluated in the
// page, and a Node replay with the page's results. An attribution needs the replay to reproduce the page's bits
// exactly in every recorded case; otherwise the result is "unresolved". The assertions only check that every step
// ran; the findings are written as raw JSON (s2-d4-diagnostic.json).
// Run from the repository root:  SW_REQUIRE_CHROMIUM=1 node --test validation/multiport/s2-d4-browser.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const F = require('./fixtures.js');
const S2 = require('./s2-fixtures.js');
const Cmp = require('./compare.js');
const ref = require('./reference.js');
const { launch, skip } = require(path.join(F.ROOT, 'tests', 'chromium.js'));
require(path.join(F.ROOT, 'share.js'));
const { SWShare } = globalThis;

const opts = { skip: skip(), timeout: 900000 };
const B = S2.D4_BOUNDS;
const CALC_DONE = `document.querySelector('#status .pill')?.textContent === 'Calculated'`;
// as S1's capture, plus the job object itself (for −0) and the worker's numbers kept as they arrived
const CAPTURE = async send => {
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    window.__calc = []; window.__jobs = [];
    const negZero = (v, p, out) => { if (typeof v === 'number') { if (Object.is(v, -0)) out.push(p); } else if (v && typeof v === 'object') for (const k of Object.keys(v)) negZero(v[k], p + '/' + k, out); return out; };
    const W = window.Worker; if (!W) return;
    window.Worker = function (url, o) {
      const w = new W(url, o);
      const post = w.postMessage;
      w.postMessage = function (m, t) { if (m && m.kind === 'calc') window.__jobs.push({ id: m.id, json: JSON.stringify({ model: m.model, f: m.f }), negZero: negZero(m.model, '', []) }); return post.call(this, m, t); };
      w.addEventListener('message', e => { const d = e.data; if (d && d.ok && d.data && d.data.stage === 'done' && Array.isArray(d.data.sources)) {
        window.__calc.push({ id: d.id, f: d.data.f, Pin: d.data.Pin, sources: d.data.sources.map(s => ({ spec: s.spec, Ir: s.Ir, Ii: s.Ii, R: s.R, X: s.X, P: s.P, V: s.V })) });
      } });
      return w;
    };
    window.Worker.prototype = W.prototype;
  })();` });
};
// the page side of the diagnostic: exact transport (base64 of Float64Array), the main-thread solve, the mesh, the
// stock pipeline through the released tap on a private copy of engine.js, and Math on given arguments
const PAGE_D4 = `(window.__d4 = (() => {
  const toB64 = arr => { const u8 = new Uint8Array(Float64Array.from(arr).buffer); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const fromB64 = b64 => { const s = atob(b64), u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return new Float64Array(u8.buffer); };
  const ansB64 = a => { const v = []; a.sources.forEach(s => v.push(s.Ir, s.Ii, s.R, s.X, s.P, s.V)); v.push(a.Pin); return toB64(v); };
  let T = null;
  async function tapped() {
    if (T) return T;
    const src = await (await fetch('engine.js', { cache: 'no-store' })).text(), root = {};
    new Function('Math', 'globalThis', 'self', SWFourPort.instrument(src))(Math, root, root);
    T = root.MM; return T;
  }
  return {
    toB64, fromB64,
    worker: i => { const a = window.__calc[i]; return { specs: a.sources.map(s => s.spec), b64: ansB64(a) }; },
    main: json => { const j = JSON.parse(json); return { b64: ansB64(MM.solve(j.model, j.f)) }; },
    mesh: json => { const j = JSON.parse(json), m = MM.solvedMesh(j.model, j.f), v = []; m.nodes.forEach(n => v.push(n.p[0], n.p[1], n.p[2])); m.segs.forEach(s => v.push(s.len, s.dir[0], s.dir[1], s.dir[2])); return { nodes: m.nodes.length, segs: m.segs.length, b64: toB64(v) }; },
    pipeline: async json => {
      const j = JSON.parse(json), MMt = await tapped(); let tap = null;
      MMt.solve(j.model, j.f, c => { tap = c; return { tapped: true }; });
      const N = tap.N, mesh = tap.mesh, br = new Float64Array(N), bi = new Float64Array(N), rhs = [];
      const srcs = j.model.sources.map(sc => { const loc = tap.locate(mesh, sc.pos), ph = (+sc.phase || 0) * Math.PI / 180, mag = (sc.mag === undefined || sc.mag === '') ? 1 : +sc.mag;
        const vr = mag * Math.cos(ph), vi = mag * Math.sin(ph); rhs.push(vr, vi);
        const sg = mesh.bases.map(b => tap.partSign(b, loc.half, loc.dir)); sg.forEach((s, i) => { if (s) { br[i] += s * vr; bi[i] += s * vi; } }); return sg; });
      const Zr = Float64Array.from(tap.Zr), Zi = Float64Array.from(tap.Zi);
      const [xr, xi] = tap.luSolve(tap.luFactor(N, Float64Array.from(tap.Zr), Float64Array.from(tap.Zi)), br, bi), cur = [];
      srcs.forEach(sg => { let ir = 0, ii = 0; sg.forEach((g, i) => { if (g) { ir += g * xr[i]; ii += g * xi[i]; } }); cur.push(ir, ii); });
      return { N, Zr: toB64(Zr), Zi: toB64(Zi), rhs: toB64(rhs), x: toB64(Array.from(xr).concat(Array.from(xi))), cur: toB64(cur) };
    },
    math: (fn, arity, b64) => { const a = fromB64(b64), n = a.length / arity, out = new Float64Array(n); for (let i = 0; i < n; i++) out[i] = Math[fn].apply(Math, a.subarray(i * arity, i * arity + arity)); return toB64(out); }
  };
})(), true)`;

/* ---------- the Node side ---------- */
const toB64 = arr => Buffer.from(Float64Array.from(arr).buffer).toString('base64');
const fromB64 = b64 => new Float64Array(new Uint8Array(Buffer.from(b64, 'base64')).buffer);
const f64 = new Float64Array(1), u64 = new BigUint64Array(f64.buffer);
const bits = x => { f64[0] = x; return u64[0].toString(16).padStart(16, '0'); };
const sameBits = (a, b) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]) || (Number.isNaN(x) && Number.isNaN(b[i])));
const ulps = (a, b) => { f64[0] = a; const ua = u64[0]; f64[0] = b; const ub = u64[0]; return Number(ua > ub ? ua - ub : ub - ua); };
const diffs = (a, b) => { let n = 0, maxRel = 0; for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) { n++; const s = Math.max(Math.abs(a[i]), Math.abs(b[i])); if (s > 0) maxRel = Math.max(maxRel, Math.abs(a[i] - b[i]) / s); } return { differing: n, of: a.length, maxRel }; };
const ENGINE_SRC = fs.readFileSync(path.join(F.ROOT, 'engine.js'), 'utf8');
const TAPPED_SRC = (() => { const ctx = vm.createContext({ performance }); vm.runInContext(fs.readFileSync(path.join(F.ROOT, 'fourport.js'), 'utf8'), ctx); return ctx.SWFourPort.instrument(ENGINE_SRC); })();
// an engine copy that sees the given Math (the source is not changed: Math is a parameter of the wrapper)
const engineWith = (src, M) => { const root = {}; new Function('Math', 'globalThis', 'self', src)(M, root, root); return root.MM; };
// a Math that records the distinct arguments of the named functions, or answers given results for given arguments
function mathWith(record, override) {
  const M = {};
  for (const k of Object.getOwnPropertyNames(Math)) M[k] = Math[k];
  for (const fn of B.mathFns) {
    const f = Math[fn];
    M[fn] = function (...a) {
      const key = fn + '/' + a.length + '/' + a.map(bits).join(',');
      const r = f.apply(Math, a);   // Node's own result, recorded; the page's result returned where it is known to differ
      if (record && !record.map.has(key)) { if (record.map.size < B.maxArgs) record.map.set(key, { fn, args: a.slice(), r }); else record.truncated = true; }
      return override && override.has(key) ? override.get(key) : r;
    };
  }
  return M;
}
const answerOf = res => { const v = []; res.sources.forEach(s => v.push(s.Ir, s.Ii, s.R, s.X, s.P, s.V)); v.push(res.Pin); return v; };
// (M: the Math the engine copy sees, so that the phasors of the right-hand side are formed with it, as engine.js does)
function pipeline(MMt, job, M) {
  let tap = null;
  MMt.solve(job.model, job.f, c => { tap = c; return { tapped: true }; });
  const N = tap.N, mesh = tap.mesh, br = new Float64Array(N), bi = new Float64Array(N), rhs = [];
  const srcs = job.model.sources.map(sc => { const loc = tap.locate(mesh, sc.pos), ph = (+sc.phase || 0) * M.PI / 180, mag = (sc.mag === undefined || sc.mag === '') ? 1 : +sc.mag;
    const vr = mag * M.cos(ph), vi = mag * M.sin(ph); rhs.push(vr, vi);
    const sg = mesh.bases.map(b => tap.partSign(b, loc.half, loc.dir)); sg.forEach((s, i) => { if (s) { br[i] += s * vr; bi[i] += s * vi; } }); return sg; });
  const Zr = Float64Array.from(tap.Zr), Zi = Float64Array.from(tap.Zi);
  const [xr, xi] = tap.luSolve(tap.luFactor(N, Float64Array.from(tap.Zr), Float64Array.from(tap.Zi)), br, bi), cur = [];
  srcs.forEach(sg => { let ir = 0, ii = 0; sg.forEach((g, i) => { if (g) { ir += g * xr[i]; ii += g * xi[i]; } }); cur.push(ir, ii); });
  return { N, Zr: Array.from(Zr), Zi: Array.from(Zi), rhs, x: Array.from(xr).concat(Array.from(xi)), cur, tap, br, bi };
}
// the LU stage alone, with Node's luFactor/luSolve, on given inputs
function luOn(tap, N, Zr, Zi, br, bi, sgs) {
  const [xr, xi] = tap.luSolve(tap.luFactor(N, Float64Array.from(Zr), Float64Array.from(Zi)), Float64Array.from(br), Float64Array.from(bi)), cur = [];
  sgs.forEach(sg => { let ir = 0, ii = 0; sg.forEach((g, i) => { if (g) { ir += g * xr[i]; ii += g * xi[i]; } }); cur.push(ir, ii); });
  return { x: Array.from(xr).concat(Array.from(xi)), cur };
}
// the right-hand side of a job from its phasors (as engine.js builds it), for given phasors
function rhsFrom(tap, job, rhs) {
  const N = tap.N, br = new Float64Array(N), bi = new Float64Array(N), sgs = [];
  job.model.sources.forEach((sc, k) => { const loc = tap.locate(tap.mesh, sc.pos), sg = tap.mesh.bases.map(b => tap.partSign(b, loc.half, loc.dir)); sgs.push(sg); sg.forEach((s, i) => { if (s) { br[i] += s * rhs[2 * k]; bi[i] += s * rhs[2 * k + 1]; } }); });
  return { br, bi, sgs };
}

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

test('D4 bounded diagnostic: where the page and Node part, attributed only if a replay reproduces the page bit for bit', opts, async () => {
  const out = { bounds: B, s1: S2.D4_S1, cases: [], node: process.version, chromium: null };
  const pages = {}, jobs = {};
  for (const c of F.CHROMIUM) {
    const fx = F.byId(c.fixture), st = fx.states.find(s => s.id === c.state);
    const url = await SWShare.encode({ model: F.pageModel(fx, st.terms), calcFreq: fx.f, view: {} });
    const runs = [];
    for (let r = 0; r < B.runsPerCase; r++) {
      const p = await browser.page({ width: 1280, height: 900, fresh: true, url: url.slice(url.indexOf('#')), setup: CAPTURE });
      try {
        await p.until(CALC_DONE + ' && window.__calc.length > 0', 120000);
        if (!out.chromium) out.chromium = await p.evaluate('navigator.userAgent');
        await p.evaluate(PAGE_D4);
        const i = await p.evaluate('window.__calc.length - 1');
        const id = await p.evaluate('window.__calc[window.__calc.length - 1].id');
        const job = await p.evaluate('window.__jobs.find(j => j.id === ' + JSON.stringify(id) + ') || null');
        const worker = await p.evaluate('window.__d4.worker(' + i + ')');
        const main = await p.evaluate('window.__d4.main(' + JSON.stringify(job.json) + ')');
        const mesh = await p.evaluate('window.__d4.mesh(' + JSON.stringify(job.json) + ')');
        const pipe = await p.evaluate('window.__d4.pipeline(' + JSON.stringify(job.json) + ')');
        runs.push({ job, worker, main, mesh, pipe });
        if (r === 0) pages[c.id] = p; else await p.close();
      } catch (e) { await p.close(); throw e; }
    }
    // Node: the S1 reference (require'd engine), a fresh copy with the real Math, the same pipeline and mesh
    const job = JSON.parse(runs[0].job.json), want = F.stockModel(fx, st.terms);
    const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => { o[k] = canon(v[k]); return o; }, {}) : v);
    const strip = m => { const o = Object.assign({}, m); delete o.name; return JSON.stringify(canon(o)); };
    const nodeRef = answerOf(ref.MM.solve(job.model, job.f)), fresh = engineWith(ENGINE_SRC, Math), nodeFresh = answerOf(fresh.solve(job.model, job.f));
    const nm = ref.MM.solvedMesh(job.model, job.f), nmesh = []; nm.nodes.forEach(n => nmesh.push(n.p[0], n.p[1], n.p[2])); nm.segs.forEach(s => nmesh.push(s.len, s.dir[0], s.dir[1], s.dir[2]));
    const np = pipeline(engineWith(TAPPED_SRC, Math), job, Math);
    jobs[c.id] = runs[0].job.json;
    const rec = { case: c.id, fixture: c.fixture, state: c.state, s1: S2.D4_S1[c.id], runs: [] };
    rec.model = { sameAsStockModel: strip(job.model) === strip(want) && job.f === fx.f, negZeroPage: runs[0].job.negZero, negZeroRunsEqual: runs.every(r => JSON.stringify(r.job.negZero) === JSON.stringify(runs[0].job.negZero)) };
    rec.mesh = Object.assign({ nodes: runs[0].mesh.nodes, segs: runs[0].mesh.segs }, diffs(fromB64(runs[0].mesh.b64), nmesh));
    rec.nodeFreshVsRef = sameBits(nodeFresh, nodeRef);
    for (const r of runs) {
      const w = Array.from(fromB64(r.worker.b64)), m = Array.from(fromB64(r.main.b64));
      const wc = []; r.worker.specs.forEach((s, k) => wc.push(w[6 * k], w[6 * k + 1]));
      rec.runs.push({ workerVsNode: Object.assign({ bitwise: sameBits(w, nodeRef) }, diffs(w, nodeRef)), mainVsWorker: sameBits(m, w), mainVsNode: sameBits(m, nodeRef),
        pipeCurVsWorker: sameBits(Array.from(fromB64(r.pipe.cur)), wc) });
    }
    const w0 = Array.from(fromB64(runs[0].worker.b64));
    rec.deterministic = runs.every(r => sameBits(Array.from(fromB64(r.worker.b64)), w0) && r.pipe.Zr === runs[0].pipe.Zr && r.pipe.cur === runs[0].pipe.cur);
    // the stages: matrix (filled and loaded), right-hand side, LU solution, port currents; page main thread against Node
    const pg = { Zr: Array.from(fromB64(runs[0].pipe.Zr)), Zi: Array.from(fromB64(runs[0].pipe.Zi)), rhs: Array.from(fromB64(runs[0].pipe.rhs)), x: Array.from(fromB64(runs[0].pipe.x)), cur: Array.from(fromB64(runs[0].pipe.cur)) };
    const specsOrder = runs[0].worker.specs, wCur = []; specsOrder.forEach((s, k) => wCur.push(w0[6 * k], w0[6 * k + 1]));
    rec.stages = { N: [runs[0].pipe.N, np.N], fill: { Zr: diffs(pg.Zr, np.Zr), Zi: diffs(pg.Zi, np.Zi) }, rhs: diffs(pg.rhs, np.rhs), x: diffs(pg.x, np.x), cur: diffs(pg.cur, np.cur),
      pagePipeVsWorker: sameBits(pg.cur, wCur), nodePipeVsNodeRef: sameBits(np.cur, (() => { const v = []; specsOrder.forEach((s, k) => v.push(nodeRef[6 * k], nodeRef[6 * k + 1])); return v; })()) };
    // the LU stage alone: Node's luFactor/luSolve on the page's matrix and right-hand side
    const pr = rhsFrom(np.tap, job, pg.rhs), cross = luOn(np.tap, np.N, pg.Zr, pg.Zi, pr.br, pr.bi, pr.sgs);
    rec.stages.crossLU = { xEqualsPage: sameBits(cross.x, pg.x), curEqualsPage: sameBits(cross.cur, pg.cur) };
    rec.page = pg; rec.nodeCur = np.cur; rec.workerCur = wCur;
    out.cases.push(rec);
  }
  // the bounded Math comparison and replay: the S1 cases that parted (C4, C5, C7) and C6 (same geometry as C7, identical)
  const pick = ['C4', 'C5', 'C7', 'C6'].slice(0, B.recordCases);
  for (const id of pick) {
    const rec = out.cases.find(r => r.case === id), p = pages[id];
    if (!rec || !p) continue;
    const job = JSON.parse(jobs[id]), evaluated = new Map(), override = new Map(), mismatches = [], counts = {}, byFn = {};
    let rounds = 0, converged = false, truncated = false, firstSame = null;
    // rounds (at most B.replayRounds): record the distinct arguments Node's pipeline passes, with the page's results in
    // place where they are already known to differ, and evaluate the new ones in the page, bit for bit; converged when a
    // round brings no new argument
    while (rounds < B.replayRounds) {
      const record = { map: new Map(), truncated: false }, MR = mathWith(record, override);
      const npR = pipeline(engineWith(TAPPED_SRC, MR), job, MR);
      if (rounds === 0) firstSame = sameBits(npR.cur, rec.nodeCur);
      rounds++;
      truncated = truncated || record.truncated;
      const groups = new Map();
      for (const [key, e] of record.map) { if (evaluated.has(key)) continue; const g = e.fn + '/' + e.args.length; if (!groups.has(g)) groups.set(g, []); groups.get(g).push([key, e]); }
      if (!groups.size) { converged = true; break; }
      for (const [g, list] of groups) {
        const [fn, ar] = g.split('/'), arity = +ar;
        counts[g] = (counts[g] || 0) + list.length;
        for (let i = 0; i < list.length; i += 100000) {
          const part = list.slice(i, i + 100000), args = []; part.forEach(([, e]) => args.push(...e.args));
          const res = fromB64(await p.evaluate('window.__d4.math(' + JSON.stringify(fn) + ', ' + arity + ', ' + JSON.stringify(toB64(args)) + ')'));
          part.forEach(([key, e], k) => {
            evaluated.set(key, res[k]);
            if (Object.is(res[k], e.r) || (Number.isNaN(res[k]) && Number.isNaN(e.r))) return;
            override.set(key, res[k]); byFn[fn] = (byFn[fn] || 0) + 1;
            if (mismatches.length < 200) mismatches.push({ round: rounds, fn, args: e.args.map(bits), page: bits(res[k]), node: bits(e.r), ulps: ulps(res[k], e.r) });
          });
        }
      }
    }
    // the replay: Node's pipeline with the page's results for exactly the mismatching arguments
    const MO = mathWith(null, override), npP = pipeline(engineWith(TAPPED_SRC, MO), job, MO);
    rec.math = { rounds, converged, truncated, evaluated: counts, recordedPipelineSameAsNode: firstSame, mismatching: override.size, byFn, sample: mismatches };
    rec.replay = { fillEqualsPage: sameBits(npP.Zr, rec.page.Zr) && sameBits(npP.Zi, rec.page.Zi), rhsEqualsPage: sameBits(npP.rhs, rec.page.rhs), xEqualsPage: sameBits(npP.x, rec.page.x),
      curEqualsPage: sameBits(npP.cur, rec.page.cur), curEqualsWorker: sameBits(npP.cur, rec.workerCur) };
  }
  for (const p of Object.values(pages)) await p.close();
  // the verdict per case and overall (PREREG-S2 §9): attributed only when every parting case replays bit for bit
  for (const rec of out.cases) {
    const parts = rec.runs.some(r => !r.workerVsNode.bitwise);
    rec.reproducesS1 = parts === !rec.s1.bitwise;
    if (!parts) { rec.verdict = 'identical'; continue; }
    if (!rec.deterministic) { rec.verdict = 'unresolved: the page is not deterministic over fresh pages'; continue; }
    if (!rec.replay) { rec.verdict = 'unresolved: not in the bounded replay set'; continue; }
    const fillOrRhs = rec.stages.fill.Zr.differing + rec.stages.fill.Zi.differing + rec.stages.rhs.differing > 0;
    if (rec.replay.curEqualsWorker && rec.replay.fillEqualsPage && rec.replay.rhsEqualsPage && rec.stages.crossLU.curEqualsPage && rec.math.mismatching > 0 && rec.math.converged && !rec.math.truncated)
      rec.verdict = 'attributed: Math.' + Object.keys(rec.math.byFn).join(', Math.') + ' (the page\'s results differ for ' + rec.math.mismatching + ' distinct arguments; Node\'s pipeline with them reproduces the page bit for bit)';
    else rec.verdict = 'unresolved: ' + JSON.stringify({ fillOrRhs, crossLU: rec.stages.crossLU, replay: rec.replay, pagePipeVsWorker: rec.stages.pagePipeVsWorker, mainVsWorker: rec.runs.map(r => r.mainVsWorker) });
  }
  const parting = out.cases.filter(r => r.verdict !== 'identical');
  out.verdict = !parting.length ? 'D4 not reproduced: every case bitwise identical' : parting.every(r => r.verdict.startsWith('attributed')) ? 'attributed' : 'unresolved';
  Cmp.write('s2-d4-diagnostic', Cmp.plain(out));
  // only that every step ran: seven cases, two runs each, the stages and the bounded replays present
  assert.equal(out.cases.length, F.CHROMIUM.length);
  for (const rec of out.cases) { assert.equal(rec.runs.length, B.runsPerCase, rec.case); assert.ok(rec.stages && rec.stages.crossLU, rec.case); }
  for (const id of pick) assert.ok(out.cases.find(r => r.case === id).replay, id + ': replay ran');
});
