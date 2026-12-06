// Real ground in .maa text through the MCP tools: the soil and the impedance method travel in Koen's 'Sommerwire GND'
// line (KoenVdH/sommerwire 352ac1b), which the app's own Open .maa and Save .maa read and write through the page's .maa
// format layer (index.html maaFormat; the codec MM.parseMAA / MM.toMAA under it is unchanged; tests/maa-ground.test.js).
// The server loads that layer with the page's own modelFromMAA() and maaFile(): the maa source of every tool and
// export_maa go through it, and export_maa refuses what Save .maa refuses. Files Koen's Sommerwire wrote are in
// tests/fixtures/upstream-352ac1b, with upstream's own solve of each.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { connect, call, appForParity, ROOT } from './helpers.js';

const P = appForParity();
const FIX = path.join(ROOT, 'tests/fixtures/upstream-352ac1b');
const REF = JSON.parse(readFileSync(path.join(FIX, 'reference.json'), 'utf8'));
const koen = name => readFileSync(path.join(FIX, name), 'utf8').replace(/\n/g, '\r\n');   // the CRLF bytes upstream wrote
const close = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), what + ': ' + a + ' vs ' + b);
const gndLines = t => t.split('\r\n').filter(l => /^Sommerwire GND:/i.test(l));
// numeric wires, so the only report is the one about the ground
const plainDipole = ground => ({ name: 'GND', freq: 7.1, wires: [{ x1: 0, y1: -10, z1: 8, x2: 0, y2: 10, z2: 8, r: 1, seg: 21 }], sources: [{ pos: 'w1c', phase: 0, mag: 1 }], ground });
const NOTE = line => 'The soil and the real-ground method travel as a "' + line + '" comment line (εr, conductivity in mS/m, method): Sommerwire reads it back, MMANA-GAL ignores it.';

let S;
test.before(async () => { S = await connect(); });
test.after(async () => { await S.close(); });

test('export_maa over real ground: every method and soil travels in the GND line and reopens as the same solver input; average ground with Sommerfeld, free space and perfect ground write none', async () => {
  for (const nf of ['sommerfeld', 'complex', 'perfect']) for (const [eps, sigma, mS] of [[13, 0, '0'], [5, 0.001, '1'], [81, 5, '5000'], [13, 0.005, '5'], [3.7, 0.0003, '0.3']]) {
    const what = eps + ' ' + sigma + ' ' + nf, model = plainDipole({ type: 2, height: 0, eps, sigma, nf });
    const { isError, data } = await call(S.client, 'export_maa', { model });
    assert.equal(isError, false, what);
    const line = 'Sommerwire GND: ' + eps + ', ' + mS + ', ' + nf, average = eps === 13 && sigma === 0.005 && nf === 'sommerfeld';
    assert.deepEqual(gndLines(data.maa), average ? [] : [line], what);
    assert.deepEqual(data.format_loss, average ? [] : [NOTE(line)], what + ': nothing else, and no change on reopening');
    assert.equal(data.lossless, average, what);
    assert.deepEqual(P.numeric(P.fromMAA(data.maa)).ground, P.numeric(model).ground, what + ': the app reopens the same ground');
  }
  for (const type of [0, 1]) {
    const { data } = await call(S.client, 'export_maa', { model: plainDipole({ type, height: 1.5, eps: 81, sigma: 5, nf: 'complex' }) });
    assert.deepEqual(gndLines(data.maa), [], 'type ' + type);
    assert.deepEqual(data.format_loss, [], 'type ' + type + ': the soil is not used there, so nothing is lost');
    assert.equal(data.lossless, true);
  }
});

test('files from Koen: validate_model and solve take the soil and method from the GND line, solve gives upstream\'s own R + jX, export_maa writes the line again', async () => {
  for (const name of ['sea-complex.maa', 'poor-perfect-height.maa', 'lossless-sommerfeld.maa', 'earthed-vertical.maa', 'sea-feed-insulated.maa']) {
    const ref = REF.files[name], text = koen(name), g = ref.parsed.ground;
    const v = await call(S.client, 'validate_model', { maa: text });
    assert.equal(v.isError, false, name + ': ' + JSON.stringify(v.data));
    assert.deepEqual(v.data.model.ground, g, name + ': the ground read');
    assert.equal(v.data.model.comment, ref.parsed.comment, name + ': the comment, without the line');
    assert.ok(v.data.assumptions.includes('Real ground: relative permittivity ' + g.eps + ', conductivity ' + g.sigma + ' S/m, height offset ' + g.height + ' m; impedance method ' + g.nf + ' (homogeneous soil assumed).'), name);
    const s = await call(S.client, 'solve', { maa: text });
    assert.equal(s.isError, false, name);
    const r = s.data.results[0];
    assert.equal(r.f, ref.solve.f);
    close(r.R, ref.solve.R, name + ' R'); close(r.X, ref.solve.X, name + ' X');
    assert.equal(r.flags.perfect_mirror_fallback, ref.solve.mirrorMix, name + ': the perfect mirror where upstream uses it');
    assert.equal(r.approx, ref.solve.mirrorMix, name);
    assert.equal(r.warnings.some(w => /^Wires touching the ground \(w1\)/.test(w)), name === 'earthed-vertical.maa', name);
    const e = await call(S.client, 'export_maa', { maa: text });
    assert.deepEqual(gndLines(e.data.maa), gndLines(text), name + ': the line again');
    assert.ok(e.data.format_loss.includes(NOTE(gndLines(text)[0])), name);
    assert.ok(!e.data.format_loss.some(l => /Reopening the file changes|does not reopen/.test(l)), name + ': ' + e.data.format_loss.join(' | '));
    // a link made from the file carries the soil and method (share.js unchanged: it always carried them)
    const k = await call(S.client, 'share_link', { maa: text });
    assert.deepEqual((await P.SWShare.decode(k.data.fragment)).model.ground, g, name + ': the link');
  }
});

test('a damaged or second GND line: every tool refuses the text with the line named, never solving over average ground', async () => {
  const base = koen('sea-complex.maa');
  for (const [text, re] of [
    [base.replace('Sommerwire GND: 81, 5000, complex', 'Sommerwire GND: 81, 5000, swamp'), /The Sommerwire GND line of the \.maa file: the method \(field 3\) is sommerfeld, complex or perfect \(it is swamp\)\./],
    [base.replace('Sommerwire GND: 81, 5000, complex', 'Sommerwire GND: -4, x, swamp'), /The Sommerwire GND line of the \.maa file: εr \(field 1\) is a number above 0 \(it is -4\)\./],
    [base.replace('Sommerwire GND: 81, 5000, complex', 'Sommerwire GND: 81, 5000'), /The Sommerwire GND line of the \.maa file has 2 fields; it has 3: εr, conductivity in mS\/m and method\./],
    [base + 'Sommerwire GND: 5, 1, perfect\r\n', /The \.maa file has more than one Sommerwire GND line\./]
  ]) for (const tool of ['validate_model', 'solve', 'export_maa', 'share_link']) {
    const { isError, data } = await call(S.client, tool, { maa: text });
    assert.equal(isError, true, tool);
    assert.match(data.error, /^The \.maa text could not be read: /, tool);
    assert.match(data.error, re, tool);
  }
});

test('export_maa refuses a real ground no .maa file can hold, as Save .maa does, with the value named; the other tools take the model as before; a GND line held as comment text is left out and listed', async () => {
  for (const [ground, why] of [
    [{ type: 2, height: 0, eps: 13, sigma: -0.001, nf: 'sommerfeld' }, 'The real ground has a conductivity of -1 mS/m; a .maa file holds 0 mS/m or more.'],
    [{ type: 2, height: 0, eps: -4, sigma: 0.005, nf: 'complex' }, 'The real ground has εr -4; a .maa file holds an εr above 0.'],
    [{ type: 2, height: 0, eps: 0.5, sigma: -5, nf: 'perfect' }, 'The real ground has a conductivity of -5000 mS/m; a .maa file holds 0 mS/m or more.'],
    [{ type: 2, height: 0, eps: 13, sigma: 1e306, nf: 'complex' }, 'The real ground has a conductivity of 1e+306 S/m; a .maa file holds it in mS/m, and that is too large a number.']
  ]) {
    // (an εr that is not a finite number never gets here: the share bounds refuse it first, "Ground eps is not a finite number.")
    const what = JSON.stringify(ground), e = await call(S.client, 'export_maa', { model: plainDipole(ground) });
    assert.equal(e.isError, true, what);
    assert.equal(e.data.error, 'The .maa file could not be written: ' + why, what);
    assert.equal(e.data.maa, undefined, what + ': no text');
    // the file refuses it, not the solver: validate_model takes the model as before (its assumptions name the soil)
    const v = await call(S.client, 'validate_model', { model: plainDipole(ground) });
    assert.equal(v.isError, false, what + ': validate_model');
    // free space and perfect ground do not use the soil: exported as before, without a line
    for (const type of [0, 1]) {
      const x = await call(S.client, 'export_maa', { model: plainDipole(Object.assign({}, ground, { type })) });
      assert.equal(x.isError, false, what + ', type ' + type);
      assert.deepEqual(gndLines(x.data.maa), [], what + ', type ' + type);
    }
  }
  const stale = Object.assign(plainDipole({ type: 2, height: 0, eps: 5, sigma: 0.001, nf: 'complex' }), { comment: 'Keep this.\r\nSommerwire GND: 81, 5000, perfect\nAnd this.' });
  const st = await call(S.client, 'export_maa', { model: stale });
  assert.deepEqual(gndLines(st.data.maa), ['Sommerwire GND: 5, 1, complex'], 'the model\'s own line only');
  assert.deepEqual(st.data.format_loss, [NOTE('Sommerwire GND: 5, 1, complex'),
    'The comment holds a line that would read as the soil line ("Sommerwire GND: 81, 5000, perfect"): the file leaves it out, so it holds the model\'s own soil and method.']);
  assert.equal(P.fromMAA(st.data.maa).comment, 'Keep this.\nAnd this.');
});
