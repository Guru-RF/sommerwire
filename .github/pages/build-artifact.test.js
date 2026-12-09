// Tests of build-artifact.js on small throwaway git repositories: node --test .github/pages/
// No network and no browser. Needs git and GNU tar, as on the ubuntu-24.04 runner.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync, execFileSync } = require('node:child_process');

const BUILDER = path.join(__dirname, 'build-artifact.js');
const ENV = Object.assign({}, process.env, {
  GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', LC_ALL: 'C',
  GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
});
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pages-artifact-'));
const git = (cwd, ...a) => execFileSync('git', a, { cwd, env: ENV, encoding: 'utf8' }).trim();
const run = (cwd, ...a) => spawnSync(process.execPath, [BUILDER, ...a], { cwd, env: ENV, encoding: 'utf8' });
const walk = (d, pre = '') => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name), pre + e.name + '/') : [pre + e.name])).sort();

test('the published manifest reserves repository evidence for the source links', () => {
  const paths = fs.readFileSync(path.join(__dirname, 'manifest.txt'), 'utf8').split('\n');
  assert.deepEqual(paths.filter(p => /^(?:tests|mcp\/test|validation)\//.test(p)), []);
  assert.ok(paths.includes('LICENSE'));
});

// The shapes the real site has: scripts, fetch() and worker sources, links with fragments and queries, a space in a
// name, root dot-files, an executable, a validation folder listed by the fixture, and tracked files that are not listed.
const SITE = {
  'index.html': '<link rel="icon" href="brand/icon.svg"><script src="engine.js"></script><script src="ui.js"></script>\n' +
    '<a href="help.html#x">Help</a> <a href="./">Home</a> <a href="docs/A%20b.md?x=1">doc</a> <a href=\'help.html\'>h</a>\n' +
    '<a href="https://example.com/x">ext</a> <a href="#top">top</a> <a href="mailto:a@example.invalid">m</a> <a href="//cdn.example/x.js">c</a>\n' +
    '<script>fetch(\'engine.js\'); const u = `${base}/x`; el.innerHTML = `<a href="${link}">`; </script>\n',
  'help.html': '<link rel="icon" href="brand/icon.svg"><a href="index.html">app</a> <a href="https://sommerwire.app/help.html#m">self</a>\n',
  'engine.js': 'var engine = 1;\n',
  'ui.js': "function sources(env) { return env.sources || ['engine.js', 'study.js']; }\n",
  'study.js': 'var study = 1;\n',
  'brand/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>\n',
  'docs/A b.md': '# doc\n',
  'CNAME': 'sommerwire.app',
  '.nojekyll': '',
  '.gitignore': 'node_modules/\n',
  'tool.sh': '#!/bin/sh\necho hi\n',
  'validation/old/README.md': 'served today\n',
  'notes/unlisted.md': 'tracked, never listed\n',
  '.github/PULL_REQUEST_TEMPLATE.md': 'template\n',
};
const LISTED = ['.gitignore', '.nojekyll', 'CNAME', 'brand/icon.svg', 'docs/A b.md', 'engine.js', 'help.html', 'index.html', 'study.js', 'tool.sh', 'ui.js', 'validation/old/README.md'];
const MANIFEST = lines => '# Published files, one per line.\n\n' + lines.join('\n') + '\n';

function write(dir, files) {
  for (const [p, c] of Object.entries(files)) {
    const f = path.join(dir, p);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, c);
  }
}
// a fresh repository with SITE (plus overrides) and the manifest, committed once; returns { dir, commit }
function repo({ files = {}, manifest = MANIFEST(LISTED), drop = [] } = {}) {
  const dir = tmp();
  git(dir, 'init', '-q', '-b', 'main');
  const all = Object.assign({}, SITE, files);
  for (const p of drop) delete all[p];
  write(dir, all);
  if (manifest !== null) write(dir, { '.github/pages/manifest.txt': manifest });
  fs.chmodSync(path.join(dir, 'tool.sh'), 0o755);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'site');
  return { dir, commit: git(dir, 'rev-parse', 'HEAD') };
}
function commitAll(dir, msg) { git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', msg); return git(dir, 'rev-parse', 'HEAD'); }
function build(r, commit = r.commit) {
  const o = tmp(), out = path.join(o, 'site'), inv = path.join(o, 'inventory.sha256');
  const p = run(r.dir, 'build', commit, out, inv);
  return { p, out, inv, digest: (/digest ([0-9a-f]{64})/.exec(p.stdout) || [])[1] };
}
const expectInventory = files => files.map(f => sha256(SITE[f]) + '  ' + f + '\n').join('');

test('build: exactly the listed files, byte for byte from the commit, with a sha256sum inventory and its digest', () => {
  const r = repo(), b = build(r);
  assert.equal(b.p.status, 0, b.p.stderr);
  assert.deepEqual(walk(b.out), LISTED);
  for (const f of LISTED) assert.equal(fs.readFileSync(path.join(b.out, f), 'utf8'), SITE[f], f);
  const inv = fs.readFileSync(b.inv, 'utf8');
  assert.equal(inv, expectInventory(LISTED));
  assert.equal(b.digest, sha256(inv));
  assert.match(b.p.stdout, new RegExp(LISTED.length + ' files'));
  for (const f of ['notes/unlisted.md', '.github/PULL_REQUEST_TEMPLATE.md', '.github/pages/manifest.txt']) assert.ok(!fs.existsSync(path.join(b.out, f)), f);
  for (const f of walk(b.out)) assert.ok(!fs.lstatSync(path.join(b.out, f)).isSymbolicLink());
});

test('build: the working tree is never read (modified, untracked and deleted files leave the artifact unchanged)', () => {
  const r = repo(), clean = build(r);
  fs.writeFileSync(path.join(r.dir, 'engine.js'), 'tampered\n');
  fs.rmSync(path.join(r.dir, 'study.js'));
  write(r.dir, { 'extra.js': 'untracked\n', 'validation/new/README.md': 'untracked\n' });
  fs.writeFileSync(path.join(r.dir, '.github/pages/manifest.txt'), MANIFEST(LISTED.concat('zzz-untracked.js')));
  const dirty = build(r);
  assert.equal(dirty.p.status, 0, dirty.p.stderr);
  assert.equal(dirty.digest, clean.digest);
  assert.equal(fs.readFileSync(path.join(dirty.out, 'engine.js'), 'utf8'), SITE['engine.js']);
});

test('build: tracked additions that are not listed (new validation folders) leave the artifact byte-identical', () => {
  const r = repo(), before = build(r);
  write(r.dir, { 'validation/multiport/README.md': 's2\n', 'validation/multiport/core.js': 's2\n', 'validation/close-wire-regression/replay.js': 'cw\n' });
  const c2 = commitAll(r.dir, 'validation only');
  const after = build(r, c2);
  assert.equal(after.p.status, 0, after.p.stderr);
  assert.equal(after.digest, before.digest);
  assert.deepEqual(walk(after.out), LISTED);
});

const BAD = [
  ['a duplicate', LISTED.concat().sort().flatMap(f => (f === 'engine.js' ? [f, f] : [f])), /duplicate: engine\.js/],
  ['lines out of byte order', ['CNAME', '.nojekyll'].concat(LISTED.filter(f => f !== 'CNAME' && f !== '.nojekyll')), /out of order/],
  ['a parent reference', ['../engine.js'], /not a plain relative path \(line 3\): \.\.\/engine\.js/],
  ['an absolute path', ['/engine.js'], /not a plain relative path/],
  ['a dot segment', ['./engine.js'], /not a plain relative path/],
  ['an empty segment', ['brand//icon.svg'], /not a plain relative path/],
  ['a trailing slash', ['brand/'], /not a plain relative path/],
  ['a backslash', ['brand\\icon.svg'], /not a plain relative path/],
  ['a trailing space', ['engine.js '], /not a plain relative path/],
  ['a tab', ['engine.js\t'], /control character/],
  ['a non-ASCII name', ['é.js'], /non-ASCII/],
  ['a .git path', ['.git/config'], /\.git and \.github are never published/],
  ['a .github path', ['.github/PULL_REQUEST_TEMPLATE.md'], /\.git and \.github are never published/],
  ['a .GitHub path', ['.GitHub/x.md'], /\.git and \.github are never published/],
  ['a missing file', LISTED.concat('zz-missing.js'), /missing at [0-9a-f]{7}.*zz-missing\.js/],
  ['a directory', ['brand'], /is a directory: brand/],
];
for (const [name, lines, re] of BAD) {
  test('build refuses a manifest with ' + name + ' and leaves no output', () => {
    const r = repo({ manifest: MANIFEST(lines) }), b = build(r);
    assert.equal(b.p.status, 1, b.p.stdout);
    assert.match(b.p.stderr, re);
    assert.ok(!fs.existsSync(b.out), 'output left behind');
    assert.ok(!fs.existsSync(b.inv), 'inventory left behind');
  });
}
for (const [name, text, re] of [
  ['CRLF line ends', MANIFEST(LISTED).replace(/\n/g, '\r\n'), /carriage return/],
  ['no final newline', MANIFEST(LISTED).slice(0, -1), /end with a newline/],
  ['no paths', '# nothing\n', /no paths/],
  ['an empty file', '', /no paths/],
]) {
  test('build refuses a manifest with ' + name, () => {
    const r = repo({ manifest: text }), b = build(r);
    assert.equal(b.p.status, 1, b.p.stdout);
    assert.match(b.p.stderr, re);
    assert.ok(!fs.existsSync(b.out));
  });
}

test('build refuses a listed symlink, a path under a symlinked folder, a submodule, and a missing or linked manifest', () => {
  const r = repo(), M = '.github/pages/manifest.txt';
  const commitPaths = (msg, ...paths) => { git(r.dir, 'add', '--', ...paths); git(r.dir, 'commit', '-q', '-m', msg); return git(r.dir, 'rev-parse', 'HEAD'); };
  fs.symlinkSync('engine.js', path.join(r.dir, 'link.js'));
  fs.symlinkSync('brand', path.join(r.dir, 'lnk'));
  git(r.dir, 'update-index', '--add', '--cacheinfo', '160000,' + r.commit + ',sub');
  commitPaths('links', 'link.js', 'lnk');
  assert.match(git(r.dir, 'ls-tree', 'HEAD', '--', 'link.js', 'lnk', 'sub'), /^120000 blob .*\tlink\.js\n120000 blob .*\tlnk\n160000 commit .*\tsub$/);
  for (const [entry, re] of [['link.js', /is a symlink: link\.js/], ['lnk/icon.svg', /under a symlink: lnk\/icon\.svg/], ['sub', /is a submodule: sub/]]) {
    fs.writeFileSync(path.join(r.dir, M), MANIFEST(LISTED.concat(entry).sort()));
    const b = build(r, commitPaths(entry, M));
    assert.equal(b.p.status, 1, entry + ': ' + b.p.stdout);
    assert.match(b.p.stderr, re);
    assert.ok(!fs.existsSync(b.out));
  }
  const none = repo({ manifest: null }), b1 = build(none);
  assert.equal(b1.p.status, 1);
  assert.match(b1.p.stderr, /no \.github\/pages\/manifest\.txt at/);
  fs.writeFileSync(path.join(r.dir, 'real-manifest.txt'), MANIFEST(LISTED));
  fs.rmSync(path.join(r.dir, M));
  fs.symlinkSync('../../real-manifest.txt', path.join(r.dir, M));
  const b2 = build(r, commitPaths('linked manifest', M, 'real-manifest.txt'));
  assert.equal(b2.p.status, 1);
  assert.match(b2.p.stderr, /manifest\.txt is not a regular file/);
});

test('build refuses an unsafe commit, output or inventory argument', () => {
  const r = repo(), o = tmp();
  const exists = path.join(o, 'exists'); fs.mkdirSync(exists);
  const linked = path.join(o, 'linked'); fs.symlinkSync(exists, linked);
  for (const [args, re] of [
    [['build', 'HEAD', path.join(o, 's1'), path.join(o, 'i1')], /full 40- or 64-character commit id/],
    [['build', '0'.repeat(40), path.join(o, 's2'), path.join(o, 'i2')], /not a commit/],
    [['build', r.commit, exists, path.join(o, 'i3')], /output already exists/],
    [['build', r.commit, linked, path.join(o, 'i4')], /output already exists/],
    [['build', r.commit, path.join(o, 's5'), path.join(o, 's5', 'inventory.sha256')], /inventory must be outside the output/],
    [['build', r.commit, path.join(o, 'no', 'parent'), path.join(o, 'i6')], /parent of the output/],
    [['build', r.commit, path.join(o, 's7'), path.join(exists)], /inventory already exists/],
    [['nonsense'], /usage/],
  ]) {
    const p = run(r.dir, ...args);
    assert.equal(p.status, 1, args.join(' ') + ': ' + p.stdout);
    assert.match(p.stderr, re, args.join(' '));
  }
  assert.deepEqual(fs.readdirSync(exists), []);
});

test('build refuses link and asset regressions: every same-origin page reference must be in the artifact', () => {
  for (const [name, opts, re] of [
    ['a script loaded by index.html', { manifest: MANIFEST(LISTED.filter(f => f !== 'engine.js')) }, /index\.html -> engine\.js/],
    ['a worker source named in a page script', { manifest: MANIFEST(LISTED.filter(f => f !== 'study.js')) }, /ui\.js -> study\.js/],
    ['a linked document (percent-encoded, with a query)', { manifest: MANIFEST(LISTED.filter(f => f !== 'docs/A b.md')) }, /index\.html -> docs\/A b\.md/],
    ['a new image that is tracked but not listed', { files: { 'index.html': SITE['index.html'] + '<img src="new.png">\n', 'new.png': 'png' } }, /index\.html -> new\.png/],
    ['a fetch() of an unlisted file', { files: { 'help.html': SITE['help.html'] + "<script>fetch('notes/unlisted.md')</script>\n" } }, /help\.html -> notes\/unlisted\.md/],
    ['an absolute link to this site', { files: { 'help.html': SITE['help.html'] + '<a href="https://sommerwire.app/notes/unlisted.md">x</a>\n' } }, /help\.html -> notes\/unlisted\.md/],
    ['a link that climbs above the site root', { files: { 'help.html': SITE['help.html'] + '<a href="../outside.html">x</a>\n' } }, /help\.html -> \.\.\/outside\.html leaves the site root/],
  ]) {
    const b = build(repo(opts));
    assert.equal(b.p.status, 1, name + ': ' + b.p.stdout);
    assert.match(b.p.stderr, re, name);
    assert.ok(!fs.existsSync(b.out), name);
  }
});

test('verify-tar: the upload action\'s archive (hidden files included) matches; dropped, extra, changed or linked members do not', () => {
  const r = repo(), b = build(r), o = tmp();
  const tar = (name, dir, extra = []) => { const f = path.join(o, name); execFileSync('tar', ['--dereference', '--hard-dereference', '--directory', dir, '-cf', f, '--exclude=.git', '--exclude=.github', ...extra, '.']); return f; };
  const ok = run(r.dir, 'verify-tar', tar('ok.tar', b.out), b.inv);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, new RegExp(LISTED.length + ' files match'));
  const hidden = run(r.dir, 'verify-tar', tar('hidden.tar', b.out, ['--exclude=.[^/]*']), b.inv);
  assert.equal(hidden.status, 1);
  assert.match(hidden.stderr, /missing from the archive: \.gitignore, \.nojekyll$/m);
  const extraDir = path.join(o, 'extra'); fs.cpSync(b.out, extraDir, { recursive: true }); fs.writeFileSync(path.join(extraDir, 'validation', 'old', 'new.js'), 'x');
  const extra = run(r.dir, 'verify-tar', tar('extra.tar', extraDir), b.inv);
  assert.equal(extra.status, 1);
  assert.match(extra.stderr, /not in the inventory: validation\/old\/new\.js/);
  const changedDir = path.join(o, 'changed'); fs.cpSync(b.out, changedDir, { recursive: true }); fs.writeFileSync(path.join(changedDir, 'engine.js'), 'var engine = 2;\n');
  const changed = run(r.dir, 'verify-tar', tar('changed.tar', changedDir), b.inv);
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /bytes differ from the inventory: engine\.js/);
  const linkDir = path.join(o, 'link'); fs.cpSync(b.out, linkDir, { recursive: true }); fs.rmSync(path.join(linkDir, 'study.js')); fs.symlinkSync('engine.js', path.join(linkDir, 'study.js'));
  const linkTar = path.join(o, 'link.tar'); execFileSync('tar', ['--directory', linkDir, '-cf', linkTar, '.']);
  const linked = run(r.dir, 'verify-tar', linkTar, b.inv);
  assert.equal(linked.status, 1);
  assert.match(linked.stderr, /symlink member: study\.js/);
});

test('compare: names the files a commit adds, removes or changes in the artifact, and says when nothing changed', () => {
  const r = repo({ manifest: null }), c0 = r.commit;
  write(r.dir, { '.github/pages/manifest.txt': MANIFEST(LISTED) });
  const c1 = commitAll(r.dir, 'manifest');
  write(r.dir, { 'validation/multiport/README.md': 's2\n' });
  const c2 = commitAll(r.dir, 'validation only');
  write(r.dir, { 'index.html': SITE['index.html'] + '<!-- edit -->\n', '.github/pages/manifest.txt': MANIFEST(LISTED.filter(f => f !== 'tool.sh').concat('notes/unlisted.md').sort()) });
  const c3 = commitAll(r.dir, 'edit');
  const same = run(r.dir, 'compare', c1, c2);
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.stdout, /unchanged: the artifact is byte-identical/);
  const diff = run(r.dir, 'compare', c2, c3);
  assert.equal(diff.status, 0, diff.stderr);
  assert.match(diff.stdout, /changed: 1 added, 1 removed, 1 changed/);
  assert.match(diff.stdout, /^\+ notes\/unlisted\.md$/m);
  assert.match(diff.stdout, /^- tool\.sh$/m);
  assert.match(diff.stdout, /^~ index\.html$/m);
  const first = run(r.dir, 'compare', c0, c1);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /no manifest at [0-9a-f]{7}/);
});

test('check-rollback: only an earlier first-parent main commit that has the manifest', () => {
  const r = repo({ manifest: null }), c0 = r.commit;
  write(r.dir, { '.github/pages/manifest.txt': MANIFEST(LISTED) });
  const c1 = commitAll(r.dir, 'manifest');
  git(r.dir, 'checkout', '-q', '-b', 'side');
  write(r.dir, { 'notes/side.md': 'side\n' });
  const side = commitAll(r.dir, 'side');
  git(r.dir, 'checkout', '-q', 'main');
  git(r.dir, 'merge', '-q', '--no-ff', '-m', 'merge side', 'side');
  const c2 = git(r.dir, 'rev-parse', 'HEAD');
  const ok = run(r.dir, 'check-rollback', c1, c2);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, 'rollback target ' + c1 + ': on the first-parent history of ' + c2.slice(0, 7) + ', 1 first-parent commit back, with a manifest\n');
  for (const [t, h, re] of [[c0, c2, /has no \.github\/pages\/manifest\.txt/], [side, c2, /not on the first-parent history/], [c2, c1, /not on the first-parent history/], ['main', c2, /full 40- or 64-character commit id/]]) {
    const p = run(r.dir, 'check-rollback', t, h);
    assert.equal(p.status, 1, t + ' ' + p.stdout);
    assert.match(p.stderr, re);
  }
});
