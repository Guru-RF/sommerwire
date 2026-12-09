// The release documents of the steering readout of the four-port drive study (fourport.js steer(), shown by
// fourport-ui.js; its numerics, controller and browser checks are tests/four-port-steer*.test.js): the README opening
// names it after the byline, which names Koen first, and the releases made since, before the four-port release
// (tests/four-port-docs.test.js); the footer keeps Koen's disclosure first, both collapsed, and its notices, and Joeri's
// list names the readout after the releases made since; What changed has its dated entry after theirs (newest first;
// tests/maa-ground-docs.test.js names the newest release in each); the readout's Help item says how a null is named when its dips
// are close: by one real dip, never a centre or a necessarily deeper side, one side only of a split null, which a very
// small change of a drive voltage or of the elevation can switch, as the bundled drive itself shows from about 45.4°
// to 47.5°. Each says what the readout is and is not: ratios in one azimuth cut at a typed elevation, no dBi, not
// necessarily the 3D peak, the model frame and not a compass bearing, no solve, Calculate's ground approximation,
// simulated; and the numbers they give are the readout's own (SWFourPort.STEER, and steer() on the bundled drive).
// In a window 640 CSS px wide or less the drive and the elevation are shown, not typed: Help, What changed and the
// README say so with the width the page's CSS and fourport-ui.js use (tests/four-port-steer-browser.test.js drives it).
//
// The fork PR of this release does not exist while this is written, and no PR is cited before it does. The follow-up
// after the merge (as #97 was for #96) sets FEATURE_PR to that PR's number, puts
// '[Steering PR #<n>](https://github.com/Guru-RF/sommerwire/pull/<n>) · ' before What changed in the README paragraph,
// the same link (target="_blank" rel="noopener") before What changed in the footer item, and the ledger row of the
// merge (UTC minutes, merge commit) right after #96's. This test then requires exactly that.
// Run from the repository root:  node --test tests/four-port-steer-docs.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evidenceLink, evidenceFileExists } = require('./evidence-links');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const readme = read('README.md'), help = read('help.html'), html = read('index.html'), ledger = read('CONTRIBUTION-HISTORY.md');

const FEATURE_PR = 98;   // the number of this release's fork PR once it exists, never a guess
const PR = FEATURE_PR === null ? null : 'https://github.com/Guru-RF/sommerwire/pull/' + FEATURE_PR;
const EVIDENCE = ['help.html#change-four-port-steer', 'help.html#m-fourport-steer', evidenceLink('tests/four-port-steer.test.js'), evidenceLink('tests/four-port-steer-browser.test.js')];
const LINKS = PR ? [PR].concat(EVIDENCE) : EVIDENCE;
const resolves = href => href === PR || (href.startsWith('help.html#') ? help.includes('id="' + href.slice('help.html#'.length) + '"') : evidenceFileExists(href));
const flat = s => s.replace(/\s+/g, ' ');
const esc = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const fourport = help.slice(help.indexOf('<h3 id="m-fourport">'), help.indexOf('<h3 id=', help.indexOf('<h3 id="m-fourport">') + 1));
const steerItem = fourport.slice(fourport.indexOf('<li id="m-fourport-steer">'), fourport.indexOf('</li>', fourport.indexOf('<li id="m-fourport-steer">')));
const changesEntry = help.slice(help.indexOf('<h3 id="change-four-port-steer">'), help.indexOf('<h3 id="change-four-port">'));
const readmePara = readme.slice(readme.indexOf('Koen\'s solver turns the currents of every solve into the radiation pattern'), readme.indexOf('Koen\'s bundled 40 m four-square feeds its four verticals'));
const footerItem = (() => { const f = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>')), i = f.indexOf('<li>Added a steering readout'); return f.slice(i, f.indexOf('</li>', i)); })();
// no surface claims a deeper side of a split null or a centre
const NO_DEEPER_SIDE = /its deepest dip|the deeper of the two/;

test('the numbers the documents give are the readout’s own rules', () => {
  const ctx = vm.createContext({});
  vm.runInContext(read('fourport.js'), ctx, { filename: 'fourport.js' });
  const S = ctx.SWFourPort.STEER;
  assert.equal(S.el, 24.5, 'starts at 24.5°');
  assert.deepEqual([S.min, S.max], [1, 80], '1° to 80°');
  assert.equal(10 * Math.log10(1 / S.floor), 40, 'a bound below 40 dB');
  assert.deepEqual([S.tieDb, S.flatDb, S.sep], [0.5, 1, 30], 'within 0.5 dB, less than 1 dB all round, at least 30° apart');
  assert.deepEqual([S.half, S.tol], [1, 0.01], 'each peak and dip refined to 0.01°');
  for (const doc of [steerItem, changesEntry]) {
    for (const re of [/1° to 80°/, /24\.5°/, /40 dB/, /0\.5 dB/, /1 dB/, /30°/, /45\.4° to 47\.5°/]) assert.match(doc, re);
  }
});

test('the split-null band Help gives is the readout’s own: the bundled drive names one of two equal dips from about 45.4° to 47.5°', () => {
  // the bundled four-square studied as the page studies it (the construction of tests/four-port-steer.test.js)
  ['engine.js', 'structgen.js', 'hexgen.js', 'efhwgen.js'].forEach(f => require(path.join(ROOT, f)));
  require(path.join(ROOT, 'fourport.js'));
  const { MM } = globalThis, FP = globalThis.SWFourPort, plain = x => JSON.parse(JSON.stringify(x));
  const W = vm.createContext({ performance });
  vm.runInContext(read('fourport.js'), W, { filename: 'fourport.js' });
  vm.runInContext(W.SWFourPort.instrument(read('engine.js')), W, { filename: 'engine.js (instrumented)' });
  const sec = (a, b) => html.slice(html.indexOf(a), html.indexOf(b, html.indexOf(a)));
  const app = vm.createContext({ MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL,
    rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: plain, $: () => ({ appendChild() {} }), document: { createElement: () => ({}) } });
  vm.runInContext(sec('const NF_MODES', '/* ---------------- worker') + '\nglobalThis.__app = { EXAMPLES, normalize, numericModel, clone, S };', app);
  const A = app.__app;
  A.S.model = A.normalize(A.clone(A.EXAMPLES.find(e => e.name.startsWith('4-square'))));
  const model = plain(A.numericModel());
  const V = ['w1b', 'w2b', 'w3b', 'w4b'].map(pos => { const s = model.sources.find(x => x.pos === pos); return FP.phasor(s.mag, s.phase); });
  const s = W.SWFourPort.study(model, 7.1), at = e => FP.steer(s, V, e);
  const named = r => (r.state === 'figures' && Array.isArray(r.nullAz) ? r.nullAz : null);
  assert.equal((named(at(45.3)) || []).length, 2, 'below the band: both dips named (30° apart or more)');
  for (const e of [45.5, 46, 47, 47.5]) {
    const n = named(at(e));
    assert.ok(n && n.length === 1 && Math.abs(n[0] - 225) > 1, 'one side of the split null at ' + e + '°: ' + JSON.stringify(n));
  }
  // above it the two dips have merged into one at 225°, as the line shows it (225.0°); no edge or rounding is asserted
  const top = named(at(47.7));
  assert.ok(top && top.length === 1 && Math.abs(top[0] - 225) < 0.05, 'above the band: one null at 225.0°: ' + JSON.stringify(top));
  // at 46° the cut of a fresh, unmodified solve has two equal dips less than 30° apart, and the line names one of them
  const res = MM.solve(model, 7.1), pat = MM.makePattern(res, model), g = a => pat.gain(46, ((a % 360) + 360) % 360).tot;
  const dips = [];
  for (let i = 0; i < 7200; i++) { const a = i / 20, p = g(a); if (p <= g(a - 0.05) && p < g(a + 0.05)) dips.push({ a, p }); }
  const deep = Math.min(...dips.map(d => d.p)), pair = dips.filter(d => d.p <= deep * 1.01);
  assert.equal(pair.length, 2, 'two nearly equal dips at 46°: ' + JSON.stringify(pair));
  assert.ok(Math.abs(pair[1].a - pair[0].a) < 30 && Math.abs(pair[0].a + pair[1].a - 450) < 0.2, 'less than 30° apart, either side of 225°');
  const n46 = named(at(46));
  assert.ok(pair.some(d => Math.abs(d.a - n46[0]) < 0.1), 'the line names one of the two: ' + n46[0]);
});

test('README: Koen first, then the steering readout after the byline and the releases made since, with its limits and evidence', () => {
  const opening = readme.slice(0, readme.indexOf('## Features'));
  const koen = opening.indexOf('**ON9PK Koen Van den Heuvel**'), joeri = opening.indexOf('**[ON6URE](https://on6ure.be) Joeri Van Dooren**');
  assert.ok(koen > 0 && koen < joeri, 'Koen first in the byline');
  assert.match(opening, /Koen created Sommerwire with Claude Opus 5\.5 in November 2026 and maintains the\s+\[upstream project\]/);
  const byline = opening.indexOf('[Upstream reports and outcomes]');
  const at = opening.indexOf('Koen\'s solver turns the currents of every solve into the radiation pattern'), next = opening.indexOf('Koen\'s bundled 40 m four-square feeds its four verticals');
  assert.ok(byline > 0 && byline < at && at < next, 'right after the byline, before the four-port release (tests/four-port-docs.test.js)');
  assert.match(opening.slice(byline, at), /^\[Upstream reports and outcomes\]\([^)\s]+\)\n\n(?:[^\n]+(?:\n[^\n]+)*\n\n)*$/, 'only whole paragraphs between the byline and the release');
  // releases made since stand between the byline and the steering readout release, newest first, each a paragraph of its
  // own that links its fork PR or What changed entry (tests/maa-ground-docs.test.js names the newest)
  for (const p of opening.slice(byline, at).split('\n\n').slice(1, -1)) assert.match(p, /\]\((?:https:\/\/github\.com\/Guru-RF\/sommerwire\/pull\/\d+|help\.html#change-[a-z0-9-]+)\)/, 'a release made since: ' + p.slice(0, 60));
  const para = opening.slice(at, next), text = flat(para);
  assert.match(text, /^Koen's solver turns the currents of every solve into the radiation pattern that Calculate shows\. Joeri added a \*\*steering readout\*\* to the four-port drive study below/, 'Koen’s solver first');
  for (const re of [/for the same bundled four-square at 7\.1 MHz/, /at an elevation you type from 1° to 80° \(24\.5° to start, where Calculate finds the bundled drive's strongest direction\)/,
    /the azimuth of the strongest direction in that one azimuth cut/, /front-to-back ratio against the opposite azimuth at the same elevation/,
    /the deepest null and its azimuth, without solving again/, /the sum of the study's four unit solutions/, /Koen's unchanged pattern code draws them as Calculate does/,
    /currents over the perfect mirror and real-ground reflection in the pattern, the same approximation as Calculate's marked gain/,
    /ratios within that cut, not a gain: no dBi/, /not necessarily the strongest in 3D/, /model frame \(0° along \+X, counter-clockwise seen from above\), not a compass bearing/,
    /A ratio deeper than 40 dB is given only as a bound/, /a null is named by the direction of a dip at its bottom rather than by a centre/, /simulated, not measured/,
    /the solver, Calculate, every result, saved models and links, the `\?embed=1` presentation and the MCP server are unchanged/]) assert.match(text, re);
  assert.doesNotMatch(text, NO_DEEPER_SIDE);
  assert.doesNotMatch(text, /version \d|\bv\d+\.\d+/i, 'no version');
  const links = [...para.matchAll(/\]\(([^)]+)\)/g)].map(m => m[1]);
  assert.deepEqual(links, LINKS);
  for (const href of links) assert.ok(resolves(href), 'README link resolves: ' + href);
  if (PR) assert.match(para, new RegExp('\\[Steering PR #' + FEATURE_PR + '\\]\\(' + esc(PR) + '\\) ·\\s+\\[What changed\\]\\(help\\.html#change-four-port-steer\\)'));
  else assert.doesNotMatch(para, /pull\/\d|\bPR #\d/, 'no PR is cited before it exists');
  // the study's Features item names it, briefly
  const feature = readme.slice(readme.indexOf('- **Four-port drive study**'), readme.indexOf('- **What changed**'));
  assert.match(flat(feature), /Its steering readout gives, for that drive and an elevation you type, the strongest azimuth of one azimuth cut, the front-to-back and the deepest null, as ratios from the same four solves, with no dBi\./);
  assert.equal(readmePara, para);
});

test('footer: Koen’s disclosure first, both collapsed, notices kept; Joeri’s list names the steering readout after the releases made since', () => {
  const footer = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>'));
  // the opening credit and the licence notices, as they were
  assert.match(footer, /This RF\.Guru edition of Sommerwire was made by <b><a href="https:\/\/www\.qrz\.com\/db\/ON9PK"[^>]*>ON9PK Koen Van den Heuvel<\/a><\/b> and\s+<b><a href="https:\/\/on6ure\.be\/"[^>]*>ON6URE Joeri Van Dooren<\/a><\/b>/);
  assert.match(footer, /Koen created Sommerwire with Claude Opus 5\.5 in November 2026 and maintains the\s+<a href="https:\/\/github\.com\/KoenVdH\/sommerwire"[^>]*>upstream project<\/a>\.\s+Joeri co-developed this edition\./);
  assert.match(footer, /Free software under the <a href="LICENSE">MIT License<\/a>: Copyright \(c\) 2026 ON9PK Koen Van den Heuvel and ON6URE Joeri Van Dooren \(RF\.Guru\)\.\s+Copies published earlier keep the terms they came with \(<a href="help\.html#h-licence">licence notes<\/a>\)\./);
  // the two disclosures, Koen's first, both closed until opened
  assert.deepEqual([...footer.matchAll(/<details([^>]*)>\s*<summary>([^<]*)<\/summary>/g)].map(m => m[1] + m[2]),
    ['ON9PK Koen Van den Heuvel · Original app and upstream maintenance', 'ON6URE Joeri Van Dooren · RF.Guru development and upstream review']);
  // Joeri's: the readout, then the four-port study it belongs to
  const joeri = footer.slice(footer.indexOf('ON6URE Joeri Van Dooren · RF.Guru development'));
  assert.match(joeri, /^ON6URE Joeri Van Dooren · RF\.Guru development and upstream review<\/summary>\s*<h2>Later work in the RF\.Guru edition<\/h2>\s*<ul>\s*<li>/);
  const items = joeri.split('<li>').slice(1).map(x => x.split('</li>')[0]);
  // releases made since stand above the steering readout in Joeri's list, newest first, each with its link
  // (tests/maa-ground-docs.test.js names the newest)
  const s = items.findIndex(x => /^Added a steering readout to the four-port drive study/.test(x));
  assert.ok(s >= 0, 'the steering readout release in Joeri’s list');
  for (const x of items.slice(0, s)) assert.match(x, /<a href="[^"]+" target="_blank" rel="noopener">/, 'a release made since: ' + x.slice(0, 60));
  assert.match(items[s + 1], /^Added an optional four-port drive study/, 'then the four-port release (tests/four-port-docs.test.js)');
  const item = items[s], text = flat(item);
  assert.equal('<li>' + item, footerItem);
  for (const re of [/^Added a steering readout to the four-port drive study of Koen’s bundled 40 m four-square, at 7\.1 MHz as the study:/,
    /at an elevation you type, the azimuth of the strongest direction in that one azimuth cut, the front-to-back ratio against the opposite azimuth at the same elevation and the deepest null, as ratios within the cut, without solving again\./,
    /the sum of the study’s four unit solutions, and the pattern code of Koen’s solver draws them as Calculate does/,
    /over the same perfect mirror with real-ground reflection in the pattern, the same approximation\./,
    /It gives no dBi and no 3D peak, its azimuth is in the model frame, not a compass bearing, and a null is named by the direction of a dip at its bottom, not by a centre\./,
    /simulated, not measured, and the solver and every result are unchanged\./]) assert.match(text, re);
  assert.doesNotMatch(text, NO_DEEPER_SIDE);
  const hrefs = [...item.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(hrefs, LINKS);
  for (const href of hrefs) assert.ok(resolves(href), 'footer link resolves: ' + href);
  for (const a of item.match(/<a [^>]*>/g)) assert.match(a, /^<a href="[^"]+" target="_blank" rel="noopener">$/);
  if (PR) assert.match(item, new RegExp('href="' + esc(PR) + '" target="_blank" rel="noopener">Steering PR #' + FEATURE_PR + '<\\/a> ·\\s+<a href="help\\.html#change-four-port-steer"'));
  else assert.doesNotMatch(item, /pull\/\d|\bPR #\d/, 'no PR is cited before it exists');
  assert.doesNotMatch(item, /version \d/, 'no version');
});

test('Help: Koen first; in What changed the dated steering readout entry follows the releases made since, cites no PR and states the limits', () => {
  assert.match(help, /<p>This RF\.Guru edition of Sommerwire was made by <b>ON9PK Koen Van den Heuvel<\/b> and <b><a href="https:\/\/on6ure\.be"[^>]*>ON6URE<\/a> Joeri Van Dooren<\/b>/);
  const changes = help.slice(help.indexOf('<h2 id="h-changes">'), help.indexOf('<h2 id="h-licence">'));
  // (What changed is newest first: the dated entries of releases made since stand above these, each with a paragraph or a list)
  assert.match(changes, /^<h2 id="h-changes">What changed<\/h2>\n<p>[^\n]*<\/p>\n(?:<h3 id="change-[a-z0-9-]+">\d{4}-\d{2}-\d{2} · [^\n]*<\/h3>\n(?:<p>[^\n]*<\/p>\n|<ul>\n(?:  <li>[^\n]*<\/li>\n)+<\/ul>\n)+\n?)*<h3 id="change-four-port-steer">2026-12-04 · Steering readout in the four-port drive study<\/h3>\n<ul>\n(?:  <li>[^\n]*<\/li>\n){6}<\/ul>\n<h3 id="change-four-port">/);
  const entry = changesEntry;
  for (const re of [/After <b>Run the study<\/b>, the <b>Four-port drive study<\/b> on the Calculate tab has one more line under the total\./,
    /at an elevation you type from 1° to 80° above the horizon \(it starts at 24\.5°, where a normal calculation of the bundled drive finds its strongest direction\)/,
    /the azimuth of the strongest direction in that one azimuth cut, the front-to-back ratio against the opposite azimuth at the same elevation, and the deepest null and its azimuth/,
    /at most once per screen refresh, without solving again and without a message to any worker/,
    /ratios within one cut, not a gain: no dBi and no absolute gain/, /the strongest direction in 3D only when the cut passes through the main lobe/,
    /Azimuth is in the model frame, 0° along \+X and counter-clockwise seen from above, not a compass bearing\./, /given only as “more than 40 dB”/,
    /A null is named by the direction of a dip at its bottom, not by a centre\./,
    /A broad null whose bottom splits into two nearly equal dips less than 30° apart and less than 40 dB deep shows only one of them, even for a symmetric drive, and a very small change of a drive voltage or of the elevation can change which is named: the bundled drive is in this case from about 45\.4° to 47\.5° elevation\./,
    /the sum of the study’s four unit solutions/, /currents over the perfect mirror, real-ground reflection of εr and σ in the pattern/, /It is simulated, not measured\./,
    /only where the study does: the bundled four-square at 7\.1 MHz/, /Nothing is stored in the model, a <code>\.maa<\/code> file or a share link/,
    /a change of the model \(εr and σ included\) or of the frequency clears it/,
    /The solver, Calculate, every result, the <code>\?embed=1<\/code> presentation and the MCP server are unchanged\./, /href="#m-fourport-steer"/,
    /In a window 640 CSS pixels wide or less, such as a phone held upright, the study’s drive, which could be typed at any width until now, and the new elevation are shown but cannot be typed, so no on-screen keyboard opens over the study\./,
    /A wider window, as on a tablet or a computer, has the fields: only the width counts, not the device, so a phone turned sideways, usually wider than 640 pixels, has them too\./,
    /A resize or a rotation keeps the drive, the elevation and the readout as they were, computes nothing again and takes focus off a field\./, /href="#m-fourport-narrow"/]) assert.match(entry, re);
  assert.doesNotMatch(entry, /See<a/, 'a space before every link');
  assert.doesNotMatch(entry, NO_DEEPER_SIDE);
  assert.doesNotMatch(entry, /pull\/\d|\bPR #\d/, 'What changed cites no PR');
  assert.doesNotMatch(entry, /version \d|\bv\d+\.\d+/i, 'no version');
  // the fork readout is not filed under Koen's upstream changes
  const upstream = changes.slice(changes.indexOf('<h3 id="change-upstream-sync">'), changes.indexOf('<h3 id="change-vertx-d">'));
  assert.doesNotMatch(upstream, /steering|azimuth cut/i);
});

test('Help, What changed and the README give the narrow-window rule with the width the page and the card use', () => {
  // one width for the page's phone layout, the card's display-only fields and the documents: 640 CSS px
  const ui = read('fourport-ui.js');
  assert.match(ui, /const NARROW = '\(max-width: 640px\)';/, 'fourport-ui.js reads the width of the page’s phone layout');
  assert.doesNotMatch(ui, /navigator\.(userAgent|platform|maxTouchPoints|userAgentData)|pointer: ?coarse|hover: ?none|ontouchstart/, 'the width alone, never the device');
  assert.match(html, /\n@media \(max-width: 640px\) \{\n[^@]*html:not\(\.embed\) #fourPortCard input:disabled \{/, 'the display-only look is in the phone layout’s media query');
  const item = fourport.slice(fourport.indexOf('<li id="m-fourport-narrow">'), fourport.indexOf('</li>', fourport.indexOf('<li id="m-fourport-narrow">')));
  assert.ok(item.startsWith('<li id="m-fourport-narrow"><b>Narrow windows</b>:'), 'the item What changed and the readout’s item link');
  for (const re of [/in a window 640 CSS pixels wide or less, such as a phone held upright, the drive in the table and the elevation of the steering readout are shown but cannot be typed, and no on-screen keyboard opens over the study\./,
    /Everything else stays: <b>Run the study<\/b>, the table with the drive, the currents and the work, the steering readout \(at 24\.5° after each new study\), the <b>Model’s drive<\/b> button and the raw Y\./,
    /Only the width of the window counts, not the device: a phone turned sideways is usually wider than 640 pixels and has the fields, and a desktop window made that narrow has none\./,
    /the drive, the elevation and the readout stay as they were and nothing is computed again; a field that has focus loses it when the window narrows\./,
    /A value typed in a wider window stays as typed, also when the line refuses it/]) assert.match(item, re);
  assert.match(steerItem, /which you type \(1° to 80° above the horizon; in a narrow window it is shown, not typed: see <a href="#m-fourport-narrow">Narrow windows<\/a>\)\./);
  assert.match(help, /then, in a window wider than 640 CSS pixels, try other drive voltages/);
  const feature = flat(readme.slice(readme.indexOf('- **Four-port drive study**'), readme.indexOf('- **What changed**')));
  assert.match(feature, /In a window 640 CSS px wide or less, such as a phone held upright, the drive and the elevation are shown, not typed\./);
});

test('Help: the readout’s item names a null by a real dip, not a centre or a deeper side, and says how close dips are shown', () => {
  assert.ok(steerItem.startsWith('<li id="m-fourport-steer"><b>Steering readout</b>:'), 'the item the README, footer and What changed link');
  const text = flat(steerItem);
  for (const re of [/Dips within 0\.5 dB of the deepest and at least 30° from it, or also deeper than 40 dB, are named with it: two azimuths, or “several directions”\./,
    /A null is named by the direction of a dip at its bottom, not by a centre\./,
    /Two dips that are both deeper than 40 dB are both named, however close together they are, because their depths are not resolved below 40 dB\./,
    /A broad null whose bottom splits into two nearly equal dips less than 30° apart and less than 40 dB deep is not a tie: the line names only one of the two, so it shows one side of the null, even when the drive is symmetric and neither dip is deeper\./,
    /A very small change of a drive voltage or of the elevation can change which side it names, or whether it names both, with hardly any change in the depth given; the bundled drive is in this case from about 45\.4° to 47\.5° elevation\./,
    /Read the azimuth given as a direction in which the cut is that deep, not as the centre of the null, which the readout does not determine\./,
    /no dBi is given/, /Azimuth is in the model frame, 0° along \+X and counter-clockwise seen from above \(90° is \+Y\): it is not a compass bearing\./]) assert.match(text, re);
  // a reported direction only: nothing claims that the readout finds the centre of a null, a unique null direction or a deeper side
  assert.doesNotMatch(text, /(finds|gives|shows) the centre|unique(ly)? (determined )?(null )?direction/i);
  assert.doesNotMatch(text, NO_DEEPER_SIDE);
});

test('ledger: unchanged until the merge; then the row of the merge follows #96', () => {
  const rows = ledger.split('\n').filter(l => /^\| \d{1,2} \w{3} 2026 \d\d:\d\d \| \[#\d+ /.test(l));
  if (!PR) {
    assert.match(rows[rows.length - 1], /^\| 3 Dec 2026 21:37 \| \[#96 Add an opt-in four-port drive study for the 40 m four-square\]/, 'the latest row is still #96');
    assert.doesNotMatch(ledger, /steering/i, 'no merge is recorded before it happens');
    return;
  }
  const at = rows.findIndex(l => l.includes('[#' + FEATURE_PR + ' '));
  assert.ok(at > 0 && rows[at - 1].includes('[#96 '), 'the row of the merge follows #96');
  assert.match(rows[at], new RegExp('^\\| \\d{1,2} \\w{3} 2026 \\d\\d:\\d\\d \\| \\[#' + FEATURE_PR + ' [^\\]]+\\]\\(' + esc(PR) + '\\) · \\[Merge [0-9a-f]{7}\\]\\(https:\\/\\/github\\.com\\/Guru-RF\\/sommerwire\\/commit\\/[0-9a-f]{40}\\) \\| '));
  assert.match(rows[at], /steering readout/i);
});
