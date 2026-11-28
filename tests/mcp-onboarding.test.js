'use strict';
// "Add MCP to your AI agent": the header link, the Help section it opens, and the README text that matches it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html'), help = read('help.html'), readme = read('README.md'), mcpReadme = read('mcp/README.md');
function section(start, end, src = html) {
  const i = src.indexOf(start), j = src.indexOf(end, i);
  assert.ok(i >= 0 && j > i, 'section ' + start);
  return src.slice(i, j);
}
const header = section('<header class="top">', '</header>');
const headnav = section('<div class="headnav">', '</div>', header);
const mcp = section('<h2 id="h-mcp">', '<h2 id="h-models">', help);
const text = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');

test('the header has one plain, labelled link to the MCP section of Help, after the other header links', () => {
  const links = [...headnav.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)];
  const i = links.findIndex(([, attrs]) => /class="mcp-link"/.test(attrs));
  assert.equal(i, links.length - 1);
  const [, attrs, body] = links[i];
  assert.match(attrs, /^ class="mcp-link" href="help\.html#h-mcp"$/);
  assert.equal(text(body), 'Add MCP to your AI agent');
  assert.match(body, /^<svg[^>]*aria-hidden="true">/);
  assert.equal((html.match(/class="mcp-link"/g) || []).length, 1);
  // the coffee link and plates are where they were
  assert.match(links[i - 1][1], /class="coffee-link" href="https:\/\/buymeacoffee\.com\/on6ure"/);
  assert.match(links[0][1], /class="plate-link"/);
  assert.match(links[2][1], /class="ghlink"/);
});

test('the link is focusable, touch-sized on phones, hidden in ?embed=1, and opens Help in the app', () => {
  assert.match(html, /\.headnav \.mcp-link:focus-visible \{ outline: 2px solid var\(--accent\)/);
  assert.match(html, /html:not\(\.embed\) \.headnav \.mcp-link,[^{]*\{ min-height: 44px; \}/);
  assert.match(html, /html\.embed \.wrap > :not\(#bandRes\)[^{]*:not\(#shareNote\):not\(\[data-panel="view"\]\) \{ display: none !important; \}/);
  assert.match(html, /<div class="wrap">\s*<header class="top">/);
  const fn = section('async function showMcpHelp(e) {', '\n}\n');
  assert.match(fn, /if \(e\.button \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.shiftKey \|\| e\.altKey\) return;/);
  assert.match(fn, /showTab\('help'\); await loadHelp\(\);/);
  assert.match(fn, /#helpBox #h-mcp/);
  assert.match(html, /\$\$\('\.mcp-link'\)\.forEach\(a => a\.addEventListener\('click', showMcpHelp\)\)/);
});

test('Help: the MCP section is in the contents and inside the part the app loads', () => {
  assert.match(help, /<a href="#h-mcp">Add MCP to your AI agent<\/a>/);
  const doc = section('<main class="helpdoc" id="helpdoc">', '</main>', help);
  assert.ok(doc.includes('<h2 id="h-mcp">Add MCP to your AI agent</h2>'));
  assert.match(doc, /\.helpdoc pre \{[^}]*overflow-x: auto;/);
});

test('Help: local stdio clients versus web apps, without a hosted service or an address to enter', () => {
  const t = text(mcp);
  assert.match(t, /There is no hosted Sommerwire MCP service/);
  assert.match(t, /Claude Code[\s\S]*Yes/);
  assert.match(t, /Claude Desktop app[\s\S]*Yes/);
  assert.match(t, /Claude on the web \(claude\.ai\)[^\n]*No\. Custom connectors there need a remote MCP server/);
  assert.match(t, /OpenAI Codex \(CLI, IDE extension\)[\s\S]*Yes/);
  assert.match(t, /ChatGPT on the web[^\n]*No\. [^\n]*public HTTPS endpoint \(streamable HTTP\)[^\n]*does not connect to localhost/);
  // nothing tells anyone to enter a URL, the site, a tunnel or localhost into a web client
  assert.doesNotMatch(t, /ngrok|cloudflared|https:\/\/sommerwire\.app\/mcp|localhost:\d/);
  assert.doesNotMatch(mcp, /--transport (?:http|sse)|--url /);
});

test('Help: the commands and configs match the MCP README', () => {
  const add = 'mcp add --scope user sommerwire -- node /path/to/sommerwire/mcp/src/server.js';
  assert.ok(mcp.includes('claude ' + add));
  assert.ok(mcpReadme.includes('claude mcp add sommerwire -- node /path/to/sommerwire/mcp/src/server.js'));
  assert.ok(mcpReadme.includes('--scope user'));
  const codex = 'codex mcp add sommerwire -- node /path/to/sommerwire/mcp/src/server.js';
  assert.ok(mcp.includes(codex)); assert.ok(mcpReadme.includes(codex)); assert.ok(readme.includes(codex));
  const toml = '[mcp_servers.sommerwire]\ncommand = "node"\nargs = ["/path/to/sommerwire/mcp/src/server.js"]';
  assert.ok(mcp.includes(toml)); assert.ok(mcpReadme.includes(toml));
  const json = '"sommerwire": { "command": "node", "args": ["/path/to/sommerwire/mcp/src/server.js"] }';
  assert.equal(mcp.split(json).length - 1, 2);   // .mcp.json and claude_desktop_config.json
  assert.ok(mcpReadme.includes(json));
  assert.ok(mcp.includes('claude_desktop_config.json'));
  assert.match(text(mcp), /Node\.js 20 or newer/); assert.match(mcpReadme, /Node\.js 20 or newer/);
  assert.ok(mcp.includes('npm ci'));
});

test('Help: the four read-only tools, simulation not measurement, and a copyable request for exact links', () => {
  const t = text(mcp);
  for (const tool of ['validate_model', 'solve', 'share_link', 'export_maa']) assert.ok(mcp.includes(`<code>${tool}</code>`), tool);
  assert.match(t, /All of them are read-only/);
  assert.match(t, /simulation, not a measurement/);
  const ex = text(section('<h3 id="mcp-example">', '<h3 id="mcp-sources">', help));
  assert.match(ex, /call share_link and give me the exact url it returns,\s+unchanged/);
  assert.match(ex, /simulations, not measurements/);
  // the examples it names exist under those exact names
  const efhw = read('efhwgen.js');
  for (const name of ['RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, flat top', 'RF.Guru EFOC29 end-fed off-centre, 80–10 m, 4:1, sloper']) {
    assert.ok(ex.includes(`"${name}"`), name);
    assert.ok(efhw.includes(`name: '${name}'`), name);
  }
  assert.match(t, /Do not use a sommerwire\.app\/#sw=… link that a chat wrote itself/);
});

test('Help and README cite the official Anthropic and OpenAI pages; What changed has a dated entry', () => {
  const sources = ['https://code.claude.com/docs/en/mcp', 'https://modelcontextprotocol.io/docs/develop/connect-local-servers',
    'https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp',
    'https://developers.openai.com/codex/mcp', 'https://developers.openai.com/apps-sdk/deploy/connect-chatgpt',
    'https://help.openai.com/en/articles/12584461'];
  for (const u of sources) { assert.ok(mcp.includes(`href="${u}"`), u); assert.ok(readme.includes(`(${u})`), u); }
  const changes = section('<h2 id="h-changes">', '<h2 id="h-licence">', help);
  const entry = section('<h3>2026-11-28 · Add MCP to your AI agent</h3>', '</ul>', changes);
  assert.match(entry, /<a href="#h-mcp">/);
  assert.match(entry, /no hosted Sommerwire MCP service/);
  assert.match(entry, /hidden in <code>\?embed=1<\/code>/);
  assert.ok(changes.indexOf('Add MCP to your AI agent') < changes.indexOf('<h3>2026-11-28 · EFOC29 geometry'));
  assert.match(readme, /\*\*Add MCP to your AI agent\*\*/);
  assert.match(readme, /There is no hosted Sommerwire MCP service/);
});
