// The documentation of the measured Z(f) load (load type 3) and of the field-validation workflow says what the code
// does, quotes the figures of the stored controls, and claims no measurement.
const test = require('node:test');
const assert = require('node:assert/strict');
const { evidenceLink } = require('./evidence-links');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
['engine.js', 'share.js', 'feednet.js'].forEach(f => require(path.join(ROOT, f)));
const { SWShare, SWFeed } = globalThis;
const control = require('../validation/feed-network/control.js');

const help = read('help.html'), readme = read('README.md'), mcp = read('mcp/README.md');
const plain = html => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const section = (a, b, s) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); assert.ok(i >= 0 && j > i, 'section ' + a); return s.slice(i, j); };

test('Help: the measured Z(f) table is described with its conventions and its limits', () => {
  assert.match(help, /<a class="sub" href="#m-measured">Measured loads<\/a>/);
  const s = plain(section('<h3 id="m-measured">', '<h3 id="m-ins">', help));
  for (const re of [/frequency in MHz, R and X in Ω/, /an inductive reactance is positive/, /Reference plane\./, /between the two terminals/, /no orientation/, /straight line/, /never extrapolated/,
    /A sweep that leaves the table is not started/, /resonance search stops with the same message/, /R below 0.*refused/, /never repaired/, /not a transformer/, /not a mixed-mode choke/, /Touchstone/, /\.s1p/, /states its units/, /Older copies of the app refuse/, /Nothing checks that the table is right/]) assert.match(s, re);
  assert.ok(s.includes(SWShare.LIMITS.zfRows + ' rows') && SWShare.LIMITS.zfRows === SWFeed.LIMITS.rows, 'the row limit the code has');
  assert.ok(s.includes('0.01 to 10000 MHz') && SWFeed.LIMITS.fMin === 0.01 && SWFeed.LIMITS.fMax === 10000);
  // the Geometry tab names the type and the button; .maa and the limitations say what does and does not travel
  assert.match(plain(section('<h3 id="h-geometry">', '<h3 id="h-editor">', help)), /Measured Z\(f\) table.*Table…/);
  const maa = plain(section('<h3 id="m-maa">', '<h2 id="h-valid">', help));
  assert.match(maa, /Sommerwire ZF:/); assert.match(maa, /ZFPLANE:/); assert.match(maa, /MMANA-GAL gets a fixed R \+ jX/);
  assert.match(plain(section('<h2 id="h-limits">', '<h2 id="h-open">', help)), /A measured Z\(f\) table is a one-port/);
  assert.match(plain(section('<h3 id="mcp-tools">', '<h3 id="mcp-claude-code">', help)), /measured Z\(f\) table.*never extrapolated/);
});

test('Help: the checks quote the stored control figures and say that nothing was measured', () => {
  const sum = control.summary(control.run()), s = plain(section('<h2 id="h-valid">', '<h2 id="h-limits">', help));
  const row = s.slice(s.indexOf('Measured Z(f) load'));
  assert.ok(row.length > 100, 'a row for the measured load');
  assert.ok(sum.identityZ < 1e-12 && sum.identityI < 1e-12 && /10⁻¹²/.test(row), 'the exact identity');
  assert.ok(row.includes((100 * sum.line).toFixed(2) + ' %') && row.includes(control.GATES.lineUpTo + ' MHz'), 'line theory: ' + (100 * sum.line).toFixed(2) + ' %');
  assert.ok(row.includes((100 * sum.lineAbove).toFixed(1) + ' %'), 'the range outside the claim is stated: ' + (100 * sum.lineAbove).toFixed(1) + ' %');
  assert.ok(row.includes(Math.ceil(sum.balance * 1e4) / 100 + ' %'), 'power balance: ' + Math.ceil(sum.balance * 1e4) / 100 + ' %');
  assert.match(row, /No part and no antenna was measured/);
  assert.match(row, /validation\/feed-network/); assert.match(help, /validation\/field/);
});

test('Help: What changed has the entry, and it claims no validated hardware', () => {
  const s = section('<h3 id="change-measured-load">', '<h3 id="change-efhw4020">', help), t = plain(s);
  assert.match(s, /^<h3 id="change-measured-load">2026-11-29 · Measured Z\(f\) loads and field-validation templates<\/h3>/);
  for (const re of [/Measured Z\(f\) table/, /Touchstone/, /never extrapolated/, /Saved links and files open as before/, /Older copies of the app refuse a link that holds a measured table/, /not a transformer and not a mixed-mode choke/,
    /No measurement exists yet/, /templates/, /holdouts/]) assert.match(t, re);
  assert.doesNotMatch(t, /validated against|matches the measurement|confirmed by measurement/i);
});

test('README and the MCP README: files, limits and the same caveats', () => {
  const layout = section('## Repository layout', '## Acknowledgements', readme);
  assert.match(layout, /feednet\.js/); assert.match(layout, /validation\/feed-network\//); assert.match(layout, /validation\/field\//);
  const sec = section('## Measured loads and field validation', '\n## ', readme);
  for (const re of [/load type 3/i, /\[frequency MHz, R Ω, X Ω\]/, /never extrapolated/, /not a transformer/, /not a mixed-mode choke/,
    /No measurement exists in this repository/, /feednet\.js/]) assert.match(sec, re);
  for (const file of ['validation/feed-network/README.md', 'validation/field/README.md', 'validation/feed-network/INTERFACE-PROPOSAL.md'])
    assert.ok(sec.includes('(' + evidenceLink(file) + ')'), file);
  assert.doesNotMatch(sec, /validated against|matches the measurement|confirmed by measurement/i);
  const m = section('### Measured loads', '\n## ', mcp);
  for (const re of [/`type: 3`/, /`zf`/, /`plane`/, /1001 rows/, /never extrapolated/, /no new tool/i, /one-port/, /not a mixed-mode choke/, /`format_loss`/, /48 ?000 JSON values/, /not verified/]) assert.match(m, re);
  assert.match(mcp, /test\/feed-network\.test\.js/);
});
