// The field-validation workflow: capture templates, the registered holdouts and the comparison tool.
//
// NOTHING HERE IS A MEASUREMENT. The repository holds templates only (tested below). Where a test needs data to drive
// the tool end to end, it computes them from the solver, writes them to a temporary directory and labels the capture
// "synthetic-self-test"; the tool never reports such a capture as evidence (tested below too).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const F = require('./fieldwork.js');
const { MM, SWFeed, SWShare } = globalThis;

const HERE = __dirname;
const TEMPLATES = ['termiloop-vna', 'termiloop-current', 'dx-commander-vna', 'dx-commander-current'];
// Measured captures stored in this repository, by id. Empty: none exists. A real capture is added here when it is
// committed with its raw files; each one listed is then checked in full, raw-file hashes included.
const MEASURED = [];

const template = name => JSON.parse(fs.readFileSync(path.join(HERE, 'templates', name + '.capture.json'), 'utf8'));
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const problems = fn => { try { fn(); } catch (e) { assert.ok(e instanceof F.FieldError, String(e && e.stack)); return e.problems; } assert.fail('should have been refused'); };
const refusedAsync = async (p, re) => { await assert.rejects(p, e => { assert.ok(e instanceof F.FieldError, String(e && e.stack)); assert.match(e.message, re); return true; }); };

/* ---------- what the repository holds ---------- */
test('the capture templates are templates: every value still to be measured is empty', () => {
  for (const name of TEMPLATES) {
    const c = template(name), r = F.checkCapture(c, { dir: path.join(HERE, 'templates') });
    assert.deepEqual(r, { status: 'template', evidence: false }, name);
    assert.equal(c.id, name); assert.equal(c.format, 'sommerwire-field-capture'); assert.equal(c.version, 1);
    assert.equal(c.antenna, name.startsWith('termiloop') ? 'termiloop' : 'dx-commander');
    assert.equal(c.kind, name.endsWith('vna') ? 'vna-s11' : 'branch-current');
    assert.deepEqual(c.raw, [], name + ': no raw file');
    // no number anywhere except the format version, the coverage factor and the default model port
    const numbers = [];
    (function scan(v, p) { if (typeof v === 'number') numbers.push(p); else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (k !== 'guide') scan(x, p + '.' + k); }); })(c, '');
    assert.deepEqual(numbers.sort(), c.kind === 'vna-s11' ? ['.model.port', '.uncertainty.coverage_k', '.version'] : ['.uncertainty.coverage_k', '.version'], name);
    assert.ok(c.guide && Object.keys(c.guide).length >= 6, name + ': the template explains its fields');
  }
  // the branches each antenna's current capture must hold, the reference first
  assert.deepEqual(template('termiloop-current').branches.map(b => b.id), ['feed', 'shield-antenna-side', 'shield-station-side', 'termination', 'return-run']);
  assert.deepEqual(template('dx-commander-current').branches.map(b => b.id), ['feed', 'arm-40m', 'arm-30m', 'arm-20m', 'arm-17m', 'arm-12m', 'arm-10m', 'radial', 'shield']);
  for (const name of ['termiloop-current', 'dx-commander-current']) {
    const c = template(name);
    assert.equal(c.reference, 'feed');
    c.branches.forEach(b => { assert.ok(b.what.length > 20, b.id); assert.equal(b.wire, null); assert.equal(b.from_end_1_m, null); assert.equal(b.sense, null); });
  }
  // a template with a value in it is no longer a template
  const filled = template('termiloop-vna'); filled.uncertainty.gamma = 0.03;
  assert.deepEqual(problems(() => F.checkCapture(filled, { dir: HERE })), ['uncertainty.gamma: a template carries no values. Copy the template, set "status": "measured" in the copy and fill the copy in.']);
  const traced = template('dx-commander-vna'); traced.raw = [{ file: 'a.s1p', sha256: 'x', repeat: 1, note: 'x' }];
  assert.match(problems(() => F.checkCapture(traced, { dir: HERE }))[0], /^raw: a template carries no values/);
});

test('no measurement is stored in this repository', () => {
  const files = walk(HERE).map(f => path.relative(HERE, f).split(path.sep).join('/')).sort();
  assert.deepEqual(files, ['README.md', 'fieldwork.js', 'fieldwork.test.js', 'holdouts/LOCK.json', 'holdouts/OPENED.json', 'holdouts/dx-commander.holdout.json', 'holdouts/termiloop.holdout.json', 'templates/dx-commander-current.capture.json',
    'templates/dx-commander-vna.capture.json', 'templates/model.freeze.json', 'templates/termiloop-current.capture.json', 'templates/termiloop-vna.capture.json'].concat(MEASURED.length ? files.filter(f => f.startsWith('captures/')) : []).sort(),
  'only the tool, its test, the README, the templates and the holdouts: no trace, table or raw file');
  const captures = files.filter(f => f.endsWith('.capture.json')).map(f => ({ f, c: JSON.parse(fs.readFileSync(path.join(HERE, f), 'utf8')) }));
  assert.deepEqual(captures.filter(x => x.c.status !== 'template').map(x => x.c.id).sort(), MEASURED.slice().sort());
  for (const x of captures.filter(x => x.c.status !== 'template')) assert.deepEqual(F.checkCapture(x.c, { dir: path.dirname(path.join(HERE, x.f)) }), { status: 'measured', evidence: true }, x.f);
  // only a measured capture from an instrument is evidence
  assert.equal(F.isEvidence({ status: 'measured', origin: 'instrument' }), true);
  for (const c of [{ status: 'measured', origin: 'synthetic-self-test' }, { status: 'template', origin: 'instrument' }, { status: 'template', origin: null }, { status: 'measured' }, {}]) assert.equal(F.isEvidence(c), false);
  const readme = fs.readFileSync(path.join(HERE, 'README.md'), 'utf8');
  assert.match(readme, /No measurement exists in this repository/);
  assert.match(readme, /does not show that any model matches any hardware/);
  assert.match(readme, /\[holdouts\/OPENED\.json\]\(holdouts\/OPENED\.json\)/);
  for (const m of readme.matchAll(/\]\(((?!https?:)[^)#]+)(#[^)]*)?\)/g)) assert.ok(fs.existsSync(path.join(HERE, m[1])), 'README link ' + m[1]);
});

test('the holdouts for TermiLoop and DX Commander are registered, untouched and locked', () => {
  const hs = F.loadHoldouts();
  assert.deepEqual(Object.keys(hs).sort(), ['dx-commander', 'termiloop']);
  for (const [antenna, h] of Object.entries(hs)) {
    assert.equal(h.format, 'sommerwire-field-holdout'); assert.equal(h.antenna, antenna);
    assert.equal(h.registered, '2026-11-29');
    assert.ok(!('status' in h) && !('opened' in h), 'a registration holds no state, so it never has to change');
    // a frequency, a geometry and an installation are held back
    assert.deepEqual(h.cases.map(c => c.kind).sort(), ['frequency', 'geometry', 'installation'], antenna);
    h.cases.forEach(c => { assert.match(c.id, /^[a-z0-9-]+$/); assert.ok(c.what.length > 40, c.id); });
    const bands = h.cases.find(c => c.kind === 'frequency').bands_mhz;
    assert.ok(bands.length >= 2 && bands.every(b => b.length === 2 && b[0] < b[1] && b[0] >= 1.8 && b[1] <= 30), antenna);
    assert.ok(bands.every((b, i) => !i || b[0] > bands[i - 1][1]), 'bands in order, apart');
    // acceptance is on complex quantities within the declared uncertainty; SWR is named as not a criterion
    assert.equal(h.acceptance.share, 0.95);
    assert.match(h.acceptance.impedance, /complex reflection coefficient/); assert.match(h.acceptance.current, /complex ratio/);
    assert.ok(h.acceptance.not_a_criterion.includes('SWR'));
    assert.ok(h.measurands.length >= 2 && h.rules.length >= 4);
    assert.ok(h.models.length >= 1 && h.models.every(m => typeof m === 'string'));
  }
  // untouched: the record of openings is empty
  const openings = JSON.parse(fs.readFileSync(path.join(HERE, 'holdouts', 'OPENED.json'), 'utf8'));
  assert.equal(openings.format, 'sommerwire-field-holdout-openings'); assert.deepEqual(openings.openings, []);
  assert.deepEqual(F.loadOpenings(), []);
  for (const o of F.loadOpenings()) assert.ok(MEASURED.includes(o.capture), 'an opening names a measured capture that is stored here');
  // a record of openings that names what is not registered, or leaves out what makes an opening checkable, is refused
  const badOpenings = (list, re) => assert.throws(() => F.checkOpenings({ format: 'sommerwire-field-holdout-openings', version: 1, openings: list }), e => e instanceof F.FieldError && re.test(e.message), String(re));
  const one = { antenna: 'termiloop', case: 'frequency', date: '2026-12-24', capture: 'cap-1', model_sha256: 'c'.repeat(64) };
  assert.deepEqual(F.checkOpenings({ format: 'sommerwire-field-holdout-openings', version: 1, openings: [one] }), [one]);
  badOpenings([Object.assign({}, one, { antenna: 'g5rv' })], /openings\[0\] must name a registered antenna and case/);
  badOpenings([Object.assign({}, one, { case: 'weather' })], /openings\[0\] must name a registered antenna and case/);
  badOpenings([one, Object.assign({}, one, { date: 'Christmas' })], /openings\[1\] must give date \(YYYY-MM-DD\), capture \(its id\) and model_sha256/);
  badOpenings([Object.assign({}, one, { model_sha256: 'abc' })], /openings\[0\] must give date/);
  badOpenings([one, Object.assign({}, one, { capture: 'cap-2', model_sha256: 'd'.repeat(64) })], /openings\[1\]: case frequency of termiloop is already on record \(openings\[0\]\)\. A case is opened once/);
  assert.throws(() => F.checkOpenings({ format: 'something-else', version: 1, openings: [] }), /not a record of openings/);
  assert.throws(() => F.checkOpenings({ format: 'sommerwire-field-holdout-openings', version: 1 }), /not a record of openings/);
  const t = hs.termiloop, d = hs['dx-commander'];
  assert.equal(F.heldOut(t, 5.36), 'frequency'); assert.equal(F.heldOut(t, 7.1), null); assert.equal(F.heldOut(t, 18.118), 'frequency'); assert.equal(F.heldOut(t, 24.94), 'frequency');
  assert.equal(F.heldOut(d, 10.125), 'frequency'); assert.equal(F.heldOut(d, 14.175), null); assert.equal(F.heldOut(d, 18.118), 'frequency'); assert.equal(F.heldOut(d, 24.94), 'frequency');
  // the lock: the registered text of both holdouts, by hash
  const lock = JSON.parse(fs.readFileSync(path.join(HERE, 'holdouts', 'LOCK.json'), 'utf8'));
  assert.deepEqual(Object.keys(lock.files).sort(), ['dx-commander.holdout.json', 'termiloop.holdout.json']);
  assert.deepEqual(F.checkLock(), lock.files);
  for (const [file, hash] of Object.entries(lock.files)) { assert.match(hash, /^[0-9a-f]{64}$/); assert.equal(F.lockHash(JSON.parse(fs.readFileSync(path.join(HERE, 'holdouts', file), 'utf8'))), hash); }
  // layout does not count, content does: one changed band is another hash
  const changed = JSON.parse(JSON.stringify(t)); changed.cases.find(c => c.kind === 'frequency').bands_mhz[0][1] += 0.1;
  assert.notEqual(F.lockHash(changed), lock.files['termiloop.holdout.json']);
  assert.equal(F.lockHash(JSON.parse(JSON.stringify(t, null, 8))), lock.files['termiloop.holdout.json']);
  assert.throws(() => F.checkLock({ files: Object.assign({}, lock.files, { 'termiloop.holdout.json': '0'.repeat(64) }) }), e => e instanceof F.FieldError && /termiloop\.holdout\.json was changed after it was registered/.test(e.message));
});

test('a copy of a template marked measured but not filled in is refused, field by field', () => {
  const c = template('termiloop-vna'); c.status = 'measured';
  const p = problems(() => F.checkCapture(c, { dir: HERE }));
  for (const need of ['origin: must be "instrument" (or "synthetic-self-test" for the tool\'s own tests).', 'role: must be "fit" or "holdout".', 'model.share: the as-built model is missing: a text file holding its Sommerwire share link, beside the capture.',
    'installation.geometry: missing.', 'installation.ground: missing.', 'instrument.serial: missing.', 'calibration.method: missing.', 'calibration.date: must be a date, YYYY-MM-DD.', 'calibration.verification: missing.',
    'reference_plane.description: missing.', 'reference_plane.transformer: must be "none", "ideal-ratio-in-model" or "in-fixture".', 'uncertainty.gamma: the expanded uncertainty of the complex reflection coefficient (k = 2) must be a number above 0 and at most 1.',
    'uncertainty.components.calibration: must be a number, 0 or more (a standard uncertainty, k = 1).', 'uncertainty.basis: missing.', 'raw: at least 3 repeat sweeps are needed, each after the connection was made again; 0 given.']) assert.ok(p.includes(need), need + '\n  got: ' + p.join('\n       '));
  const i = template('dx-commander-current'); i.status = 'measured';
  const q = problems(() => F.checkCapture(i, { dir: HERE }));
  for (const need of ['probe.transfer_calibration: missing.', 'probe.insertion_impedance: missing.', 'branches[1] (arm-40m): wire must be a wire number of the as-built model, 1 or more.', 'branches[1] (arm-40m): from_end_1_m must be the distance from the wire\'s end 1 in metres, 0 or more.',
    'branches[1] (arm-40m): sense must be "1to2" or "2to1": which way the probe\'s arrow pointed along the wire.', 'uncertainty.ratio_db: the expanded uncertainty of the current ratio in dB (k = 2) must be a number above 0.', 'reduced.file: the reduced table is missing (MHz,branch,repeat,ratio,phase_deg).', 'raw: the instrument\'s own files are missing; at least 1 is needed.']) assert.ok(q.includes(need), need + '\n  got: ' + q.join('\n       '));
  // what is not a capture at all
  assert.match(problems(() => F.checkCapture({ format: 'x' }, { dir: HERE }))[0], /^format: must be "sommerwire-field-capture"/);
  const typo = template('termiloop-vna'); typo.uncertanty = {};
  assert.ok(problems(() => F.checkCapture(typo, { dir: HERE })).includes('uncertanty: not a field of a vna-s11 capture.'));
});

/* ---------- self-test: computed data in a temporary directory ---------- */
const w = (x1, y1, z1, x2, y2, z2) => ({ x1: String(x1), y1: String(y1), z1: String(z1), x2: String(x2), y2: String(y2), z2: String(z2), r: '1', seg: '-1' });
// a fed dipole with a second, shorter wire beside it: two branches with different complex currents. Free space.
// A 300 ohm resistor in the feed gap keeps the reflection coefficient away from 1 where the wire is short.
const pair = (len = 10.2, extra = {}) => Object.assign({ name: 'Self-test pair', freq: 14.2, comment: 'Computed self-test model. Not an antenna that was built.',
  wires: [w(0, -len / 2, 0, 0, len / 2, 0), w(0.6, -4.4, 0, 0.6, 4.4, 0)], sources: [{ pos: 'w1c', phase: 0, mag: 1, ratio: 1 }], tls: [], ground: { type: 0, height: 0 }, material: 0, z0: 50 }, extra,
  { loads: [{ pos: 'w1c', type: 1, R: 300, X: 0 }].concat(extra.loads || []) });
const FREQS = Array.from({ length: 57 }, (_, i) => +(2 + i * 0.5).toFixed(3));   // 2 to 30 MHz
const gammaOf = (z, z0 = 50) => { const d = (z[0] + z0) ** 2 + z[1] ** 2; return [((z[0] - z0) * (z[0] + z0) + z[1] ** 2) / d, 2 * z[1] * z0 / d]; };
const sha = F.sha256;
const FILLED = {
  installation: { site: 'none: computed', date: '2026-11-29', operator: 'the test', geometry: 'none: computed', feedline: 'none: computed', choke: 'none: computed', termination: 'none: computed', transformer: 'none: computed', ground: 'free space, computed', surroundings: 'none: computed', weather: 'none: computed' },
  instrument: { make: 'none', model: 'computed by the solver', serial: 'none', firmware: 'none', settings: 'none' },
  calibration: { method: 'none: computed', kit: 'none', standards: 'none', date: '2026-11-29', verification: 'none: computed' }
};
// builds a self-test capture directory; opts change it before it is written
async function selfTest(t, kind, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-field-selftest-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const model = opts.model || pair(), num = F.numeric(model);
  fs.writeFileSync(path.join(dir, 'model.share'), 'https://sommerwire.app/' + await SWShare.encode({ model, calcFreq: model.freq }) + '\n');
  const c = template(kind === 'vna-s11' ? 'termiloop-vna' : 'termiloop-current');
  Object.assign(c, { id: 'self-test-' + kind, status: 'measured', origin: 'synthetic-self-test', role: opts.role || 'fit', holdout_case: opts.role === 'holdout' ? (opts.holdout_case || 'frequency') : null }, JSON.parse(JSON.stringify(FILLED)));
  c.model = Object.assign({}, c.model, { share: 'model.share', sha256: sha(fs.readFileSync(path.join(dir, 'model.share'))) });
  if (kind === 'vna-s11') {
    let tp = null;
    if (opts.fixture) { fs.writeFileSync(path.join(dir, 'fixture.s2p'), opts.fixture); tp = SWFeed.net.fromTouchstone(opts.fixture); }
    c.reference_plane = { description: 'computed at the model source', transformer: opts.transformer || 'none', fixture: opts.fixture ? { file: 'fixture.s2p', sha256: sha(opts.fixture) } : null };
    c.uncertainty = { coverage_k: 2, gamma: 0.02, components: { calibration: 0.004, connector_repeatability: 0.004, installation_repeatability: 0.004, noise_and_drift: 0.002 }, basis: 'chosen by the test' };
    const freqs = opts.freqs || FREQS, zs = freqs.map(f => { const s = MM.solve(num, f).sources[0], z = [s.R, s.X]; return tp ? SWFeed.net.embed(tp, f, z).z : z; });
    // three "repeats": the computed value, and the same moved by 0.00335 either way along the circle through it
    c.raw = [0, 0.00335, -0.00335].map((step, k) => {
      const text = '! computed by the Sommerwire field-workflow self-test. Not a measurement.\n# MHz S RI R 50\n' + freqs.map((f, i) => { const g = gammaOf(zs[i]), n = Math.hypot(g[0], g[1]) || 1; return f + ' ' + (g[0] - step * g[1] / n) + ' ' + (g[1] + step * g[0] / n); }).join('\n') + '\n';
      fs.writeFileSync(path.join(dir, 'sweep' + (k + 1) + '.s1p'), text);
      return { file: 'sweep' + (k + 1) + '.s1p', sha256: sha(text), repeat: k + 1, note: 'computed' };
    });
  } else {
    c.probe = { type: 'none: computed', make: 'none', model: 'none', serial: 'none', transfer_calibration: 'none: computed', insertion_impedance: 'none: computed', balance_check: 'none: computed' };
    c.reference = 'feed';
    c.branches = [{ id: 'feed', what: 'the fed wire at its centre', wire: 1, from_end_1_m: 5.1, sense: '1to2' }, { id: 'second', what: 'the second wire a quarter along', wire: 2, from_end_1_m: 2.2, sense: opts.sense || '1to2' },
      { id: 'second-centre', what: 'the second wire at its centre', wire: 2, from_end_1_m: 4.4, sense: '1to2' }];
    c.uncertainty = { coverage_k: 2, ratio_db: 0.5, phase_deg: opts.noPhase ? null : 5, components: Object.fromEntries(['probe_transfer', 'probe_insertion', 'positioning', 'repeatability'].map(k => [k, { ratio_db: 0.1, phase_deg: opts.noPhase ? null : 1 }])), basis: 'chosen by the test' };
    const freqs = opts.freqs || [5.36, 7.1, 14.2, 21.3], rows = ['MHz,branch,repeat,ratio,phase_deg'];
    for (const f of freqs) {
      const r = MM.solve(num, f), ref = F.currentAt(r, 1, 5.1);
      for (const b of c.branches.slice(1)) {
        const i = F.currentAt(r, b.wire, b.from_end_1_m), q = SWFeed.net.C.div(i, ref);
        [0, 0.1, -0.1].forEach((dB, k) => rows.push([f, b.id, k + 1, Math.hypot(q[0], q[1]) * 10 ** (dB / 20), opts.noPhase ? '' : Math.atan2(q[1], q[0]) * 180 / Math.PI + dB * 5].join(',')));
      }
    }
    const text = rows.join('\n') + '\n', rawText = 'computed by the Sommerwire field-workflow self-test. Not a measurement.\n';
    fs.writeFileSync(path.join(dir, 'reduced.csv'), text); fs.writeFileSync(path.join(dir, 'raw.txt'), rawText);
    c.reduced = { file: 'reduced.csv', sha256: sha(text), method: 'computed' };
    c.raw = [{ file: 'raw.txt', sha256: sha(rawText), repeat: 1, note: 'computed' }];
  }
  if (opts.edit) opts.edit(c, dir);
  const file = path.join(dir, c.id + '.capture.json');
  fs.writeFileSync(file, JSON.stringify(c, null, 2));
  return { dir, file, c, model, num };
}
const freezeFor = (s, extra = {}) => {
  const f = path.join(s.dir, 'model.freeze.json');
  fs.writeFileSync(f, JSON.stringify(Object.assign({ format: 'sommerwire-field-freeze', version: 1, antenna: 'termiloop', frozen: '2026-11-29', model: { share: 'model.share', sha256: s.c.model.sha256 }, fit_captures: ['self-test-fit'],
    statement: 'Self-test: nothing was fitted.' }, extra)));
  return f;
};

test('self-test: a capture is held to its raw files, its repeats and its own uncertainty budget', async t => {
  const s = await selfTest(t, 'vna-s11');
  assert.deepEqual(F.checkCapture(s.c, { dir: s.dir }), { status: 'measured', evidence: false });
  const bad = (edit, re) => { const c = JSON.parse(JSON.stringify(s.c)); edit(c); const p = problems(() => F.checkCapture(c, { dir: s.dir })); assert.ok(p.some(x => re.test(x)), re + '\n  got: ' + p.join('\n       ')); };
  bad(c => { c.raw[1].sha256 = '0'.repeat(64); }, /^raw\[1\] \(sweep2\.s1p\): the file is not the one the capture names \(sha256 [0-9a-f]{12}… now, 000000000000… recorded\)\.$/);
  bad(c => { c.raw.pop(); }, /^raw: at least 3 repeat sweeps are needed.*2 given/);
  bad(c => { c.raw[2].file = '../sweep3.s1p'; }, /^raw\[2\]: file must be the name of a file beside the capture \(no folders\)/);
  bad(c => { c.raw[2].file = 'nowhere.s1p'; }, /^raw\[2\] \(nowhere\.s1p\): the file is missing/);
  bad(c => { c.model.sha256 = 'f'.repeat(64); }, /^model\.share \(model\.share\): the file is not the one the capture names/);
  // the repeats differ by 0.00335 in Γ from their mean: an uncertainty below that does not cover them
  bad(c => { c.uncertainty.gamma = 0.002; c.uncertainty.components = { calibration: 0, connector_repeatability: 0.001, installation_repeatability: 0, noise_and_drift: 0 }; },
    /^raw: the repeat sweeps differ by 0\.0033\d* in the reflection coefficient at \d+(\.\d+)? MHz, more than the declared uncertainty 0\.002/);
  // k = 2 times the root sum of squares of the components is 0.0144: a smaller total contradicts its own budget
  bad(c => { c.uncertainty.gamma = 0.012; }, /^uncertainty\.gamma: 0\.012 is less than its own components combine to \(k = 2: 0\.0144\d*\)/);
  bad(c => { c.uncertainty.coverage_k = 1; }, /^uncertainty\.coverage_k: must be 2/);
  bad(c => { c.calibration.date = 'yesterday'; }, /^calibration\.date: must be a date, YYYY-MM-DD/);
  bad(c => { c.origin = 'simulation'; }, /^origin: must be "instrument"/);
  bad(c => { c.role = 'holdout'; c.holdout_case = 'nothing'; }, /^holdout_case: must be one of the registered termiloop cases: frequency, geometry, installation/);
  bad(c => { c.holdout_case = 'frequency'; }, /^holdout_case: belongs to a capture with "role": "holdout"/);
  // a raw file that is not a one-port sweep, or whose repeats are on other frequencies
  fs.writeFileSync(path.join(s.dir, 'other.s1p'), '# MHz S RI R 50\n2 0.1 0.1\n3 0.1 0.1\n');
  bad(c => { c.raw[2] = { file: 'other.s1p', sha256: sha(fs.readFileSync(path.join(s.dir, 'other.s1p'))), repeat: 3, note: 'x' }; }, /^raw\[2\] \(other\.s1p\): the repeat sweeps must share one frequency list/);
  fs.writeFileSync(path.join(s.dir, 'swr.s1p'), 'MHz,SWR\n7,1.5\n');
  bad(c => { c.raw[2] = { file: 'swr.s1p', sha256: sha(fs.readFileSync(path.join(s.dir, 'swr.s1p'))), repeat: 3, note: 'x' }; }, /^raw\[2\] \(swr\.s1p\): not a Touchstone one-port sweep of complex data/);
  // the same rules for a capture that says it came from an instrument: the label changes what a result may be called, not what is checked
  bad(c => { c.origin = 'instrument'; c.raw.pop(); }, /^raw: at least 3 repeat sweeps/);
});

test('self-test: the comparison is in complex Γ at the reference plane, held-out bands are masked for fit data, and it is never evidence', async t => {
  const s = await selfTest(t, 'vna-s11');
  const r = await F.compare(s.file, { points: 15 });
  assert.equal(r.evidence, false); assert.equal(r.verdict, 'self-test: computed data, not a measurement and not evidence');
  assert.equal(r.capture, 'self-test-vna-s11'); assert.equal(r.antenna, 'termiloop'); assert.equal(r.kind, 'vna-s11'); assert.equal(r.role, 'fit');
  assert.equal(r.reference_ohm, 50); assert.equal(r.uncertainty, 0.02);
  // 57 rows from 2 to 30 MHz; 5.0-5.7, 17.6-18.6 and 24.4-25.4 MHz are held out: 5, 5.5, 18, 18.5, 24.5 and 25 MHz
  assert.equal(r.held_out_masked, 6);
  assert.equal(r.points.length, 15);
  assert.ok(r.points.every(p => F.heldOut(F.loadHoldouts().termiloop, p.f) === null), 'no held-out frequency is shown for fit data');
  assert.deepEqual([r.points[0].f, r.points[14].f], [2, 30]);
  // the measured value is the mean of the repeats (the computed value here); the model is the same model: they agree
  for (const p of r.points) {
    const m = MM.solve(s.num, p.f).sources[0];
    assert.ok(Math.abs(p.z_model[0] - m.R) < 1e-9 && Math.abs(p.z_model[1] - m.X) < 1e-9);
    assert.ok(p.distance < 1e-4, p.f + ' MHz: ' + p.distance);
    assert.equal(p.within, true);
    assert.deepEqual(Object.keys(p), ['f', 'z_measured', 'z_model', 'gamma_measured', 'gamma_model', 'distance', 'within']);
  }
  assert.deepEqual(r.summary, { points: 15, within: 15, share: 1, median: r.summary.median, max: r.summary.max });
  assert.ok(r.summary.max < 1e-4 && r.summary.median <= r.summary.max);
  // no SWR figure anywhere in a report: no field is named for it, and the notes say it was not compared
  const keys = [];
  (function scan(v) { if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (!Array.isArray(v)) keys.push(k); scan(x); }); })(r);
  assert.deepEqual(keys.filter(k => /swr|vswr|return_loss/i.test(k)), []);
  assert.ok(r.notes.some(n => /SWR was not compared/.test(n)));
  assert.match(r.engine_sha256, /^[0-9a-f]{64}$/); assert.equal(r.model_sha256, s.c.model.sha256);
  assert.ok(r.notes.includes('Fit data: this comparison is not a validation result. 6 measured rows in held-out bands were left out and stay unseen until the model is frozen.'));

  // another model: the same capture no longer agrees, and that is reported point by point
  const other = await selfTest(t, 'vna-s11', { edit: (c, dir) => {
    fs.writeFileSync(path.join(dir, 'model.share'), 'https://sommerwire.app/' + OTHER + '\n'); c.model.sha256 = sha(fs.readFileSync(path.join(dir, 'model.share'))); } });
  const q = await F.compare(other.file, { points: 15 });
  assert.ok(q.summary.within < 15 && q.summary.max > 0.03, JSON.stringify(q.summary));   // 6 of 15 within, largest distance 0.053
  assert.equal(q.evidence, false);
  // a template holds nothing to compare
  await refusedAsync(F.compare(path.join(HERE, 'templates', 'termiloop-vna.capture.json')), /is a template: it holds no data to compare/);
});
let OTHER;
test.before(async () => { OTHER = await SWShare.encode({ model: pair(10.9), calcFreq: 14.2 }); });

test('self-test: a holdout comparison needs a frozen model, and shows the held-out rows only', async t => {
  const s = await selfTest(t, 'vna-s11', { role: 'holdout' });
  await refusedAsync(F.compare(s.file), /is holdout data \(case frequency\)\. A holdout is compared with a frozen model only: give the freeze record \(--freeze\)/);
  await refusedAsync(F.compare(s.file, { freeze: freezeFor(s, { model: { share: 'model.share', sha256: 'a'.repeat(64) } }) }), /The freeze record is for another model \(sha256 aaaaaaaaaaaa…\) than the one this capture names/);
  await refusedAsync(F.compare(s.file, { freeze: freezeFor(s, { antenna: 'dx-commander' }) }), /freeze record is for dx-commander, the capture for termiloop/);
  await refusedAsync(F.compare(s.file, { freeze: freezeFor(s, { fit_captures: ['self-test-vna-s11'] }) }), /lists this holdout capture among the data the model was fitted to/);
  await refusedAsync(F.compare(s.file, { freeze: freezeFor(s, { statement: '' }) }), /statement: missing/);
  const r = await F.compare(s.file, { freeze: freezeFor(s) });
  assert.deepEqual(r.points.map(p => p.f), [5, 5.5, 18, 18.5, 24.5, 25]);
  assert.equal(r.role, 'holdout'); assert.equal(r.holdout_case, 'frequency'); assert.equal(r.held_out_masked, 0);
  assert.equal(r.evidence, false); assert.match(r.verdict, /^self-test/);
  assert.equal(r.summary.share, 1);
  assert.ok(r.notes.some(n => /A self-test opens no holdout/.test(n)));
  // a case is opened once: with an opening on record for another model, the case is fit data and no model is judged on it again
  const opened = [{ antenna: 'termiloop', case: 'frequency', date: '2026-12-24', capture: 'some-capture', model_sha256: 'b'.repeat(64) }];
  await refusedAsync(F.compare(s.file, { freeze: freezeFor(s), openings: opened }), /Holdout case frequency of termiloop was opened on 2026-12-24 with another model \(sha256 bbbbbbbbbbbb…\)\. It is fit data for every later model/);
  // the same model again is a repeat of that comparison, and says so; another case or antenna is not affected
  const again = await F.compare(s.file, { freeze: freezeFor(s), openings: [Object.assign({}, opened[0], { model_sha256: s.c.model.sha256 })] });
  assert.ok(again.notes.some(n => /was opened on 2026-12-24 with this same model/.test(n)));
  assert.ok(!again.notes.some(n => /^Fit data|opens holdout case/.test(n)), 'a repeat is not fit data and opens nothing');
  // what a comparison is, in one note, for every combination (evidence cannot be shown with a capture: there is no measurement)
  const sha = 'c'.repeat(64), note = x => F.roleNote(Object.assign({ antenna: 'termiloop', capture: 'cap-1', model_sha256: sha, masked: 0, kase: 'frequency', evidence: true, prior: null }, x));
  assert.equal(note({ kase: null, masked: 3 }), 'Fit data: this comparison is not a validation result. 3 measured rows in held-out bands were left out and stay unseen until the model is frozen.');
  assert.equal(note({ kase: null }), 'Fit data: this comparison is not a validation result.');
  assert.equal(note({}), 'This comparison opens holdout case frequency of termiloop. Add { "antenna": "termiloop", "case": "frequency", "date": "<the date, YYYY-MM-DD>", "capture": "cap-1", "model_sha256": "' + sha +
    '" } to "openings" in holdouts/OPENED.json, in the same change as the capture. From then on the case is fit data for every later model.');
  assert.equal(note({ prior: { date: '2026-12-24' } }), 'Holdout case frequency of termiloop was opened on 2026-12-24 with this same model: this is a repeat of that comparison and opens nothing.');
  assert.equal(note({ evidence: false }), 'A self-test opens no holdout: the registered holdouts stay untouched.');
  assert.equal(note({ evidence: false, prior: { date: '2026-12-24' } }), 'Holdout case frequency of termiloop was opened on 2026-12-24 with this same model: this is a repeat of that comparison and opens nothing.');
  assert.equal((await F.compare(s.file, { freeze: freezeFor(s), openings: [Object.assign({}, opened[0], { case: 'geometry' })] })).summary.share, 1);
  assert.equal((await F.compare(s.file, { freeze: freezeFor(s), openings: [Object.assign({}, opened[0], { antenna: 'dx-commander' })] })).summary.share, 1);
  // a held-out geometry or installation is compared at every row
  const g = await selfTest(t, 'vna-s11', { role: 'holdout', holdout_case: 'geometry' });
  const rg = await F.compare(g.file, { freeze: freezeFor(g), points: 9 });
  assert.equal(rg.points.length, 9); assert.deepEqual([rg.points[0].f, rg.points[8].f], [2, 30]);
  // what a result would be called if it were evidence: decided by the registered share, never by SWR
  assert.equal(F.verdict({ evidence: true, role: 'holdout', share: 0.96 }, 0.95), 'holdout: within the declared measurement uncertainty at 96 % of the points (registered: at least 95 %)');
  assert.equal(F.verdict({ evidence: true, role: 'holdout', share: 0.9 }, 0.95), 'holdout: outside the declared measurement uncertainty at 10 % of the points (registered: at most 5 %)');
  assert.equal(F.verdict({ evidence: true, role: 'fit', share: 1 }, 0.95), 'fit data: not a validation result');
  assert.equal(F.verdict({ evidence: false, role: 'holdout', share: 1 }, 0.95), 'self-test: computed data, not a measurement and not evidence');
});

test('self-test: a characterised fixture moves the model to the instrument plane; an ideal ratio in the path is named', async t => {
  // a lossy 75 ohm line section as the fixture, written as a two-port file the way an instrument would
  const net = SWFeed.net, fs2 = Array.from({ length: 30 }, (_, i) => 1 + i), rows = fs2.map(f => {
    const S = net.abcdToS(net.line(75, [0.02, 2 * Math.PI * f / 299.792458 / 0.66 * 3.2]), 50);
    return f + ' ' + [S[0][0], S[1][0], S[0][1], S[1][1]].map(c => c[0] + ' ' + c[1]).join(' ');
  });
  const fixture = '! computed by the self-test: a 3.2 m lossy 75 ohm line. Not a measured part.\n# MHz S RI R 50\n' + rows.join('\n') + '\n';
  const s = await selfTest(t, 'vna-s11', { fixture, transformer: 'in-fixture' });
  const r = await F.compare(s.file, { points: 9 });
  assert.equal(r.summary.within, 9); assert.ok(r.summary.max < 1e-4, String(r.summary.max));
  // the model impedance at the instrument plane is not the feed impedance: the fixture was applied
  const p = r.points[4], feed = MM.solve(s.num, p.f).sources[0];
  assert.ok(Math.hypot(p.z_model[0] - feed.R, p.z_model[1] - feed.X) > 5);
  assert.ok(r.notes.some(n => /The model was moved through the fixture fixture\.s2p to the instrument plane/.test(n)));
  // without the fixture the same data are far off: the plane matters
  const bare = await selfTest(t, 'vna-s11', { fixture, transformer: 'in-fixture', edit: c => { c.reference_plane = { description: 'x', transformer: 'none', fixture: null }; } });
  assert.ok((await F.compare(bare.file, { points: 9 })).summary.max > 0.1);
  // the capture says "in-fixture" but names no fixture; a fixture that is not passive
  const s2 = await selfTest(t, 'vna-s11');
  const c2 = JSON.parse(JSON.stringify(s2.c)); c2.reference_plane.transformer = 'in-fixture';
  assert.ok(problems(() => F.checkCapture(c2, { dir: s2.dir })).includes('reference_plane.fixture: "in-fixture" needs the two-port file of the fixture (.s2p) and its sha256.'));
  const active = '# MHz S RI R 50\n1 0 0 1.2 0 1.2 0 0 0\n30 0 0 1.2 0 1.2 0 0 0\n';
  fs.writeFileSync(path.join(s2.dir, 'active.s2p'), active);
  const c3 = JSON.parse(JSON.stringify(s2.c)); c3.reference_plane = { description: 'x', transformer: 'in-fixture', fixture: { file: 'active.s2p', sha256: sha(active) } };
  assert.match(problems(() => F.checkCapture(c3, { dir: s2.dir })).join('\n'), /reference_plane\.fixture \(active\.s2p\): .*not passive/);
  // an ideal ratio in the model: refused when the capture says nothing is in the path, named when it says so
  const ratio = pair(10.2, { sources: [{ pos: 'w1c', phase: 0, mag: 1, ratio: 4 }] });
  const none = await selfTest(t, 'vna-s11', { model: ratio });
  await refusedAsync(F.compare(none.file), /says no transformer lies between the plane and the wires, but source 1 of the model carries an ideal 4:1 ratio/);
  const named = await selfTest(t, 'vna-s11', { model: ratio, transformer: 'ideal-ratio-in-model' });
  const rn = await F.compare(named.file, { points: 5 });
  assert.equal(rn.summary.within, 5);
  assert.ok(rn.notes.includes('Source 1 of the model carries an ideal 4:1 ratio and the plane is on the feeder side of the real transformer: a difference here is not attributable to the wires or to the transformer separately.'));
  const mixed = await selfTest(t, 'vna-s11', { model: ratio, fixture, transformer: 'in-fixture' });
  await refusedAsync(F.compare(mixed.file), /the transformer is in the fixture, but source 1 of the model also carries an ideal 4:1 ratio/);
});

test('self-test: branch currents are compared as complex ratios at the probe positions', async t => {
  const s = await selfTest(t, 'branch-current');
  assert.deepEqual(F.checkCapture(s.c, { dir: s.dir }), { status: 'measured', evidence: false });
  const r = await F.compare(s.file);
  assert.equal(r.kind, 'branch-current'); assert.equal(r.evidence, false); assert.match(r.verdict, /^self-test/);
  assert.equal(r.reference, 'feed'); assert.deepEqual(r.uncertainty, { ratio_db: 0.5, phase_deg: 5 });
  // 5.36 MHz is in a held-out band: three frequencies, two branches
  assert.equal(r.held_out_masked, 2); assert.equal(r.points.length, 6);
  assert.deepEqual(r.points.map(p => p.f + ' ' + p.branch), ['7.1 second', '7.1 second-centre', '14.2 second', '14.2 second-centre', '21.3 second', '21.3 second-centre']);
  for (const p of r.points) {
    assert.deepEqual(Object.keys(p), ['f', 'branch', 'ratio_measured', 'phase_measured_deg', 'ratio_model', 'phase_model_deg', 'difference_db', 'difference_deg', 'within']);
    assert.ok(Math.abs(p.difference_db) < 1e-3 && Math.abs(p.difference_deg) < 1e-2, JSON.stringify(p));
    assert.equal(p.within, true);
  }
  // the model's complex ratio itself, from the solver at the two positions
  const res = MM.solve(s.num, 14.2), q = SWFeed.net.C.div(F.currentAt(res, 2, 2.2), F.currentAt(res, 1, 5.1)), p14 = r.points[2];
  assert.ok(Math.abs(p14.ratio_model - Math.hypot(q[0], q[1])) < 1e-12 && Math.abs(p14.phase_model_deg - Math.atan2(q[1], q[0]) * 180 / Math.PI) < 1e-9);
  assert.ok(p14.ratio_model > 0.05 && p14.ratio_model < 20);
  // the position along the wire is what is compared: the second wire's centre carries another current than its quarter point
  assert.ok(Math.abs(r.points[2].ratio_model - r.points[3].ratio_model) > 0.01);
  // a probe turned round is 180 degrees: the same data against the other sense is far outside the phase uncertainty
  const turned = await selfTest(t, 'branch-current', { edit: c => { c.branches[1].sense = '2to1'; } });
  const rt = await F.compare(turned.file);
  assert.ok(rt.points.filter(p => p.branch === 'second').every(p => Math.abs(Math.abs(p.difference_deg) - 180) < 0.01 && p.within === false));
  assert.ok(rt.points.filter(p => p.branch === 'second-centre').every(p => p.within === true));
  // magnitude only: no phase is declared, none is compared
  const mag = await selfTest(t, 'branch-current', { noPhase: true });
  const rm = await F.compare(mag.file);
  assert.ok(rm.points.every(p => p.phase_measured_deg === null && p.difference_deg === null && p.within === true));
  assert.ok(rm.notes.includes('Magnitude only: no phase was measured, so the comparison is of current magnitudes and says nothing about phase.'));
  // refusals: a position off the wire, a table with a branch the capture does not have, too few repeats, a spread the uncertainty does not cover
  const bad = (edit, re) => { const c = JSON.parse(JSON.stringify(s.c)); edit(c); const p = problems(() => F.checkCapture(c, { dir: s.dir })); assert.ok(p.some(x => re.test(x)), re + '\n  got: ' + p.join('\n       ')); };
  const table = text => c => { fs.writeFileSync(path.join(s.dir, 'bad.csv'), text); c.reduced = { file: 'bad.csv', sha256: sha(text), method: 'x' }; };
  bad(table('MHz,branch,repeat,ratio,phase_deg\n7.1,third,1,0.5,10\n'), /^reduced \(bad\.csv\) line 2: "third" is not a branch of this capture/);
  bad(table('MHz,branch,repeat,ratio\n7.1,second,1,0.5\n'), /^reduced \(bad\.csv\): the first line must be MHz,branch,repeat,ratio,phase_deg/);
  bad(table('MHz,branch,repeat,ratio,phase_deg\n7.1,feed,1,1,0\n'), /line 2: "feed" is the reference branch; its ratio to itself is not data/);
  bad(table('MHz,branch,repeat,ratio,phase_deg\n7.1,second,1,-0.5,10\n'), /line 2: ratio must be a number, 0 or more/);
  bad(table('MHz,branch,repeat,ratio,phase_deg\n7.1,second,1,0.5,10\n7.1,second,2,0.5,10\n'), /^reduced \(bad\.csv\): second at 7\.1 MHz has 2 repeats; at least 3 are needed/);
  bad(table('MHz,branch,repeat,ratio,phase_deg\n7.1,second,1,0.5,10\n7.1,second,2,0.6,10\n7.1,second,3,0.5,10\n'), /^reduced \(bad\.csv\): second at 7\.1 MHz: the repeats differ by 1\.\d+ dB from their mean, more than the declared uncertainty 0\.5 dB/);
  bad(table('MHz,branch,repeat,ratio,phase_deg\n7.1,second,1,0.5,10\n7.1,second,2,0.5,\n7.1,second,3,0.5,10\n'), /line 3: phase_deg is empty, but the capture declares a phase uncertainty/);
  const off = await selfTest(t, 'branch-current', { edit: c => { c.branches[2].from_end_1_m = 9.5; } });
  await refusedAsync(F.compare(off.file), /Branch second-centre: 9\.5 m from end 1 is beyond wire 2 of the model, which is 8\.8 m long/);
  const nowire = await selfTest(t, 'branch-current', { edit: c => { c.branches[2].wire = 7; } });
  await refusedAsync(F.compare(nowire.file), /Branch second-centre: the model has no wire 7/);
});

test('the model a capture names is read as the app reads it, and the solver refuses what its measured tables do not cover', async t => {
  // a measured-termination model in the comparison: the table is used as in the app, and nothing is extrapolated
  const model = pair(10.2, { loads: [{ pos: 'w2c', type: 3, zf: [[2, 100, 0], [20, 300, 50]], plane: 'self-test' }] });
  const s = await selfTest(t, 'vna-s11', { model, freqs: FREQS.filter(f => f <= 20) });
  const r = await F.compare(s.file, { points: 7 });
  assert.equal(r.summary.within, 7);
  assert.deepEqual(F.numeric(model).loads[1].zf, [[2, 100, 0], [20, 300, 50]]);
  // currentAt: the half segment the distance falls in, along the wire from end 1
  const res = MM.solve(s.num, 14.2), mid = F.currentAt(res, 1, 5.1), loc = MM.locate(res.mesh, 'w1c');
  assert.ok(Math.hypot(mid[0], mid[1]) > 0);
  const near = [res.halfRe[loc.half], res.halfIm[loc.half]];
  assert.ok(Math.hypot(mid[0] - near[0], mid[1] - near[1]) < 0.02 * Math.hypot(near[0], near[1]), 'the centre of the fed wire is its feed gap, within a half segment');
  assert.ok(Math.hypot(...F.currentAt(res, 1, 0.01)) < 0.2 * Math.hypot(...mid), 'the current falls towards the open end');
});
