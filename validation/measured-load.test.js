// Measured Z(f) loads (type 4): a table of [f MHz, R, X], linear between rows, the nearest row held outside the table,
// saved in .maa as an R + jX row plus 'Sommerwire ZF' lines, the format of Joeri Van Dooren's edition.
const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

const TABLE = [[7, 400, -50], [7.1, 410, -45], [7.2, 420, -40]];
const model = loads => ({ name: 'Measured load', freq: 7.1, wires: [
  { x1: 0, y1: -10, z1: 10, x2: 0, y2: 10, z2: 10, r: 0.001, seg: 41 },
  { x1: 0, y1: 0, z1: 10, x2: 0, y2: 0, z2: 0.5, r: 0.003, seg: 21 }],
sources: [{ pos: 'w1c', phase: 0, mag: 1 }], loads, tls: [], objects: [],
seg: { dm1: 400, dm2: 40, sc: 2, ec: 1 }, ground: { type: 0, height: 0, eps: 13, sigma: 0.005 }, material: 1, z0: 50, comment: '' });

test('between rows R and X are linear in frequency; outside, the nearest row is held and flagged', () => {
  const ld = { zf: TABLE };
  TABLE.forEach(([f, R, X]) => assert.deepEqual(MM.measuredZ(ld, f).z, [R, X]));
  const z = MM.measuredZ(ld, 7.15).z;
  assert.ok(Math.abs(z[0] - 415) < 1e-9 && Math.abs(z[1] + 42.5) < 1e-9);
  assert.deepEqual(MM.measuredZ(ld, 6.5), { z: [400, -50], out: true });
  assert.deepEqual(MM.measuredZ(ld, 7.3), { z: [420, -40], out: true });
  assert.equal(MM.measuredZ(ld, 7.05).out, false);
  assert.deepEqual(MM.measuredZ({ zf: [[7, -2, 5]] }, 7).z, [0, 5], 'a negative measured R is held at 0');
});

test('a measured load solves exactly like the fixed R + jX it equals at that frequency', () => {
  const a = MM.solve(model([{ pos: 'w2c', type: 4, zf: TABLE }]), 7.05).sources[0];
  const b = MM.solve(model([{ pos: 'w2c', type: 1, R: 405, X: -47.5 }]), 7.05).sources[0];
  assert.ok(Math.abs(a.R - b.R) < 1e-9 && Math.abs(a.X - b.X) < 1e-9);
  const out = MM.solve(model([{ pos: 'w2c', type: 4, zf: TABLE }]), 3.6);
  assert.ok(out.warnings.some(w => /outside its measured table \(7–7\.2 MHz\)/.test(w)));
  assert.throws(() => MM.solve(model([{ pos: 'w2c', type: 4, zf: [] }]), 7.1), /without a table/);
  assert.throws(() => MM.solve(model([{ pos: 'w2c', type: 4, zf: [[7.1, 1, 1], [7, 1, 1]] }]), 7.1), /must rise/);
});

test('saved as an R + jX row at the design frequency plus ZF lines, and read back', () => {
  const m = model([{ pos: 'w2c', type: 4, zf: TABLE, plane: 'at the choke terminals, 30 cm leads' }]);
  const file = MM.toMAA(m);
  assert.match(file, /w2c,\t1,\t410,\t-45/);
  assert.match(file, /Sommerwire ZF: 1, 7, 400, -50\r\nSommerwire ZF: 1, 7\.1, 410, -45\r\nSommerwire ZF: 1, 7\.2, 420, -40\r\nSommerwire ZFPLANE: 1, at the choke terminals, 30 cm leads/);
  const back = MM.parseMAA(file).loads[0];
  assert.equal(back.type, 4); assert.deepEqual(back.zf, TABLE); assert.equal(back.plane, 'at the choke terminals, 30 cm leads');
  // a ZF line that names a load that is not an R + jX row is kept as text, not attached elsewhere
  const odd = MM.parseMAA(file.replace('Sommerwire ZF: 1, 7, 400, -50', 'Sommerwire ZF: 5, 7, 400, -50'));
  assert.ok(/Sommerwire ZF: 5, 7, 400, -50/.test(odd.comment));
});

test('Touchstone one-port files and plain rows become a table', () => {
  // Z = 100 + j50 against 50 ohm is S11 = 0.4 + j0.2
  for (const txt of ['# MHz S RI R 50\n7 0.4 0.2', '! nanoVNA\n# Hz S MA R 50\n7000000 0.4472135955 26.5650511771',
    '# GHz S DB R 50\n0.007 -6.9897000434 26.5650511771', '# MHz Z RI R 50\n7 2 1', '7 100 50', '7, 100, 50']) {
    const [[f, R, X]] = MM.parseZTable(txt);
    assert.ok(Math.abs(f - 7) < 1e-9 && Math.abs(R - 100) < 1e-6 && Math.abs(X - 50) < 1e-6, txt);
  }
  assert.deepEqual(MM.parseZTable('7.1 1 2\n7.0 3 4'), [[7, 3, 4], [7.1, 1, 2]], 'rows are sorted by frequency');
  assert.throws(() => MM.parseZTable('7 100'), /not three numbers/);
});
