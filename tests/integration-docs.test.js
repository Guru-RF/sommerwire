/* What README, Help and the convergence notes say about the accuracy features together.
 * Run from the repository root:  node --test tests/
 * 1. The figures they quote are what the code computes today.
 * 2. They describe the combined behaviour: the graph the convergence check reads, wire ends only on every level,
 *    Targeted unavailable where it cannot keep that rule, the table read at every solve, the loss of the same solve.
 * 3. The limits of the model-accuracy study are still stated: no ground loss of its own and none that was measured,
 *    no transformer or mixed-mode choke model, and no comparison with a built antenna. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const A = require('./fixtures/integration-app');
const FX = require('./fixtures/convergence-fixtures');
const { MM, SWConvergence: SC } = A;

const read = f => fs.readFileSync(path.join(A.ROOT, f), 'utf8');
const readme = read('README.md'), help = read('help.html'), notes = read('validation/convergence/README.md'), mcp = read('mcp/README.md');
const text = s => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
const has = (doc, name, phrase) => assert.ok(text(doc).includes(phrase), name + ' should say: ' + phrase);
const F = 14.175;
const ZF = [[13.9, 4, -160], [14.0, 5, -110], [14.1, 6, -55], [14.2, 8, 10], [14.3, 11, 70], [14.4, 15, 140]];
const measured = pos => ({ pos, type: 3, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: 0, X: 0, zf: ZF.map(r => r.slice()) });

test('the figures quoted for the convergence check with a measured load and with wire ends only are computed ones', () => {
  // a dipole of two 5.1 m wires with the table in one arm: its resonance, and that of the part held at one value
  const dipole = Object.assign(FX.freeSpace([FX.wire(-5.1, 0, 10, 0, 0, 10, -1), FX.wire(0, 0, 10, 5.1, 0, 10, -1)], [{ pos: 'w1e', phase: 0, mag: 1 }]), { loads: [measured('w2c')] });
  const window = { from: 13.95, to: 14.38 }, z = MM.measuredZ(dipole.loads[0], F, 0);
  assert.deepEqual(z.map(v => +v.toFixed(9)), [7.5, -6.25]);
  const table = SC.run(dipole, F, { window }).resonance.levels.map(l => l.f);
  const held = SC.run(Object.assign({}, dipole, { loads: [{ pos: 'w2c', type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: z[0], X: z[1] }] }), F, { window }).resonance.levels.map(l => l.f);
  const list = fs => fs.slice(0, 2).map(f => f.toFixed(4)).join(', ') + ' and ' + fs[2].toFixed(4) + ' MHz';
  has(notes, 'the notes', 'is resonant at ' + list(table) + ' on the three levels');
  has(notes, 'the notes', 'held at its value at 14.175 MHz (7.5 − j6.25 Ω) gives ' + list(held));
  assert.ok(table.every(f => f.toFixed(3) === '14.203'), table.join(' '));
  has(readme, 'README', 'is resonant at 14.203 MHz on all three levels with the table read at every solve');
  has(readme, 'README', 'held at its value at 14.175 MHz (7.5 − j6.25 Ω) would give ' + Math.min(...held).toFixed(3) + ' to ' + Math.max(...held).toFixed(3) + ' MHz');

  // the branch on an unbroken wire under wire ends only: one graph, and the verdict with its two steps
  for (const tee of [FX.tee({ main: -1, feed: -1, branch: -1 }), FX.tee({ main: 20, feed: -1, branch: -1 })]) {
    const rep = SC.run(Object.assign(tee, { junctions: 'explicit' }), F);
    assert.equal(rep.verdict, 'unconverged'); assert.ok(rep.levels.every(l => l.equivalent));
    const steps = /did not shrink with refinement: ([\d.]+ Ω, then [\d.]+ Ω)\./.exec(rep.reasons[0]);
    assert.ok(steps, rep.reasons[0]);
    has(notes, 'the notes', steps[1]);
  }

  // a quarter-wave vertical over sixteen radials, a measured part in the vertical: its share per level, and targeted against all wires
  const wires = [FX.wire(0, 0, 10, 0, 0, 15.1, 10)];
  for (let k = 0; k < 16; k++) wires.push(FX.wire(0, 0, 10, 5 * Math.cos(2 * Math.PI * k / 16), 5 * Math.sin(2 * Math.PI * k / 16), 9, 6));
  const gp = Object.assign(FX.freeSpace(wires, [{ pos: 'w1b', phase: 0, mag: 1 }]), { loads: [{ pos: 'w1e', type: 1, L: 0, C: 0, Q: 0, Qc: 0, Cp: 0, R: 0, X: 0 }, measured('w1c')], junctions: 'explicit' });
  const accounts = SC.SCALES.map(scale => { const m = SC.scaleModel(gp, scale), res = MM.solve(m, F); return MM.power.budget(res, m, { pat: MM.makePattern(res, m) }); });
  const shares = accounts.map(p => 100 * p.loads.items[1].share);
  has(notes, 'the notes', 'is ' + shares.slice(0, 2).map(s => s.toFixed(3) + ' %').join(', ') + ' and ' + shares[2].toFixed(3) + ' % on the three levels');
  has(readme, 'README', 'is ' + shares.slice(0, 2).map(s => s.toFixed(2) + ' %').join(', ') + ' and ' + shares[2].toFixed(2) + ' % on the three levels');
  assert.ok(accounts.every(p => Math.abs(p.loads.share + p.radiated.share - 1) < 0.0015), 'each account closes within 0.15 %');
  has(notes, 'the notes', 'each account closes within 0.15 %'); has(readme, 'README', 'each account closing within 0.15 %');
  const all = SC.run(gp, F), targeted = SC.run(gp, F, { policy: 'targeted' });
  const a = all.levels[2], t = targeted.levels[2], apart = Math.hypot(a.sources[0].R - t.sources[0].R, a.sources[0].X - t.sources[0].X);
  has(notes, 'the notes', 'Targeted, its level 3 (' + t.unknowns + ' unknowns) is ' + apart.toFixed(2) + ' Ω from the level 3 of the check on all wires (' + a.unknowns + ' unknowns)');
});

test('README, Help and the notes describe the combined behaviour', () => {
  // the graph the check reads, and its words
  has(readme, 'README', 'The levels are compared on the connection graph of the junction report, and a difference is named as that report names it (`w3b on w2`)');
  has(help, 'Help', 'the levels are compared on the connections of the junction report, and a difference is named as that report names it, for example w3b on w2');
  has(notes, 'the notes', 'the check reads the graph of the junction report, `SWTopology.graph(mesh, wireMap)`');
  has(notes, 'the notes', "sources: ['engine.js', 'topology.js', 'convergence.js']");
  assert.match(readme, /\| `SWTopology\.graph\(mesh, wireMap\)` \| `\{ canonical, signature \}` of a mesh alone/);
  assert.equal(typeof A.SWTopology.graph, 'function');
  // wire ends only on every level; Targeted unavailable where it cannot keep that
  has(readme, 'README', 'With **Junctions → Wire ends only** that rule holds on every level');
  has(readme, 'README', 'Targeted is **Unavailable** after one solve and says to use the check on all wires');
  has(help, 'Help', 'With Junctions → Wire ends only that rule holds on every level.');
  has(help, 'Help', 'Targeted is Unavailable after one solve and says so: use All wires.');
  has(help, 'Help', 'Targeted cannot keep junctions at wire ends only, the frequency is outside a measured table, or the check was cancelled');
  has(notes, 'the notes', 'reports **Unavailable** with the reason and the advice to use the check on all wires. It is not reported as a changed topology');
  // the reason the check gives is the sentence the documents paraphrase
  const stopped = SC.run(Object.assign(FX.tee({ main: 20, feed: -1, branch: -1 }), { junctions: 'explicit' }), F, { policy: 'targeted' });
  assert.equal(stopped.verdict, 'unavailable'); assert.equal(stopped.levels.length, 1);
  assert.match(stopped.reasons[0], /^Targeted refinement cannot keep junctions at wire ends only on this model: .* Use the check on all wires\.$/);
  // measured loads
  for (const [name, doc] of [['README', readme], ['Help', help]]) {
    assert.match(text(doc), /read (from its table )?at the frequency of every solve/, name);
    assert.match(text(doc), /resonance window that leaves the table is not searched/, name);
  }
  has(notes, 'the notes', 'A resonance window that leaves the table is not searched and costs no solve');
  // the loss of the same solve
  has(readme, 'README', 'with the loss of that same solve: half the table\'s resistance at that frequency times the squared current through the gap');
  has(help, 'Help', 'with the loss of the same solve: half the table\'s resistance at that frequency times the squared current through it');
  has(help, 'Help', 'A measured Z(f) table is listed the same way, with the resistance its table gives at the frequency of this solve.');
  // what changed, in the entry of the check, and the tests that hold it
  const entry = help.slice(help.indexOf('id="change-convergence"'), help.indexOf('id="change-measured-load"'));
  has(entry, 'What changed', 'Junctions → Wire ends only holds on every level, and Targeted is Unavailable where its wire pieces would join what that rule keeps apart.');
  has(entry, 'What changed', 'The power box lists a measured load with the loss of the same solve.');
  for (const f of ['tests/integration-mixed-model.test.js', 'tests/integration-convergence.test.js', 'tests/integration-browser.test.js', 'mcp/test/integration.test.js']) {
    assert.ok(fs.existsSync(path.join(A.ROOT, f)), f);
    assert.ok(readme.includes(f), 'README names ' + f);
  }
  has(mcp, 'the MCP README', '`test/integration.test.js` covers one model with the junction rule, a fixed resistor and a measured load through all four tools');
  has(mcp, 'the MCP README', 'The mesh convergence check of the page is not a tool and no code of it is on the server.');
});

test('the limits of the study are still stated: ground loss, feed hardware and field validation', () => {
  // ground loss: never a figure of its own, and none that was measured
  has(readme, 'README', 'Ground loss is not computed on its own: the power box gives it only together with the numerical error, by difference.');
  has(help, 'Help', 'The two are not told apart, and ground loss is never shown as a figure of its own.');
  has(notes, 'the notes', 'No level has a measured ground loss, and no case here is compared with a built antenna.');
  assert.equal(A.result(Object.assign(FX.freeSpace([FX.wire(0, -5, 10, 0, 5, 10, -1)], [{ pos: 'w1c', phase: 0, mag: 1 }]), { ground: { type: 2, height: 0, eps: 13, sigma: 0.005, nf: 'sommerfeld' } }), F).out.power.ground.power, null,
    'and the account has none over real ground');
  // feed hardware: a one-port table, not a transformer and not a mixed-mode choke
  has(readme, 'README', 'It is not a transformer and does not replace the ideal balun ratio');
  has(readme, 'README', 'not a mixed-mode choke. A solver element for real transformers and chokes is deferred');
  has(help, 'Help', 'It is a one-port. It is not a transformer and does not replace the balun ratio of a source.');
  has(help, 'Help', 'That is not a mixed-mode choke: it has no differential-mode loss, no conversion between modes and no capacitance to other conductors.');
  has(notes, 'the notes', 'a one-port series impedance in a gap, not a transformer and not a mixed-mode choke');
  assert.ok(fs.existsSync(path.join(A.ROOT, 'validation/feed-network/INTERFACE-PROPOSAL.md')), 'the multiport element stays a proposal');
  // field validation: a protocol and templates, no measurement and no claim
  has(readme, 'README', '**No measurement exists in this repository.** Whether a model agrees with a built antenna can only be shown by calibrated measurements.');
  has(readme, 'README', 'field-validation protocol, capture templates, registered holdouts and the comparison tool (no measured data)');
  has(help, 'Help', 'and no measured data yet');
  has(readme, 'README', 'not ground truth'); has(help, 'Help', 'Level 3 is a fine comparison, not ground truth.');
  for (const [name, doc] of [['README', readme], ['Help', help], ['the notes', notes], ['the MCP README', mcp]]) {
    assert.doesNotMatch(text(doc), /field[- ]validated|validated (against|by|with) (a )?(field|measure)|confirmed by measurement|agrees with (the )?measurements? of/i, name + ' claims no field validation');
  }
});
