import { cacheName } from '../lib/auth.mjs';
import { saveSettings } from './profile.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { connect } from '../lib/upstream.mjs';
import { demo, script } from '../lib/demo.mjs';
import { starter, catalog } from '../lib/config.mjs';
import { cleanResult } from '../lib/policy.mjs';
import { execute } from '../lib/bridge.mjs';

async function server(t, config) {
  const prefix = join(tmpdir(), 'M365 test ');
  const dir = mkdtempSync(prefix);
  let client;
  t.after(async () => {
    if (client) await client.close();
    assert.ok(dir.startsWith(prefix) && dir.length === prefix.length + 6);
    rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  saveSettings(dir, config);
  writeFileSync(join(dir, '.env'), 'MS365_MCP_GRAPH_BASE_URL=http://127.0.0.1:1');
  client = await connect(script, [], {
    HERMES_HOME: dir, MS365_MCP_EXTRA_SCOPES: 'Mail.Send',
    MS365_MCP_GRAPH_BASE_URL: 'http://127.0.0.1:1', MS365_MCP_OAUTH_TOKEN: 'synthetic',
    ENABLED_TOOLS: '.*', MS365_MCP_REQUIRE_CONFIRM: 'false'
  }, dir);
  return { dir, client };
}

test('demo traverses two real MCP handshakes and three synthetic Graph calls', async () => {
  const text = await demo();
  assert.match(text, /blue or green/);
  assert.match(text, /09:30 UTC/);
  assert.match(text, /Room 2/);
});

test('selection controls discovery and calls even with hostile ambient variables', async t => {
  const config = { ...starter(), tools: ['list-mail-messages', 'send-mail'] };
  const { dir, client } = await server(t, config);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), [...config.tools, 'setup-preview'].sort());
  const valid = await client.callTool({ name: 'list-mail-messages', arguments: { top: 1 } });
  assert.equal(JSON.parse(valid.content[0].text).value.length, 1);
  assert.match(valid.content[1].text, /DEMO/);
  for (const name of ['get-mail-message', 'get-calendar-view', 'graph-batch', 'search-query', 'download-bytes',
    'upload-attachment-from-file', 'list-accounts', 'get-tool-schema', 'login', 'invoke-tool']) {
    assert.equal((await client.callTool({ name, arguments: {} })).isError, true, name);
  }
  for (const args of [{ userId: 'other' }, { account: 'other' }, { expand: 'attachments' }, { top: 51 },
    { select: 'id,name&$expand=attachments' }, { skiptoken: 'http://localhost' }, { fetchAllPages: true }]) {
    const result = await client.callTool({ name: 'list-mail-messages', arguments: args });
    assert.equal(result.isError, true);
  }
  const write = await client.callTool({ name: 'send-mail', arguments: { body: {} } });
  assert.match(write.content[0].text, /No changes/);
  const forced = await client.callTool({ name: 'send-mail', arguments: { body: {}, confirm: true } });
  assert.match(forced.content[0].text, /disabled/);
  saveSettings(dir, starter());
  const stale = await client.callTool({ name: 'send-mail', arguments: { body: {} } });
  assert.match(stale.content[0].text, /disabled/);
});

test('all reads visible with no writes, cross-service demo and traversal protection', async t => {
  const reads = catalog.filter(t => t.risk === 'read').map(t => t.name);
  const { client } = await server(t, { ...starter(), tools: ['send-mail'], selection: 'All reads' });
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), [...reads, 'setup-preview'].sort());
  for (const tool of tools) {
    assert.doesNotMatch(JSON.stringify(tool.inputSchema), /"\$ref"|fetchAllPages/);
    assert.ok(tool.annotations.readOnlyHint);
  }
  for (const [name, args, expected] of [
    ['get-mail-message', { messageId: 'm2' }, /room details are attached/],
    ['list-shared-mailbox-messages', { userId: 'sample@example.invalid' }, /print proof/],
    ['get-shared-mailbox-message', { userId: 'sample@example.invalid', messageId: 'shared1' }, /bring the attached proof/],
    ['get-shared-mailbox-attachment-content', { userId: 'sample@example.invalid', messageId: 'shared1', attachmentId: 'a1' }, /contentBytes/],
    ['list-chat-messages', { chatId: 'chat1' }, /blue cover/],
    ['list-channel-messages', { teamId: 'team1', channelId: 'channel1' }, /blue cover/],
    ['get-meeting-transcript-content', { onlineMeetingId: 'meeting1', callTranscriptId: 'transcript1' }, /WEBVTT/],
    ['list-planner-tasks', {}, /Publish the approved cover/],
    ['search-onedrive-files', { driveId: 'drive1', q: 'Harbor' }, /brief.docx/],
    ['list-sharepoint-site-list-items', { siteId: 'site1', listId: 'list1', expand: 'fields' }, /Harbor/],
    ['get-schedule', { body: { schedules: ['ari@example.invalid'], startTime: { dateTime: '2030-01-02T09:00:00', timeZone: 'UTC' },
      endTime: { dateTime: '2030-01-02T10:00:00', timeZone: 'UTC' } } }, /availabilityView/]
  ]) {
    const response = await client.callTool({ name, arguments: args });
    assert.match(response.content[0].text, expected, name + ' ' + response.content[0].text.slice(0, 100));
  }
  const missing = await client.callTool({ name: 'get-shared-mailbox-message',
    arguments: { userId: 'sample@example.invalid', messageId: 'unknown' } });
  assert.equal(missing.isError, true);
  for (const value of ['..', '../messages', 'x%2fy', 'x?y', '#x', 'x\\y', '/users', 'x\n']) {
    const result = await client.callTool({ name: 'get-mail-message', arguments: { messageId: value } });
    assert.match(result.content[0].text, /single raw/);
  }
  const search = await client.callTool({ name: 'search-onedrive-files', arguments: { driveId: 'drive1', q: "')/x" } });
  assert.match(search.content[0].text, /simple search/);
});

test('live discovery without a session never falls back to ambient credentials', async t => {
  const { client } = await server(t, { ...starter(), mode: 'live' });
  assert.equal((await client.listTools()).tools.length, 5);
  for (const args of [{ action: 'connect', url: 'https://example.invalid' }, { action: 'other' }, {}]) {
    const invalid = await client.callTool({ name: 'manage-account', arguments: args });
    assert.equal(invalid.isError, true);
  }
  const status = await client.callTool({ name: 'manage-account', arguments: { action: 'show' } });
  assert.match(status.content[0].text, /No local Microsoft session/);
  const result = await client.callTool({ name: 'list-mail-messages', arguments: {} });
  assert.match(result.content[0].text, /m365-setup/);
});

test('session replacement refreshes tools even without changing the saved selection', async t => {
  const { dir, client } = await server(t, { ...starter(), mode: 'live' });
  const changed = Promise.withResolvers();
  client.setNotificationHandler('notifications/tools/list_changed', () => changed.resolve());
  const folder = join(dir, 'plugin-data', 'microsoft365');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, cacheName('primary')), 'synthetic-cache-marker');
  const limit = setTimeout(() => changed.reject(new Error('Missing account refresh')), 12000);
  try { await changed.promise; } finally { clearTimeout(limit); }
  const result = await client.callTool({ name: 'setup-preview', arguments: {} });
  assert.equal(JSON.parse(result.content[0].text).localSessionPresent, true);
  assert.doesNotMatch(JSON.stringify(result), /synthetic-cache-marker/);
  writeFileSync(join(folder, cacheName('lab')), 'second-synthetic-cache');
  const list = async () => (await client.listTools()).tools.find(t => t.name === 'list-mail-messages').inputSchema;
  const schema = await list();
  assert.ok(schema.required.includes('accountAlias'));
  assert.deepEqual(schema.properties.accountAlias.enum, ['lab', 'primary']);
  const setup = await client.callTool({ name: 'setup-preview', arguments: {} });
  assert.deepEqual(JSON.parse(setup.content[0].text).accountAliases, ['lab', 'primary']);
  const read = () => client.callTool({ name: 'list-mail-messages', arguments: {} });
  assert.match((await read()).content[0].text, /accountAlias/);
  rmSync(join(folder, cacheName('primary')));
  assert.deepEqual((await list()).properties.accountAlias.enum, ['lab']);
  assert.match((await read()).content[0].text, /accountAlias/);
});

test('local setup previews saved scopes before login without exposing IDs or enabling operations', async t => {
  const config = { ...starter(), mode: 'live', client: 'custom',
    clientId: '11111111-1111-1111-1111-111111111111', tenantId: '22222222-2222-2222-2222-222222222222' };
  const { dir, client } = await server(t, config);
  const preview = args => client.callTool({ name: 'setup-preview', arguments: args });
  const result = await preview({ service: 'Teams' });
  const report = JSON.parse(result.content[0].text);
  assert.deepEqual(report.requestedDelegatedScopes, ['Calendars.Read', 'Mail.Read']);
  assert.deepEqual(report.selected.map(entry => entry.name), config.tools);
  assert.ok(report.availableToEnable.some(entry => entry.name === 'list-channel-messages'));
  assert.ok(report.availableToEnable.every(entry => entry.service === 'Teams'));
  assert.doesNotMatch(JSON.stringify(result), /11111111|22222222|synthetic/);
  for (const args of [{ service: 'Other' }, { tools: ['send-mail'] }, { path: '..' }]) {
    assert.equal((await preview(args)).isError, true);
  }
  saveSettings(dir, { ...config, tools: [...config.tools, 'create-draft-email'] });
  assert.deepEqual(JSON.parse((await preview({})).content[0].text).requestedDelegatedScopes,
    ['Calendars.Read', 'Mail.ReadWrite']);
  assert.ok((await client.listTools()).tools.some(tool => tool.name === 'create-draft-email'));
  saveSettings(dir, { ...config, tools: [] });
  assert.equal((await preview({})).isError, true);
});

test('blank custom IDs allow setup only, then refresh discovery when corrected', async t => {
  const config = { ...starter(), mode: 'live', client: 'custom', selection: 'All 59 (send + delete)' };
  const { dir, client } = await server(t, config);
  assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), ['setup-preview']);
  const inspect = async () => JSON.parse((await client.callTool({ name: 'setup-preview', arguments: {} })).content[0].text);
  const report = await inspect();
  assert.deepEqual(report.invalidIds, ['tenantId', 'clientId']);
  assert.equal(report.operationCount, 59);
  assert.equal(report.requestedDelegatedScopes.length, 18);
  assert.equal(report.mode, 'live');
  assert.equal(report.client, 'custom');
  const blocked = async name => {
    const result = await client.callTool({ name, arguments: {} });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /Setup only/);
  };
  await blocked('list-mail-messages');
  await blocked('send-mail');
  const id = '11111111-1111-1111-1111-111111111111';
  saveSettings(dir, { ...config, tenantId: id, clientId: 'private-value' });
  const partial = await inspect();
  assert.deepEqual(partial.invalidIds, ['clientId']);
  assert.doesNotMatch(JSON.stringify(partial), /11111111|private-value/);
  const changed = Promise.withResolvers();
  client.setNotificationHandler('notifications/tools/list_changed', () => changed.resolve());
  saveSettings(dir, { ...config, tenantId: id, clientId: id });
  const limit = setTimeout(() => changed.reject(new Error('Missing tools/list_changed')), 12000);
  try { await changed.promise; } finally { clearTimeout(limit); }
  assert.deepEqual((await inspect()).invalidIds, []);
  const names = (await client.listTools()).tools.map(tool => tool.name);
  assert.equal(names.length, 61);
  assert.ok(names.includes('manage-account') && names.includes('list-mail-messages'));
  const read = await client.callTool({ name: 'list-mail-messages', arguments: {} });
  assert.match(read.content[0].text, /m365-setup/);
});

test('no local or Graph tools when all switches are off', async t => {
  const { client } = await server(t, { ...starter(), tools: [] });
  assert.deepEqual((await client.listTools()).tools, []);
  assert.equal((await client.callTool({ name: 'setup-preview', arguments: {} })).isError, true);
});

test('all preset keeps demo immutable and switching to None revokes existing calls', async t => {
  const config = { ...starter(), selection: 'All 59 (send + delete)', tools: [] };
  const { client, dir } = await server(t, config);
  assert.equal((await client.listTools()).tools.length, 60);
  const send = await client.callTool({ name: 'send-mail', arguments: { body: {} } });
  assert.match(send.content[0].text, /No changes/);
  saveSettings(dir, { ...config, selection: 'None' });
  const stale = await client.callTool({ name: 'list-mail-messages', arguments: {} });
  assert.match(stale.content[0].text, /disabled/);
});

test('cancellation, forged approvals and stale settings stop requests before dispatch', async () => {
  const tool = { name: 'send-mail', inputSchema: { properties: { body: {} }, required: ['body'] } };
  const session = { mode: 'live', account: 'demo@example.invalid', upstream: { call: () => assert.fail('sent') } };
  const send = (args, approval, current, signal) => execute(tool, args, session, approval, current, signal);
  const request = { body: { message: { subject: 'Demo' } } };
  const controller = new AbortController();
  const { signal } = controller;
  await assert.rejects(send(request, () => false, assert.fail, signal), /Cancelled/);
  await assert.rejects(send({ ...request, confirm: true }, assert.fail, assert.fail, signal), /disabled/);
  await assert.rejects(send({ body: { message: { From: 'other' } } }, assert.fail, assert.fail, signal), /Unsupported/);
  await assert.rejects(send(request, () => true, () => { throw Error('changed'); }, signal), /changed/);
  controller.abort();
  await assert.rejects(send(request, () => true, assert.fail, signal), /aborted/);
});

test('drive results retain browser links and remove preauthenticated URLs', () => {
  const text = JSON.stringify({ value: [{ webUrl: 'https://example.invalid/', '@microsoft.graph.downloadUrl': 'forbidden' }] });
  const result = cleanResult({ content: [{ type: 'text', text }] }, 'live');
  assert.match(result.content[0].text, /webUrl/);
  assert.doesNotMatch(JSON.stringify(result), /forbidden/);
});

test('local schema failures are distinct from Graph failures and redact input', () => {
  const text = 'Input validation error: Invalid arguments for tool create-draft-email: private content';
  const result = cleanResult({ isError: true, content: [{ type: 'text', text }] }, 'live');
  assert.match(result.content[0].text, /before contacting Microsoft Graph/);
  assert.doesNotMatch(JSON.stringify(result), /private content/);
});
