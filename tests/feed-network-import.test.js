/* Measured component data for the model (feednet.js): tables, imports and the two-port algebra of reference planes.
 * Run from the repository root:  node --test tests/
 * 1. Tables: the same rules as the solver (MM.measuredZ) plus the bounds a model may carry; coverage of frequencies.
 * 2. Touchstone one-port files (.s1p): every unit, parameter and number format gives the same ohms; the file states its
 *    units or is refused; a reflection coefficient above 1, a negative resistance or an open circuit is refused, never
 *    repaired; other layouts (noise data, version 2, more ports) are refused by name.
 * 3. Plain tables (MHz,R,X): the header states the unit or the text is refused; decimal commas are not guessed.
 * 4. Too many rows: an even selection of the measured rows, never a new value, with the largest departure reported.
 * 5. Two-ports: analytic networks (line, ideal transformer, series and shunt elements, cascades) through the S and ABCD
 *    forms; passivity and reciprocity as measured quantities; no extrapolation. Synthetic networks only: no measurement
 *    is stored in this repository. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ROOT = path.join(__dirname, '..');
['engine.js', 'feednet.js'].forEach(f => require(path.join(ROOT, f)));
const { MM, SWFeed } = globalThis;
const { FeedError, LIMITS, net } = SWFeed;
const refused = (fn, re) => assert.throws(fn, e => { assert.ok(e instanceof FeedError, 'FeedError, got ' + e); assert.match(e.message, re); return true; });
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ': ' + a + ' vs ' + b + ' (tolerance ' + tol + ')');
const cclose = (a, b, tol, msg) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol, (msg || '') + ': ' + a + ' vs ' + b + ' (tolerance ' + tol + ')');

// 500 ohm across 5 pF (the termination sensitivity case of the accuracy study), as an analytic impedance
const rc = (f, R = 500, pF = 5) => { const b = 2 * Math.PI * f * 1e6 * pF * 1e-12 * R, d = 1 + b * b; return [R / d, -R * b / d]; };
const gammaOf = ([r, x], z0 = 50) => { const d = (r + z0) * (r + z0) + x * x; return [((r - z0) * (r + z0) + x * x) / d, 2 * x * z0 / d]; };
const FREQS = [1.8, 3.6, 7.1, 14.175, 21.225, 28.5, 50.15];

/* ---------- 1. tables ---------- */
test('a table is checked by the solver\'s own rules, plus the bounds a model may carry', () => {
  const zf = [[3.5, 480, 12], [7, 400, -50], [30, 300, -220]];
  assert.deepEqual(SWFeed.checkTable(zf), { rows: 3, fMin: 3.5, fMax: 30 });
  assert.equal(SWFeed.describe(zf), '3 rows, 3.5 to 30 MHz');
  assert.equal(SWFeed.describe([[7.1, 500, 0]]), '1 row, 7.1 MHz only');
  assert.deepEqual(SWFeed.zAt(zf, 5.25), MM.measuredZ({ pos: 'w1c', type: 3, zf }, 5.25));
  refused(() => SWFeed.checkTable([]), /no measured Z\(f\) table/);
  refused(() => SWFeed.checkTable([[7, 500, 0], [6, 500, 0]]), /row 2: frequencies must increase/);
  refused(() => SWFeed.checkTable([[7, -1, 0]]), /row 1 \(7 MHz\) has R = -1 ohm.*not passive/);
  refused(() => SWFeed.checkTable([[0.001, 5, 0]]), /row 1: the frequency must be from 0\.01 to 10000 MHz/);
  refused(() => SWFeed.checkTable([[20000, 5, 0]]), /row 1: the frequency must be from 0\.01 to 10000 MHz/);
  refused(() => SWFeed.checkTable([[7, 2e9, 0]]), /row 1: R and X must stay within 1e\+9 ohm/);
  refused(() => SWFeed.checkTable([[7, 5, -2e9]]), /row 1: R and X must stay within 1e\+9 ohm/);
  const many = Array.from({ length: LIMITS.rows + 1 }, (_, i) => [1 + i * 0.01, 50, 0]);
  refused(() => SWFeed.checkTable(many), new RegExp('has ' + (LIMITS.rows + 1) + ' rows; a model carries at most ' + LIMITS.rows));
  assert.equal(SWFeed.checkTable(many.slice(1)).rows, LIMITS.rows);
  // the message names the load when the caller says which
  refused(() => SWFeed.checkTable([[7, -1, 0]], 'Load 4 (w2e)'), /^Load 4 \(w2e\): measured Z\(f\) table row 1/);
});

test('coverage: which measured loads do not reach which frequencies', () => {
  const loads = [{ pos: 'w1c', type: 1, R: 50, X: 0 }, { pos: 'w5c', type: 3, zf: [[3.5, 480, 12], [30, 300, -220]] }, { pos: 'w2e', type: 3, zf: [[7.1, 900, 40]] }];
  assert.equal(SWFeed.covers(loads[1].zf, 3.5), true); assert.equal(SWFeed.covers(loads[1].zf, 30.5), false);
  assert.deepEqual(SWFeed.gaps(loads, [7.1, 14.2]), [{ load: 2, pos: 'w2e', f: 14.2, range: [7.1, 7.1] }]);
  assert.deepEqual(SWFeed.gaps(loads, [1.85, 7.1, 50.15]), [
    { load: 1, pos: 'w5c', f: 1.85, range: [3.5, 30] }, { load: 1, pos: 'w5c', f: 50.15, range: [3.5, 30] },
    { load: 2, pos: 'w2e', f: 1.85, range: [7.1, 7.1] }, { load: 2, pos: 'w2e', f: 50.15, range: [7.1, 7.1] }]);
  assert.deepEqual(SWFeed.gaps([{ pos: 'w1c', type: 0, L: 1 }], [7.1]), []);
  assert.match(SWFeed.gapText({ load: 1, pos: 'w5c', f: 50.15, range: [3.5, 30] }), /Load 2 \(w5c\).*covers 3\.5 to 30 MHz.*50\.15 MHz is outside it.*not extrapolated/);
  // a computed frequency is named to the hertz, not as a raw double
  assert.match(SWFeed.gapText({ load: 0, pos: 'w4c', f: 3.52 * 0.98, range: [3.5, 30] }), /; 3\.4496 MHz is outside it\./);
});

/* ---------- 2. Touchstone one-port ---------- */
const UNITS = { Hz: 1e6, kHz: 1e3, MHz: 1, GHz: 1e-3 };
const fmt = (c, how) => how === 'RI' ? c[0] + ' ' + c[1] : how === 'MA' ? Math.hypot(c[0], c[1]) + ' ' + Math.atan2(c[1], c[0]) * 180 / Math.PI
  : 20 * Math.log10(Math.hypot(c[0], c[1])) + ' ' + Math.atan2(c[1], c[0]) * 180 / Math.PI;
function s1p(unit, param, how, z0, freqs = FREQS) {
  const val = f => {
    const z = rc(f);
    if (param === 'S') return gammaOf(z, z0);
    if (param === 'Z') return [z[0] / z0, z[1] / z0];                        // version 1 files normalise Z and Y to R
    const d = z[0] * z[0] + z[1] * z[1]; return [z[0] / d * z0, -z[1] / d * z0];
  };
  return '! synthetic test data: 500 ohm across 5 pF\n# ' + unit + ' ' + param + ' ' + how + ' R ' + z0 + '\n' + freqs.map(f => (f * UNITS[unit]) + ' ' + fmt(val(f), how)).join('\n') + '\n';
}

test('a Touchstone one-port gives the same ohms in every unit, parameter, number format and reference resistance', () => {
  for (const unit of Object.keys(UNITS)) for (const param of ['S', 'Z', 'Y']) for (const how of ['RI', 'MA', 'DB']) for (const z0 of [50, 75, 600]) {
    const { zf, report } = SWFeed.fromText(s1p(unit, param, how, z0)), what = [unit, param, how, z0].join(' ');
    assert.equal(report.kind, 'touchstone'); assert.equal(report.param, param); assert.equal(report.format, how); assert.equal(report.z0, z0); assert.equal(report.unit, unit);
    assert.equal(zf.length, FREQS.length, what);
    zf.forEach((row, i) => {
      const [R, X] = rc(FREQS[i]);
      close(row[0], FREQS[i], 1e-6, what + ' f'); close(row[1], R, 6e-6 * R, what + ' R at ' + FREQS[i]); close(row[2], X, 6e-6 * Math.abs(X) + 1e-9, what + ' X at ' + FREQS[i]);   // six significant figures
    });
    assert.deepEqual(SWFeed.checkTable(zf), { rows: FREQS.length, fMin: 1.8, fMax: 50.15 }, what);
  }
});

test('imported values keep six significant figures and whole hertz', () => {
  const { zf, report } = SWFeed.fromText('# Hz S RI R 50\n7100000.4 0.123456789 -0.0123456789\n14175000 0.2 0.1\n');
  assert.deepEqual(zf[0], [7.1, 64.0619, -1.60651]);
  assert.deepEqual(zf[1], [14.175, 73.0769, 15.3846]);
  assert.match(report.notes.join(' '), /six significant figures/);
});

test('option-line defaults are the standard\'s (GHz, S, MA, R 50), stated in the report, and the first option line wins', () => {
  const g = gammaOf([100, 0]);
  const { zf, report } = SWFeed.fromText('#\n0.0071 ' + g[0] + ' 0\n# Hz Z RI R 1\n0.0142 ' + g[0] + ' 0\n');
  assert.deepEqual(zf, [[7.1, 100, 0], [14.2, 100, 0]]);
  assert.deepEqual([report.unit, report.param, report.format, report.z0], ['GHz', 'S', 'MA', 50]);
  // an inline comment after data is not data
  assert.deepEqual(SWFeed.fromText('# MHz S RI R 50 ! reference 50 ohm\n7.1 0 0 ! matched\n').zf, [[7.1, 50, 0]]);
});

test('data without stated units is refused', () => {
  refused(() => SWFeed.fromText('7.1 0.2 0.1\n14.2 0.2 0.1\n'), /does not state its units.*Touchstone option line.*MHz,R,X/);
  refused(() => SWFeed.fromText('! comment only\n'), /holds no data/);
  refused(() => SWFeed.fromText(''), /holds no data/);
  refused(() => SWFeed.fromText('# MHz S RI R 50\n'), /holds no data/);
  refused(() => SWFeed.fromText('# THz S RI R 50\n7.1 0 0\n'), /option line.*"THz" is not a frequency unit, parameter or number format/);
  refused(() => SWFeed.fromText('# MHz S RI R\n7.1 0 0\n'), /option line.*R must be followed by a reference resistance above 0/);
  refused(() => SWFeed.fromText('# MHz S RI R 0\n7.1 0 0\n'), /reference resistance above 0/);
  refused(() => SWFeed.fromText('# MHz S RI R -50\n7.1 0 0\n'), /reference resistance above 0/);
  refused(() => SWFeed.fromText('# MHz H RI R 50\n7.1 0 0\n'), /H parameters are not supported/);
  refused(() => SWFeed.fromText('# MHz G RI R 50\n7.1 0 0\n'), /G parameters are not supported/);
  refused(() => SWFeed.fromText('# MHz S RI MA R 50\n7.1 0 0\n'), /option line.*two number formats/);
  refused(() => SWFeed.fromText('# MHz kHz S RI R 50\n7.1 0 0\n'), /option line.*two frequency units/);
});

test('a non-passive, open or unbounded one-port row is refused, never repaired', () => {
  const head = '# MHz S RI R 50\n3.5 0.5 0\n';
  refused(() => SWFeed.fromText(head + '7.1 1.001 0\n'), /row 2 \(7\.1 MHz\).*reflection coefficient is 1\.001.*above 1.*not passive.*not repaired/);
  refused(() => SWFeed.fromText(head + '7.1 0.8 0.7\n'), /row 2 \(7\.1 MHz\).*reflection coefficient is 1\.063.*not passive/);
  refused(() => SWFeed.fromText('# MHz S DB R 50\n7.1 0.01 30\n'), /row 1 \(7\.1 MHz\).*not passive/);
  refused(() => SWFeed.fromText(head + '7.1 1 0\n'), /row 2 \(7\.1 MHz\) is an open circuit.*no finite series impedance/);
  refused(() => SWFeed.fromText('# MHz Z RI R 50\n7.1 -0.01 2\n'), /row 1 \(7\.1 MHz\) has R = -0\.5 ohm.*not passive/);
  refused(() => SWFeed.fromText('# MHz Y RI R 50\n7.1 -0.01 2\n'), /row 1 \(7\.1 MHz\).*conductance.*negative.*not passive/);
  refused(() => SWFeed.fromText('# MHz Y RI R 50\n7.1 0 0\n'), /row 1 \(7\.1 MHz\) is an open circuit/);
  refused(() => SWFeed.fromText('# MHz S RI R 50\n7.1 0.9999999999 0\n'), /row 1.*R and X must stay within 1e\+9 ohm/);
  // exactly on the unit circle is passive and lossless: a pure reactance
  const { zf } = SWFeed.fromText('# MHz S MA R 50\n7.1 1 90\n14.2 1 -90\n28 1 180\n');
  assert.deepEqual(zf, [[7.1, 0, 50], [14.2, 0, -50], [28, 0, 0]]);
});

test('other Touchstone layouts are refused by name', () => {
  refused(() => SWFeed.fromText('[Version] 2.0\n# MHz S RI R 50\n[Number of Ports] 1\n7.1 0 0\n'), /Touchstone version 2 keywords.*not supported.*version 1/);
  refused(() => SWFeed.fromText('# MHz S RI R 50\n7.1 0 0 0.9 0 0.9 0 0 0\n'), /two-port file.*one-port.*termination/);
  refused(() => SWFeed.fromText('# MHz S RI R 50\n7.1 0 0 0.9 0 0.9 0\n'), /row 1 has 7 values/);
  refused(() => SWFeed.fromText('# MHz S RI R 50\n7.1 0 zero\n'), /row 1: "zero" is not a number/);
  refused(() => SWFeed.fromText('# MHz S RI R 50\n7.1 0 0\n7.1 0.1 0\n'), /row 2: frequencies must increase/);
  refused(() => SWFeed.fromText('# MHz S RI R 50\n7.1 0 0\n3.5 0.1 0\n'), /row 2: frequencies must increase/);
  refused(() => SWFeed.fromText('# Hz S RI R 50\n7100000.2 0 0\n7100000.4 0.1 0\n'), /closer than 1 Hz/);
  refused(() => SWFeed.fromText('x'.repeat(LIMITS.text + 1)), /longer than/);
  refused(() => SWFeed.fromText(12345), /must be text/);
});

/* ---------- 3. plain tables ---------- */
test('a plain table states its frequency unit in the header, in any of four units', () => {
  const rows = [[3.5, 480, 12], [7.1, 400.5, -50.25], [30, 300, -220]];
  for (const [unit, k] of Object.entries(UNITS)) for (const sep of [',', ';', '\t', '  ', ', ']) {
    const text = '! as read from the analyser\n' + [unit, 'R', 'X'].join(sep) + '\n\n' + rows.map(r => [r[0] * k, r[1], r[2]].join(sep)).join('\r\n') + '\n';
    const { zf, report } = SWFeed.fromText(text);
    assert.equal(report.kind, 'table'); assert.equal(report.unit, unit);
    zf.forEach((row, i) => { close(row[0], rows[i][0], 1e-6); assert.equal(row[1], rows[i][1]); assert.equal(row[2], rows[i][2]); });
  }
  for (const head of ['f[MHz],R[ohm],X[ohm]', 'f_MHz, R_ohm, X_ohm', 'Frequency (MHz); R (Ω); X (Ω)', 'freq MHz\tR\tX', 'mhz,r,x'])
    assert.deepEqual(SWFeed.fromText(head + '\n7.1 500 0\n').zf, [[7.1, 500, 0]], head);
});

test('a plain table that could be misread is refused: no unit, other columns, decimal commas', () => {
  refused(() => SWFeed.fromText('f,R,X\n7.1,500,0\n'), /does not state its units/);
  refused(() => SWFeed.fromText('MHz,X,R\n7.1,0,500\n'), /does not state its units/);
  refused(() => SWFeed.fromText('MHz,R,X,note\n7.1,500,0,ok\n'), /does not state its units/);
  refused(() => SWFeed.fromText('MHz,Z,phase\n7.1,500,0\n'), /does not state its units/);
  refused(() => SWFeed.fromText('MHz;R;X\n7,1;500;0\n'), /row 1 has 4 values; a table row is frequency, R, X.*decimal point/);
  refused(() => SWFeed.fromText('MHz,R,X\n7.1,500\n'), /row 1 has 2 values/);
  refused(() => SWFeed.fromText('MHz,R,X\n7.1,5e2,abc\n'), /row 1: "abc" is not a number/);
  refused(() => SWFeed.fromText('MHz,R,X\n7.1,500,0\n7.1,400,0\n'), /row 2: frequencies must increase/);
  refused(() => SWFeed.fromText('MHz,R,X\n7.1,-2,0\n'), /row 1 \(7\.1 MHz\) has R = -2 ohm.*not passive/);
  refused(() => SWFeed.fromText('MHz,R,X\n'), /holds no data/);
});

test('a table goes back to text and comes back the same', () => {
  const zf = [[1.8, 512.25, 3.5], [7.1, 400, -50.125], [50.15, 0, 1e-3]];
  const text = SWFeed.toText(zf);
  assert.equal(text, 'MHz,R,X\n1.8,512.25,3.5\n7.1,400,-50.125\n50.15,0,0.001\n');
  assert.deepEqual(SWFeed.fromText(text).zf, zf);
});

/* ---------- 4. too many rows ---------- */
test('too many rows: an even selection of measured rows with both ends kept, and the largest departure reported', () => {
  const n = 2501, freqs = Array.from({ length: n }, (_, i) => 1 + i * 0.02);
  const text = 'MHz,R,X\n' + freqs.map(f => { const z = rc(f); return f.toFixed(2) + ',' + z[0] + ',' + z[1]; }).join('\n');
  const { zf, report } = SWFeed.fromText(text);
  assert.equal(zf.length, LIMITS.rows);
  assert.deepEqual([report.rows, report.of], [LIMITS.rows, n]);
  assert.equal(zf[0][0], 1); assert.equal(zf[zf.length - 1][0], 51);
  // every kept row is one of the measured rows, unchanged
  const all = new Map(SWFeed.fromText(text, { maxRows: Infinity }).zf.map(r => [r[0], r]));
  zf.forEach(r => assert.deepEqual(r, all.get(r[0])));
  // the reported departure is the largest distance of a dropped row from the kept table's straight lines
  let worst = 0, at = 0;
  for (const r of all.values()) { const z = SWFeed.zAt(zf, r[0]), d = Math.hypot(z[0] - r[1], z[1] - r[2]); if (d > worst) { worst = d; at = r[0]; } }
  close(report.decimated.dev, worst, 1e-12); assert.equal(report.decimated.at, at);
  assert.ok(worst > 0 && worst < 0.01, 'a smooth curve loses almost nothing: ' + worst + ' ohm');
  assert.match(report.notes.join(' '), new RegExp('kept ' + LIMITS.rows + ' of ' + n + ' rows.*differ.*by at most .* ohm.* at .* MHz'));
  // few enough rows are all kept
  const small = SWFeed.fromText('MHz,R,X\n7,1,0\n8,2,0\n9,3,0\n');
  assert.equal(small.report.decimated, null); assert.equal(small.zf.length, 3);
  const dec = SWFeed.decimate([[1, 0, 0], [2, 10, 0], [3, 0, 0], [4, 0, 0], [5, 0, 0]], 3);
  assert.deepEqual(dec.zf, [[1, 0, 0], [3, 0, 0], [5, 0, 0]]);
  assert.deepEqual([dec.kept, dec.of, dec.dev, dec.at], [3, 5, 10, 2]);
});

/* ---------- 5. two-ports: reference-plane algebra ---------- */
const C = net.C;
test('complex helpers', () => {
  cclose(C.mul([1, 2], [3, -1]), [5, 5], 1e-15); cclose(C.div([5, 5], [3, -1]), [1, 2], 1e-15);
  cclose(C.add([1, 2], [3, -1]), [4, 1], 0); cclose(C.sub([1, 2], [3, -1]), [-2, 3], 0);
  cclose(C.exp([0, Math.PI]), [-1, 0], 1e-15); close(C.abs([3, 4]), 5, 0);
});

test('a lossless line section is unitary, reciprocal and turns a load as transmission-line theory says', () => {
  for (const [z0, bl] of [[50, 0.3], [635.4, 1.992], [75, 4.4]]) {
    const A = net.line(z0, [0, bl]), S = net.abcdToS(A, 50);
    close(net.passivity(S), 1, 1e-12, 'largest singular value'); close(net.reciprocity(S), 0, 1e-12);
    cclose(net.sToAbcd(S, 50)[0][0], A[0][0], 1e-12); cclose(net.sToAbcd(S, 50)[0][1], A[0][1], 1e-9); cclose(net.sToAbcd(S, 50)[1][0], A[1][0], 1e-12);
    for (const zl of [[500, 0], rc(14.175), [20, 300], [0, -80]]) {
      // Zin = Z0 (ZL + j Z0 tan bl) / (Z0 + j ZL tan bl)
      const t = Math.tan(bl), want = C.mul([z0, 0], C.div(C.add(zl, [0, z0 * t]), C.add([z0, 0], C.mul([0, t], zl))));
      cclose(net.zin(A, zl), want, 1e-9 * C.abs(want), 'line ' + z0 + ' ' + bl);
      // the S form with the load's reflection coefficient gives the same input reflection
      cclose(net.gammaIn(S, gammaOf(zl)), gammaOf(net.zin(A, zl)), 1e-12);
      if (zl[0] > 0) close(net.efficiency(A, zl), 1, 1e-12, 'lossless: all accepted power reaches the load');
      else assert.ok(Number.isNaN(net.efficiency(A, zl)), 'a lossless network into a pure reactance accepts no power: no efficiency to state');
    }
  }
});

test('a lossy line is passive, loses its matched loss into a matched load, and more at a mismatch', () => {
  const z0 = 50, db = 1.5, al = db / (20 / Math.LN10), A = net.line(z0, [al, 2.1]), S = net.abcdToS(A, z0);
  assert.ok(net.passivity(S) < 1);
  close(10 * Math.log10(net.efficiency(A, [50, 0])), -db, 1e-9, 'matched loss');
  assert.ok(net.efficiency(A, [500, 0]) < net.efficiency(A, [50, 0]));
  close(C.abs(S[0][0]), 0, 1e-12, 'matched at its own impedance');
});

test('an ideal n:1 impedance transformer divides the load impedance, as the source ratio of the app does', () => {
  for (const n of [1, 4, 9, 49]) for (const zl of [[200, 0], [2450, -310], rc(7.1)]) {
    const A = net.transformer(n);
    cclose(net.zin(A, zl), [zl[0] / n, zl[1] / n], 1e-12 * C.abs(zl));
    close(net.efficiency(A, zl), 1, 1e-12);
    close(net.passivity(net.abcdToS(A, 50)), 1, 1e-12);
  }
});

test('series and shunt elements and their cascade: an L network matches 200 ohm to 50 ohm on paper and here', () => {
  // series +j86.60 then shunt -j115.47 across the 200 ohm load: 50 ohm at the input
  const A = net.cascade(net.series([0, 86.60254037844386]), net.shunt([0, -115.47005383792516]));
  cclose(net.zin(A, [200, 0]), [50, 0], 1e-9);
  close(net.efficiency(A, [200, 0]), 1, 1e-12);
  // a resistive pad is passive and dissipates: 3 dB series/shunt/series T for 50 ohm
  const r1 = 8.549868, r2 = 141.92616, T = net.cascade(net.cascade(net.series([r1, 0]), net.shunt([r2, 0])), net.series([r1, 0]));
  cclose(net.zin(T, [50, 0]), [50, 0], 1e-3); close(10 * Math.log10(net.efficiency(T, [50, 0])), -3, 2e-3);
  assert.ok(net.passivity(net.abcdToS(T, 50)) < 1);
  // cascading is associative and the identity is neutral
  const B = net.cascade(net.series([3, 4]), net.cascade(net.shunt([100, 20]), net.line(75, [0.01, 0.7])));
  const B2 = net.cascade(net.cascade(net.series([3, 4]), net.shunt([100, 20])), net.line(75, [0.01, 0.7]));
  for (const i of [0, 1]) for (const j of [0, 1]) cclose(B[i][j], B2[i][j], 1e-12 * (1 + C.abs(B[i][j])));
  cclose(net.zin(net.cascade(net.series([0, 0]), A), [200, 0]), [50, 0], 1e-9);
});

// a synthetic .s2p of a network given as ABCD(f)
function s2p(abcdAt, freqs, how = 'RI', z0 = 50, unit = 'MHz') {
  return '! synthetic two-port for tests: not a measurement\n# ' + unit + ' S ' + how + ' R ' + z0 + '\n' + freqs.map(f => {
    const S = net.abcdToS(abcdAt(f), z0);
    return (f * UNITS[unit]) + ' ' + [S[0][0], S[1][0], S[0][1], S[1][1]].map(c => fmt(c, how)).join(' ');   // Touchstone order: 11 21 12 22
  }).join('\n') + '\n';
}
const lossyLine = f => net.line(52, [0.02 * Math.sqrt(f), 2 * Math.PI * f / 299.792458 / 0.66 * 3]);   // 3 m of coax-like line, not quite the reference resistance

test('a Touchstone two-port (.s2p) is read in its own column order and keeps the network', () => {
  for (const how of ['RI', 'MA', 'DB']) for (const unit of ['Hz', 'MHz']) {
    const tp = net.fromTouchstone(s2p(lossyLine, FREQS, how, 50, unit));
    assert.equal(tp.z0, 50); assert.equal(tp.rows.length, FREQS.length);
    tp.rows.forEach((row, i) => {
      const want = net.abcdToS(lossyLine(FREQS[i]), 50);
      close(row.f, FREQS[i], 1e-9); for (const a of [0, 1]) for (const b of [0, 1]) cclose(row.S[a][b], want[a][b], 1e-9, how + ' S' + (a + 1) + (b + 1));
    });
    assert.ok(tp.report.passivity <= 1 && tp.report.passivity > 0.5);
    assert.ok(tp.report.reciprocity < 1e-9);
  }
  // S21 and S12 really are in the file's order: a one-way network (an isolator) is told apart
  const iso = net.fromTouchstone('# MHz S RI R 50\n7.1 0 0 0.9 0 0 0 0 0\n');
  cclose(iso.rows[0].S[1][0], [0.9, 0], 0); cclose(iso.rows[0].S[0][1], [0, 0], 0);
  close(iso.report.reciprocity, 0.9, 1e-15);
});

test('two-port data that is not a passive network is refused, never repaired', () => {
  refused(() => net.fromTouchstone('# MHz S RI R 50\n7.1 0 0 1.05 0 1.05 0 0 0\n'), /row 1 \(7\.1 MHz\).*largest singular value 1\.05.*above 1.*not passive.*not repaired/);
  refused(() => net.fromTouchstone('# MHz S RI R 50\n7.1 0.8 0 0.8 0 0.8 0 0.8 0\n'), /row 1 \(7\.1 MHz\).*largest singular value 1\.6.*not passive/);
  refused(() => net.fromTouchstone('# MHz S RI R 50\n7.1 0.2 0.1\n'), /one-port file.*two-port/);
  refused(() => net.fromTouchstone('# MHz Z RI R 50\n7.1 1 0 0 0 0 0 1 0\n'), /Two-port files must hold S parameters/);
  refused(() => net.fromTouchstone('# MHz S RI R 50\n7.1 0 0 0.9 0 0.9 0 0 0\n1.8 0.1 0.2 0.3 0.4\n'), /row 2 has 5 values.*noise data is not supported/);
  refused(() => net.fromTouchstone('MHz,R,X\n7.1,50,0\n'), /Touchstone option line/);
});

test('a two-port between rows: straight lines on S, passive in between, and nothing outside its range', () => {
  const tp = net.fromTouchstone(s2p(lossyLine, [3.5, 7, 14, 28]));
  for (const f of [3.5, 5.25, 10.5, 28]) {
    const S = net.at(tp, f);
    assert.ok(net.passivity(S) <= 1 + 1e-12, 'passive at ' + f);
  }
  const a = net.at(tp, 7), b = net.at(tp, 14), mid = net.at(tp, 10.5);
  for (const i of [0, 1]) for (const j of [0, 1]) cclose(mid[i][j], [(a[i][j][0] + b[i][j][0]) / 2, (a[i][j][1] + b[i][j][1]) / 2], 1e-15);
  refused(() => net.at(tp, 3.4), /covers 3\.5 to 28 MHz; 3\.4 MHz is outside it.*not extrapolated/);
  refused(() => net.at(tp, 30), /30 MHz is outside it/);
  refused(() => net.at(tp, 3.52 * 0.98), /; 3\.4496 MHz is outside it/);
});

test('embedding a model impedance in a measured two-port gives what the instrument plane would see', () => {
  const tp = net.fromTouchstone(s2p(lossyLine, FREQS));
  for (const f of FREQS) for (const zl of [[210.9, 10.9], rc(f), [52.7, 2.7]]) {
    const got = net.embed(tp, f, zl), A = lossyLine(f), want = net.zin(A, zl);
    cclose(got.z, want, 1e-8 * C.abs(want), 'Z at the instrument plane, ' + f);
    cclose(got.gamma, gammaOf(want, 50), 1e-9);
    close(got.efficiency, net.efficiency(A, zl), 1e-9);
    assert.ok(got.efficiency > 0 && got.efficiency < 1);
  }
  // an ideal 4:1 transformer file reproduces the app's ideal ratio exactly: Z / 4, nothing lost
  const ideal = net.fromTouchstone(s2p(() => net.transformer(4), FREQS));
  const e = net.embed(ideal, 7.1, [210.9, 10.9]);
  cclose(e.z, [210.9 / 4, 10.9 / 4], 1e-9); close(e.efficiency, 1, 1e-9);
});
