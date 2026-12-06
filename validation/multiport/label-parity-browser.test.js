// Multiport qualification /3, /4 and /5: the ground-contact labels on what real stock Chromium solves (label-fixtures.js
// BROWSER cases, gate CL3; contact-fixtures.js BROWSER cases, gate CL4; conductor-fixtures.js BROWSER cases, gate CL5),
// by three ways into the page:
//   calculate: the model opens from a share link and the page calculates it (ordinary Calculate);
//   embed:     the same link in the read-only ?embed=1 presentation;
//   open-maa:  the page's own Save .maa button (its handler and maaFile(), unchanged; the browser's save-file picker,
//              which headless Chromium cannot show, is replaced by a recorder of the bytes the page writes), those
//              bytes written to a file and loaded through the real Open .maa file input, which replaces the model and
//              recalculates.
// For each: the calc job's numeric model (name aside) is the fixture's stock model; the page's answer is the candidate's
// (S1 gate C thresholds, bitwise reported only: D4); the candidate's label on the job's model is the fixture's label.
// A listener beside the page's own records the worker's job and answer; nothing in the app is changed. The page's main
// script is one closure, so its functions are reached only through its own controls, as a user reaches them.
// Run from the repository root:  SW_REQUIRE_CHROMIUM=1 node --test validation/multiport/label-parity-browser.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const F = require('./fixtures.js');
const Cmp = require('./compare.js');
const { recorder } = require('./s2-compare.js');
const core = require('./core.js');
const LF = require('./label-fixtures.js');
const CF = require('./contact-fixtures.js');
const CO = require('./conductor-fixtures.js');
const { launch, skip } = require(path.join(F.ROOT, 'tests', 'chromium.js'));
// the share codec needs the stock engine on globalThis (core.js runs its own instrumented copy in a vm context)
require(path.join(F.ROOT, 'engine.js'));
require(path.join(F.ROOT, 'share.js'));
const { SWShare } = globalThis;
const G = F.GATES;

const opts = { skip: skip(), timeout: 600000 };
const CALC_DONE = `document.querySelector('#status .pill')?.textContent === 'Calculated'`;
// the worker's calc jobs and their answers, as calculate-browser.test.js records them
const CAPTURE = async send => {
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    window.__calc = []; window.__jobs = []; window.__saved = [];
    // the save-file picker (Save .maa): a recorder of what the page writes, in place of the browser's dialog
    window.showSaveFilePicker = async o => ({ createWritable: async () => ({ write: async d => { window.__saved.push({ name: o && o.suggestedName, text: String(d) }); }, close: async () => {} }) });
    const W = window.Worker; if (!W) return;
    window.Worker = function (url, o) {
      const w = new W(url, o);
      const post = w.postMessage;
      w.postMessage = function (m, t) { if (m && m.kind === 'calc') window.__jobs.push({ id: m.id, json: JSON.stringify({ model: m.model, f: m.f }) }); return post.call(this, m, t); };
      w.addEventListener('message', e => { const d = e.data; if (d && d.ok && d.data && d.data.stage === 'done' && Array.isArray(d.data.sources))
        window.__calc.push({ id: d.id, f: d.data.f, Pin: d.data.Pin, sources: d.data.sources.map(s => ({ spec: s.spec, Ir: s.Ir, Ii: s.Ii, P: s.P, V: s.V, R: s.R, X: s.X })) }); });
      return w;
    };
    window.Worker.prototype = W.prototype;
  })();` });
};
const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => { o[k] = canon(v[k]); return o; }, {}) : v);
const solverPart = m => { const o = Object.assign({}, m); delete o.name; return JSON.stringify(canon(o)); };
const U1 = c => c.ports.map((_, k) => (k === 0 ? F.drv(1, 0) : F.SHORT));
const label = o => (o && o.ok ? { qualified: o.qualified, envelope: o.envelope, codes: o.unqualifiedCodes, groundContact: o.groundContact } : o && o.refused);

let browser, dir;
test.before(async () => { if (!skip()) { browser = await launch(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-v3-maa-')); } });
test.after(async () => { if (browser) await browser.close(); if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

// the newest answer at the fixture's frequency (n answers seen before it are skipped) and the job it belongs to
async function answer(p, f, after = 0) {
  await p.until(CALC_DONE + ` && window.__calc.length > ${after} && window.__calc.slice(${after}).some(a => a.f === ${f})`, 120000);
  const ans = await p.evaluate(`window.__calc.slice(${after}).filter(a => a.f === ${f}).pop()`);
  const key = await p.evaluate('(window.__jobs.find(j => j.id === ' + JSON.stringify(ans.id) + ') || {}).json || null');
  return { ans, job: key ? JSON.parse(key) : null };
}
// gid: the gate id of the label version whose case this is (CL3: label-fixtures.js, CL4: contact-fixtures.js, CL5:
// conductor-fixtures.js)
function gates(rec, gid, c, via, got, want) {
  const { ans, job } = got;
  if (!rec.gate(gid, c.id + ':' + via + ':job', !!job, !!job, 'captured', 'the calc job of the captured answer')) return;
  const stock = F.stockModel(c, U1(c));
  rec.gate(gid, c.id + ':' + via + ':model', solverPart(job.model) === solverPart(stock) && job.f === c.f, { f: job.f, same: solverPart(job.model) === solverPart(stock) }, 'identical',
    'the page\'s calc job (name aside) = the fixture\'s stock model');
  // the candidate on the fixture against the page's answer (unit state U1)
  const cand = core.solve({ model: Object.assign({}, c.model, { sources: [] }), f: c.f, ports: c.ports, states: [F.st('U1', U1(c))], opts: Object.assign({ flux: false }, c.opts) });
  if (!rec.gate(gid, c.id + ':' + via + ':candidate', cand.ok, label(cand), 'accepted')) return;
  const pg = c.ports.map(p => { const s = ans.sources.find(x => x.spec === p.at); return s ? [s.Ir, s.Ii] : [NaN, NaN]; });
  const pk = Cmp.peak(pg), dI = Cmp.maxDiff(cand.states[0].I, pg), bit = cand.states[0].I.every((z, k) => Object.is(z[0], pg[k][0]) && Object.is(z[1], pg[k][1]));
  rec.gate(gid, c.id + ':' + via + ':ports', dI <= G.absI + G.relDrive * pk, { dI, bitwise: bit }, G.absI + G.relDrive * pk, 'port currents, page against candidate (bitwise reported only)');
  // the label on the page's own job model: its sources become the ports
  const on = core.solve({ model: Object.assign({}, job.model, { sources: [] }), f: job.f, ports: c.ports, states: [F.st('Z', c.ports.map(() => F.SHORT))], opts: Object.assign({ flux: false }, c.opts) });
  rec.gate(gid, c.id + ':' + via + ':label', JSON.stringify(label(on)) === JSON.stringify(label(cand)) && on.ok && on.qualified === want.qualified && JSON.stringify(on.unqualifiedCodes) === JSON.stringify(want.codes),
    label(on), { fixture: label(cand), want: { qualified: want.qualified, codes: want.codes } }, 'the label on the page\'s job model = the label on the fixture = the label the case requires');
}

// one case of one label version (gid CL3, CL4 or CL5), recorded as <prefix><case id>
const browserCase = (gid, prefix, lc) => async () => {
  const id = lc.id, c = lc.input(), rec = recorder(prefix + id);
  const url = await SWShare.encode({ model: F.pageModel(c, U1(c)), calcFreq: c.f, view: {} }), frag = url.slice(url.indexOf('#'));
  // ordinary Calculate after a share link, then the same page's Save .maa text through the real Open .maa input
  const p = await browser.page({ width: 1280, height: 900, fresh: true, url: frag, setup: CAPTURE });
  try {
    const first = await answer(p, c.f);
    gates(rec, gid, c, 'calculate', first, lc.want);
    await p.evaluate(`(document.querySelector('#saveBtn').click(), true)`);
    await p.until('window.__saved.length === 1');
    const saved = await p.evaluate('window.__saved[0]'), text = saved.text, file = path.join(dir, id + '.maa');
    rec.gate(gid, c.id + ':save', typeof text === 'string' && /\.maa$/.test(saved.name) && text.length > 0, { name: saved.name, bytes: text.length }, 'the page wrote a .maa', 'the Save .maa button\'s own text');
    fs.writeFileSync(file, text);
    const seen = await p.evaluate('window.__calc.length');
    const { root } = await p.send('DOM.getDocument', { depth: 1 });
    const { nodeId } = await p.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#fileIn' });
    await p.send('DOM.setFileInputFiles', { nodeId, files: [file] });
    gates(rec, gid, c, 'open-maa', await answer(p, c.f, seen), lc.want);
    rec.notes.push({ maaSha256: require('node:crypto').createHash('sha256').update(text).digest('hex') });
  } finally { await p.close(); }
  // the read-only presentation of the same link
  const e = await browser.page({ width: 720, height: 600, fresh: true, url: '?embed=1' + frag, setup: CAPTURE });
  try {
    await e.until(`document.documentElement.classList.contains('embed')`);
    gates(rec, gid, c, 'embed', await answer(e, c.f), lc.want);
  } finally { await e.close(); }
  Cmp.write(rec.fixture, rec);
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
};

for (const id of LF.BROWSER) test('/3 Chromium parity ' + id + ': Calculate, ?embed=1 and Save .maa → Open .maa', opts, browserCase('CL3', 'v3-parity-browser-', LF.byId(id)));
for (const id of CF.BROWSER) test('/4 Chromium parity ' + id + ': Calculate, ?embed=1 and Save .maa → Open .maa', opts, browserCase('CL4', 'v4-parity-browser-', CF.byId(id)));
for (const id of CO.BROWSER) test('/5 Chromium parity ' + id + ': Calculate, ?embed=1 and Save .maa → Open .maa', opts, browserCase('CL5', 'v5-parity-browser-', CO.byId(id)));
