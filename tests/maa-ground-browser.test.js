/* Real ground in .maa files in a real browser: files Koen's Sommerwire wrote with its 'Sommerwire GND' line
 * (tests/fixtures/upstream-352ac1b) go through the page's own Open .maa file input (DOM.setFileInputFiles), the
 * Calculate tab shows their soil and method, the ordinary calculation solves over them, and the page's own Save .maa
 * button writes the line again; an edit in the Calculate tab is what the next Save writes; a damaged line is refused
 * with the line named and the model that was open stays; a real ground no .maa file can hold is refused by Save .maa
 * with the value named and nothing saved; a share link made after Open carries the soil, and the read-only ?embed=1
 * presentation of that link calculates over it. The page reads and writes the line in its .maa format layer
 * (index.html maaFormat, over the unchanged codec MM.parseMAA / MM.toMAA). Both ways the page has for each step are
 * used: Calculate on its worker and, without one, on the page itself (its main-thread fallback); Save .maa through
 * the save-file picker and, without one, as a download. Headless Chromium cannot show the picker, so it is replaced by
 * a recorder of the bytes the page writes; the download is real (Page.setDownloadBehavior) and read from disk. A
 * listener beside the page's own records each calc job of the worker and its answer; without the worker, a recorder
 * around MM.solve (the call the fallback makes, passed through unchanged) records each solve's input and answer.
 * Nothing in the app is changed. R + jX are checked against upstream's own solve of each file (Node) to 1e-9
 * relative: the page's engine may differ in the last bit (Math.sin/cos), so bitwise is not asserted.
 * Run from the repository root:  SW_REQUIRE_CHROMIUM=1 node --test tests/maa-ground-browser.test.js
 * Simulated, not measured. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.join(__dirname, '..');
const { launch, skip } = require('./chromium.js');
require(path.join(ROOT, 'engine.js'));
require(path.join(ROOT, 'share.js'));
const { SWShare } = globalThis;
const FIX = path.join(ROOT, 'tests/fixtures/upstream-352ac1b');
const REF = JSON.parse(fs.readFileSync(path.join(FIX, 'reference.json'), 'utf8'));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const koen = name => { const t = fs.readFileSync(path.join(FIX, name), 'utf8').replace(/\n/g, '\r\n'); assert.equal(sha(t), REF.files[name].sha256, name); return t; };
const lines = t => String(t).split(/\r?\n/);
const gndLines = t => lines(t).filter(l => /^\s*Sommerwire GND:/i.test(l));
const close = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), what + ': ' + a + ' vs ' + b);
const DEFAULT_SOIL = { eps: 13, sigma: 0.005, nf: 'sommerfeld' };

const opts = { skip: skip(), timeout: 600000 };
const CALC_DONE = `document.querySelector('#status .pill')?.textContent === 'Calculated'`;
// the worker's calc jobs and their answers, and a recorder in place of the save-file picker
const CAPTURE = async send => {
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    window.__calc = []; window.__jobs = []; window.__saved = [];
    window.showSaveFilePicker = async o => ({ createWritable: async () => ({ write: async d => { window.__saved.push({ name: o && o.suggestedName, text: String(d) }); }, close: async () => {} }) });
    const W = window.Worker; if (!W) return;
    window.Worker = function (url, o) {
      const w = new W(url, o), post = w.postMessage;
      w.postMessage = function (m, t) { if (m && m.kind === 'calc') window.__jobs.push({ id: m.id, json: JSON.stringify({ model: m.model, f: m.f }) }); return post.call(this, m, t); };
      w.addEventListener('message', e => { const d = e.data; if (d && d.ok && d.data && d.data.stage === 'done' && Array.isArray(d.data.sources)) {
        const r = d.data, rem = r.power && r.power.remainder;
        window.__calc.push({ id: d.id, f: r.f, R: r.R, X: r.X, approx: r.approx, gain: r.gain, earthed: r.earthed, warnings: r.warnings, remainder: rem ? { kind: rem.kind, label: rem.label } : null });
      } });
      return w;
    };
    window.Worker.prototype = W.prototype;
  })();` });
};
// the newest answer at f after the first n whose calc job is the model named, over that ground, and the job: a
// calculation dropped by a later edit may still answer, so the answer is picked by its job, never by its place
async function answer(p, f, n, name, ground) {
  // the name, then the ground's fields in one order
  const want = JSON.stringify([name, ground.type, ground.height, ground.eps, ground.sigma, ground.nf]);
  const pick = `(() => { if (document.querySelector('#status .pill')?.textContent !== 'Calculated') return null;
    for (const a of window.__calc.slice(${n}).reverse()) {
      const j = window.__jobs.find(x => x.id === a.id); if (a.f !== ${f} || !j) continue;
      const job = JSON.parse(j.json), g = job.model.ground;
      if (JSON.stringify([job.model.name, g.type, g.height, g.eps, g.sigma, g.nf]) === ${JSON.stringify(want)}) return { ans: a, job };
    } return null; })()`;
  for (const end = Date.now() + 120000; ;) {
    const r = await p.evaluate(pick); if (r) return r;
    if (Date.now() > end) throw new Error('no answer at ' + f + ' MHz for ' + want + '; seen ' + await p.evaluate(`JSON.stringify(window.__calc.slice(${n}).map(a => { const j = window.__jobs.find(x => x.id === a.id); return [a.f, j && JSON.parse(j.json).model.ground]; }))`));
    await new Promise(r => setTimeout(r, 100));
  }
}
// after Calculate-tab edits: the calculation they start (Recalculate on every edit is on) has answered
const settle = p => p.until(CALC_DONE, 120000);
// the Calculate tab's ground fields and the model comment as the page shows them
const FIELDS = `(() => { const q = s => document.querySelector(s);
  return { type: q('#cGround').value, height: q('#cHeight').value, eps: q('#cEps').value, sig: q('#cSig').value, nf: q('#cNf').value,
    nfOff: q('#cNf').disabled, epsOff: q('#cEps').disabled, sigOff: q('#cSig').disabled, comment: q('#mComment').value, name: q('#mName').value,
    roG: q('#roG').textContent, warns: [...document.querySelectorAll('#warnList li')].map(li => li.textContent) }; })()`;
const shown = g => ({ type: String(g.type), height: String(g.height), eps: String(g.eps), sig: String(+(g.sigma * 1000).toFixed(3)), nf: g.nf || 'sommerfeld',
  nfOff: g.type !== 2, epsOff: g.type !== 2, sigOff: g.type !== 2 });
// a Calculate-tab edit, as typing or choosing does it (the page's own oninput / onchange handlers)
const edit = (sel, value, ev) => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(String(value))};
  el.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true })); return true; })()`;

let browser, dir;
test.before(async () => { if (!skip()) { browser = await launch(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-gnd-')); } });
test.after(async () => { if (browser) await browser.close(); if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

async function openPage() {
  const p = await browser.page({ width: 1280, height: 900, fresh: true, url: '', setup: CAPTURE });
  await p.until(CALC_DONE, 120000);
  return p;
}
// the real Open .maa file input with text written to a file of that name; then the calculation it starts
async function openFile(p, name, text) {
  const file = path.join(dir, name); fs.writeFileSync(file, text);
  const n = await p.evaluate('window.__calc.length');
  const { root } = await p.send('DOM.getDocument', { depth: 1 });
  const { nodeId } = await p.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#fileIn' });
  await p.send('DOM.setFileInputFiles', { nodeId, files: [file] });
  return n;
}
// the page's own Save .maa button; the text it writes
async function save(p) {
  const n = await p.evaluate('window.__saved.length');
  await p.evaluate(`(document.querySelector('#saveBtn').click(), true)`);
  await p.until('window.__saved.length === ' + (n + 1));
  return (await p.evaluate('window.__saved[' + n + ']')).text;
}
// the status line as the page shows it
const STATUS = `[document.querySelector('#status .pill')?.textContent, document.querySelector('#status span:last-child')?.textContent]`;
// after an edit to a soil Calculate cannot use (εr not finite gives no numbers): the calculation it starts has ended, either way
const settleAny = p => p.until(`['Calculated', 'Error'].includes(document.querySelector('#status .pill')?.textContent)`, 120000);

/* ---------- without a worker and without a save-file picker: the page's own fallbacks ---------- */
// a page with no Worker and no save-file picker, its downloads written to a folder of its own
async function openFallbackPage() {
  const dl = fs.mkdtempSync(path.join(dir, 'dl-'));
  const p = await browser.page({ width: 1280, height: 900, fresh: true, url: '', setup: async send => {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.Worker = undefined; window.showSaveFilePicker = undefined;' });
    await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  } });
  await p.until(CALC_DONE, 120000);
  assert.equal(await p.evaluate('typeof Worker + " " + typeof showSaveFilePicker'), 'undefined undefined', 'no worker, no picker');
  // each solve on the page: its input and answer, recorded around the call the fallback makes (passed through unchanged)
  await p.evaluate(`(() => { window.__solves = []; const solve = MM.solve;
    MM.solve = function (m, f) { const r = solve.apply(this, arguments);
      window.__solves.push({ f, name: m.name, ground: JSON.parse(JSON.stringify(m.ground)), R: r.sources[0] && r.sources[0].R, X: r.sources[0] && r.sources[0].X, mirrorMix: !!r.mirrorMix, earthed: r.earthed });
      return r; };
    return true; })()`);
  return { p, dl };
}
// the newest solve on the page at f after the first n, of the model named over that ground, once the page shows it
async function solved(p, f, n, name, ground) {
  const want = JSON.stringify([name, ground.type, ground.height, ground.eps, ground.sigma, ground.nf]);
  const pick = `(() => { if (document.querySelector('#status .pill')?.textContent !== 'Calculated') return null;
    for (const s of window.__solves.slice(${n}).reverse()) { const g = s.ground;
      if (s.f === ${f} && JSON.stringify([s.name, g.type, g.height, g.eps, g.sigma, g.nf]) === ${JSON.stringify(want)}) return s; }
    return null; })()`;
  for (const end = Date.now() + 120000; ;) {
    const r = await p.evaluate(pick); if (r) return r;
    if (Date.now() > end) throw new Error('no solve at ' + f + ' MHz for ' + want + '; seen ' + await p.evaluate(`JSON.stringify(window.__solves.slice(${n}).map(s => [s.f, s.name, s.ground]))`));
    await new Promise(r => setTimeout(r, 100));
  }
}
// the page's own Save .maa button without a picker: the file the browser downloads, read from disk. Each Save gets a
// folder of its own (a second download under a name already in the folder is not written there)
async function download(p, dl) {
  const to = fs.mkdtempSync(path.join(dl, 'save-'));
  await p.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: to });
  await p.evaluate(`(document.querySelector('#saveBtn').click(), true)`);
  for (const end = Date.now() + 30000; ;) {
    const got = fs.readdirSync(to).filter(f => f.endsWith('.maa'));
    if (got.length === 1) { const file = path.join(to, got[0]), a = fs.readFileSync(file, 'utf8'); await new Promise(r => setTimeout(r, 200)); if (fs.readFileSync(file, 'utf8') === a && a) return { name: got[0], text: a }; }
    if (Date.now() > end) throw new Error('no download; the folder holds ' + fs.readdirSync(to).join(', '));
    await new Promise(r => setTimeout(r, 100));
  }
}
// every file downloaded so far, in all the folders of the page's Saves
const downloads = dl => fs.readdirSync(dl).flatMap(d => fs.readdirSync(path.join(dl, d)));

async function openFileFallback(p, name, text) {
  const file = path.join(dir, name); fs.writeFileSync(file, text);
  const n = await p.evaluate('window.__solves.length');
  const { root } = await p.send('DOM.getDocument', { depth: 1 });
  const { nodeId } = await p.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#fileIn' });
  await p.send('DOM.setFileInputFiles', { nodeId, files: [file] });
  return n;
}

test('Open .maa of files from Koen in the browser: the Calculate tab shows the soil and method, Calculate solves upstream\'s R + jX over them, and Save .maa writes his lines again', opts, async t => {
  const p = await openPage(), seen = [];
  try {
    for (const name of Object.keys(REF.files)) {
      const ref = REF.files[name], g = Object.assign({}, DEFAULT_SOIL, ref.parsed.ground), text = koen(name);
      const n = await openFile(p, name, text);
      const { ans, job } = await answer(p, ref.solve.f, n, ref.model.name, g);
      assert.deepEqual(job.model.ground, g, name + ': the ground Calculate solves over');
      close(ans.R, ref.solve.R, name + ' R'); close(ans.X, ref.solve.X, name + ' X');
      seen.push(name + (Object.is(ans.R, ref.solve.R) && Object.is(ans.X, ref.solve.X) ? ' bitwise' : ' ΔR/R ' + Math.abs(ans.R / ref.solve.R - 1).toExponential(1) + ' ΔX/X ' + Math.abs(ans.X / ref.solve.X - 1).toExponential(1)));
      assert.equal(ans.approx, ref.solve.mirrorMix, name + ': currents over the perfect mirror where upstream uses it');
      assert.deepEqual(ans.earthed, ref.solve.earthed, name);
      const ui = await p.evaluate(FIELDS);
      assert.deepEqual({ type: ui.type, height: ui.height, eps: ui.eps, sig: ui.sig, nf: ui.nf, nfOff: ui.nfOff, epsOff: ui.epsOff, sigOff: ui.sigOff }, shown(g), name + ': the Calculate tab');
      assert.equal(ui.comment, ref.parsed.comment, name + ': the comment box, without the line');
      assert.equal(ui.roG.startsWith('≈'), ref.solve.mirrorMix, name + ': the gain readout marked approximate where the impedance is over the perfect mirror');
      assert.equal(ui.warns.some(w => /^Wires touching the ground \(w1\)/.test(w)), name === 'earthed-vertical.maa', name + ': the warning that the impedance is solved over perfect ground');
      const saved = await save(p);
      assert.deepEqual(lines(saved), lines(name === 'average-sommerfeld.maa' ? text.replace('Sommerwire GND: 13, 5, sommerfeld\r\n', '') : text), name + ': Save .maa');
    }
    t.diagnostic('page R + jX against upstream (Node), reported only: ' + seen.join('; '));
  } finally { await p.close(); }
});

test('edit in the Calculate tab after Open .maa, then Save .maa: the line holds the soil and method as they are now; reopened, Calculate solves the requested method, in effect or replaced by the perfect mirror on an earthed wire', opts, async () => {
  const p = await openPage();
  try {
    const SEA = REF.files['sea-complex.maa'].model.name, VERT = REF.files['earthed-vertical.maa'].model.name;
    let n = await openFile(p, 'sea.maa', koen('sea-complex.maa'));
    await answer(p, 7.1, n, SEA, { type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' });
    await p.evaluate(edit('#cEps', '20', 'input')); await p.evaluate(edit('#cSig', '30', 'input')); await p.evaluate(edit('#cNf', 'sommerfeld', 'change'));
    await settle(p);
    let t = await save(p);
    assert.deepEqual(gndLines(t), ['Sommerwire GND: 20, 30, sommerfeld']);
    assert.deepEqual(lines(t).slice(lines(t).indexOf('### Comment ###') + 1), ['Keep this note.', 'A second line of the note.', 'Sommerwire GND: 20, 30, sommerfeld', ''], 'nothing of the old soil or method');
    n = await openFile(p, 'edited.maa', t);
    const { job } = await answer(p, 7.1, n, SEA, { type: 2, height: 0, eps: 20, sigma: 0.03, nf: 'sommerfeld' });
    assert.equal(job.model.ground.nf, 'sommerfeld', 'reopened');
    const ui = await p.evaluate(FIELDS);
    assert.deepEqual({ type: ui.type, height: ui.height, eps: ui.eps, sig: ui.sig, nf: ui.nf, nfOff: ui.nfOff, epsOff: ui.epsOff, sigOff: ui.sigOff }, shown(job.model.ground), 'the Calculate tab after reopening');
    // back to average ground with Sommerfeld: no line; free space and perfect ground: no line; real ground again: the line
    await p.evaluate(edit('#cEps', '13', 'input')); await p.evaluate(edit('#cSig', '5', 'input')); await settle(p);
    assert.deepEqual(gndLines(await save(p)), []);
    await p.evaluate(edit('#cEps', '81', 'input')); await p.evaluate(edit('#cSig', '5000', 'input')); await p.evaluate(edit('#cNf', 'complex', 'change')); await settle(p);
    for (const type of ['0', '1']) { await p.evaluate(edit('#cGround', type, 'change')); await settle(p); assert.deepEqual(gndLines(await save(p)), [], 'ground ' + type); }
    await p.evaluate(edit('#cGround', '2', 'change')); await settle(p);
    assert.deepEqual(gndLines(await save(p)), ['Sommerwire GND: 81, 5000, complex']);
    // an earthed vertical, each method asked for, saved and reopened: the method asked for is kept and shown; the
    // impedance is solved over the perfect mirror whatever it is (warning when another was asked for), the gain marked ≈
    n = await openFile(p, 'vertical.maa', koen('earthed-vertical.maa'));
    await answer(p, 7.1, n, VERT, { type: 2, height: 0, eps: 20, sigma: 0.03, nf: 'complex' });
    for (const nf of ['sommerfeld', 'complex', 'perfect']) {
      await p.evaluate(edit('#cNf', nf, 'change')); await settle(p);
      t = await save(p);
      assert.deepEqual(gndLines(t), ['Sommerwire GND: 20, 30, ' + nf]);
      n = await openFile(p, 'vertical-' + nf + '.maa', t);
      const got = await answer(p, 7.1, n, VERT, { type: 2, height: 0, eps: 20, sigma: 0.03, nf }), ui = await p.evaluate(FIELDS);
      assert.equal(got.job.model.ground.nf, nf, nf + ': requested'); assert.equal(ui.nf, nf, nf + ': shown');
      assert.equal(got.ans.approx, true, nf + ': in effect, the perfect mirror');
      assert.equal(got.ans.warnings.some(w => /^Wires touching the ground \(w1\)/.test(w)), nf !== 'perfect', nf);
      assert.deepEqual(got.ans.remainder, { kind: 'inconsistent', label: 'Not an energy balance' }, nf);
      close(got.ans.R, REF.files['earthed-vertical.maa'].solve.R, nf + ' R'); close(got.ans.X, REF.files['earthed-vertical.maa'].solve.X, nf + ' X');
    }
  } finally { await p.close(); }
});

test('a damaged GND line: Open .maa says why with the line named, and the model that was open stays as it was', opts, async () => {
  const p = await openPage();
  try {
    const n = await openFile(p, 'sea.maa', koen('sea-complex.maa'));
    await answer(p, 7.1, n, REF.files['sea-complex.maa'].model.name, { type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' });
    const before = await p.evaluate(FIELDS), jobs = await p.evaluate('window.__jobs.length');
    for (const [line, why] of [['Sommerwire GND: -4, x, swamp', 'The Sommerwire GND line of the .maa file: εr (field 1) is a number above 0 (it is -4).'],
      ['Sommerwire GND: 81, 5000, swamp', 'The Sommerwire GND line of the .maa file: the method (field 3) is sommerfeld, complex or perfect (it is swamp).'],
      ['Sommerwire GND: 81, 5000, complex\r\nSommerwire GND: 5, 1, perfect', 'The .maa file has more than one Sommerwire GND line.']]) {
      await openFile(p, 'damaged.maa', koen('sea-complex.maa').replace('Sommerwire GND: 81, 5000, complex', line));
      await p.until(`document.querySelector('#status .pill')?.textContent === 'Error'`);
      assert.equal(await p.evaluate(`document.querySelector('#status span:last-child').textContent`), 'Could not read damaged.maa: ' + why);
      await p.evaluate(`(document.querySelector('#status .pill').textContent = 'seen', true)`);
    }
    assert.deepEqual(await p.evaluate(FIELDS), before, 'the model, its fields and its results as they were');
    assert.equal(await p.evaluate('window.__jobs.length'), jobs, 'nothing calculated');
  } finally { await p.close(); }
});

test('a share link made after Open .maa carries the soil and method (share.js unchanged), and the read-only ?embed=1 presentation calculates over them', opts, async () => {
  const p = await openPage();
  let first, frag;
  try {
    const n = await openFile(p, 'sea.maa', koen('sea-complex.maa'));
    first = await answer(p, 7.1, n, REF.files['sea-complex.maa'].model.name, { type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' });
    const clip = `(() => { if (navigator.clipboard) navigator.clipboard.writeText = async () => {}; return true; })()`;
    await p.evaluate(clip);
    await p.evaluate(`(document.querySelector('#shareBtn').click(), true)`);
    await p.until(`document.querySelector('#shareLink').value.includes('#sw=')`);
    const link = await p.evaluate(`document.querySelector('#shareLink').value`);
    frag = link.slice(link.indexOf('#'));
    const back = await SWShare.decode(frag);
    assert.deepEqual(back.model.ground, { type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' }, 'the link');
    assert.equal(back.model.comment, 'Keep this note.\nA second line of the note.', 'the link\'s comment, without the line');
  } finally { await p.close(); }
  const e = await browser.page({ width: 720, height: 600, fresh: true, url: '?embed=1' + frag, setup: CAPTURE });
  try {
    await e.until(`document.documentElement.classList.contains('embed')`);
    const { ans, job } = await answer(e, 7.1, 0, first.job.model.name, first.job.model.ground);
    assert.deepEqual(job.model.ground, first.job.model.ground, 'the embed solves over the same ground');
    close(ans.R, first.ans.R, 'embed R'); close(ans.X, first.ans.X, 'embed X');
    close(ans.R, REF.files['sea-complex.maa'].solve.R, 'R against upstream');
  } finally { await e.close(); }
});

test('without a worker and without a save-file picker: Open .maa of Koen\'s files, the page\'s own calculation solves over their soil, Save .maa downloads the line again; an edit, downloaded and opened again, is solved over the new soil', opts, async t => {
  const { p, dl } = await openFallbackPage(), seen = [];
  try {
    for (const name of Object.keys(REF.files)) {
      const ref = REF.files[name], g = Object.assign({}, DEFAULT_SOIL, ref.parsed.ground), text = koen(name);
      const n = await openFileFallback(p, name, text);
      const s = await solved(p, ref.solve.f, n, ref.model.name, g);
      assert.deepEqual(s.ground, g, name + ': the ground the page solves over');
      close(s.R, ref.solve.R, name + ' R'); close(s.X, ref.solve.X, name + ' X');
      assert.equal(s.mirrorMix, ref.solve.mirrorMix, name + ': the perfect mirror where upstream uses it');
      seen.push(name + (Object.is(s.R, ref.solve.R) && Object.is(s.X, ref.solve.X) ? ' bitwise' : ' ΔR/R ' + Math.abs(s.R / ref.solve.R - 1).toExponential(1)));
      const ui = await p.evaluate(FIELDS);
      assert.deepEqual({ type: ui.type, height: ui.height, eps: ui.eps, sig: ui.sig, nf: ui.nf, nfOff: ui.nfOff, epsOff: ui.epsOff, sigOff: ui.sigOff }, shown(g), name + ': the Calculate tab');
      assert.equal(ui.comment, ref.parsed.comment, name + ': the comment box, without the line');
      const d = await download(p, dl);
      assert.ok(d.name.endsWith('.maa'), d.name);
      assert.deepEqual(lines(d.text), lines(name === 'average-sommerfeld.maa' ? text.replace('Sommerwire GND: 13, 5, sommerfeld\r\n', '') : text), name + ': the downloaded file');
    }
    t.diagnostic('page (no worker) R + jX against upstream (Node), reported only: ' + seen.join('; '));
    // an edit, downloaded, then opened again through the file input: solved over the new soil, on the page
    const SEA = REF.files['sea-complex.maa'].model.name;
    let n = await openFileFallback(p, 'sea.maa', koen('sea-complex.maa'));
    await solved(p, 7.1, n, SEA, { type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' });
    await p.evaluate(edit('#cEps', '20', 'input')); await p.evaluate(edit('#cSig', '30', 'input')); await p.evaluate(edit('#cNf', 'perfect', 'change'));
    await settle(p);
    const d = await download(p, dl);
    assert.deepEqual(gndLines(d.text), ['Sommerwire GND: 20, 30, perfect']);
    assert.deepEqual(lines(d.text).slice(lines(d.text).indexOf('### Comment ###') + 1), ['Keep this note.', 'A second line of the note.', 'Sommerwire GND: 20, 30, perfect', ''], 'nothing of the old soil or method');
    n = await openFileFallback(p, 'edited.maa', d.text);
    const again = await solved(p, 7.1, n, SEA, { type: 2, height: 0, eps: 20, sigma: 0.03, nf: 'perfect' });
    assert.equal(again.mirrorMix, true, 'the perfect method asked for: currents over the perfect mirror');
    // a real ground no file can hold: the status says why, and nothing is downloaded
    const to = fs.mkdtempSync(path.join(dl, 'refused-'));
    await p.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: to });
    const files = downloads(dl).length;
    await p.evaluate(edit('#cEps', '-4', 'input')); await settleAny(p);
    await p.evaluate(`(document.querySelector('#status .pill').textContent = 'seen', document.querySelector('#saveBtn').click(), true)`);
    await p.until(`document.querySelector('#status .pill')?.textContent === 'Error'`);
    assert.deepEqual(await p.evaluate(STATUS), ['Error', 'Could not save the .maa file: The real ground has εr -4; a .maa file holds an εr above 0.']);
    await new Promise(r => setTimeout(r, 1000));
    assert.equal(downloads(dl).length, files, 'nothing downloaded');
  } finally { await p.close(); }
});

test('a real ground no .maa file can hold: Save .maa says why with the value named and saves nothing; free space and perfect ground with the same fields, and a soil the file can hold, save as before', opts, async () => {
  const p = await openPage();
  try {
    const SEA = REF.files['sea-complex.maa'].model.name;
    const n = await openFile(p, 'sea.maa', koen('sea-complex.maa'));
    await answer(p, 7.1, n, SEA, { type: 2, height: 0, eps: 81, sigma: 5, nf: 'complex' });
    const refuse = async (why) => {
      const saved = await p.evaluate('window.__saved.length');
      await p.evaluate(`(document.querySelector('#status .pill').textContent = 'seen', document.querySelector('#saveBtn').click(), true)`);
      await p.until(`document.querySelector('#status .pill')?.textContent === 'Error'`);
      assert.deepEqual(await p.evaluate(STATUS), ['Error', 'Could not save the .maa file: ' + why]);
      await new Promise(r => setTimeout(r, 500));
      assert.equal(await p.evaluate('window.__saved.length'), saved, 'nothing saved: ' + why);
    };
    // as typed in the Calculate tab: Calculate runs over it as before, Save .maa refuses it
    await p.evaluate(edit('#cEps', '-4', 'input')); await settleAny(p);
    await refuse('The real ground has εr -4; a .maa file holds an εr above 0.');
    await p.evaluate(edit('#cEps', '1e999', 'input')); await settleAny(p);
    await refuse('The real ground has εr Infinity; a .maa file holds an εr above 0.');
    await p.evaluate(edit('#cEps', '20', 'input')); await p.evaluate(edit('#cSig', '-1', 'input')); await settleAny(p);
    await refuse('The real ground has a conductivity of -1 mS/m; a .maa file holds 0 mS/m or more.');
    // free space and perfect ground do not use the soil: saved, without a line
    await p.evaluate(edit('#cEps', '-4', 'input'));
    for (const type of ['0', '1']) { await p.evaluate(edit('#cGround', type, 'change')); await settleAny(p); assert.deepEqual(gndLines(await save(p)), [], 'ground ' + type); }
    // real ground again with a soil a file can hold: saved, and read back as it is
    await p.evaluate(edit('#cGround', '2', 'change')); await p.evaluate(edit('#cEps', '20', 'input')); await p.evaluate(edit('#cSig', '30', 'input')); await settle(p);
    const t = await save(p);
    assert.deepEqual(gndLines(t), ['Sommerwire GND: 20, 30, complex']);
    const m = await openFile(p, 'again.maa', t);
    await answer(p, 7.1, m, SEA, { type: 2, height: 0, eps: 20, sigma: 0.03, nf: 'complex' });
  } finally { await p.close(); }
});
