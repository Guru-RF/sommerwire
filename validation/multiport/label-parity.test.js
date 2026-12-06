// Multiport qualification /3, /4 and /5: the label on the effective inputs (label-fixtures.js PARITY cases, gate I3;
// contact-fixtures.js PARITY cases, gate I4; conductor-fixtures.js PARITY cases, gate I5). A ground-contact label
// is only as good as the model it is read from, so each contact case is carried through every way a model reaches the
// stock solver outside the browser, and the solver's own input is compared with the fixture's:
//   share: the share codec (share.js) and the page's own normalize() and numericModel() (index.html, as the MCP loads them)
//   .maa:  the page's own Save .maa writer (maaFile) and Open .maa reader (modelFromMAA)
//   MCP:   the server's own input schema, resolveSource() and prepare() (mcp/src/core.js) for a model, a share_link and
//          a maa source; prepare().num is exactly what the solve tool hands to MM.solve in its worker
// Chromium Calculate, the ?embed=1 presentation and the real Open .maa file input are in label-parity-browser.test.js.
// The MCP part needs mcp/node_modules (npm --prefix mcp ci): it skips without it, or fails with SW_REQUIRE_MCP=1.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const F = require('./fixtures.js');
const Cmp = require('./compare.js');
const { recorder } = require('./s2-compare.js');
const core = require('./core.js');
const LF = require('./label-fixtures.js');
const CF = require('./contact-fixtures.js');
const CO = require('./conductor-fixtures.js');

const LONG = { timeout: 600000 };
const mcpSkip = fs.existsSync(path.join(F.ROOT, 'mcp', 'node_modules', 'zod')) ? false
  : process.env.SW_REQUIRE_MCP ? false : 'mcp/node_modules is not installed (npm --prefix mcp ci); SW_REQUIRE_MCP=1 makes this a failure';
const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => { o[k] = canon(v[k]); return o; }, {}) : v);
const solverPart = m => { const o = Object.assign({}, m); delete o.name; return JSON.stringify(canon(o)); };
const U1 = c => c.ports.map((_, k) => (k === 0 ? F.drv(1, 0) : F.SHORT));

// the page functions in Node, exactly as the MCP server loads them (mcp/src/app.js: no dependency beyond Node)
let APP = null;
async function pageApp() { if (!APP) APP = (await import(pathToFileURL(path.join(F.ROOT, 'mcp', 'src', 'app.js')).href)).loadApp(); return APP; }
const plain = v => JSON.parse(JSON.stringify(v));

// the candidate's label on an effective numeric model: its sources become the ports they sit at (same order)
function labelOn(c, num, f) {
  const model = Object.assign({}, plain(num), { sources: [] });
  const at = num.sources.map(s => s.pos);
  const ports = c.ports.filter(p => at.includes(p.at)).length === c.ports.length ? c.ports : null;
  if (!ports) return { ok: false, refused: { stage: 'test', code: 'ports', why: 'the effective model has sources at ' + at.join(', ') } };
  return core.solve({ model, f, ports, states: [F.st('Z', ports.map(() => F.SHORT))], opts: Object.assign({ flux: false }, c.opts) });
}
// gid: the gate id of the label version whose cases these are (I3: label-fixtures.js, I4: contact-fixtures.js, I5:
// conductor-fixtures.js)
function parityGates(rec, gid, c, via, num, f, want) {
  const ref = F.stockModel(c, U1(c));
  rec.gate(gid, c.id + ':' + via + ':model', solverPart(num) === solverPart(ref) && f === c.f, { f, same: solverPart(num) === solverPart(ref) }, 'identical',
    'the solver\'s input (name aside) = the fixture\'s stock model, the frequency the fixture\'s');
  const out = labelOn(c, num, f), mine = core.solve({ model: Object.assign({}, c.model, { sources: [] }), f: c.f, ports: c.ports, states: [F.st('Z', c.ports.map(() => F.SHORT))], opts: Object.assign({ flux: false }, c.opts) });
  const lab = o => (o && o.ok ? { qualified: o.qualified, envelope: o.envelope, codes: o.unqualifiedCodes, groundContact: o.groundContact } : o && o.refused);
  rec.gate(gid, c.id + ':' + via + ':label', !!out.ok && JSON.stringify(lab(out)) === JSON.stringify(lab(mine)) && out.qualified === want.qualified &&
    JSON.stringify(out.unqualifiedCodes) === JSON.stringify(want.codes), lab(out), { fixture: lab(mine), want: { qualified: want.qualified, codes: want.codes } },
    'the label on the effective model = the label on the fixture = the label the case requires');
}

// the share codec and the page's own model functions, the page's .maa writer and reader, for the cases of one label version
async function nodeParity(gid, name, cases) {
  const { SWShare, app } = await pageApp();
  const rec = recorder(name);
  for (const lc of cases) {
    const c = lc.input(), page = F.pageModel(c, U1(c));
    // share: encode as the page's Share button does, decode as the page does on load, then the page's own numeric model
    const url = await SWShare.encode({ model: page, calcFreq: c.f, view: {} });
    const back = await SWShare.decode(url.slice(url.indexOf('#')));
    const viaShare = plain(app.numericModel(app.normalize(plain(back.model))));
    parityGates(rec, gid, c, 'share', viaShare, back.calcFreq, lc.want);
    // .maa: the page's Save .maa text of the model, read back by its Open .maa reader (the frequency is the design one)
    const text = app.maaFile(app.normalize(plain(page))).text;
    const opened = app.normalize(plain(app.modelFromMAA(text)));
    parityGates(rec, gid, c, 'maa', plain(app.numericModel(opened)), +opened.freq, lc.want);
  }
  Cmp.write(rec.fixture, rec);
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
}

// the MCP server's own schema, resolveSource() and prepare(), for the cases of one label version
async function mcpParity(gid, name, cases) {
  const M = await import(pathToFileURL(path.join(F.ROOT, 'mcp', 'src', 'core.js')).href);
  const z = createRequire(path.join(F.ROOT, 'mcp', 'package.json'))('zod');
  // the source part of the validate_model and solve tools' input schemas (mcp/src/tools.js), strict as there
  const schema = z.strictObject(Object.assign({}, M.SourceShape, { frequency: M.FreqArg.optional() }));
  const { app } = await pageApp();
  const rec = recorder(name);
  for (const lc of cases) {
    const c = lc.input(), page = F.pageModel(c, U1(c));
    const url = await M.SWShare.encode({ model: page, calcFreq: c.f, view: {} });
    const text = app.maaFile(app.normalize(plain(page))).text;
    const sources = { model: { model: page, frequency: c.f }, share_link: { share_link: M.SHARE_BASE + url.slice(url.indexOf('#')) }, maa: { maa: text } };
    for (const [kind, args] of Object.entries(sources)) {
      const r = await M.resolveSource(schema.parse(args)), p = M.prepare(r);
      rec.gate(gid, c.id + ':mcp-' + kind + ':source', r.source === kind, r.source, kind);
      parityGates(rec, gid, c, 'mcp-' + kind, p.num, r.calcFreq, lc.want);
    }
  }
  Cmp.write(rec.fixture, rec);
  assert.equal(Cmp.failures(rec).length, 0, Cmp.summary(rec));
}

test('/3 labels on effective inputs: share codec and the page\'s own model functions, the page\'s .maa writer and reader', LONG,
  () => nodeParity('I3', 'v3-parity-node', LF.PARITY.map(id => LF.byId(id))));
test('/3 labels on effective inputs: the MCP server\'s schema, resolveSource() and prepare() for model, share_link and maa', Object.assign({ skip: mcpSkip }, LONG),
  () => mcpParity('I3', 'v3-parity-mcp', LF.PARITY.map(id => LF.byId(id))));
test('/4 labels on effective inputs: share codec and the page\'s own model functions, the page\'s .maa writer and reader', LONG,
  () => nodeParity('I4', 'v4-parity-node', CF.PARITY.map(id => CF.byId(id))));
test('/4 labels on effective inputs: the MCP server\'s schema, resolveSource() and prepare() for model, share_link and maa', Object.assign({ skip: mcpSkip }, LONG),
  () => mcpParity('I4', 'v4-parity-mcp', CF.PARITY.map(id => CF.byId(id))));
test('/5 labels on effective inputs: share codec and the page\'s own model functions, the page\'s .maa writer and reader', LONG,
  () => nodeParity('I5', 'v5-parity-node', CO.PARITY.map(id => CO.byId(id))));
test('/5 labels on effective inputs: the MCP server\'s schema, resolveSource() and prepare() for model, share_link and maa', Object.assign({ skip: mcpSkip }, LONG),
  () => mcpParity('I5', 'v5-parity-mcp', CO.PARITY.map(id => CO.byId(id))));
