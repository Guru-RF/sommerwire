// The release documents of the real-ground line in .maa files (index.html maaFormat, the page's .maa format layer over
// the unchanged MMANA-GAL codec in engine.js; its checks are tests/maa-ground.test.js, tests/maa-ground-browser.test.js
// and mcp/test/maa-ground.test.js): the README opening names it after the byline, which names Koen first, before the
// Find resonance release (#104), whose paragraph stays as it was; the footer keeps Koen's disclosure first, both
// collapsed, and its notices, and Joeri's list names it right before the Find resonance item, which stays as it was;
// What changed has its dated entry right before the Find resonance entry, which stays as it was. Each names Koen's
// upstream change (352ac1b) and says what the line does: Save .maa keeps a real ground's εr, conductivity and method
// and Open .maa reads them back, Koen's files included; MMANA-GAL ignores the line; and a soil no file can hold is
// refused with its value named before anything is written. Features, How it works, Help's .maa files and the MCP
// README say the rest: no line for average ground with Sommerfeld, free space or perfect ground, a damaged or second
// line refused with the line named, the format layer and the unchanged codec under it.
//
// Keep the placement of the latest material release in one test. Each release's own tests keep checking its
// attribution, content, links and historical neighbours when another release appears above it.
// The fork PR of this release does not exist while this is written, and no PR is cited before it does. The follow-up
// after the merge sets FEATURE_PR to that PR's number, puts '[PR #<n>](https://github.com/Guru-RF/sommerwire/pull/<n>) · '
// before What changed in the README paragraph, the same link (target="_blank" rel="noopener", text 'PR #<n>') before
// What changed in the footer item, and the ledger row of the merge. This test then requires exactly that.
// Run from the repository root:  node --test tests/maa-ground-docs.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const readme = read('README.md'), help = read('help.html'), html = read('index.html'), mcp = read('mcp/README.md');

const FEATURE_PR = 106;    // the number of this release's fork PR once it exists, never a guess
const PR = FEATURE_PR === null ? null : 'https://github.com/Guru-RF/sommerwire/pull/' + FEATURE_PR;
const KOEN = 'https://github.com/KoenVdH/sommerwire/commit/352ac1b20c03b780eadd352ade02072883d77c40';
const LINKS = [KOEN].concat(PR ? [PR] : [], ['help.html#change-maa-ground', 'help.html#m-maa']);
const resolves = href => href === PR || href === KOEN || (href.startsWith('help.html#') && help.includes('id="' + href.slice('help.html#'.length) + '"'));
const flat = s => s.replace(/\s+/g, ' ');
const esc = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
// releases made since, above this one: each links its fork PR or its What changed entry
const SINCE = /\]\((?:https:\/\/github\.com\/Guru-RF\/sommerwire\/pull\/\d+|help\.html#change-[a-z0-9-]+)\)|<a href="[^"]+" target="_blank" rel="noopener">/;

// #104's documents, as that release wrote them (origin/main 7360174)
const RESONANCE_README = 'Joeri adapted Koen\'s [Find resonance guard](https://github.com/KoenVdH/sommerwire/commit/cf58d1b392e3dd4ca742ce22d168438ddb6f524d) for the RF.Guru edition: a late search no longer changes a newer frequency selection. [PR #104](https://github.com/Guru-RF/sommerwire/pull/104)\n\n';
const RESONANCE_FOOTER = 'Adapted Koen’s Find resonance guard so a late search cannot replace a newer frequency selection.\n          <a href="https://github.com/Guru-RF/sommerwire/pull/104" target="_blank" rel="noopener">Find resonance fix</a>.';
const RESONANCE_HELP = '<h3 id="change-resonance-guard">2026-12-06 · Find resonance keeps your newer selection</h3>\n<p>If you change the model or calculation frequency, run Calculate, or start another search, a previous Find resonance search no longer changes the frequency or replaces the newer status. The resonance calculation itself is unchanged.</p>\n\n';

test('the 20 m preview leads Joeri’s release notes, followed by V10 as separate benchmark evidence', () => {
  const opening = readme.slice(0, readme.indexOf('## Features'));
  const paragraphs = opening.split('\n\n');
  const byline = paragraphs.findIndex(p => p.includes('[Upstream reports and outcomes]'));
  assert.ok(byline >= 0, 'README attribution paragraph');
  const credit = paragraphs.findIndex(p => p.includes('**ON9PK Koen Van den Heuvel**'));
  assert.ok(credit >= 0);
  const [previewParagraph, v10Paragraph, pecParagraph] = paragraphs.slice(credit + 1);
  assert.match(v10Paragraph, /^Joeri checked four model\/frequency pairs in the offline Touchstone V10 benchmark/);
  assert.ok(v10Paragraph.includes('[Touchstone V10 benchmark](help.html#v-touchstone-v10)'));
  assert.ok(pecParagraph.includes('[Perfect-ground control C8-P2](help.html#v-pec-refinement)'));
  const [ferriteParagraph, meshParagraph] = paragraphs.slice(byline + 1);

  const footer = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>'));
  const joeri = footer.match(/<summary>ON6URE Joeri Van Dooren · RF\.Guru development and upstream review<\/summary>([\s\S]*?)<\/details>/);
  assert.ok(joeri, 'Joeri’s disclosure');
  const [previewItem, v10Item, ferriteItem, meshItem] = [...joeri[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map(match => match[1]);
  const changes = help.slice(help.indexOf('<h2 id="h-changes">'), help.indexOf('<h2 id="h-licence">'));
  const [, previewEntry, v10Entry, ferriteEntry, meshEntry] = changes.split('<h3');
  for (const note of [previewParagraph, previewItem, previewEntry]) {
    assert.match(note, /RF\.Guru 20 m Touchstone preview/);
    assert.ok(note.includes('https://github.com/Guru-RF/sommerwire/pull/117'));
    assert.match(note, /four (previously solved ideal dipole pairs|ideal free-space dipole pairs)/);
  }
  assert.match(previewParagraph, /^Joeri developed/);
  assert.match(previewItem, /^Developed/);
  assert.ok(previewItem.includes('href="help.html#change-touchstone-preview" target="_blank" rel="noopener"'));
  assert.ok(previewEntry.includes('href="https://github.com/Guru-RF/sommerwire/blob/806ed3ec3408c396e7b50e66ef03451081c1a017/validation/touchstone-band/catalog.test.mjs"'));
  assert.match(previewEntry, /^ id="change-touchstone-preview">2026-12-09 · Local 20 m Touchstone preview/);
  assert.ok(previewEntry.includes('href="touchstone/index.html"'));
  assert.match(v10Item, /^Checked four model\/frequency pairs in the offline Touchstone V10 benchmark/);
  assert.ok(v10Item.includes('href="help.html#v-touchstone-v10" target="_blank" rel="noopener"'));
  assert.match(v10Entry, /^ id="change-touchstone-v10">2026-12-08 · Offline Touchstone V10 benchmark/);
  assert.ok(v10Entry.includes('href="#v-touchstone-v10"'));
  assert.ok(help.includes('<h3 id="v-touchstone-v10">Offline Touchstone V10 benchmark</h3>'));

  assert.match(ferriteParagraph, /Koen wrote the original app and solver\. Joeri fixed a Calculate crash/);
  assert.match(ferriteItem, /^Fixed a Calculate crash/);
  assert.match(ferriteEntry, /^ id="change-ferrite-choke">2026-12-07 · /);
  assert.match(ferriteEntry, /Joeri fixed a crash/);
  for (const entry of [ferriteParagraph, ferriteItem, ferriteEntry]) {
    assert.match(entry, /ferrite choke wire loads/);
    assert.match(entry, /above 120 MHz/);
    assert.match(entry, /Calculate now returns a solution with the existing data-limit warning/);
  }
  assert.match(ferriteEntry, /ferrite data still end at 120 MHz/);
  assert.match(ferriteEntry, /preserves Koen’s solver numerics and the warning wording/);
  assert.ok(ferriteParagraph.includes('[PR #111](https://github.com/Guru-RF/sommerwire/pull/111)'));
  assert.ok(ferriteParagraph.includes('[What changed](help.html#change-ferrite-choke)'));
  assert.ok(ferriteItem.includes('href="help.html#change-ferrite-choke" target="_blank" rel="noopener">What changed</a>'));

  for (const entry of [meshParagraph, meshItem]) {
    assert.match(entry, /warning for close parallel wires/i);
    assert.match(entry, /solved segment ends do not line up/);
  }
  assert.ok(meshParagraph.includes('[What changed](help.html#change-close-mesh)'));
  assert.ok(meshItem.includes('href="help.html#change-close-mesh"'));
  assert.match(meshEntry, /^ id="change-close-mesh">2026-12-06 · Mesh warning for close parallel wires<\/h3>/);
  assert.match(meshEntry, /The warning names pairs to review because their power balance can be wrong/);
});

test('README: Koen first, then the .maa real-ground release after the byline, before the Find resonance release as it was; Features and How it works name the line, the refusal and the format layer', () => {
  const opening = readme.slice(0, readme.indexOf('## Features'));
  const koen = opening.indexOf('**ON9PK Koen Van den Heuvel**'), joeri = opening.indexOf('**[ON6URE](https://on6ure.be) Joeri Van Dooren**');
  assert.ok(koen > 0 && koen < joeri, 'Koen first in the byline');
  assert.match(opening, /Koen created Sommerwire with Claude Opus 5\.5 in November 2026 and maintains the\s+\[upstream project\]/);
  const byline = opening.indexOf('[Upstream reports and outcomes]'), at = opening.indexOf('Joeri adapted Koen\'s [real-ground line for .maa files]');
  const res = opening.indexOf('Joeri adapted Koen\'s [Find resonance guard]'), steer = opening.indexOf('Koen\'s solver turns the currents of every solve into the radiation pattern');
  assert.ok(byline > 0 && byline < at && at < res && res < steer, 'after the byline, before the Find resonance release and the steering readout release');
  assert.match(opening.slice(byline, at), /^\[Upstream reports and outcomes\]\([^)\s]+\)\n\n(?:[^\n]+(?:\n[^\n]+)*\n\n)*$/, 'whole paragraphs between the byline and the release');
  for (const p of opening.slice(byline, at).split('\n\n').slice(1, -1)) assert.match(p, SINCE, 'a release made since: ' + p.slice(0, 60));
  // the Find resonance release right after it, as #104 wrote it
  assert.equal(opening.slice(res, steer), RESONANCE_README);
  const para = opening.slice(at, res);
  assert.match(para, /^[^\n]+\n\n$/, 'one paragraph of one line, as the Find resonance release');
  const text = para.trim();
  assert.ok(text.startsWith('Joeri adapted Koen\'s [real-ground line for .maa files](' + KOEN + ') for the RF.Guru edition: '), 'Koen’s change first');
  for (const re of [/\*\*Save \.maa\*\* and \*\*Open \.maa\*\* keep a real ground's εr, conductivity and impedance method/, /Koen's own files open over their soil/,
    /a soil no `\.maa` file can hold is refused with its value named before anything is written\./]) assert.match(text, re);
  assert.doesNotMatch(text, /version \d|\bv\d+\.\d+/i, 'no version');
  const links = [...para.matchAll(/\]\(([^)]+)\)/g)].map(m => m[1]);
  assert.deepEqual(links, LINKS);
  for (const href of links) assert.ok(resolves(href), 'README link resolves: ' + href);
  if (PR) assert.match(para, new RegExp('\\[PR #' + FEATURE_PR + '\\]\\(' + esc(PR) + '\\) · \\[What changed\\]\\(help\\.html#change-maa-ground\\)'));
  else assert.doesNotMatch(para, /pull\/\d|\bPR #\d/, 'no PR is cited before it exists');
  // Features: the Ground item says what the line holds and when it is written, and the refusals
  const ground = flat(readme.slice(readme.indexOf('- **Ground**:'), readme.indexOf('- **Buildings**')));
  for (const re of [/\*\*Save \.maa\*\* keeps a real ground's εr, conductivity and method in a `Sommerwire GND: 81, 5000, complex` comment line \(conductivity in mS\/m\)/,
    new RegExp('the line Koen\'s upstream writes since its version 1\\.14\\.0 \\(\\[352ac1b\\]\\(' + esc(KOEN) + '\\)\\), and \\*\\*Open \\.maa\\*\\* reads it back; MMANA-GAL ignores it\\.'),
    /Average ground with Sommerfeld, free space and perfect ground are written without it, as before; a damaged line is refused with the line named/,
    /a soil no file can hold \(εr not above 0, a conductivity below 0\) is refused with its value named before anything is saved \(\[Help\]\(help\.html#m-maa\)\)\./]) assert.match(ground, re);
  // How it works: the format layer over the unchanged codec, and every way a .maa file comes in or goes out
  const how = flat(readme.slice(readme.indexOf('## How it works'), readme.indexOf('## Electrical topology')));
  for (const re of [/- \*\*\.maa files\*\*: `engine\.js` keeps the MMANA-GAL codec \(`MM\.parseMAA`, `MM\.toMAA`\) as it was\./,
    /The page's `\.maa` format layer \(`maaFormat` in `index\.html`\) reads and writes the `Sommerwire GND` soil line over it/,
    /every `\.maa` file the page or the MCP server opens or writes goes through that layer: \*\*Open \.maa\*\*, \*\*Save \.maa\*\*, the `maa` input of every MCP tool and `export_maa`\./,
    /it changes no number the codec reads or writes\./]) assert.match(how, re);
});

test('footer: Koen’s disclosure first, both collapsed, notices kept; Joeri’s list names the .maa release right before the Find resonance item as it was', () => {
  const footer = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>'));
  // the opening credit and the licence notices, as they were
  assert.match(footer, /This RF\.Guru edition of Sommerwire was made by <b><a href="https:\/\/www\.qrz\.com\/db\/ON9PK"[^>]*>ON9PK Koen Van den Heuvel<\/a><\/b> and\s+<b><a href="https:\/\/on6ure\.be\/"[^>]*>ON6URE Joeri Van Dooren<\/a><\/b>/);
  assert.match(footer, /Koen created Sommerwire with Claude Opus 5\.5 in November 2026 and maintains the\s+<a href="https:\/\/github\.com\/KoenVdH\/sommerwire"[^>]*>upstream project<\/a>\.\s+Joeri co-developed this edition\./);
  assert.match(footer, /Free software under the <a href="LICENSE">MIT License<\/a>: Copyright \(c\) 2026 ON9PK Koen Van den Heuvel and ON6URE Joeri Van Dooren \(RF\.Guru\)\.\s+Copies published earlier keep the terms they came with \(<a href="help\.html#h-licence">licence notes<\/a>\)\./);
  // the two disclosures, Koen's first, both closed until opened
  assert.deepEqual([...footer.matchAll(/<details([^>]*)>\s*<summary>([^<]*)<\/summary>/g)].map(m => m[1] + m[2]),
    ['ON9PK Koen Van den Heuvel · Original app and upstream maintenance', 'ON6URE Joeri Van Dooren · RF.Guru development and upstream review']);
  const joeri = footer.slice(footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development'));
  assert.match(joeri, /^ON6URE Joeri Van Dooren · RF\.Guru development and upstream review<\/summary>\s*<h2>Later work in the RF\.Guru edition<\/h2>\s*<ul>\s*<li>/);
  const items = joeri.split('<li>').slice(1).map(x => x.split('</li>')[0]);
  const m = items.findIndex(x => /^Adapted Koen’s real-ground line for \.maa files/.test(x));
  assert.ok(m >= 0, 'the .maa release in Joeri’s list');
  for (const x of items.slice(0, m)) assert.match(x, SINCE, 'a release made since: ' + x.slice(0, 60));
  assert.equal(items[m + 1], RESONANCE_FOOTER, 'then the Find resonance item, as #104 wrote it');
  assert.match(items[m + 2], /^Added a steering readout to the four-port drive study/, 'then the steering readout release (tests/four-port-steer-docs.test.js)');
  const item = items[m], text = flat(item);
  for (const re of [/^Adapted Koen’s real-ground line for \.maa files: <b>Save \.maa<\/b> and <b>Open \.maa<\/b> keep a real ground’s εr, conductivity and impedance method, and Koen’s own files open over their soil;/,
    /a soil no \.maa file can hold is refused with its value named before anything is written\./]) assert.match(text, re);
  const hrefs = [...item.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(hrefs, LINKS);
  for (const href of hrefs) assert.ok(resolves(href), 'footer link resolves: ' + href);
  for (const a of item.match(/<a [^>]*>/g)) assert.match(a, /^<a href="[^"]+" target="_blank" rel="noopener">$/);
  assert.match(item, new RegExp('<a href="' + esc(KOEN) + '" target="_blank" rel="noopener">Koen’s change<\\/a> ·'));
  if (PR) assert.match(item, new RegExp('href="' + esc(PR) + '" target="_blank" rel="noopener">PR #' + FEATURE_PR + '<\\/a> ·\\s+<a href="help\\.html#change-maa-ground"'));
  else assert.doesNotMatch(item, /pull\/\d|\bPR #\d/, 'no PR is cited before it exists');
  assert.doesNotMatch(item, /version \d/, 'no version');
});

test('Help: Koen first; What changed has the dated .maa entry right before the Find resonance entry as it was; Open .maa and .maa files say what the line is and is not', () => {
  assert.match(help, /<p>This RF\.Guru edition of Sommerwire was made by <b>ON9PK Koen Van den Heuvel<\/b> and <b><a href="https:\/\/on6ure\.be"[^>]*>ON6URE<\/a> Joeri Van Dooren<\/b>/);
  const changes = help.slice(help.indexOf('<h2 id="h-changes">'), help.indexOf('<h2 id="h-licence">'));
  const at = changes.indexOf('<h3 id="change-maa-ground">'), res = changes.indexOf('<h3 id="change-resonance-guard">');
  assert.ok(at >= 0 && at < res, 'the .maa entry precedes the Find resonance entry');
  const entry = changes.slice(at, res);
  assert.match(entry, /^<h3 id="change-maa-ground">2026-12-06 · Real ground kept in \.maa files<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n){5}<\/ul>\n$/, 'a dated entry, right before the Find resonance entry');
  assert.equal(changes.slice(res, changes.indexOf('<h3 id="change-four-port-steer">')), RESONANCE_HELP, 'the Find resonance entry as #104 wrote it');
  for (const re of [/<b>Save \.maa<\/b> now keeps a real ground’s εr, conductivity and impedance method, in the comment line Koen’s upstream Sommerwire now writes: <code>Sommerwire GND: 81, 5000, complex<\/code> is sea water \(conductivity in mS\/m\) with the complex image\./,
    /<b>Open \.maa<\/b> reads it back, from his files too/, /Until now every file opened over average ground with Sommerfeld, and a line from Koen’s Sommerwire stayed in the comment as text\. MMANA-GAL ignores the line\./,
    /Average ground \(εr 13, 5 mS\/m\) with Sommerfeld, free space and perfect ground are written without the line, as before, so those files are unchanged\./,
    /The RF\.Guru examples over poor ground get the line <code>Sommerwire GND: 5, 1, sommerfeld<\/code>\./,
    /A damaged line, or a second one, is refused with the line named, where Koen’s Sommerwire puts the average-ground value or Sommerfeld in place of a field it cannot use; spaces and tabs after the method are ignored\./,
    /a comment line that would read as such a line, kept by an older version in a share link, is left out of the file\. See <a href="#m-maa">\.maa files<\/a>\./,
    /A real ground no <code>\.maa<\/code> file can hold, an εr not above 0 or a conductivity below 0, is refused by <b>Save \.maa<\/b> with the value named, and nothing is saved, where Koen’s Sommerwire writes average ground’s value in its place\. Calculate is unchanged/,
    /The MCP server’s <code>export_maa<\/code> no longer reports the soil and method as lost: it names the line, refuses what <b>Save \.maa<\/b> refuses, and its check that the file reopens to the same solver input now includes the soil\./,
    /The solver, share links and the <code>\?embed=1<\/code> presentation are unchanged\./]) assert.match(entry, re);
  assert.doesNotMatch(entry, /pull\/\d|\bPR #\d|version \d/, 'no PR and no version in What changed');
  // the Open .maa item of the File menu
  assert.match(help, /<li><b>Open \.maa<\/b> reads an MMANA-GAL file: [^<]*Sommerwire's own additions \(transmission lines, houses, and over real ground the soil and the impedance method\) travel in the comment section, so MMANA-GAL still opens the file and simply ignores them\.<\/li>/);
  // .maa files: the line, when it is written, what comes back, what is refused and what is not changed
  const maa = help.slice(help.indexOf('<h3 id="m-maa">'), help.indexOf('<h3 id=', help.indexOf('<h3 id="m-maa">') + 1));
  assert.doesNotMatch(maa, /is a Sommerwire setting and is not stored in the file/, 'the old sentence is gone');
  for (const re of [/Over real ground the soil and the impedance method travel in a <code>Sommerwire GND: εr, conductivity in mS\/m, method<\/code> line, as Koen’s upstream Sommerwire writes it since its version 1\.14\.0/,
    /<code>sommerfeld<\/code>, <code>complex<\/code> or <code>perfect<\/code>/, /MMANA-GAL keeps no soil in its file and ignores the line\./,
    /not for average ground \(εr 13, 5 mS\/m\) with Sommerfeld, which is what a file without the line opens with, and not for free space or perfect ground, so those files are as they were\./,
    /εr is written as it is, and the conductivity in mS\/m as typed in the Calculate tab; both come back as the same values\./,
    /A conductivity a share link or the MCP server gives in S\/m with no exact decimal value in mS\/m comes back to within one unit in its last binary place\./,
    /there may be one such line, with three fields: εr a number above 0, the conductivity a number 0 or more, and the method, in any letter case; spaces and tabs after the method are ignored\./,
    /Anything else is refused with the line named, where Koen’s Sommerwire puts the average-ground value or Sommerfeld in place of a field it cannot use\./,
    /a comment line that would read as such a line \(text kept by an older version, in a share link\) is left out of the file\./,
    /a soil no file can hold \(an εr not above 0, a conductivity below 0, or one too large to write in mS\/m\) is refused with the value named, and nothing is saved: Sommerwire writes no line it would refuse to read, and no other soil in its place/,
    /Calculate is unchanged\./]) assert.match(maa, re);
});

test('MCP README: export_maa carries the soil line, lists a stale one, refuses what Save .maa refuses; .maa text goes through the format layer over the unchanged codec', () => {
  const loses = flat(mcp.slice(mcp.indexOf('### What `.maa` loses'), mcp.indexOf('### Measured loads')));
  assert.doesNotMatch(loses, /the soil \(`\.maa` keeps no permittivity or conductivity\), the real-ground method/, 'the soil and method are no longer listed as lost');
  for (const re of [/Over real ground the soil and the impedance method travel the same way, in Koen's `Sommerwire GND: εr, conductivity in mS\/m, method` line \(written only when they are not average ground, εr 13 and 5 mS\/m, with Sommerfeld; `\.maa` itself keeps no soil\)\./,
    /A comment line that would read as that line, text kept from before Sommerwire read it, is left out of the file and listed\./,
    /compares the solver input, the soil included/,
    /A real ground no `\.maa` file can hold \(εr not above 0, a conductivity below 0\) is refused with the value named, as \*\*Save \.maa\*\* refuses it, and no text is returned; `validate_model` takes that model as before\./,
    /`\.maa` text goes in and out through the app's own `\.maa` format layer \(`maaFormat` in `index\.html`, loaded with the page's code\), as \*\*Open \.maa\*\* and \*\*Save \.maa\*\* do/,
    /a damaged or second `Sommerwire GND` line is refused with the line named, and it writes `export_maa`\./,
    /The MMANA-GAL codec under it \(`MM\.parseMAA`, `MM\.toMAA` in `engine\.js`\) is unchanged and knows no soil line\./]) assert.match(loses, re);
});
