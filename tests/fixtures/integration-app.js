/* The app for the integration tests (tests/integration-*.test.js): the browser files as the page loads them, and the
 * page's own model code taken from index.html the way the MCP loader takes it (mcp/src/app.js), so a test works on
 * the junction rule, measured loads, the power account and the convergence check together, as the page has them.
 * Not a test file. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, '..', '..');
// the script tags of index.html, in their order
['engine.js', 'topology.js', 'feednet.js', 'hexgen.js', 'structgen.js', 'efhwgen.js', 'share.js', 'convergence.js', 'convergence-ui.js'].forEach(f => require(path.join(ROOT, f)));
const { MM, SWTopology, SWFeed, SWShare, SWConvergence, SWConvergenceUI, WMStruct } = globalThis;

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i + start.length);
  if (i < 0 || j < 0) throw new Error('index.html no longer has the section "' + start + '"');
  return html.slice(i, j);
}
const plain = v => JSON.parse(JSON.stringify(v));
const ctx = vm.createContext({ MM, WMStruct, SWTopology, SWFeed, hexbeamFromTable: globalThis.hexbeamFromTable, rfGuruEfhwInvL: globalThis.rfGuruEfhwInvL, rfGuruEfoc29: globalThis.rfGuruEfoc29,
  rfGuruEfhwFlatTop: globalThis.rfGuruEfhwFlatTop, clone: o => JSON.parse(JSON.stringify(o)), $: () => ({ appendChild() {} }), document: { createElement: () => ({}) } });
const worker = section('const WORKER_SRC = `', '`;\nlet worker');
vm.runInContext(section('const NF_MODES', '/* ---------------- worker') + worker + '`;\n' + section('// G3TXQ dimension table', "$('#exampleSel').onchange") + section('function maaFile()', 'function downloadMaa') +
  "\nconst PAY = new Function('self', 'MM', WORKER_SRC + '; return { packZ, finish };')({ postMessage() {} }, MM);", ctx, { filename: 'index.html (app sections)' });
const run = (code, m) => { ctx.__m = m === undefined ? undefined : plain(m); return vm.runInContext(code, ctx); };

const EXAMPLES = run('EXAMPLES');
module.exports = {
  ROOT, html, section, plain, MM, SWTopology, SWFeed, SWShare, SWConvergence, SWConvergenceUI,
  EXAMPLES, DEFAULT_EXAMPLE: run('DEFAULT_EXAMPLE'),
  build: ex => plain(run('(ex => ex.build === "hextable" ? hexTableModel(ex.centre, ex.tuned) : ex.maa ? modelFromMAA(ex.maa) : clone(ex))')(ex)),
  normalize: m => plain(run('normalize(__m)', m)),
  // the solver input of a model as the page edits it (radius in mm, cells as text)
  numeric: m => plain(run('S.model = normalize(__m); numericModel()', m)),
  maa: m => plain(run('S.model = normalize(__m); maaFile()', m)).text,
  fromMaa: text => plain(run('modelFromMAA')(text)),
  // the result the page's worker hands to the readout for one solve: impedance, far field and the power account
  result(num, f) { const res = MM.solve(num, f); return { res, out: run('PAY')['finish'](run('PAY')['packZ'](res, num, f), res, num, { cuts: false, grid: false }) }; },
  payloadOf(hash) { const m = /#sw=1\.([a-z])\.(.*)$/.exec(hash), bytes = Buffer.from(m[2], 'base64url'); return JSON.parse((m[1] === 'd' ? zlib.inflateRawSync(bytes) : bytes).toString('utf8')); }
};
