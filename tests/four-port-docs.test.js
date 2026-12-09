// The release documents of the four-port drive study (fourport.js, fourport-ui.js; its own Help section is held by
// tests/four-port.test.js): the README opening names it after the byline, which names Koen first, right after the
// newer steering readout release (tests/four-port-steer-docs.test.js); the footer keeps Koen's disclosure first, both
// collapsed, and its notices, and the item of Joeri's list after the steering readout names the study; in What changed
// its dated entry follows the steering readout's. Each says what the study is and is not: Koen's bundled 40 m
// four-square only, at 7.1 MHz on the mesh of a normal calculation, opt-in, simulated, 0 V an ideal short, the base gaps
// as the plane, the perfect mirror under the matrix.
//
// The fork PR of this release does not exist while this is written, and no PR is cited before it does. The follow-up
// after the merge (as #95 was for #94) sets FEATURE_PR to that PR's number, puts
// '[Four-port PR #<n>](https://github.com/Guru-RF/sommerwire/pull/<n>) · ' before What changed in the README paragraph,
// the same link (target="_blank" rel="noopener") before What changed in the footer item, and the ledger row of the
// merge (UTC minutes, merge commit) right after #94's. This test then requires exactly that.
// Run from the repository root:  node --test tests/four-port-docs.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evidenceLink, evidenceFileExists } = require('./evidence-links');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const readme = read('README.md'), help = read('help.html'), html = read('index.html'), ledger = read('CONTRIBUTION-HISTORY.md');

const FEATURE_PR = 96;   // the number of this release's fork PR once it exists, never a guess
const PR = FEATURE_PR === null ? null : 'https://github.com/Guru-RF/sommerwire/pull/' + FEATURE_PR;
const EVIDENCE = ['help.html#change-four-port', 'help.html#m-fourport', evidenceLink('tests/four-port.test.js'), evidenceLink('tests/four-port-browser.test.js')];
const LINKS = PR ? [PR].concat(EVIDENCE) : EVIDENCE;
const resolves = href => href === PR || (href.startsWith('help.html#') ? help.includes('id="' + href.slice('help.html#'.length) + '"') : evidenceFileExists(href));
const flat = s => s.replace(/\s+/g, ' ');
const esc = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

test('README: Koen first, then the four-port study right after the steering readout release, with its limits and evidence', () => {
  const opening = readme.slice(0, readme.indexOf('## Features'));
  const koen = opening.indexOf('**ON9PK Koen Van den Heuvel**'), joeri = opening.indexOf('**[ON6URE](https://on6ure.be) Joeri Van Dooren**');
  assert.ok(koen > 0 && koen < joeri, 'Koen first in the byline');
  assert.match(opening, /Koen created Sommerwire with Claude Opus 5\.5 in November 2026 and maintains the\s+\[upstream project\]/);
  const byline = opening.indexOf('[Upstream reports and outcomes]'), steer = opening.indexOf('Koen\'s solver turns the currents of every solve into the radiation pattern');
  const at = opening.indexOf('Koen\'s bundled 40 m four-square'), next = opening.indexOf('Koen\'s solver already gives the complex current of every source');
  assert.ok(byline > 0 && byline < steer && steer < at && at < next, 'after the byline and the steering readout release (tests/four-port-steer-docs.test.js), before the current-phase release (tests/feed-current-phase.test.js)');
  assert.match(opening.slice(byline, steer), /^\[Upstream reports and outcomes\]\([^)\s]+\)\n\n(?:[^\n]+(?:\n[^\n]+)*\n\n)*$/, 'the steering readout release after the byline and the releases made since, whole paragraphs');
  // releases made since stand between the byline and the steering readout release, newest first, each a paragraph of its
  // own that links its fork PR or What changed entry (tests/maa-ground-docs.test.js names the newest)
  for (const p of opening.slice(byline, steer).split('\n\n').slice(1, -1)) assert.match(p, /\]\((?:https:\/\/github\.com\/Guru-RF\/sommerwire\/pull\/\d+|help\.html#change-[a-z0-9-]+)\)/, 'a release made since: ' + p.slice(0, 60));
  assert.match(opening.slice(steer, at), /^[^\n]+(?:\n[^\n]+)*\n\n$/, 'only the steering readout paragraph between the byline and this release');
  const para = opening.slice(at, next), text = flat(para);
  assert.match(text, /^Koen's bundled 40 m four-square feeds its four verticals[^]*his solver builds and factors one impedance matrix/, 'Koen’s example and solver first');
  assert.match(text, /Joeri added an opt-in \*\*four-port drive study\*\* for that example alone/);
  for (const re of [/exactly 7\.1 MHz and on the mesh of a normal calculation/, /any other model, frequency or setting is refused before anything is solved/,
    /\*\*Run the study\*\* on the Calculate tab/, /background worker/, /raw 4 × 4 terminal admittance Y/, /conditioning, reciprocity and passivity, never symmetrized or clamped/,
    /I = YV, without solving again/, /A port at 0 V is an ideal short across its gap, not an open, matched or detuned element\./,
    /modelled base gaps with their 10 Ω loads in series, before any feed line, phasing network or balun/,
    /solved over a perfect mirror, so the numbers hold no soil loss/, /simulated, not measured/,
    /the solver, every result, saved models and links, the `\?embed=1` presentation and the MCP server are unchanged/]) assert.match(text, re);
  assert.doesNotMatch(text, /version \d|\bv\d+\.\d+/i, 'no version');
  const links = [...para.matchAll(/\]\(([^)]+)\)/g)].map(m => m[1]);
  assert.deepEqual(links, LINKS);
  for (const href of links) assert.ok(resolves(href), 'README link resolves: ' + href);
  if (PR) assert.match(para, new RegExp('\\[Four-port PR #' + FEATURE_PR + '\\]\\(' + esc(PR) + '\\) ·\\s+\\[What changed\\]\\(help\\.html#change-four-port\\)'));
  else assert.doesNotMatch(para, /pull\/\d|\bPR #\d/, 'no PR is cited before it exists');
  // Features and the repository layout name it too, briefly
  const feature = readme.slice(readme.indexOf('- **Four-port drive study**'), readme.indexOf('- **What changed**'));
  assert.match(flat(feature), /^- \*\*Four-port drive study\*\* \(opt-in, after the convergence check, for the bundled 40 m four-square at 7\.1 MHz only\)/);
  assert.match(feature, /\(\[Help\]\(help\.html#m-fourport\); code: \[fourport\.js\]\(fourport\.js\) and \[fourport-ui\.js\]\(fourport-ui\.js\)\)/);
  assert.match(readme.slice(readme.indexOf('## Repository layout'), readme.indexOf('## Acknowledgements')), /\nfourport\.js +the opt-in four-port drive study[^\n]*\(loaded by index\.html only, not by the MCP server\)\n/);
});

test('footer: Koen’s disclosure first, both collapsed, notices kept; the item of Joeri’s list after the steering readout names the four-port study', () => {
  const footer = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>'));
  // the opening credit and the licence notices, as they were
  assert.match(footer, /This RF\.Guru edition of Sommerwire was made by <b><a href="https:\/\/www\.qrz\.com\/db\/ON9PK"[^>]*>ON9PK Koen Van den Heuvel<\/a><\/b> and\s+<b><a href="https:\/\/on6ure\.be\/"[^>]*>ON6URE Joeri Van Dooren<\/a><\/b>/);
  assert.match(footer, /Koen created Sommerwire with Claude Opus 5\.5 in November 2026 and maintains the\s+<a href="https:\/\/github\.com\/KoenVdH\/sommerwire"[^>]*>upstream project<\/a>\.\s+Joeri co-developed this edition\./);
  assert.match(footer, /Free software under the <a href="LICENSE">MIT License<\/a>: Copyright \(c\) 2026 ON9PK Koen Van den Heuvel and ON6URE Joeri Van Dooren \(RF\.Guru\)\.\s+Copies published earlier keep the terms they came with \(<a href="help\.html#h-licence">licence notes<\/a>\)\./);
  // the two disclosures, Koen's first, both closed until opened
  assert.deepEqual([...footer.matchAll(/<details([^>]*)>\s*<summary>([^<]*)<\/summary>/g)].map(m => m[1] + m[2]),
    ['ON9PK Koen Van den Heuvel · Original app and upstream maintenance', 'ON6URE Joeri Van Dooren · RF.Guru development and upstream review']);
  // Joeri's: the study is the item right after the steering readout (tests/four-port-steer-docs.test.js)
  const joeri = footer.slice(footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development'));
  assert.match(joeri, /^ON6URE Joeri Van Dooren · RF\.Guru development and upstream review<\/summary>\s*<h2>Later work in the RF\.Guru edition<\/h2>\s*<ul>\s*<li>/);
  const items = joeri.split('<li>').slice(1).map(x => x.split('</li>')[0]);
  // releases made since stand above the steering readout in Joeri's list, newest first, each with its link
  // (tests/maa-ground-docs.test.js names the newest)
  const s = items.findIndex(x => /^Added a steering readout to the four-port drive study/.test(x));
  assert.ok(s >= 0, 'the steering readout release in Joeri’s list');
  for (const x of items.slice(0, s)) assert.match(x, /<a href="[^"]+" target="_blank" rel="noopener">/, 'a release made since: ' + x.slice(0, 60));
  assert.match(items[s + 1], /^Added an optional four-port drive study/, 'the four-port release right after the steering readout');
  assert.match(items[s + 2], /^Added the current phase of each source/, 'then the current-phase release (tests/feed-current-phase.test.js)');
  const item = items[s + 1], text = flat(item);
  for (const re of [/^Added an optional four-port drive study of Koen’s bundled 40 m four-square, for that example alone, at 7\.1 MHz and on the mesh of a normal calculation; every other model is refused before anything is solved\./,
    /<b>Run the study<\/b> takes the impedance matrix Koen’s solver builds, factors it once in a background worker/, /without solving again/,
    /A port at 0 V is an ideal short across its gap\./, /modelled base gaps with their 10 Ω loads, before any feed line or phasing network/,
    /solved over a perfect mirror because the elements touch the ground, so the numbers hold no soil loss/,
    /simulated, not measured, and the solver and every result are unchanged\./]) assert.match(text, re);
  const hrefs = [...item.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(hrefs, LINKS);
  for (const href of hrefs) assert.ok(resolves(href), 'footer link resolves: ' + href);
  for (const a of item.match(/<a [^>]*>/g)) assert.match(a, /^<a href="[^"]+" target="_blank" rel="noopener">$/);
  if (PR) assert.match(item, new RegExp('href="' + esc(PR) + '" target="_blank" rel="noopener">Four-port PR #' + FEATURE_PR + '<\\/a> ·\\s+<a href="help\\.html#change-four-port"'));
  else assert.doesNotMatch(item, /pull\/\d|\bPR #\d/, 'no PR is cited before it exists');
  assert.doesNotMatch(item, /version \d/, 'no version');
});

test('Help: Koen first; in What changed the dated four-port entry follows the steering readout’s, cites no PR and states the limits', () => {
  assert.match(help, /<p>This RF\.Guru edition of Sommerwire was made by <b>ON9PK Koen Van den Heuvel<\/b> and <b><a href="https:\/\/on6ure\.be"[^>]*>ON6URE<\/a> Joeri Van Dooren<\/b>/);
  const changes = help.slice(help.indexOf('<h2 id="h-changes">'), help.indexOf('<h2 id="h-licence">'));
  // (What changed is newest first: the dated entries of releases made since stand above these, each with a paragraph or a list)
  assert.match(changes, /^<h2 id="h-changes">What changed<\/h2>\n<p>[^\n]*<\/p>\n(?:<h3 id="change-[a-z0-9-]+">\d{4}-\d{2}-\d{2} · [^\n]*<\/h3>\n(?:<p>[^\n]*<\/p>\n|<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n)+\n?)*<h3 id="change-four-port-steer">[^\n]*<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n<h3 id="change-four-port">2026-12-03 · Four-port drive study of the 40 m four-square<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n){5}<\/ul>\n<h3 id="change-current-phase">/);
  const entry = changes.slice(changes.indexOf('<h3 id="change-four-port">'), changes.indexOf('<h3 id="change-current-phase">'));
  for (const re of [/optional <b>Four-port drive study<\/b> after the mesh convergence check, for one model only: the bundled <b>4-square vertical array, 40 m<\/b> at a calculation frequency of exactly 7\.1 MHz/,
    /Press <b>Run the study<\/b>/, /factors it once and solves it for four drives, \+1 V across one base gap and 0 V across the other three/, /raw terminal admittance Y/,
    /I = YV, on the page, without solving again/, /Only that model as it ships is studied, on the mesh of a normal calculation/,
    /refused with the reason, before anything is solved/, /four ports, four wires and 120 unknowns/, /without background workers it says it is not available and solves nothing/,
    /<code>w1b<\/code> to <code>w4b<\/code> in wire order whatever the order of the source rows/, /10 Ω base load in series/,
    /not the end of a feed line, a phasing network or a balun, none of which is modelled/,
    /A port at 0 V is an ideal short across its gap, not an open, a matched termination or a passive detuned element\./,
    /a negative total is shown and flagged, never corrected/, /never made symmetric, and no value is clamped/,
    /solved over a perfect mirror[^.]*although real ground is selected: these terminal numbers contain no soil loss/,
    /They are simulated, not measured\./, /Nothing runs until you press the button\./,
    /not stored in the model, a <code>\.maa<\/code> file or a share link/, /stops a running study and clears a finished one/,
    /nothing is added to the <code>\?embed=1<\/code> presentation or the MCP server/, /href="#m-fourport"/]) assert.match(entry, re);
  assert.doesNotMatch(entry, /pull\/\d|\bPR #\d/, 'What changed cites no PR');
  assert.doesNotMatch(entry, /version \d|\bv\d+\.\d+/i, 'no version');
  assert.ok(help.includes('<h3 id="m-fourport">'), 'the section it links');
  // the fork study is not filed under Koen's upstream changes
  const upstream = changes.slice(changes.indexOf('<h3 id="change-upstream-sync">'), changes.indexOf('<h3 id="change-vertx-d">'));
  assert.doesNotMatch(upstream, /four-?port|terminal admittance/i);
});

test('ledger: unchanged until the merge; then the row of the merge follows #94', () => {
  const rows = ledger.split('\n').filter(l => /^\| \d{1,2} \w{3} 2026 \d\d:\d\d \| \[#\d+ /.test(l));
  if (!PR) {
    assert.match(rows[rows.length - 1], /^\| 3 Dec 2026 17:32 \| \[#94 Show the current phase of each source in Calculate\]/, 'the latest row is still #94');
    assert.doesNotMatch(ledger, /four-?port/i, 'no merge is recorded before it happens');
    return;
  }
  const at = rows.findIndex(l => l.includes('[#' + FEATURE_PR + ' '));
  assert.ok(at > 0 && rows[at - 1].includes('[#94 '), 'the row of the merge follows #94');
  assert.match(rows[at], new RegExp('^\\| \\d{1,2} \\w{3} 2026 \\d\\d:\\d\\d \\| \\[#' + FEATURE_PR + ' [^\\]]+\\]\\(' + esc(PR) + '\\) · \\[Merge [0-9a-f]{7}\\]\\(https:\\/\\/github\\.com\\/Guru-RF\\/sommerwire\\/commit\\/[0-9a-f]{40}\\) \\| '));
  assert.match(rows[at], /four-port drive study/i);
});
