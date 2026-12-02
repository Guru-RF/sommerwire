// [system lane] Koen's antenna-efficiency checks from upstream Sommerwire (KoenVdH/sommerwire eb1df17, MIT), [adapted] to this
// edition's account, MM.power.budget, which replaces his efficiency(): the far field is integrated on its own, so the
// remainder (numerical in free space, ground and unresolved over real ground) is a figure of its own and the shares add
// up by construction. The same five cases and bounds as Koen's. Simulated, not measured.
const assert = require('node:assert/strict');
const test = require('node:test');
require('../engine.js');

const dipole = (extra = {}) => Object.assign({
  wires: [{ x1: 0, y1: -5.17, z1: 0, x2: 0, y2: 5.17, z2: 0, r: 0.0008, seg: 21 }],
  sources: [{ pos: 'w1c', mag: 1, phase: 0 }], loads: [], material: 1,
  ground: { type: 0, height: 10, eps: 13, sigma: 0.005 }
}, extra);

const run = (m, f = 14.05) => {
  const res = MM.solve(m, f), pat = MM.makePattern(res, m);
  return { res, pat, b: MM.power.budget(res, m, { pat }) };
};
const sum = b => b.radiated.share + b.conductor.share + b.insulation.share + b.loads.share + b.lines.share + b.remainder.share;

test('free space: copper dipole radiates input minus conductor loss, and the pattern agrees', () => {
  const { b } = run(dipole());
  assert.ok(Math.abs(sum(b) - 1) < 1e-9);
  assert.ok(b.conductor.share > 0.001 && b.conductor.share < 0.02, 'conductor loss ' + b.conductor.share);
  assert.equal(b.remainder.kind, 'unresolved');
  assert.ok(Math.abs(b.remainder.share) < 0.003, 'the far field agrees with the losses within ' + b.remainder.share);
});

test('lossless wire in free space is 100 % efficient', () => {
  const { b } = run(dipole({ material: 0 }));
  assert.equal(b.conductor.share, 0);
  assert.ok(Math.abs(b.radiated.share - 1) < 0.003, 'radiated ' + b.radiated.share);
});

test('loading coils: their loss is |I|^2 R / 2 and shows up as load loss', () => {
  const m = dipole({ wires: [{ x1: 0, y1: -7, z1: 0, x2: 0, y2: 7, z2: 0, r: 0.001, seg: 41 }], material: 0,
    loads: [{ pos: 'w1c', type: 0, L: 10, Q: 100, C: 0, R: 0, X: 0 }] });
  const { res, b } = run(m, 7.1);
  const s = res.sources[0], I2 = s.Ir * s.Ir + s.Ii * s.Ii, R = 2 * Math.PI * 7.1e6 * 10e-6 / 100;
  assert.ok(Math.abs(b.loads.power - 0.5 * R * I2) / (0.5 * R * I2) < 1e-9);
  assert.ok(Math.abs(sum(b) - 1) < 1e-9);
});

test('real ground: ground loss is positive, and close to zero over a near-perfect conductor', () => {
  const avg = run(dipole({ ground: { type: 2, height: 10, eps: 13, sigma: 0.005 } })).b;
  assert.equal(avg.remainder.kind, 'ground+unresolved');
  assert.ok(avg.remainder.share > 0.05 && avg.remainder.share < 0.6, 'average ground and unresolved ' + avg.remainder.share);
  assert.ok(Math.abs(sum(avg) - 1) < 1e-9);
  const pec = run(dipole({ ground: { type: 2, height: 10, eps: 13, sigma: 1e7 } })).b;
  assert.ok(pec.remainder.share < 0.005, 'near-perfect ground and unresolved ' + pec.remainder.share);
});

test('lossy transmission line: the line loss is accounted for', () => {
  const m = dipole({ material: 0, wires: [
    { x1: 0, y1: -5.17, z1: 0, x2: 0, y2: 5.17, z2: 0, r: 0.0008, seg: 21 },
    { x1: 0, y1: -0.05, z1: -5, x2: 0, y2: 0.05, z2: -5, r: 0.0008, seg: 1 }],
    sources: [{ pos: 'w2c', mag: 1, phase: 0 }],
    tls: [{ p1: 'w1c', p2: 'w2c', z0: 50, vf: 0.66, len: 20, loss: 5, lossF: 14.05 }] });
  const { b } = run(m);
  assert.ok(b.lines.share > 0.1 && b.lines.share < 0.4, 'line loss ' + b.lines.share);
  assert.ok(Math.abs(sum(b) - 1) < 1e-6);
});

// Koen's record of the same account against nec2c (validation/nec2c/decks/efficiency/results.txt, upstream eb1df17): the two
// 20 m copper dipoles over average ground give his figures, and nec2c's within half a percentage point
test('over average ground the dipoles give Koen\'s recorded figures, and nec2c\'s', () => {
  const text = require('node:fs').readFileSync(require('node:path').join(__dirname, 'nec2c/decks/efficiency/results.txt'), 'utf8');
  for (const h of [3, 10]) {
    const row = text.split('\n').find(l => l.startsWith('dipole 20 m, 0.8 mm Cu, ' + h + ' m'));
    const [sw, , , nec, necWire] = [...row.matchAll(/([\d.]+) %/g)].map(x => +x[1] / 100), swWire = +row.match(/([\d.]+) %\s+([\d.]+) %/)[2] / 100;
    const { b } = run(dipole({ wires: [{ x1: 0, y1: -5.17, z1: h, x2: 0, y2: 5.17, z2: h, r: 0.0008, seg: 21 }], ground: { type: 2, height: 0, eps: 13, sigma: 0.005 } }));
    assert.ok(Math.abs(b.radiated.share - sw) < 0.0006 && Math.abs(b.conductor.share - swWire) < 0.0001, h + ' m: ' + b.radiated.share + ' / ' + b.conductor.share + ' against ' + sw + ' / ' + swWire);
    assert.ok(Math.abs(b.radiated.share - nec) < 0.005 && Math.abs(b.conductor.share - necWire) < 0.0002, h + ' m against nec2c ' + nec + ' / ' + necWire);
  }
});

// Koen's nec2c input decks for that record (verbatim from upstream eb1df17; nec2c's .out files are not archived here and come
// back from these decks with a nec2c binary): they hold the same dipole, ground and frequency as the model solved above
test('Koen\'s nec2c decks for the record hold the same dipole, ground and frequency as the model compared with it', () => {
  const fs = require('node:fs'), path = require('node:path');
  for (const h of [3, 10]) {
    const deck = fs.readFileSync(path.join(__dirname, 'nec2c/decks/efficiency', 'dip' + h + '.nec'), 'utf8').split('\n');
    const card = c => deck.find(l => l.startsWith(c + ' ')).trim().split(/\s+/).slice(1).map(Number);
    const w = dipole({ wires: [{ x1: 0, y1: -5.17, z1: h, x2: 0, y2: 5.17, z2: h, r: 0.0008, seg: 21 }] }).wires[0];
    assert.deepEqual(card('GW'), [1, w.seg, w.x1, w.y1, w.z1, w.x2, w.y2, w.z2, w.r], 'dip' + h + '.nec: the wire');
    assert.deepEqual(card('LD'), [5, 1, 0, 0, 5.8e7], 'copper, as material 1');
    assert.deepEqual(card('GN').slice(0, 1).concat(card('GN').slice(4, 6)), [2, 13, 0.005], 'Sommerfeld ground, eps 13, 5 mS/m');
    assert.equal(card('FR')[4], 14.05, 'the frequency of run()');
  }
});
