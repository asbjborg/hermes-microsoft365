import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { script } from '../lib/demo.mjs';
import { approvalGate } from '../lib/approval.mjs';
import { accountCards } from '../lib/account.mjs';
import { devicePage } from '../lib/device.mjs';
import { saveSettings, vaultTest, isolateVault } from './profile.mjs';
import { operations, starter } from '../lib/config.mjs';
import { execute } from '../lib/bridge.mjs';

const choice = decision => ({ action: 'accept', content: { decision } });
const fresh = { requestState: () => undefined };
const respond = (card, review) => ({ requestState: () => card.requestState, inputResponses: { review } });

test('native approval over real stdio with a fictional draft', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'm365-card-'));
  const client = new Client({ name: 'test', version: '1' }, { capabilities: { elicitation: { form: {} } } });
  t.after(async () => { await client.close(); rmSync(dir, { recursive: true, maxRetries: 3 }); });
  const answers = [choice('cancel'), { action: 'decline' }, { action: 'cancel' }, choice('approve')];
  let calls = 0;
  client.setRequestHandler('elicitation/create', ({ params }) => {
    const field = params.requestedSchema.properties.decision;
    assert.match(field.description, /Harbor review/);
    assert.deepEqual(field.oneOf.map(item => item.title), ['Cancel', 'Save draft once', 'Read in chat first']);
    assert.doesNotMatch(params.message, /Harbor/);
    return answers[calls++];
  });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [script], cwd: dir, env: { HERMES_HOME: dir } }));
  for (const answer of answers) {
    const result = await client.callTool({ name: 'setup-preview', arguments: { approvalExample: true } });
    assert.match(result.content[0].text, answer.content && answer.content.decision === 'approve' ? /Example approved/ : /No approval received/);
  }
  assert.equal(calls, 4);
});

test('one card authorizes exactly one unchanged write, never a replay or changed payload', async () => {
  const gate = approvalGate();
  let writes = 0;
  const session = { mode: 'live', account: 'lab · test@example.invalid', upstream: { call(name, args) {
    assert.equal(args.confirm, true);
    assert.equal(Object.hasOwn(args, 'reviewId'), false);
    writes++;
    return { content: [] };
  } } };
  const tool = { name: 'create-draft-email', inputSchema: { properties: { body: {} } } };
  const run = (body, mcpReq, reviewId) => execute(tool, { body }, session, gate, () => {},
    new AbortController().signal, { mcpReq, revision: 'session', reviewId });
  const body = { subject: 'Hello', toRecipients: [], body: { contentType: 'Text', content: 'Hi' } };
  const card = await run(body, fresh);
  const reading = await run(body, respond(await run(body, fresh), choice('preview')));
  assert.match(reading.content[0].text, /Preview only/);
  const answer = respond(card, choice('approve'));
  await assert.rejects(run({ ...body, subject: 'changed' }, answer), /no longer matches/);
  await assert.rejects(run(body, answer), /no longer matches/);
  const other = await run(body, fresh);
  await assert.rejects(run(body, respond(other, { action: 'accept', content: {} })), /No approval/);
  assert.equal(writes, 0);
  const long = { ...body, body: { contentType: 'Text', content: 'long '.repeat(500) + 'last word' } };
  const preview = (await run(long, fresh)).content[0].text;
  assert.match(preview, /last word/);
  assert.doesNotMatch(preview, /example.invalid/);
  const id = /reviewId ([a-f0-9-]+)/.exec(preview)[1];
  const pending = await run(long, fresh, id);
  assert.equal(writes, 0);
  const accepted = respond(pending, choice('approve'));
  await run(long, accepted, id);
  await assert.rejects(run(long, accepted, id), /no longer matches/);
  assert.equal(writes, 1);
});

test('long reviews ignore JSON object key order but bind values and array order', () => {
  const gate = approvalGate();
  const signal = new AbortController().signal;
  const run = (body, mcpReq, reviewId) => gate(operations.get('create-draft-email'), { body }, 'lab',
    signal, { mcpReq, revision: 'session', reviewId });
  const text = 'body '.repeat(400);
  const recipients = ['a', 'b'].map(name => ({ emailAddress: { name, address: name + '@example.invalid' } }));
  const original = { subject: 'Demo', body: { contentType: 'text', content: text }, toRecipients: recipients };
  const reordered = {
    toRecipients: recipients.map(({ emailAddress: { name, address } }) => ({ emailAddress: { address, name } })),
    body: { content: text, contentType: 'text' }, subject: 'Demo'
  };
  const previewId = () => /reviewId ([a-f0-9-]+)/.exec(run(original, fresh).content[0].text)[1];
  const id = previewId();
  const card = run(reordered, fresh, id);
  const answer = respond(card, choice('approve'));
  assert.equal(run(original, answer, id), true);
  assert.throws(() => run(reordered, answer, id), /no longer matches/);
  for (const change of [{ toRecipients: recipients.toReversed() }, { body: { ...original.body, content: text + '!' } }]) {
    const changed = { ...original, ...change };
    assert.throws(() => run(changed, fresh, previewId()), /no longer matches/);
    const next = previewId();
    const pending = run(original, fresh, next);
    assert.throws(() => run(changed, respond(pending, choice('approve')), next), /no longer matches/);
  }
});

test('every write gets a distinct card with a safe first choice', () => {
  const gate = approvalGate();
  for (const operation of operations.values()) {
    if (operation.risk === 'read') continue;
    const card = gate(operation, { userId: 'target' }, 'lab', new AbortController().signal, { mcpReq: fresh, revision: 'r' });
    const field = card.inputRequests.review.params.requestedSchema.properties.decision;
    assert.equal(field.oneOf[0].const, 'cancel');
    assert.match(field.description, /lab.*target/s);
  }
});

test('only new calendar events with an explicit empty attendee list use the appointment label', () => {
  const gate = approvalGate();
  const signal = new AbortController().signal;
  const label = (name, body) => {
    const card = gate(operations.get(name), { body }, 'lab', signal, { mcpReq: fresh, revision: 'r' });
    const field = card.inputRequests.review.params.requestedSchema.properties.decision;
    return field.oneOf.find(option => option.const === 'approve').title;
  };
  const guest = { emailAddress: { address: 'guest@example.invalid' } };
  assert.equal(label('create-calendar-event', { attendees: [] }), 'Create appointment once');
  for (const body of [{}, { attendees: null }, { attendees: [guest] }, { attendees: [], Attendees: [guest] }]) {
    assert.equal(label('create-calendar-event', body), 'Send or notify once');
  }
  assert.equal(label('update-calendar-event', { attendees: [] }), 'Send or notify once');
});

test('native custom registration advances only on a matching explicit answer', vaultTest, async t => {
  isolateVault(t);
  const dir = mkdtempSync(join(tmpdir(), 'm365-local-account-'));
  t.after(() => rmSync(dir, { recursive: true, maxRetries: 3 }));
  saveSettings(dir, { ...starter(), mode: 'live' });
  let logins = 0;
  const cards = accountCards(dir, async () => {
    logins++;
    return { username: 'test@example.invalid', msal: 'synthetic-only' };
  });
  const signal = new AbortController().signal;
  const args = { action: 'add', accountAlias: 'lab', registration: 'custom' };
  const submit = (card, content) => cards({ registration: 'custom', accountAlias: 'lab', action: 'add' }, signal, {
    requestState: () => card.requestState, inputResponses: { account: { action: 'accept', content } }
  });
  const ids = await cards(args, signal, fresh);
  const fields = ids.inputRequests.account.params.requestedSchema;
  assert.deepEqual(fields.required, ['tenantId', 'clientId']);
  const consent = await submit(ids, { tenantId: '00000000-0000-0000-0000-000000000001', clientId: '00000000-0000-0000-0000-000000000002' });
  assert.equal(logins, 0);
  assert.match(consent.inputRequests.account.params.requestedSchema.properties.decision.description, /Mail.Read/);
  const final = await submit(consent, { decision: 'approve' });
  assert.equal(logins, 1);
  assert.doesNotMatch(JSON.stringify(final), /synthetic-only/);
  await assert.rejects(submit(final, { decision: 'cancel' }), /Cancelled/);
  await assert.rejects(submit(final, { decision: 'approve' }), /Cancelled/);
  assert.equal(logins, 1);
});

test('device code stays on a one-use loopback page', async () => {
  const control = new AbortController();
  try {
    await assert.rejects(devicePage('<script>', control.signal, assert.fail), /Unexpected/);
    await devicePage('EXAMPLE', control.signal, async url => {
      assert.equal(new URL(url).hostname, '127.0.0.1');
      assert.doesNotMatch(url, /EXAMPLE/);
      assert.equal((await fetch(url + 'extra')).status, 404);
      const response = await fetch(url);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
      assert.match(await response.text(), /EXAMPLE/);
      await assert.rejects(fetch(url));
    });
  } finally { control.abort(); }
});
