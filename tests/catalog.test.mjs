import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import endpoints from '@softeria/ms-365-mcp-server/dist/endpoints.json' with { type: 'json' };
import { approvalGate } from '../lib/approval.mjs';
import { execute } from '../lib/bridge.mjs';
import { catalog, scopes, starter } from '../lib/config.mjs';
import { surface } from '../lib/policy.mjs';
import { executable, flags, startUpstream } from '../lib/upstream.mjs';

const byName = new Map(endpoints.map(e => [e.toolName, e]));
const all = { ...starter(), tools: catalog.map(entry => entry.name) };

test('catalog labels and risks match the pinned Graph endpoints', () => {
  assert.equal(new Set(all.tools).size, catalog.length);
  assert.deepEqual(starter().tools, ['list-mail-messages', 'get-mail-message', 'get-calendar-view']);
  assert.deepEqual(scopes(starter()), ['Calendars.Read', 'Mail.Read']);

  for (const entry of catalog) {
    const { name, service, label, risk } = entry;
    assert.match(name, /^[a-z]+(?:-[a-z]+)*$/);
    assert.ok(label && service && typeof entry.starter === 'boolean', name);
    const endpoint = byName.get(name);
    assert.ok(endpoint, name);
    assert.doesNotMatch(endpoint.pathPattern, /^\/(?:\$batch|search\/|sites\/delta)/);
    const grants = endpoint.workScopes || endpoint.scopes;
    assert.ok(grants.length > 0, name);
    assert.deepEqual(entry.scopes, Array.isArray(grants[0]) ? grants[0] : grants, name);
    const read = endpoint.method === 'get' || endpoint.readOnly === true;
    const send = /^(send-|reply-to-|create-calendar-event|update-calendar-event)/.test(name);
    const expected = read ? 'read' : send ? 'send' : name.startsWith('delete-') ? 'delete' : 'write';
    assert.equal(risk, expected, name);
  }
  assert.deepEqual(byName.get('delete-mail-message').fixedBody, { destinationId: 'deleteditems' });
});

for (const [label, config] of [['starter', starter()], ['all operations', all]]) {
  test(`Softeria reports exactly the previewed scopes for ${label}`, () => {
    const prefix = join(tmpdir(), 'hermes-graph-scopes-');
    const cwd = mkdtempSync(prefix);
    try {
      const report = JSON.parse(execFileSync(process.execPath, [executable, ...flags(config), '--list-permissions'], {
        cwd, timeout: 20000,
        env: {
          HOME: cwd, USERPROFILE: cwd, LOCALAPPDATA: cwd, APPDATA: cwd, XDG_CONFIG_HOME: cwd,
          MS365_MCP_USE_KEYTAR: '0', SystemRoot: process.env.SystemRoot
        }
      }));
      assert.deepEqual(report.disabledTools, []);
      assert.deepEqual(report.extraAllowedScopesNotUsedByTools, []);
      assert.deepEqual(report.effectivePermissions.sort(), scopes(config));
      assert.equal(report.readOnly, config !== all);
    } finally {
      assert.ok(cwd.startsWith(prefix) && cwd.length === prefix.length + 6);
      rmSync(cwd, { recursive: true, maxRetries: 3 });
    }
  });
}

const start = { dateTime: '2030-01-02T09:00:00', timeZone: 'UTC' };
const end = { dateTime: '2030-01-02T10:00:00', timeZone: 'UTC' };
const recipient = { emailAddress: { address: 'demo@example.invalid' } };
const mail = { subject: 'Demo', toRecipients: [recipient], body: { contentType: 'text', content: 'Test' } };
const chat = { body: { content: 'Test' } };
const inputs = {
  'list-mail-messages': { search: '"subject:demo"', select: 'id,subject', top: 5 },
  'create-draft-email': { body: mail },
  'create-shared-mailbox-draft': { body: mail },
  'create-reply-draft': { body: { comment: 'Test' } },
  'create-shared-mailbox-reply-draft': { body: { Comment: 'Test' } },
  'send-mail': { body: { message: mail } },
  'send-shared-mailbox-mail': { body: { Message: mail } },
  'get-calendar-view': { startDateTime: start.dateTime + 'Z', endDateTime: end.dateTime + 'Z',
    select: 'subject,start,end,iCalUId,organizer,showAs,isCancelled,sensitivity' },
  'get-schedule': { body: { schedules: [recipient.emailAddress.address], startTime: start, endTime: end } },
  'create-calendar-event': { body: { subject: 'Test', start, end } },
  'update-calendar-event': { body: { subject: 'Changed' } },
  'list-online-meetings': { filter: "JoinWebUrl eq 'https://example.invalid/meet'" },
  'send-chat-message': { body: chat },
  'send-channel-message': { body: chat },
  'reply-to-channel-message': { body: chat },
  'create-planner-task': { body: { title: 'Test', planId: 'demo', bucketId: 'demo' } },
  'update-planner-task': { body: { title: 'Changed' }, 'If-Match': 'W/"demo"' },
  'create-onedrive-folder': { body: { name: 'Test', folder: {} } },
  'search-sharepoint-sites': { search: 'demo' },
  'list-sharepoint-site-list-items': { expand: 'fields' },
  'create-sharepoint-list-item': { body: { fields: { Title: 'Test' } } },
  'update-sharepoint-list-item': { body: { fields: { Title: 'Changed' } }, 'If-Match': '"demo"' }
};

test('every curated operation reaches its expected route on a loopback Graph stub', async t => {
  const requests = [];
  const graph = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1');
    requests.push({ method: req.method, pathname, searchParams, data, etag: req.headers['if-match'] });
    if (pathname.endsWith('/content')) {
      res.setHeader('content-type', 'text/vtt');
      res.end('WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nTest\n');
    } else if (pathname.endsWith('/$value')) {
      res.setHeader('content-type', 'application/octet-stream');
      res.end('test');
    } else {
      res.setHeader('content-type', 'application/json');
      res.end('{"value":[]}');
    }
  });
  graph.listen(0, '127.0.0.1');
  await once(graph, 'listening');
  t.after(() => graph.close());
  const connection = await startUpstream(all, 'synthetic', `http://127.0.0.1:${graph.address().port}`);
  t.after(() => connection.close());
  const gate = approvalGate();
  const session = { mode: 'live', upstream: connection, account: 'demo@example.invalid' };
  const signal = new AbortController().signal;
  for (const { name, risk } of catalog) {
    const endpoint = byName.get(name);
    const tool = surface(connection.tools.find(t => t.name === name), session.mode);
    assert.equal(tool.annotations.destructiveHint, risk === 'delete' || risk === 'send' || name.startsWith('update-'));
    assert.ok(!Object.hasOwn(tool.inputSchema.properties, 'confirm'));
    const args = { ...inputs[name] };
    const expected = endpoint.pathPattern.replace(/\{([^}]+)\}/g, (_, key) => {
      args[key.replace(/-id$/, 'Id')] = 'demo';
      return 'demo';
    });
    if (risk !== 'read') {
      const refused = await connection.call(name, args);
      assert.equal(refused.isError, true, name);
      assert.equal(JSON.parse(refused.content[0].text).error, 'confirmation_required', name);
      assert.equal(requests.length, 0, name);
    }
    const run = mcpReq => execute(tool, args, session, gate, () => {}, signal, { mcpReq, revision: 'test' });
    let result;
    if (risk === 'read') {
      result = await run();
    } else {
      const fresh = { requestState: () => undefined };
      const respond = (card, decision) => run({
        requestState: () => card.requestState,
        inputResponses: { review: { action: 'accept', content: { decision } } }
      });
      const cancelled = await run(fresh);
      assert.equal(cancelled.resultType, 'input_required', name);
      await assert.rejects(respond(cancelled, 'cancel'), /No approval/, name);
      const card = await run(fresh);
      assert.equal(card.resultType, 'input_required', name);
      assert.equal(requests.length, 0, name);
      result = await respond(card, 'approve');
      await assert.rejects(respond(card, 'approve'), /no longer matches/, name);
    }
    assert.ok(!result.isError, name);
    assert.equal(requests.length, 1, name);
    const req = requests.pop();
    assert.equal(req.method, endpoint.method.toUpperCase(), name);
    assert.equal(req.pathname, '/v1.0' + expected, name);
    assert.equal(req.etag, args['If-Match'], name);
    if (name === 'get-calendar-view') {
      assert.equal(req.searchParams.get('$select'), args.select);
      assert.ok(tool.description.includes(args.select));
    }
    if (args.body || endpoint.fixedBody) assert.deepEqual(JSON.parse(req.data), args.body || endpoint.fixedBody, name);
    if (args.search) {
      const key = name === 'search-sharepoint-sites' ? 'search' : '$search';
      assert.equal(req.searchParams.get(key), args.search, name);
    }
    if (args.expand) assert.equal(req.searchParams.get('$expand'), args.expand, name);
    if (name.endsWith('attachment-content')) {
      assert.equal(JSON.parse(result.content[0].text).contentBytes, Buffer.from('test').toString('base64'));
    }
    if (name === 'get-meeting-transcript-content') {
      assert.match(JSON.parse(result.content[0].text).rawResponse, /^WEBVTT/);
    }
    if (['send-chat-message', 'send-channel-message', 'reply-to-channel-message'].includes(name)) {
      for (const contentType of ['Text', 'HTML']) {
        const content = 'Keep Text and HTML unchanged';
        const body = { body: { contentType, content } };
        const expectedBody = { body: { contentType: contentType.toLowerCase(), content } };
        let reviewed;
        const sent = await execute(tool, { ...args, body }, session, (_, payload) => {
          reviewed = payload;
          return true;
        }, () => {}, signal);
        assert.ok(!sent.isError, name + ' ' + sent.content[0].text);
        assert.deepEqual(reviewed, { ...args, body: expectedBody });
        assert.equal(body.body.contentType, contentType);
        assert.equal(requests.length, 1);
        assert.deepEqual(JSON.parse(requests.pop().data), expectedBody);
      }
      assert.match(tool.inputSchema.properties.body.description, /lowercase text or html/);
      await assert.rejects(execute(tool, { ...args, body: { body: { contentType: 'rtf' } } }, session,
        () => assert.fail('invalid format reached approval'), () => {}, signal), /contentType/);
      assert.equal(requests.length, 0);
    }
  }

  const draft = surface(connection.tools.find(t => t.name === 'create-draft-email'), 'live');
  for (const recipients of [{ toRecipients: [], ccRecipients: [], bccRecipients: [] }, { toRecipients: [] }]) {
    const body = { subject: 'Demo', body: { contentType: 'Text', content: 'Keep Text unchanged' }, ...recipients };
    const expected = { ...body, body: { ...body.body, contentType: 'text' } };
    let reviewed;
    const result = await execute(draft, { body }, session, (_, payload) => {
      reviewed = payload.body;
      return true;
    }, () => {}, signal);
    assert.ok(!result.isError, result.content[0].text);
    assert.deepEqual(reviewed, expected);
    assert.equal(body.body.contentType, 'Text');
    assert.equal(requests.length, 1);
    const req = requests.pop();
    assert.equal(req.pathname, '/v1.0/me/messages');
    assert.deepEqual(JSON.parse(req.data), expected);
  }
  await assert.rejects(execute(draft, { body: { body: { contentType: 'rtf' } } }, session,
    () => assert.fail('invalid format reached approval'), () => {}, signal), /contentType/);
  assert.equal(requests.length, 0);
});
