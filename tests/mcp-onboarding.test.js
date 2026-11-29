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

const ENDPOINT = 'https://mcp.sommerwire.app/mcp';
const readmeMcp = section('## MCP server\n', '\n## RF.Guru EFHW inverted-L examples', readme);
const hostedReadme = section('## Hosted server\n', '\n## Worked example', mcpReadme);

test('Help leads with the hosted endpoint as copyable code, never as a link to open', () => {
  const first = section('<h2 id="h-mcp">', '<h3 id="mcp-where">', help);
  assert.ok(first.indexOf('<h3 id="mcp-hosted">') < first.indexOf('<h3 id="mcp-limits">'));
  assert.ok(first.includes(`<pre class="mcp-endpoint"><code>${ENDPOINT}</code></pre>`));
  assert.ok(mcp.indexOf('id="mcp-hosted"') < mcp.indexOf('id="mcp-local"'), 'hosted before local stdio');
  const t = text(first);
  assert.match(t, /Streamable HTTP/);
  assert.match(t, /no login, account or key/);
  assert.match(t, /not a web page\. A browser that opens it gets an error/);
  // the endpoint is never a clickable link: GET /mcp is an HTTP 405, not a page
  for (const [name, src] of [['index.html', html], ['help.html', help]]) {
    assert.doesNotMatch(src, /href="https:\/\/mcp\.sommerwire\.app/, name);
  }
  for (const [name, src] of [['README.md', readme], ['mcp/README.md', mcpReadme], ['RUNBOOK.md', read('deploy/cloudrun/RUNBOOK.md')]]) {
    assert.doesNotMatch(src, /\]\(https:\/\/mcp\.sommerwire\.app|<https:\/\/mcp\.sommerwire\.app/, name);
  }
  assert.match(readmeMcp, /a\s+browser GET gets HTTP 405/);
  assert.ok(readmeMcp.includes('**Hosted:** `' + ENDPOINT + '`, Streamable HTTP, no login.'));
  assert.ok(mcpReadme.includes('- **Hosted:** `' + ENDPOINT + '`, Streamable HTTP, no login.'));
});

test('Help: hosted privacy and public limits match the server code', () => {
  const t = text(mcp);
  const privacy = text(section('<div class="box warn" id="mcp-privacy">', '</div>', help));
  assert.match(privacy, /whole model, any \.maa text and any share link/);
  assert.match(privacy, /keeps no copy, does not log request contents and fetches no links/);
  assert.match(privacy, /Your AI provider also sees the tool calls and results/);
  assert.match(privacy, /Do not send models you want to keep private\. Use local stdio/);
  const budget = read('mcp/src/http-budget.js'), server = read('mcp/src/http-server.js');
  const num = key => Number(new RegExp('\\b' + key + ': ([\\d_]+)').exec(budget)[1].replace(/_/g, ''));
  assert.equal(num('solveMs'), 15000); assert.equal(num('solveSegments'), 1200);
  assert.equal(num('solveBurst'), 4); assert.equal(num('solveRefillMs'), 5000);
  assert.match(server, /config\.publicNative\s+\? publicAdmission\(clock, \{ burst: 8, refillMs: 1000 \}\)/);
  assert.match(server, /const requestLimit = config\.publicAccess \? 4 : HTTP_BUDGET\.requests;/);
  const limits = text(section('<h3 id="mcp-limits">', '<h3 id="mcp-where">', help));
  for (const phrase of ['all users share it', 'no guaranteed availability', 'burst of 8 requests', 'about one per second',
    'at most 4 at once', 'HTTP 429 or 503 with Retry-After', 'up to 4 in quick succession', 'one more every 5 seconds',
    'stops after 15 seconds', 'about 1,200 segments per frequency', '1 MiB', '512 KiB or 16,000 lines', 'include_bands: false']) {
    assert.ok(limits.includes(phrase), phrase);
  }
  assert.match(hostedReadme, /a burst of 8 requests, then one per second \(HTTP `429`, `Retry-After: 1`\)\. At most 4 active MCP requests \(`503`\)/);
  assert.match(hostedReadme, /At most 1,200 estimated segments per frequency/);
  assert.match(hostedReadme, /four burst solve attempts refilling one every 5 s \(`429`\), a 15 s deadline/);
  assert.match(readmeMcp, /one solve at a time with a 15 s limit and about 1,200 segments per frequency/);
  // an eight-band solve in one call exceeds the hosted deadline, so every doc says to solve per band
  for (const src of [limits, hostedReadme, readmeMcp]) assert.match(src, /eight[ -]bands?[\s\S]*include_bands: false/);
  assert.match(t, /Google Cloud, which runs it, can record request details/);
});

test('Help: where it works, hosted and local, without unverified claims', () => {
  const where = text(section('<h3 id="mcp-where">', '<h3 id="mcp-tools">', help));
  assert.match(where, /Agent\s*Hosted server\s*Local stdio/);
  assert.match(where, /Claude Code \(terminal, IDE\)\s*Yes\s*Yes\. It starts local stdio servers\./);
  assert.match(where, /Claude on the web \(claude\.ai\), Claude Desktop and mobile\s*Yes, as a custom connector\. Claude connects to it from Anthropic's cloud, not from your device\. Free plans can add one custom connector\. On Team and Enterprise plans an owner adds it first\.\s*Claude Desktop only/);
  assert.match(where, /OpenAI Codex \(CLI, IDE extension\)\s*Yes\s*Yes\. Codex starts local stdio servers\./);
  assert.match(where, /ChatGPT\s*It depends on your plan and workspace settings\. Sommerwire has not been tested with ChatGPT\./);
  assert.match(where, /No\. ChatGPT does not connect to localhost\./);
  const chatgpt = text(section('<h3 id="mcp-chatgpt">', '<h3 id="mcp-local">', help));
  assert.match(chatgpt, /depend on the plan and the workspace/);
  assert.match(chatgpt, /Sommerwire has not been tested with ChatGPT/);
  assert.match(readmeMcp, /depends on plan and workspace settings[^|]*Not tested with Sommerwire/);
  assert.match(mcpReadme, /\*\*ChatGPT\*\* depends on the plan and workspace\.[\s\S]{0,300}Sommerwire has not been tested in\nChatGPT/);
  // the hosted server is live: no "planned", "candidate" or private-preview launch wording in the user-facing docs
  for (const [name, src] of [['Help', mcp], ['README', readmeMcp], ['mcp/README intro', section('# Sommerwire MCP server', '## Tools', mcpReadme)],
    ['mcp/README hosted', hostedReadme]]) {
    assert.doesNotMatch(src, /planned|release candidate|not available for public use|private preview|no hosted Sommerwire MCP service/i, name);
  }
  // nothing tells anyone to enter a tunnel, the site or localhost into a web client
  assert.doesNotMatch(text(mcp), /ngrok|cloudflared|https:\/\/sommerwire\.app\/mcp|localhost:\d/);
  assert.doesNotMatch(mcp, /--transport sse/);
});

test('Help: local stdio stays available as the offline and private option', () => {
  const local = text(section('<h3 id="mcp-local">', '<h3 id="mcp-example">', help));
  assert.match(local, /^Local stdio: offline and private/);
  assert.match(local, /Models then stay on your computer and are calculated there/);
  assert.match(local, /A cloud-based agent still sends tool calls and results to its AI provider/);
  assert.match(local, /localhost and a path on your disk are not addresses for them/);
  assert.match(mcpReadme, /- \*\*Local stdio:\*\* your MCP client starts `src\/server\.js` as a child process\. It is offline and private/);
  assert.match(readmeMcp, /\*\*Local stdio\*\* runs the same server on your own computer, offline and private/);
});

test('Help, README and MCP README give the same hosted client setup, checked against the clients', () => {
  // claude mcp add [options] <name> <commandOrUrl>; codex mcp add <NAME> (--url <URL> | -- <COMMAND>...)
  const claude = 'claude mcp add --transport http --scope user sommerwire ' + ENDPOINT;
  const codex = 'codex mcp add sommerwire --url ' + ENDPOINT;
  const httpJson = '"sommerwire": { "type": "http", "url": "' + ENDPOINT + '" }';
  const toml = '[mcp_servers.sommerwire]\nurl = "' + ENDPOINT + '"';
  for (const [name, src] of [['help', mcp], ['README', readmeMcp], ['mcp/README', mcpReadme]]) {
    assert.ok(src.includes(claude), name + ' claude');
    assert.ok(src.includes(codex), name + ' codex');
  }
  for (const [name, src] of [['help', mcp], ['mcp/README', mcpReadme]]) {
    assert.ok(src.includes(httpJson), name + ' .mcp.json');
    assert.ok(src.includes(toml), name + ' config.toml');
  }
  const connector = text(section('<h3 id="mcp-claude">', '<h3 id="mcp-codex">', help));
  assert.match(connector, /Open Customize, then Connectors\. Click \+ Add, then Add custom connector\./);
  assert.match(connector, /Under Authentication, choose No sign in/);
  assert.ok(connector.includes(ENDPOINT));
  assert.match(mcpReadme, /\*\*Customize → Connectors → \+ Add → Add custom connector\*\*, the URL\n`https:\/\/mcp\.sommerwire\.app\/mcp` and \*\*No sign in\*\*/);
  // the hosted entry and the local entry share the name sommerwire, so the docs say to rename one to keep both
  assert.match(text(mcp), /choose the hosted or the local sommerwire, or give the second one another name/);
  assert.match(mcpReadme, /use another name \(for example `sommerwire-local`\) to keep both the hosted and the local server/);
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
  assert.match(t, /All of them are read-only\. They write no files, run no commands, publish nothing and never fetch a URL/);
  assert.match(t, /simulation, not a measurement/);
  const ex = text(section('<h3 id="mcp-example">', '<h3 id="mcp-sources">', help));
  assert.match(ex, /call share_link and give me the exact url it returns,\s+unchanged/);
  // one band per call keeps each solve inside the hosted 15 s deadline
  assert.match(ex, /call solve\s+once per band, with include_bands: false and frequency set to 3\.6,\s+7\.1 and 14\.175 MHz in turn/);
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
  const hosted = section('<h3 id="change-hosted-mcp">2026-11-29 · Hosted MCP server</h3>', '</ul>', changes);
  assert.ok(hosted.includes('<code>' + ENDPOINT + '</code> (Streamable HTTP, no login)'));
  assert.match(hosted, /<a href="#h-mcp">/);
  assert.match(hosted, /Local stdio is unchanged\. It remains the offline and private option/);
  assert.match(hosted, /refuses a file whose wire, source or load section declares more rows than the file contains/);
  assert.ok(changes.indexOf('id="change-hosted-mcp"') < changes.indexOf('id="change-efhw-monoband"'), 'newest first');
  // the earlier entry keeps the wording of its day
  const entry = section('<h3>2026-11-28 · Add MCP to your AI agent</h3>', '</ul>', changes);
  assert.match(entry, /<a href="#h-mcp">/);
  assert.match(entry, /no hosted Sommerwire MCP service/);
  assert.match(entry, /hidden in <code>\?embed=1<\/code>/);
  assert.ok(changes.indexOf('Add MCP to your AI agent') < changes.indexOf('<h3>2026-11-28 · EFOC29 geometry'));
  assert.match(readme, /\*\*Add MCP to your AI agent\*\*: [\s\S]{0,250}the hosted server address `https:\/\/mcp\.sommerwire\.app\/mcp` to copy/);
  assert.match(mcp, /Checked on 2026-11-29\./); assert.match(readmeMcp, /Sources, checked\n2026-11-29:/);
});
