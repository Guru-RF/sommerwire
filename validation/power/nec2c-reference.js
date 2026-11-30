// Writes the nec2c side of the power fixtures: the decks and a compact results file in validation/power/reference/.
// nec2c is not part of this repository (validation/nec2c/README.md has the source and the build line). Run from anywhere:
//   NEC2C=/path/to/nec2c node validation/power/nec2c-reference.js      (default: validation/nec2c/bin/nec2c)
// The full outputs go to a new folder under validation/nec2c/runs/ (git-ignored), as the other nec2c scripts do; only
// the decks and results.json are kept here. validation/power-reference.test.js reads results.json and solves the
// Sommerwire side itself, so the tests need no nec2c. These are program comparisons, not measurements.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const F = require('./fixtures.js');
const NEC = process.env.NEC2C || path.join(__dirname, '../nec2c/bin/nec2c');
const RUN = require('../nec2c/scripts/run-directory')(__filename), KEEP = path.join(__dirname, 'reference');
fs.mkdirSync(KEEP, { recursive: true });

const cases = {};
function run(id, text, feedTag, extra) {
  fs.writeFileSync(path.join(RUN, id + '.nec'), text);
  execFileSync(NEC, ['-i' + id + '.nec', '-o' + id + '.out'], { cwd: RUN });   // short names: nec2c refuses long paths
  const n = F.readOut(fs.readFileSync(path.join(RUN, id + '.out'), 'utf8'), feedTag);
  fs.writeFileSync(path.join(KEEP, id + '.nec'), text);
  cases[id] = Object.assign({ deck: id + '.nec' }, extra, { z: n.z, inputW: n.inputW, lossFrac: n.lossFrac, radFrac: n.radFrac, balance: n.balance });
  console.log(id.padEnd(16), 'Z', n.z.map(x => x.toFixed(2)).join(' '), ' loss', n.lossFrac.toFixed(4), ' far field', n.radFrac.toFixed(4), ' balance', n.balance.toFixed(4));
}

// 1. the terminated two-wire line, 0.1 m segments: three segments on each jumper, source and 500 ohm on the middle one
//    (Sommerwire puts both on the centre node of a two-segment jumper: the same points)
for (const f of [1.85, 3.6, 7.1, 14.175, 28.5]) {
  const m = F.line([134, 3]);
  run('line-' + f, F.deck(m, f, [3, 2], ['LD 4 4 2 2 ' + F.LINE.RL + ' 0'], 'terminated two-wire line'), 3, { f, fixture: 'line', feed: 'centre of the near jumper (0, 0.1, 0)', load: 'centre of the far jumper (13.4, 0.1, 0)' });
}
// 2. the TermiLoop far-terminated geometry, free space, lossless, no transformer, fed at the centre of a 0.2 m piece
//    of wire 1 (0.1, 0, 12), 0.1 m segments: one segment on the feed piece and on the load jumper
for (const f of [7.1, 14.175]) {
  const m = F.termiloopMatched(0.1, true);
  run('term-' + f, F.deck(m, f, [1, 1], ['LD 4 5 1 1 500 0'], 'TermiLoop far end, matched feed'), 1, { f, fixture: 'termiloop-matched', feed: 'centre of the 0.2 m feed piece (0.1, 0, 12)', load: 'centre of the far jumper (13.4, 0.1, 12)' });
}

let version = ''; try { version = String(execFileSync(NEC, ['-v'])).trim(); } catch (e) { version = String((e.stdout || '') + (e.stderr || '')).trim(); }
const out = { kind: F.NEC2C.kind, program: F.NEC2C.program, repository: F.NEC2C.repository, commit: F.NEC2C.commit, reported: version,
  binarySha256: crypto.createHash('sha256').update(fs.readFileSync(NEC)).digest('hex'), generated: new Date().toISOString().slice(0, 10),
  pattern: 'RP 0 91 73 1000 0 0 2 5 (whole sphere, 2 x 5 degrees), integrated with the trapezoid rule in theta',
  balance: 'far-field integral / input power + structure loss / input power; 1 for a consistent solution', cases };
fs.writeFileSync(path.join(KEEP, 'results.json'), JSON.stringify(out, null, 1) + '\n');
console.log('Wrote ' + path.join(KEEP, 'results.json'));
