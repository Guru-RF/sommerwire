// RF.Guru edition defaults: RF.Guru is the only theme (no switch, no stored or URL choice), the edition shows no
// version number, and an ordinary visit opens the RF.Guru EFOC29 flat top; share links still win.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html'), help = read('help.html'), readme = read('README.md');
function section(start, end, src = html) {
  const i = src.indexOf(start), j = src.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return src.slice(i, j);
}
const header = section('<header class="top">', '</header>'), footer = section('<footer>', '</footer>');
const boot = section('/* ---------------- boot', '})();\n</script>');

test('one theme: both pages are RF.Guru from the markup, with no theme script, switch or Koen look', () => {
  assert.ok(html.startsWith('<html data-skin="rfguru">\n<meta charset="utf-8">'), 'no doctype added: the app keeps its rendering mode');
  assert.match(help, /^<!doctype html>\n<html lang="en" data-skin="rfguru">/);
  for (const page of [html, help]) {
    assert.match(page, /<link rel="icon" href="brand\/icon-rfguru\.svg" type="image\/svg\+xml">/);
    assert.doesNotMatch(page, /theme\.js|SWTheme|data-skin-btn|skinpick|data-skin="koen"/);
  }
  // "Koen (original)" survives only as history in What changed, never as a control
  assert.doesNotMatch(html, /Koen \(original\)/);
  assert.doesNotMatch(help.replace(section('<h2 id="h-changes">', '<h2 id="h-licence">', help), ''), /Koen \(original\)/);
  assert.equal(fs.existsSync(path.join(ROOT, 'theme.js')), false);
  assert.ok(fs.existsSync(path.join(ROOT, 'brand/icon-rfguru.svg')));
  // the existing RF.Guru palettes are reused unchanged
  assert.match(html, /html:root\[data-skin="rfguru"\] \{[^}]*--bg: #08090c; --panel: #13161d; --ink: #e2e8f0;[^}]*--accent: #ecc34a;[^}]*--cta: #e5a823;/);
  assert.match(help, /html:root\[data-skin="rfguru"\] \{\n  --bg: #08090c; --panel: #13161d; --ink: #e2e8f0;[^}]*--accent: #ecc34a;/);
});

test('the RF.Guru header stays: adapted mark, RF.Guru edition, What changed and the fork on GitHub; Koen\'s header block is gone', () => {
  assert.doesNotMatch(header, /class="brand"|brand-mark|Wire Antenna Modeler/);
  const rf = header.slice(header.indexOf('<div class="brand-rf">'));
  assert.match(rf, /<svg class="rf-mark"/);
  assert.match(rf, /<h1>Sommer<b>wire<\/b><\/h1><span class="rf-sub"><a href="https:\/\/shop\.rf\.guru"[^>]*>RF\.Guru<\/a> edition<\/span><small class="ver"><a href="#h-changes" class="changeslink">What changed<\/a><\/small>/);
  assert.match(header, /<a class="ghlink" href="https:\/\/github\.com\/Guru-RF\/sommerwire" /);
  assert.match(html, /:root\[data-skin="rfguru"\] \.brand-rf \{ display: flex;/);
});

test('a stored legacy theme choice is cleared and nothing reads a theme from storage or the URL', () => {
  assert.match(boot, /if \(!EMBED\) try \{ localStorage\.removeItem\('sw-skin'\); \} catch \(e\) \{/);
  assert.equal((html.match(/sw-skin/g) || []).length, 1, 'only the removal');
  // the only query parameters read are the presentation flag (?embed=1) and the band-pool off switch (?workers=1), never a theme
  const params = [...html.matchAll(/(?:URLSearchParams\(location\.search\)|\.searchParams)\.(?:get|set)\('([^']+)'/g)];
  assert.deepEqual(params.map(m => m[1]), ['embed', 'workers']);
  assert.match(html, /if \(new URLSearchParams\(location\.search\)\.get\('embed'\) === '1'\) document\.documentElement\.classList\.add\('embed'\);/);
  assert.doesNotMatch(html, /dataset\.skin|setAttribute\('data-skin'|\.skin\s*=/);
  // removing the key works where storage is allowed and is silent where it is blocked
  const line = boot.match(/^if \(!EMBED\) try \{ localStorage\.removeItem\('sw-skin'\);.*$/m)[0];
  const store = new Map([['sw-skin', 'koen'], ['wm-tab', 'sweep']]);
  vm.runInNewContext(line, { EMBED: false, localStorage: { removeItem: k => store.delete(k) } });
  assert.deepEqual([...store.keys()], ['wm-tab']);
  assert.doesNotThrow(() => vm.runInNewContext(line, { EMBED: false, localStorage: { removeItem() { throw new Error('SecurityError'); } } }));
  // the presentation (?embed=1) leaves storage alone
  vm.runInNewContext(line, { EMBED: true, localStorage: { removeItem() { throw new Error('touched'); } } });
});

test('main app footer uses the local RF.Guru logo link and app navigation', () => {
  assert.match(footer, /<a class="footer-logo" href="https:\/\/rf\.guru"><img src="brand\/rfguru-logo-gold\.svg" alt="RF\.Guru"/);
  const nav = section('<nav class="footer-links" aria-label="Footer">', '</nav>', footer);
  const links = [...nav.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)]
    .map(([, href, body]) => [body.replace(/<[^>]+>/g, '').trim(), href]);
  assert.deepEqual(links, [
    ['Help', 'help.html'],
    ['What changed', 'help.html#h-changes'],
    ['Issues', 'https://github.com/Guru-RF/sommerwire/issues'],
    ['Shop', 'https://shop.rf.guru/'],
    ['Support', 'https://shop.rf.guru/pages/contact'],
    ['Buy me a coffee', 'https://buymeacoffee.com/on6ure'],
  ]);
  assert.match(footer, /href="https:\/\/rf\.guru\/"[^>]*>RF\.Guru<\/a>/);
  const credits = section('<div class="footer-credits">', '</footer>', html);
  for (const href of ['LICENSE', 'help.html#h-licence']) {
    assert.ok(credits.includes(`href="${href}"`));
  }
  assert.match(credits, /<a href="LICENSE">MIT License<\/a>/);
  assert.doesNotMatch(credits, /Apache|unlicense\.org|LICENSES\//, 'the footer names only the current licence');
  assert.match(html, /footer \{[^}]*width: min\(1088px, calc\(100% - 16px\)\);[^}]*margin: 16px auto 0;[^}]*padding-block: 40px;[^}]*border-top:/);
  assert.match(html, /\.footer-top \{[^}]*justify-content: space-between; gap: 24px;/);
  assert.match(html, /\.footer-links \{[^}]*flex-wrap: wrap;[^}]*justify-content: center; gap: 8px 24px;/);
  assert.match(html, /\.footer-links a \{[^}]*color: #94a3b8;/);
  const creditsStyle = section('footer .footer-credits {', '}', html);
  assert.match(creditsStyle, /margin-bottom: 32px;[^}]*text-align: start; font-size: 12px;/);
  assert.doesNotMatch(creditsStyle, /\b(?:max-)?width:/);
  assert.match(html, /@media \(width < 640px\) \{\s*footer \.footer-top \{ flex-direction: column; align-items: center; text-align: center;/);
  // The footer remains a direct child of .wrap, whose embed rule hides non-view children.
  assert.match(html, /<\/footer>\s*<\/div>\s*<dialog id="saveDlg">/);
  assert.doesNotMatch(help, /class="footer-links"/);
  assert.match(readme, /\*\*App footer\*\*/);
});

test('Buy me a coffee is a plain, focusable link in the header and footer', () => {
  const coffee = /<a class="coffee-link" href="https:\/\/buymeacoffee\.com\/on6ure" target="_blank" rel="noopener noreferrer">(?:<svg[^>]*aria-hidden="true">.*?<\/svg>)?Buy me a coffee<\/a>/;
  assert.match(header, coffee);
  assert.match(footer, coffee);
  assert.equal((html.match(/buymeacoffee\.com/g) || []).length, 2);
  assert.doesNotMatch(header + footer, /<(?:script|iframe)\b/);
  assert.match(html, /\.headnav \{[^}]*flex-wrap: wrap;/);
  assert.match(html, /\.headnav \.coffee-link \{[^}]*background: var\(--panel\); border: 1px solid/);
  assert.match(html, /\.footer-links \.coffee-link \{ color: var\(--accent\);/);
  assert.match(html, /\.coffee-link:focus-visible,[^{]+\{ outline: 2px solid var\(--accent\); outline-offset: 2px;/);
  assert.match(html, /<div class="wrap">\s*<header class="top">/);
  assert.match(html, /html\.embed \.wrap > :not\(#bandRes\)[^{]*:not\(#shareNote\):not\(\[data-panel="view"\]\) \{ display: none !important; \}/);
  assert.match(readme, /\[ON6URE support page\]\(https:\/\/buymeacoffee\.com\/on6ure\)/);
  assert.match(section('<h3>2026-11-28 · RF.Guru app footer', '<h3>2026-11-28 · Callsign plates', help),
    /<a href="https:\/\/buymeacoffee\.com\/on6ure">Buy me a coffee<\/a>/);
});

test('no edition version: no badge, constant or footer version; What changed keeps its dated history', () => {
  assert.doesNotMatch(html, /SW_VERSION|SW_DATE|swVer/);
  assert.doesNotMatch(header, /\bv\d+\.\d+|version \d/i);
  // the footer keeps the historic upstream fix identifier (Koen's v1.1.1) but shows no edition version
  assert.doesNotMatch(footer.replace(/\bv1\.1\.1\b/g, ''), /\bv\d+\.\d+|version \d/i);
  assert.match(footer, /Koen’s v1\.1\.1 fix/);
  const sec = section('<h2 id="h-changes">', '<h2 id="h-licence">', help);
  assert.doesNotMatch(sec, /version \d/i);
  const heads = [...sec.matchAll(/<h3\b[^>]*>([^<]*)<\/h3>/g)].map(m => m[1]);
  // newest first: the dated history as it stood when this was written, and above it each release made since, dated, newest
  // first and no earlier than the newest entry of that history (tests/maa-ground-docs.test.js names the newest)
  const HISTORY = ['2026-12-04 · Steering readout in the four-port drive study', '2026-12-03 · Four-port drive study of the 40 m four-square', '2026-12-03 · Current phase of each source', '2026-12-03 · Solved mesh readouts', 'Koen’s upstream changes and the MIT License', '2026-12-01 · RF.Guru VertX D, 20–10 m', '2026-12-01 · RF.Guru VertX rigid multiband verticals', '2026-12-01 · Band results sooner, in the browser', '2026-12-01 · DX Commander group and presets', '2026-11-30 · Optional mesh convergence check', '2026-11-29 · Measured Z(f) loads and field-validation templates', '2026-11-29 · Power box: where the accepted power goes', '2026-11-29 · Junction report and junctions at wire ends only', '2026-11-29 · EFHW4020 and EFHW20 flat-top presets, 49:1', '2026-11-29 · Hosted MCP server', '2026-11-29 · Monoband EFHW inverted-L presets', '2026-11-29 · EFOC1712 sloper preset', '2026-11-29 · EFOC30 and EFOC1712 flat-top presets', '2026-11-29 · EFOC17 and TermiLoop catalog labels', '2026-11-29 · TermiLoop approximations at 12 m', '2026-11-29 · EFOC17 sloper and inverted L presets', '2026-11-29 · TermiLoop approximation preset', '2026-11-29 · EFOC8 flat-top preset', '2026-11-29 · EFOC29 inverted-U share geometry', '2026-11-29 · Geometry box under the readout', '2026-11-29 · EFOC29 inverted L with the vertical at the feed end', '2026-11-28 · EFOC29 inverted L and inverted U, RF.Guru menu group, top height', '2026-11-28 · RF.Guru logo in the footer', '2026-11-28 · Bands stay in view while editing geometry', '2026-11-28 · Add MCP to your AI agent', '2026-11-28 · EFOC29 geometry, sloper and feed height', '2026-11-28 · RF.Guru app footer', '2026-11-28 · Callsign plates in the header', '2026-11-28 · Phone layout', '2026-11-28 · Embeddable 3D view, tidier band strip', '2026-11-28 · One theme, EFOC29 first', '2026-11-28 · Themes', '2026-11-28 · Model sharing and staged results', '2026-11-27'];
  assert.ok(heads.length >= HISTORY.length, heads.length + ' entries');
  const since = heads.slice(0, heads.length - HISTORY.length);
  assert.deepEqual(heads.slice(since.length), HISTORY);
  for (const h of since) assert.match(h, /^\d{4}-\d{2}-\d{2} · /, 'a release made since, dated: ' + h);
  const dates = since.concat(HISTORY[0]).map(h => h.slice(0, 10));
  for (let k = 1; k < dates.length; k++) assert.ok(dates[k - 1] >= dates[k], 'newest first: ' + dates.join(', '));
  assert.match(sec, /<b>RF\.Guru<\/b> is the only theme/);
  assert.match(sec, /opens the <b>RF\.Guru EFOC29<\/b> example with its eight bands/);
  // the share-link format number is the model encoding, not an edition version, and stays
  assert.match(read('share.js'), /const VERSION = 1, PREFIX = '#sw=';/);
  // What changed is linked from the header and the footer and opens the Help notes
  assert.equal((html.match(/class="changeslink"/g) || []).length, 2);
  assert.match(html, /\$\$\('\.changeslink'\)\.forEach\(a => a\.addEventListener\('click', showChanges\)\)/);
  assert.match(help, /<a href="#h-changes">What changed<\/a>/);
  const ledger = read('CONTRIBUTION-HISTORY.md');
  const proposal = 'https://github.com/Guru-RF/sommerwire/pull/117';
  const open = section('## Open RF.Guru proposals', '## Research on other branches', ledger);
  assert.ok(!open.includes(proposal), '#117 is not an open proposal');
  const merges = section('## Joeri’s RF.Guru edition work', '## Open RF.Guru proposals', ledger)
    .split('\n').filter(line => line.startsWith('| ') && line.includes('[Merge '));
  const recordedPreview = merges.find(line => line.includes('](' + proposal + ')'));
  assert.match(recordedPreview, /^\| 9 Dec 2026 02:23 \| /);
  assert.match(recordedPreview, /commit\/5a1a3495d6a70dd22d570e3017aae7291086c750\)/);
  const preview = section('<h3 id="change-touchstone-preview">', '<h3 id="change-touchstone-v10">', sec);
  assert.deepEqual([...preview.matchAll(/href="(https:\/\/github\.com\/Guru-RF\/sommerwire\/pull\/\d+)"/g)].map(m => m[1]), [proposal]);
  for (const [, pr] of sec.replace(preview, '').matchAll(/href="(https:\/\/github\.com\/Guru-RF\/sommerwire\/pull\/\d+)"/g)) {
    assert.ok(merges.some(line => line.includes('](' + pr + ')')), 'historical release cites a recorded merge: ' + pr);
  }
});

// the app's examples and loadExample(), with the page stubbed
function appSandbox() {
  require(path.join(ROOT, 'engine.js')); require(path.join(ROOT, 'hexgen.js'));
  require(path.join(ROOT, 'structgen.js')); require(path.join(ROOT, 'efhwgen.js'));
  const nodes = {}, log = [];
  const ctx = vm.createContext({
    MM: globalThis.MM, WMStruct: globalThis.WMStruct, hexbeamFromTable: globalThis.hexbeamFromTable,
    rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29, clone: o => JSON.parse(JSON.stringify(o)),
    $: q => (nodes[q] = nodes[q] || { value: 'tot' }), loadModel: m => log.push(m), drawPatterns() {}
  });
  vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + section('// G3TXQ dimension table', "$('#exampleSel').onchange"), ctx);
  return { ctx, nodes, log, run: c => vm.runInContext(c, ctx) };
}

test('Dualband ends with both EFOC1712 layouts and Multiband starts with EFOC29', () => {
  const { ctx, nodes, run } = appSandbox();
  const makeElement = () => ({ children: [], appendChild(child) { this.children.push(child); } });
  ctx.document = { createElement: makeElement };
  nodes['#exampleSel'] = makeElement();
  run(section('const RETIRED_EXAMPLE_ID', '// G3TXQ dimension table'));
  const menuIds = label => nodes['#exampleSel'].children.find(g => g.label === label).children.map(o => o.value);
  assert.deepEqual(menuIds('RF.Guru Dualband'), [25, 26, 36, 42, 44, 45, 49]);
  const options = nodes['#exampleSel'].children.flatMap(g => g.children);
  const sloper = options.find(o => o.value === 45);
  assert.equal(sloper.textContent, 'EFOC1712 end-fed off-centre, 17/12 m, 4:1, sloper, 2.62 m stub');
  assert.equal(new Set(options.map(o => o.value)).size, run('EXAMPLES.length'));
  assert.deepEqual(menuIds('RF.Guru Multiband'), [34, 27, 28, 30, 35, 40, 41, 38, 39]);
  assert.deepEqual(Array.from(run(`[...EXAMPLE_INDEX_BY_ID].filter(([, i]) => EXAMPLES[i].name.startsWith('RF.Guru EFOC29 ')).map(([id]) => id)`)), [27, 28, 30, 34]);
  assert.equal(run('EXAMPLE_INDEX_BY_ID.has(29)'), false);
});

test('an ordinary visit opens the eight-band RF.Guru EFOC29 flat top, exactly as the Examples menu does', () => {
  const { nodes, log, run } = appSandbox();
  const i = run('DEFAULT_EXAMPLE');
  assert.match(run('EXAMPLES[' + i + '].name'), /^RF\.Guru EFOC29 /);
  run('loadExample(DEFAULT_EXAMPLE)');
  const m = JSON.parse(JSON.stringify(log[0]));
  assert.deepEqual(m, JSON.parse(JSON.stringify(Object.assign(globalThis.rfGuruEfoc29(), { pol: 'hv' }))), 'the preset from efhwgen.js, not a copy');
  assert.deepEqual(m.bands, [3.6, 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5]);
  assert.equal(nodes['#polSel'].value, 'hv');
  // the menu and the start use the same loader; the geometry exists once, in efhwgen.js
  const handler = section("$('#exampleSel').onchange", "$('#openBtn').onclick");
  run(section('const RETIRED_EXAMPLE_ID', '// RF.Guru menu labels omit') + handler);
  const target = { value: '27' };
  nodes['#exampleSel'].onchange({ target });
  assert.deepEqual(JSON.parse(JSON.stringify(log[1])), m);
  assert.equal(target.value, '');
  assert.match(boot, /if \(!shared\) loadExample\(DEFAULT_EXAMPLE\);/);
  assert.equal((html.match(/rfGuruEfoc29\(\)/g) || []).length, 1);
});

test('README, Help and the PR checklist describe one theme, the EFOC29 start and no version number', () => {
  assert.match(readme, /\*\*RF\.Guru theme\*\*: the only look of this edition/);
  assert.match(readme, /\*\*Opens on the RF\.Guru EFOC29\*\*/);
  assert.doesNotMatch(readme, /Koen \(original\)|\*\*Themes\*\*|version under the name/);
  assert.match(readme, /<https:\/\/github\.com\/Guru-RF\/sommerwire>/);
  assert.match(readme, /<https:\/\/github\.com\/KoenVdH\/sommerwire>/);
  assert.doesNotMatch(help, /the version you are running/);
  assert.doesNotMatch(read('.github/PULL_REQUEST_TEMPLATE.md'), /SW_VERSION|SW_DATE|Koen \(original\)|footer version/);
});

test('the single theme touches no solver, model or share-link code', () => {
  for (const f of ['engine.js', 'share.js', 'efhwgen.js', 'structgen.js', 'hexgen.js']) assert.doesNotMatch(read(f), /data-skin|SWTheme|sw-skin/);
});
