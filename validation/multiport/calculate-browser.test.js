// Multiport qualification: real stock Chromium Calculate for the representative states (PREREG §5.8 and gate C in the
// lane's scratch). Each state's page model opens through a share link on a loopback server; the page solves it with
// its own worker, and a listener beside the page's own records the worker's answer at full precision. Checked: the
// page's numeric model is the preregistered state translation, the page's answer is the Node ordinary solve of that
// model, and the candidate matches the page (port currents, works, drive impedances, segment currents, the strongest
// direction and the cuts when the page sent them). Nothing in the app is changed.
// Run from the repository root:  SW_REQUIRE_CHROMIUM=1 node --test validation/multiport/calculate-browser.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const F = require('./fixtures.js');
const Cmp = require('./compare.js');
const ref = require('./reference.js');
const core = require('./core.js');
const { launch, skip } = require(path.join(F.ROOT, 'tests', 'chromium.js'));
require(path.join(F.ROOT, 'share.js'));
const { SWShare } = globalThis;
const MM = ref.MM;
const G = F.GATES;
const { cabs, csub, peak, maxDiff } = Cmp;

const opts = { skip: skip(), timeout: 600000 };
const CALC_DONE = `document.querySelector('#status .pill')?.textContent === 'Calculated'`;
const CAPTURE = async send => {
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    window.__calc = []; window.__jobs = [];
    const W = window.Worker; if (!W) return;
    window.Worker = function (url, o) {
      const w = new W(url, o);
      // the exact calc job the page posts (its numeric model and frequency), as a JSON snapshot
      const post = w.postMessage;
      w.postMessage = function (m, t) { if (m && m.kind === 'calc') window.__jobs.push({ id: m.id, json: JSON.stringify({ model: m.model, f: m.f }) }); return post.call(this, m, t); };
      w.addEventListener('message', e => { const d = e.data; if (d && d.ok && d.data && d.data.stage === 'done' && Array.isArray(d.data.sources)) {
        const it = d.data.power && d.data.power.loads && d.data.power.loads.items;
        window.__calc.push({ id: d.id, f: d.data.f, Pin: d.data.Pin, R: d.data.R, X: d.data.X, N: d.data.N, nseg: d.data.nseg, warnings: d.data.warnings,
          sources: d.data.sources.map(s => ({ spec: s.spec, Ir: s.Ir, Ii: s.Ii, P: s.P, V: s.V, R: s.R, X: s.X })),
          segs: d.data.segs.map(s => s.slice()), gain: d.data.gain, el: d.data.el, az: d.data.az,
          cutAz: d.data.cutAz || null, cutEl: d.data.cutEl || null,
          loads: it ? it.map(x => ({ index: x.index, pos: x.pos, power: x.power })) : null });
      } });
      return w;
    };
    window.Worker.prototype = W.prototype;
  })();` });
};

let browser;
test.before(async () => { if (!skip()) browser = await launch(); });
test.after(async () => { if (browser) await browser.close(); });

const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => { o[k] = canon(v[k]); return o; }, {}) : v);
const solverPart = m => { const o = Object.assign({}, m); delete o.name; return JSON.stringify(canon(o)); };
// the directions of the page's cuts, as index.html packCuts() walks them
function cutDirs(a, pec) {
  const az = [], el = [];
  for (let d = 0; d <= 360; d += 1) az.push([a.el, d]);
  for (let t = 0; t <= (pec ? 180 : 360); t += 1) {
    let e, z;
    if (t <= 90) { e = t; z = a.az; } else if (t < 270) { e = 180 - t; z = a.az + 180; } else { e = t - 360; z = a.az; }
    el.push([e, ((z % 360) + 360) % 360]);
  }
  return { az, el };
}
const lin = db => Math.pow(10, db / 10);

for (const c of F.CHROMIUM) {
  test('Chromium Calculate ' + c.id + ': ' + c.fixture + ' ' + c.state, opts, async () => {
    const fx = F.byId(c.fixture), st = fx.states.find(s => s.id === c.state), cls = F.classOf(st.terms);
    const rel = cls === 'load' ? G.relLoad : G.relDrive, rho = cls === 'load' ? G.rhoLoad : G.rhoDrive;
    const rec = { fixture: 'chromium-' + c.id, gates: [], notes: [] };
    const gate = (g, state, pass, value, limit, note) => rec.gates.push({ gate: g, state, pass: !!pass, value, limit, note: note || null });
    const url = await SWShare.encode({ model: F.pageModel(fx, st.terms), calcFreq: fx.f, view: {} });
    const p = await browser.page({ width: 1280, height: 900, fresh: true, url: url.slice(url.indexOf('#')), setup: CAPTURE });
    let ans, key;
    try {
      await p.until(CALC_DONE + ' && window.__calc.length > 0', 120000);
      ans = await p.evaluate('window.__calc[window.__calc.length - 1]');
      // the calc job that answer belongs to (the page's own state object is private to its script)
      key = await p.evaluate('(window.__jobs.find(j => j.id === ' + JSON.stringify(ans.id) + ') || {}).json || null');
    } finally { await p.close(); }
    rec.page = ans;
    // the page solved exactly the preregistered state translation
    assert.ok(key, 'the calc job of the captured answer was captured');
    const job = JSON.parse(key), num = job.model, want = F.stockModel(fx, st.terms);
    gate('C', 'model', solverPart(num) === solverPart(want) && ans.f === fx.f && job.f === fx.f, { f: ans.f, jobF: job.f, same: solverPart(num) === solverPart(want) }, 'identical', 'the calc job\'s numeric model (name aside) = stockModel()');
    // the page's answer is the Node ordinary solve of that model
    const nodeRes = MM.solve(num, ans.f), byS = (list, spec) => list.find(s => s.spec === spec);
    const specs = fx.ports.map(x => x.at), pgI = specs.map(s => [byS(ans.sources, s).Ir, byS(ans.sources, s).Ii]), ndI = specs.map(s => [byS(nodeRes.sources, s).Ir, byS(nodeRes.sources, s).Ii]);
    const bitwise = specs.every(s => ['Ir', 'Ii', 'R', 'X', 'P', 'V'].every(k => Object.is(byS(ans.sources, s)[k], byS(nodeRes.sources, s)[k]))) && Object.is(ans.Pin, nodeRes.Pin);
    const pkN = peak(ndI), dN = maxDiff(pgI, ndI), dPN = Math.max(Math.abs(ans.Pin - nodeRes.Pin), ...specs.map(s => Math.abs(byS(ans.sources, s).P - byS(nodeRes.sources, s).P)));
    const appN = nodeRes.sources.reduce((a, s) => a + s.V * Math.hypot(s.Ir, s.Ii) / 2, 0);
    gate('C', 'node', dN <= G.absI + G.relDrive * pkN && dPN <= G.absW + G.relDrive * Math.max(appN, Math.abs(nodeRes.Pin)), { dI: dN, dP: dPN, bitwise }, 'G2 class', 'page answer against Node MM.solve of the page\'s model (bitwise reported)');
    // the candidate against the page
    const dirs = [[ans.el, ans.az]], cuts = ans.cutAz ? cutDirs(ans, fx.medium === 'pec') : null;
    if (cuts) dirs.push(...cuts.az, ...cuts.el);
    const cand = core.solve({ model: fx.model, f: fx.f, ports: fx.ports, states: [st], opts: { dirs } });
    if (!cand || !cand.ok) { gate('C', 'candidate', false, cand && cand.refused, 'accepted'); }
    else {
      const cs = cand.states[0], pk = peak(pgI);
      const dI = maxDiff(cs.I, pgI);
      gate('C', 'ports', dI <= G.absI + rel * pk, dI, G.absI + rel * pk, 'port currents');
      // works: drive and short ports by the page's source work, loaded ports by the page's load account
      const nModel = fx.model.loads.length;
      let ord = 0, dW = Math.abs(cs.work.source - ans.Pin), app = 0;
      st.terms.forEach((t, k) => {
        const s = byS(ans.sources, specs[k]), Ia = cabs([s.Ir, s.Ii]);
        if (t.kind === 'load') { const it = ans.loads && ans.loads.find(x => x.index === nModel + ord); ord++; dW = Math.max(dW, it ? Math.abs(cs.work.load[k] - it.power) : Infinity); app += Math.hypot(t.R, t.X) * Ia * Ia / 2; }
        else { dW = Math.max(dW, Math.abs(cs.work.port[k] - s.P)); app += s.V * Ia / 2; }
      });
      gate('C', 'work', dW <= G.absW + rel * app, dW, G.absW + rel * app, 'source and load work');
      st.terms.forEach((t, k) => {
        if (t.kind !== 'drive') return;
        const s = byS(ans.sources, specs[k]), Ia = cabs([s.Ir, s.Ii]);
        if (cs.Z[k] === null) { gate('C', 'Z:' + specs[k], false, null, 'available'); return; }
        const d = cabs(csub(cs.Z[k], [s.R, s.X])) / Math.hypot(s.R, s.X), lim = 2 * (G.absI + rel * pk) / Ia + G.zExtra;
        gate('C', 'Z:' + specs[k], d <= lim, d, lim, 'drive impedance at the source plane');
      });
      // segment current magnitudes, as packZ() sends them (|segCur|)
      const segC = [], h = cs.halves;
      for (let i = 0; i < h.re.length / 2; i++) segC.push(Math.hypot(0.5 * (h.re[2 * i] + h.re[2 * i + 1]), 0.5 * (h.im[2 * i] + h.im[2 * i + 1])));
      const segP = ans.segs.map(s => s[6]), pkS = Math.max(...segP), dS = Math.max(...segP.map((m, i) => Math.abs(m - segC[i])));
      gate('C', 'segments', segC.length === segP.length && dS <= G.absI + rel * pkS, dS, G.absI + rel * pkS, 'segment |I|');
      // the strongest direction and the cuts: linear gain, where the page shows one (dB above −299)
      const gc = cs.pattern && cs.pattern.gain;
      if (!gc) gate('C', 'gain', false, cs.patternWhy, 'a normalized gain');
      else {
        const gMax = lin(ans.gain), dG = Math.abs(gc[0] - gMax);
        gate('C', 'gain-max', dG <= rho * gMax, dG, rho * gMax, 'gain at the page\'s strongest direction');
        if (cuts) {
          const pts = ans.cutAz.map((r, i) => [r[1], gc[1 + i]]).concat(ans.cutEl.map((r, i) => [r[1], gc[1 + cuts.az.length + i]])).filter(([db]) => db > -299);
          const top = Math.max(...pts.map(([db]) => lin(db))), dC = Math.max(...pts.map(([db, g]) => Math.abs(lin(db) - g)));
          gate('C', 'cuts', dC <= rho * top, dC, rho * top, pts.length + ' cut samples');
        } else rec.notes.push('the page sent no cuts with this answer (they follow in a detail job): only the strongest direction compared');
      }
    }
    Cmp.write(rec.fixture, rec);
    const bad = rec.gates.filter(g => !g.pass);
    assert.equal(bad.length, 0, bad.map(g => g.state + ': ' + JSON.stringify(g.value) + ' vs ' + JSON.stringify(g.limit)).join('\n'));
  });
}
