// Optional Hermes integration test. The loopback server stands in for the model.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { load, dump } from 'js-yaml';
import { catalog, starter } from '../lib/config.mjs';
import { fields } from './profile.mjs';

const windows = process.platform === 'win32';
const root = resolve(import.meta.dirname, '..');
const card = process.argv.includes('--approval');
const setupOnly = process.argv.includes('--setup-only');
const aliases = windows ? [join(process.env.USERPROFILE, 'AppData', 'Local', 'Microsoft', 'WindowsApps')] : [];
const cli = windows ? join(aliases[0], 'hermes-canary.exe') : 'hermes';
// Keep Unix socket paths short even on macOS, where TMPDIR can be long.
const parent = realpathSync(windows ? tmpdir() : '/tmp');
const profile = mkdtempSync(join(parent, 'M365 test '));
const env = {
  PATH: [...aliases, dirname(process.execPath), process.env.PATH].join(delimiter),
  ...(windows ? {
    SYSTEMROOT: process.env.SYSTEMROOT, WINDIR: process.env.WINDIR,
    PATHEXT: process.env.PATHEXT, COMSPEC: process.env.COMSPEC,
    USERPROFILE: profile, APPDATA: join(profile, 'Roaming'), LOCALAPPDATA: join(profile, 'Local')
  } : { TMPDIR: profile, XDG_CONFIG_HOME: join(profile, '.config'), XDG_CACHE_HOME: join(profile, '.cache') }),
  HOME: profile, TMP: profile, TEMP: profile,
  XDG_STATE_HOME: join(profile, 'state'), HERMES_GATEWAY_LOCK_DIR: join(profile, 'locks'),
  HERMES_HOME: join(profile, 'Hermes test'),
  HERMES_DISABLE_LAZY_INSTALLS: '1', NO_COLOR: '1', PYTHONUTF8: '1',
  HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1',
  NO_PROXY: '127.0.0.1,localhost'
};
const link = join(env.HERMES_HOME, 'plugins', 'microsoft365');
const run = async (command, ...args) => {
  const { stdout } = await promisify(execFile)(command, args, {
    cwd: profile, env, windowsHide: true, timeout: 90000
  });
  return stdout.trim();
};
const install = (...args) => windows
  ? run('powershell.exe', '-NoProfile', '-File', join(root, 'scripts', 'install-hermes.ps1'), ...args)
  : run(process.execPath, join(root, 'scripts', 'install-hermes.mjs'), ...args);

let discovered = [];
let result = '', preview = '', skillsLoaded = false;
const model = createServer(async (req, res) => {
  if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString());
  const replies = body.messages.filter(message => message.role === 'tool');
  const message = { role: 'assistant' };
  if (!Array.isArray(body.tools)) {
    message.content = 'No tools exposed.';
  } else if (replies.length === 2) {
    result = JSON.stringify(replies[1].content);
    message.content = 'Fixture received.';
  } else if (replies.length === 1) {
    preview = JSON.stringify(replies[0].content);
    if (setupOnly) {
      // Simulate Save settings while this gateway and MCP session are alive.
      const path = join(env.HERMES_HOME, 'config.yaml');
      const config = load(readFileSync(path, 'utf8'));
      Object.assign(config.plugins.entries.microsoft365.settings, {
        tenantId: '00000000-0000-0000-0000-000000000001',
        clientId: '00000000-0000-0000-0000-000000000002', selection: 'Starter'
      });
      writeFileSync(path, dump(config));
      const log = join(env.HERMES_HOME, 'logs', 'agent.log');
      for (let i = 0; i < 30; i++) {
        if (existsSync(log) && readFileSync(log, 'utf8').includes('mcp__m365__manage_account')) break;
        await sleep(500);
      }
      message.content = 'Preview received.';
    }
    else message.tool_calls = [{
      id: 'call_demo', type: 'function',
      function: card ? { name: 'mcp__m365__setup_preview', arguments: JSON.stringify({ approvalExample: true }) } : { name: 'mcp__m365__list_mail_messages', arguments: '{}' }
    }];
  } else {
    const prompt = JSON.stringify(body.messages);
    skillsLoaded = ['Microsoft 365 setup', 'Morning briefing', 'Meeting brief', 'Follow up on a request', 'Inbox triage', 'Find meeting times', 'Find project material', 'Meeting transcript notes', 'Planner priorities', 'Weekly review'].every(title => prompt.includes(title));
    discovered = body.tools.map(tool => tool.function.name).filter(name => name.startsWith('mcp__m365__'));
    message.tool_calls = [{
      id: 'call_setup', type: 'function',
      function: { name: 'mcp__m365__setup_preview', arguments: '{}' }
    }];
  }
  const finish = message.tool_calls ? 'tool_calls' : 'stop';
  const metadata = { id: 'local', created: 1, model: body.model };
  if (body.stream) {
    if (message.tool_calls) message.tool_calls[0].index = 0;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const data = (delta, reason) => 'data: ' + JSON.stringify({
      ...metadata, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: reason }]
    }) + '\n\n';
    res.end(data(message, null) + data({}, finish) + 'data: [DONE]\n\n');
  } else {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      ...metadata, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: finish }]
    }));
  }
});

try {
  mkdirSync(env.HERMES_HOME);
  // Source installs provision a separate runtime per data root. Only CI opts
  // into downloads, before any plugin is linked or the loopback model starts.
  if (!windows && process.argv.includes('--prepare-runtime')) {
    const bootstrap = { ...env };
    delete bootstrap.HTTP_PROXY;
    delete bootstrap.HTTPS_PROXY;
    // On a fresh host the MCP extra alone assumes these runtime tools already exist.
    const packages = ['ffmpeg', 'node', 'npm', 'pnpm', 'ripgrep'];
    await promisify(execFile)(cli, ['pm', 'install', ...packages, '--extra', 'mcp'], {
      cwd: profile, env: bootstrap, timeout: 240000, maxBuffer: 8 * 1024 * 1024
    });
  }
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  const url = 'http://127.0.0.1:' + model.address().port + '/v1';
  env.OPENAI_BASE_URL = url;
  writeFileSync(join(env.HERMES_HOME, 'config.yaml'), JSON.stringify({
    _config_version: 57,
    plugins: { entries: { microsoft365: { settings: {
      ...fields({ ...starter(), tools: ['list-mail-messages'] }), selection: 'All 59 (send + delete)',
      ...(setupOnly ? { mode: 'live', client: 'custom' } : {})
    } } } },
    model: { provider: 'custom', default: 'local-fixture', base_url: url, context_length: 128000 },
    tools: { tool_search: { enabled: 'off' } },
    gateway: { unmanaged_idle_exit_seconds: 2 }
  }));
  assert.equal(await run(cli, 'config', 'path'), join(env.HERMES_HOME, 'config.yaml'));
  await install(windows ? '-Preview' : '--preview');
  assert(!existsSync(link), 'Preview modified the plugins directory');
  console.log(await install());
  const native = await run(cli, 'plugins', 'config', 'microsoft365');
  assert.equal(native.split('plugins.entries.microsoft365.settings.').length - 1, 64);
  assert.match(native, /Tool selection: All 59/);
  assert.match(native, /List and search my mail: on/);
  assert.match(native, /Read a message: off/);
  console.log('Hermes exposes all 64 native settings with the expected selections.');
  if (!setupOnly) {
    const report = await run(process.execPath, join(root, 'bin', 'doctor.mjs'));
    assert.match(report, /59 selected tools matched/);
    assert.match(report, /Mail.Send/);
  }
  console.log(await run(cli, 'plugins', 'doctor', 'microsoft365', '--ci'));
  console.log(await run(cli, 'chat', '--provider', 'custom',
    '--base-url', url,
    '--model', 'local-fixture', '--api-key', 'fixture', '--max-turns', '3',
    '--toolsets', 'm365', '--skills', 'microsoft365:m365-setup,microsoft365:m365-briefing,microsoft365:m365-meeting,microsoft365:m365-follow-up,microsoft365:m365-inbox,microsoft365:m365-schedule,microsoft365:m365-search,microsoft365:m365-transcript,microsoft365:m365-planner,microsoft365:m365-weekly',
    '--query', card ? 'Test the offline approval example.' : setupOnly ? 'Preview permissions.' : 'Preview permissions, then read my demo inbox.'));
  const expected = setupOnly ? [] : catalog.map(entry => 'mcp__m365__' + entry.name.replaceAll('-', '_'));
  assert.deepEqual(discovered.sort(), [...expected, 'mcp__m365__setup_preview'].sort());
  assert.match(preview, /requestedDelegatedScopes/);
  assert.match(preview, /All 59/);
  assert.match(preview, /Mail.Send/);
  if (setupOnly) {
    assert.match(preview, /tenantId/);
    assert.match(preview, /clientId/);
    assert.match(preview, /live/);
    assert.match(preview, /custom/);
    const log = readFileSync(join(env.HERMES_HOME, 'logs', 'agent.log'), 'utf8');
    assert.ok(log.includes("MCP server 'm365': received tools/list_changed notification"));
    assert.ok(log.includes('mcp__m365__manage_account') && log.includes('mcp__m365__get_calendar_view'));
    console.log('Hermes refreshed the live account and calendar tools without a restart.');
  } else if (card) {
    assert.match(result, /No approval received/);
  } else {
    assert.match(result, /DEMO/);
    assert.match(result, /Harbor/);
  }
  assert(skillsLoaded, 'Hermes did not load all ten skills.');
  console.log(card ? 'Unattended Hermes declined the simulated draft.' : setupOnly ? 'Hermes exposed only setup preview with blank custom IDs.' :
    'Hermes loaded all ten skills, previewed permissions and read the synthetic inbox.');
} finally {
  model.close();
  // Wait for this test's gateway to release its files before removing the profile.
  const lifecycle = join(env.HERMES_HOME, 'logs', 'gateway-exit-diag.log');
  if (existsSync(lifecycle)) {
    const exited = () => readFileSync(lifecycle, 'utf8').includes('"gateway.exit_clean"');
    for (let i = 0; i < 30 && !exited(); i++) await sleep(1000);
    assert(exited(), 'Temporary gateway has not yet exited.');
  }
  if (existsSync(link)) console.log(await install(windows ? '-Remove' : '--remove'));
  assert(!existsSync(link), 'The plugin link still exists.');
  assert.equal(dirname(profile), parent);
  rmSync(profile, { recursive: true, maxRetries: 5 });
}
