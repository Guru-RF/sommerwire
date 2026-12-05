#!/usr/bin/env node
// Builds the GitHub Pages artifact of sommerwire.app from one commit: the files listed in .github/pages/manifest.txt,
// read byte for byte from that commit's git tree, never from the working tree, and nothing else.
//
//   node .github/pages/build-artifact.js build <commit> <new output dir> <new inventory file>
//   node .github/pages/build-artifact.js verify-tar <artifact.tar> <inventory file>
//   node .github/pages/build-artifact.js compare <older commit> <newer commit>
//   node .github/pages/build-artifact.js check-rollback <earlier main commit> <main head>
//
// Run it in the repository (git reads the current directory). build refuses, exits 1 and leaves no output when:
// - the commit is not given as a full id, or the manifest is missing, a link, not ASCII with LF line ends, or its
//   paths are not in strictly increasing byte order (so a duplicate is refused);
// - a listed path is not plain (empty, . or .. segments, a backslash, spaces at a segment's ends, characters outside
//   A-Z a-z 0-9 . _ @ + - and inner spaces) or has a .git or .github segment;
// - a listed path is missing, a directory, a symlink or under one, or a submodule;
// - the output already exists, or the inventory is inside it;
// - a page references a file the artifact does not have: src, href and srcset of every listed .html file, and
//   fetch(), new Worker(), importScripts() and `sources || [...]` worker lists in those pages and in the scripts they
//   load; absolute links to sommerwire.app count as the same site.
// The inventory has one "sha256  path" line per file (sha256sum -c checks it inside the output); the sha256 of the
// inventory is the artifact digest. verify-tar checks the archive the upload action made against the inventory.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const MANIFEST = '.github/pages/manifest.txt';
const SITE = /^https?:\/\/sommerwire\.app(?=[/?#]|$)/i;
const SEGMENT = '[A-Za-z0-9._@+-]+(?: [A-Za-z0-9._@+-]+)*';
const PLAIN = new RegExp('^' + SEGMENT + '(?:/' + SEGMENT + ')*$');

class Refusal extends Error {}
const refuse = message => { throw new Refusal(message); };
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const short = c => c.slice(0, 7);
const exists = p => fs.lstatSync(p, { throwIfNoEntry: false });

function git(args, input) {
  const r = spawnSync('git', args, { input, maxBuffer: 1 << 30, env: Object.assign({}, process.env, { GIT_LITERAL_PATHSPECS: '1', LC_ALL: 'C' }) });
  if (r.error) throw r.error;
  return r;
}
function gitOut(args, input) {
  const r = git(args, input);
  if (r.status !== 0) refuse('git ' + args[0] + ' failed: ' + r.stderr.toString().trim());
  return r.stdout;
}
function commitId(c) {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(c || '')) refuse('give a full 40- or 64-character commit id, not ' + JSON.stringify(c));
  const r = git(['cat-file', '-t', c]);
  if (r.status !== 0 || r.stdout.toString().trim() !== 'commit') refuse('not a commit in this repository: ' + c);
  return c;
}

// Every entry of the commit's tree, recursively: path -> { mode, type, oid }. latin1 keeps any path bytes intact.
function treeOf(commit) {
  const tree = new Map();
  for (const rec of gitOut(['ls-tree', '-r', '-z', '--full-tree', commit]).toString('latin1').split('\0')) {
    if (!rec) continue;
    const tab = rec.indexOf('\t'), [mode, type, oid] = rec.slice(0, tab).split(' ');
    tree.set(rec.slice(tab + 1), { mode, type, oid });
  }
  return tree;
}
function readBlobs(oids) {
  const out = gitOut(['cat-file', '--batch'], oids.join('\n') + '\n'), blobs = new Map();
  let at = 0;
  for (const oid of oids) {
    const nl = out.indexOf(10, at), head = out.subarray(at, nl).toString('latin1').split(' ');
    if (head[0] !== oid || head[1] !== 'blob') refuse('cannot read blob ' + oid + ': ' + head.join(' '));
    const size = Number(head[2]), body = out.subarray(nl + 1, nl + 1 + size);
    if (body.length !== size || out[nl + 1 + size] !== 10) refuse('unexpected git cat-file output for ' + oid);
    const id = crypto.createHash(oid.length === 40 ? 'sha1' : 'sha256').update('blob ' + size + '\0').update(body).digest('hex');
    if (id !== oid) refuse('blob ' + oid + ' does not hash to its id');
    blobs.set(oid, body);
    at = nl + 2 + size;
  }
  return blobs;
}

function manifestOf(tree, commit) {
  const m = tree.get(MANIFEST);
  if (!m) refuse('no ' + MANIFEST + ' at ' + short(commit));
  if (m.type !== 'blob' || (m.mode !== '100644' && m.mode !== '100755')) refuse(MANIFEST + ' is not a regular file at ' + short(commit) + ' (mode ' + m.mode + ')');
  const text = readBlobs([m.oid]).get(m.oid).toString('latin1');
  if (text.includes('\r')) refuse(MANIFEST + ' has a carriage return: use LF line ends');
  const control = /[\x00-\x09\x0b-\x1f\x7f]/.exec(text);
  if (control) refuse(MANIFEST + ' has a control character on line ' + text.slice(0, control.index).split('\n').length);
  const high = /[^\x00-\x7f]/.exec(text);
  if (high) refuse(MANIFEST + ' has a non-ASCII byte on line ' + text.slice(0, high.index).split('\n').length);
  if (text !== '' && !text.endsWith('\n')) refuse(MANIFEST + ' must end with a newline');
  const paths = [];
  text.slice(0, -1).split('\n').forEach((line, i) => {
    if (line === '' || line.startsWith('#')) return;
    const where = ' (line ' + (i + 1) + '): ' + line;
    if (!PLAIN.test(line) || line.split('/').some(s => s === '.' || s === '..')) refuse('not a plain relative path' + where);
    if (line.split('/').some(s => /^\.git(?:hub)?$/i.test(s))) refuse('.git and .github are never published' + where);
    const prev = paths[paths.length - 1];
    if (prev !== undefined && line <= prev) refuse(line === prev ? 'duplicate: ' + line : 'out of order (paths must be in strictly increasing byte order, as LC_ALL=C sort): ' + line + ' after ' + prev);
    paths.push(line);
  });
  if (!paths.length) refuse(MANIFEST + ' at ' + short(commit) + ' lists no paths');
  return paths;
}
function entryOf(tree, p, commit) {
  const e = tree.get(p);
  if (!e) {
    const segs = p.split('/');
    for (let k = 1; k < segs.length; k++) {
      const up = tree.get(segs.slice(0, k).join('/'));
      if (up && up.mode === '120000') refuse('listed path is under a symlink: ' + p);
      if (up && up.mode === '160000') refuse('listed path is inside a submodule: ' + p);
    }
    for (const k of tree.keys()) if (k.startsWith(p + '/')) refuse('listed path is a directory: ' + p);
    refuse('listed path is missing at ' + short(commit) + ': ' + p);
  }
  if (e.mode === '120000') refuse('listed path is a symlink: ' + p);
  if (e.mode === '160000') refuse('listed path is a submodule: ' + p);
  if (e.type !== 'blob' || (e.mode !== '100644' && e.mode !== '100755')) refuse('listed path is not a regular file (mode ' + e.mode + '): ' + p);
  return e;
}

// A same-origin reference resolved to an artifact path; null for other origins, fragments and templates.
function resolveRef(baseDir, raw) {
  let u = raw.trim();
  if (!u || u[0] === '#' || u[0] === '?' || /\$\{|\{\{/.test(u)) return null;
  if (SITE.test(u)) u = u.replace(SITE, '') || '/';
  else if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//')) return null;
  u = u.replace(/[?#][\s\S]*$/, '');
  let p;
  try { p = decodeURIComponent(u); } catch (e) { return new Error('is not valid percent-encoding'); }
  const joined = p.startsWith('/') ? p.slice(1) : (baseDir === '.' ? '' : baseDir + '/') + p, segs = [];
  for (const s of joined.split('/')) {
    if (s === '' || s === '.') continue;
    if (s === '..') { if (!segs.length) return new Error('leaves the site root'); segs.pop(); continue; }
    segs.push(s);
  }
  if (!segs.length || /(^|\/)\.{0,2}$/.test(joined)) segs.push('index.html');
  return segs.join('/');
}
function referencesOf(text, isPage) {
  const refs = [], strings = s => [...s.matchAll(/(['"])([^'"]*)\1/g)].map(q => q[2]);
  if (isPage) {
    for (const m of text.matchAll(/\b(src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) refs.push({ kind: m[1].toLowerCase(), ref: m[2] !== undefined ? m[2] : m[3] });
    for (const m of text.matchAll(/\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi))
      for (const c of (m[1] !== undefined ? m[1] : m[2]).split(',')) if (c.trim()) refs.push({ kind: 'srcset', ref: c.trim().split(/\s+/)[0] });
  }
  for (const m of text.matchAll(/\b(?:fetch|new\s+(?:Shared)?Worker)\s*\(\s*(['"])([^'"]*)\1/g)) refs.push({ kind: 'js', ref: m[2] });
  for (const m of text.matchAll(/\bimportScripts\s*\(([^)]*)\)/g)) for (const s of strings(m[1])) refs.push({ kind: 'js', ref: s });
  for (const m of text.matchAll(/\bsources\s*\|\|\s*\[([^\]]*)\]/g)) for (const s of strings(m[1])) refs.push({ kind: 'js', ref: s });
  return refs;
}
function checkReferences(out, listed) {
  const missing = [], scripts = new Map(), read = p => fs.readFileSync(path.join(out, ...p.split('/')), 'utf8');
  let count = 0;
  const scan = (file, baseDir, text, isPage) => {
    for (const { kind, ref } of referencesOf(text, isPage)) {
      const target = resolveRef(baseDir, ref);
      if (target === null) continue;
      count++;
      if (target instanceof Error) missing.push(file + ' -> ' + ref + ' ' + target.message);
      else if (!listed.has(target)) missing.push(file + ' -> ' + target);
      else if (isPage && kind === 'src' && /\.m?js$/i.test(target)) (scripts.get(target) || scripts.set(target, new Set()).get(target)).add(baseDir);
    }
  };
  const pages = [...listed].filter(p => /\.html?$/i.test(p));
  for (const p of pages) scan(p, path.posix.dirname(p), read(p), true);
  for (const [s, bases] of scripts) for (const b of bases) scan(s, b, read(s), false);
  if (missing.length) refuse('page references outside the artifact (list the file in ' + MANIFEST + ' or drop the reference):\n  ' + [...new Set(missing)].join('\n  '));
  return { count, pages: pages.length, scripts: scripts.size };
}

function mkdirInside(root, dir) {
  let d = root;
  for (const s of path.relative(root, dir).split(path.sep).filter(Boolean)) {
    d = path.join(d, s);
    const st = exists(d);
    if (!st) fs.mkdirSync(d);
    else if (!st.isDirectory()) refuse('output path is not a plain directory: ' + d);
  }
}
function checkOutput(out, rows) {
  const files = [], dirs = [];
  (function walk(d, pre) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = pre + e.name;
      if (e.isDirectory()) { dirs.push(rel); walk(path.join(d, e.name), rel + '/'); }
      else if (e.isFile()) files.push(rel);
      else refuse('output has something that is not a plain file or directory: ' + rel);
    }
  })(out, '');
  if (files.sort().join('\n') !== rows.map(r => r.path).join('\n')) refuse('output does not hold exactly the listed files');
  for (const d of dirs) if (!rows.some(r => r.path.startsWith(d + '/'))) refuse('output has an empty directory: ' + d);
  for (const r of rows) if (sha256(fs.readFileSync(path.join(out, ...r.path.split('/')))) !== r.sha256) refuse('output file changed after it was written: ' + r.path);
}

// Build into out (which must not exist); returns the rows, the inventory text and its digest.
function buildInto(commit, out) {
  const tree = treeOf(commit), paths = manifestOf(tree, commit);
  const entries = paths.map(p => [p, entryOf(tree, p, commit)]);
  const blobs = readBlobs([...new Set(entries.map(([, e]) => e.oid))]);
  fs.mkdirSync(out);
  try {
    const rows = [];
    for (const [p, e] of entries) {
      const body = blobs.get(e.oid), dst = path.join(out, ...p.split('/'));
      mkdirInside(out, path.dirname(dst));
      fs.writeFileSync(dst, body, { flag: 'wx', mode: 0o644 });
      rows.push({ path: p, bytes: body.length, sha256: sha256(body) });
    }
    checkOutput(out, rows);
    const refs = checkReferences(out, new Set(paths));
    const inventory = rows.map(r => r.sha256 + '  ' + r.path + '\n').join('');
    return { rows, refs, inventory, digest: sha256(inventory), bytes: rows.reduce((a, r) => a + r.bytes, 0) };
  } catch (e) {
    fs.rmSync(out, { recursive: true, force: true });
    throw e;
  }
}
const describe = (commit, b) => short(commit) + ': ' + b.rows.length + ' files, ' + b.bytes + ' bytes, digest ' + b.digest;

function build(commit, out, inventory) {
  commitId(commit);
  out = path.resolve(out); inventory = path.resolve(inventory);
  if (inventory === out || inventory.startsWith(out + path.sep)) refuse('the inventory must be outside the output directory');
  if (exists(out)) refuse('output already exists: ' + out);
  if (exists(inventory)) refuse('inventory already exists: ' + inventory);
  for (const [what, p] of [['output', out], ['inventory', inventory]]) {
    const st = fs.statSync(path.dirname(p), { throwIfNoEntry: false });
    if (!st || !st.isDirectory()) refuse('the parent of the ' + what + ' must be an existing directory: ' + path.dirname(p));
  }
  const b = buildInto(commit, out);
  try { fs.writeFileSync(inventory, b.inventory, { flag: 'wx' }); } catch (e) { fs.rmSync(out, { recursive: true, force: true }); throw e; }
  console.log('pages artifact of ' + commit + ': ' + b.rows.length + ' files, ' + b.bytes + ' bytes, digest ' + b.digest);
  console.log('page references: ' + b.refs.count + ' same-site references in ' + b.refs.pages + ' pages and ' + b.refs.scripts + ' scripts, all in the artifact');
}

function readInventory(file) {
  const inv = new Map();
  for (const line of fs.readFileSync(file, 'latin1').split('\n')) {
    if (!line) continue;
    const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    if (!m || inv.has(m[2])) refuse('not an inventory line: ' + line);
    inv.set(m[2], m[1]);
  }
  if (!inv.size) refuse('empty inventory: ' + file);
  return inv;
}
const cstr = b => { const z = b.indexOf(0); return (z < 0 ? b : b.subarray(0, z)).toString('utf8'); };
function octal(b) {
  if (b[0] & 0x80) { let v = 0; for (let i = 1; i < b.length; i++) v = v * 256 + b[i]; return v; }
  const s = cstr(b).trim();
  if (!/^[0-7]*$/.test(s)) refuse('bad number field in the archive: ' + JSON.stringify(s));
  return s ? parseInt(s, 8) : 0;
}
function paxPath(data) {
  let at = 0, found = null;
  while (at < data.length) {
    const sp = data.indexOf(32, at), len = Number(data.subarray(at, sp).toString('latin1'));
    if (!(len > 0)) refuse('bad pax header in the archive');
    const rec = data.subarray(sp + 1, at + len - 1).toString('utf8'), eq = rec.indexOf('=');
    if (rec.slice(0, eq) === 'path') found = rec.slice(eq + 1);
    at += len;
  }
  return found;
}
function verifyTar(tarFile, inventoryFile) {
  const inv = readInventory(inventoryFile), buf = fs.readFileSync(tarFile), files = new Map(), dirs = new Set();
  let at = 0, longName = null, pax = null, ended = false;
  while (at + 512 <= buf.length) {
    const h = buf.subarray(at, at + 512);
    if (h.every(b => b === 0)) { ended = true; break; }
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
    if (sum !== octal(h.subarray(148, 156))) refuse('archive header checksum mismatch at byte ' + at);
    const type = h[156] === 0 ? '0' : String.fromCharCode(h[156]), size = octal(h.subarray(124, 136));
    let name = cstr(h.subarray(0, 100));
    if (h.subarray(257, 263).toString('latin1') === 'ustar\0' && h[345]) name = cstr(h.subarray(345, 500)) + '/' + name;
    const data = buf.subarray(at + 512, at + 512 + size);
    if (data.length !== size) refuse('archive is truncated');
    at += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') { longName = cstr(data); continue; }
    if (type === 'x') { pax = paxPath(data); continue; }
    if (type === 'g') continue;
    if (longName !== null) { name = longName; longName = null; }
    if (pax !== null) { name = pax; pax = null; }
    const rel = name.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
    if (type === '5') { if (rel && rel !== '.') dirs.add(rel); continue; }
    if (type === '2') refuse('archive has a symlink member: ' + rel);
    if (type === '1') refuse('archive has a hard-link member: ' + rel);
    if (type !== '0' && type !== '7') refuse('archive has a member of type ' + JSON.stringify(type) + ': ' + rel);
    if (!rel || rel.split('/').some(s => s === '..' || s === '.' || s === '')) refuse('archive has a member that is not a plain path: ' + name);
    if (files.has(rel)) refuse('archive has a duplicate member: ' + rel);
    files.set(rel, sha256(data));
  }
  if (!ended) refuse('archive has no end-of-archive block');
  const problems = [], keys = [...files.keys()];
  const missing = [...inv.keys()].filter(p => !files.has(p)), extra = keys.filter(p => !inv.has(p)).sort();
  const changed = [...inv.keys()].filter(p => files.has(p) && files.get(p) !== inv.get(p));
  if (missing.length) problems.push('missing from the archive: ' + missing.join(', '));
  if (extra.length) problems.push('in the archive but not in the inventory: ' + extra.join(', '));
  if (changed.length) problems.push('bytes differ from the inventory: ' + changed.join(', '));
  for (const d of dirs) if (!keys.some(p => p.startsWith(d + '/'))) problems.push('empty directory in the archive: ' + d);
  if (problems.length) refuse(tarFile + ':\n' + problems.join('\n'));
  console.log('verify-tar ' + tarFile + ': ' + files.size + ' files match the inventory, digest ' + sha256(fs.readFileSync(inventoryFile)));
}

function compare(older, newer) {
  commitId(older); commitId(newer);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-compare-'));
  try {
    const n = buildInto(newer, path.join(tmp, 'new'));
    console.log('artifact ' + describe(newer, n));
    if (!treeOf(older).has(MANIFEST)) { console.log('no manifest at ' + short(older) + ': nothing to compare with (first allowlisted artifact)'); return; }
    let o;
    try { o = buildInto(older, path.join(tmp, 'old')); } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      console.log(short(older) + ' does not build, nothing to compare with: ' + e.message);
      return;
    }
    console.log('before   ' + describe(older, o));
    const a = new Map(o.rows.map(r => [r.path, r.sha256])), b = new Map(n.rows.map(r => [r.path, r.sha256]));
    const added = [...b.keys()].filter(p => !a.has(p)), removed = [...a.keys()].filter(p => !b.has(p));
    const changed = [...b.keys()].filter(p => a.has(p) && a.get(p) !== b.get(p));
    if (!added.length && !removed.length && !changed.length) { console.log('unchanged: the artifact is byte-identical to ' + short(older) + "'s"); return; }
    console.log('changed: ' + added.length + ' added, ' + removed.length + ' removed, ' + changed.length + ' changed (against ' + short(older) + ')');
    for (const p of added) console.log('+ ' + p);
    for (const p of removed) console.log('- ' + p);
    for (const p of changed) console.log('~ ' + p);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function checkRollback(target, head) {
  commitId(target); commitId(head);
  const chain = gitOut(['rev-list', '--first-parent', head]).toString('latin1').split('\n');
  const back = chain.indexOf(target);
  if (back < 0) refuse(short(target) + ' is not on the first-parent history of ' + short(head) + ': roll back only to a commit main pointed at');
  if (!treeOf(target).has(MANIFEST)) refuse(short(target) + ' has no ' + MANIFEST + ': it predates the allowlisted artifact');
  console.log('rollback target ' + target + ': on the first-parent history of ' + short(head) + ', ' + back + ' first-parent commit' + (back === 1 ? '' : 's') + ' back, with a manifest');
}

function main(argv) {
  if (Number(process.versions.node.split('.')[0]) < 18) refuse('needs Node.js 18 or later, found ' + process.version);
  const [cmd, ...a] = argv;
  if (cmd === 'build' && a.length === 3) return build(...a);
  if (cmd === 'verify-tar' && a.length === 2) return verifyTar(...a);
  if (cmd === 'compare' && a.length === 2) return compare(...a);
  if (cmd === 'check-rollback' && a.length === 2) return checkRollback(...a);
  refuse('usage: build <commit> <output dir> <inventory> | verify-tar <archive> <inventory> | compare <older> <newer> | check-rollback <commit> <main head>');
}
try { main(process.argv.slice(2)); } catch (e) {
  if (!(e instanceof Refusal)) throw e;
  console.error('build-artifact: ' + e.message);
  process.exitCode = 1;
}
