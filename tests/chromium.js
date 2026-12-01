// A tiny headless Chromium driver for layout regressions in a real browser: a static file server for the repository
// and the DevTools protocol over Node's built-in WebSocket. No dependencies. When no Chromium is installed the
// browser tests skip; set SW_CHROMIUM to the binary to choose one, or SW_REQUIRE_CHROMIUM=1 to fail instead of skip.
// launch({ root }) serves another copy of the app; launch().requests lists every path the page asked the server for.
// page({ setup }) runs setup(send) on the new page before it navigates (emulation, a script for every document).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.css': 'text/css', '.webp': 'image/webp', '.ico': 'image/x-icon' };

function findChromium() {
  const c = [process.env.SW_CHROMIUM, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  return c.find(p => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch (e) { return false; } }) || null;
}
const skip = () => findChromium() ? false : (process.env.SW_REQUIRE_CHROMIUM ? false : 'no Chromium found (set SW_CHROMIUM)');

function serve(root = ROOT, requests = []) {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    requests.push({ method: req.method, path: u });
    const f = path.join(root, u === '/' ? 'index.html' : u);
    if (!f.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(f, (err, buf) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(buf);
    });
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

async function launch({ root = ROOT } = {}) {
  const bin = findChromium(); if (!bin) throw new Error('no Chromium found');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-chromium-'));
  const proc = spawn(bin, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check',
    '--disable-gpu', '--disable-extensions', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise((ok, fail) => {
    let err = ''; const t = setTimeout(() => fail(new Error('Chromium did not start: ' + err)), 20000);
    proc.stderr.on('data', d => { err += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(err); if (m) { clearTimeout(t); ok(m[1]); } });
    proc.on('exit', c => { clearTimeout(t); fail(new Error('Chromium exited ' + c + ': ' + err)); });
  });
  const sock = new WebSocket(ws);
  await new Promise((ok, fail) => { sock.onopen = ok; sock.onerror = fail; });
  let id = 0; const wait = new Map(), events = [];
  sock.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && wait.has(d.id)) { const w = wait.get(d.id); wait.delete(d.id); d.error ? w.fail(new Error(d.error.message)) : w.ok(d.result); }
    else if (d.method) events.push(d);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, fail) => { const i = ++id; wait.set(i, { ok, fail }); sock.send(JSON.stringify({ id: i, method, params, sessionId })); });
  const requests = [], srv = await serve(path.resolve(root), requests), base = 'http://127.0.0.1:' + srv.address().port + '/';

  async function page({ width, height, mobile = false, url = '', fresh = false, setup = null }) {
    const { browserContextId } = fresh ? await send('Target.createBrowserContext') : {};
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const p = await attach(targetId, browserContextId);
    await p.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    if (mobile) await p.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    if (setup) await setup(p.send);
    await p.send('Page.navigate', { url: base + url });
    return p;
  }
  async function attach(targetId, browserContextId) {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    await s('Runtime.enable'); await s('Page.enable');
    const evaluate = async (expr) => {
      const r = await s('Runtime.evaluate', { expression: '(async () => (' + expr + '))()', awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('page: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
      return r.result.value;
    };
    const until = async (expr, ms = 30000) => {
      const end = Date.now() + ms;
      for (;;) { if (await evaluate(expr).catch(() => false)) return; if (Date.now() > end) throw new Error('timed out waiting for ' + expr); await new Promise(r => setTimeout(r, 100)); }
    };
    const key = async (k, code, keyCode) => {
      const text = k === 'Enter' ? '\r' : undefined;
      await s('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: k, code, text, unmodifiedText: text, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
      await s('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
    };
    const type = async text => s('Input.insertText', { text });
    const close = () => browserContextId ? send('Target.disposeBrowserContext', { browserContextId }) : send('Target.closeTarget', { targetId });
    // the DevTools events of this page so far (Network.* after Network.enable, for instance)
    const seen = () => events.filter(e => e.sessionId === sessionId);
    return { evaluate, until, key, type, close, send: s, events: seen };
  }
  async function close() {
    try { sock.close(); } catch (e) {}
    proc.kill('SIGKILL'); srv.close();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  }
  return { page, attach, close, base, requests, pid: proc.pid };
}

module.exports = { launch, skip, findChromium };
