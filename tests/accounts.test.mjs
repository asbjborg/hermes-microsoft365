import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { cacheName, cacheRevision, storage } from '../lib/auth.mjs';
import { approvalGate } from '../lib/approval.mjs';
import { bridgeFactory, createBridge } from '../lib/bridge.mjs';
import { starter } from '../lib/config.mjs';
import { startUpstream } from '../lib/upstream.mjs';
import { saveSettings } from './profile.mjs';

test('a card issued after silent renewal survives a bridge rebuild exactly once', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'm365-renew-card-'));
  t.after(() => rmSync(dir, { recursive: true, maxRetries: 3 }));
  const config = { ...starter(), mode: 'live', tools: ['create-draft-email'] };
  saveSettings(dir, config);
  mkdirSync(storage(dir), { recursive: true });
  const file = join(storage(dir), cacheName('primary'));
  writeFileSync(file, 'before');
  let renew = true;
  let writes = 0;
  const rebuild = bridgeFactory(dir, async () => {
    if (renew) {
      writeFileSync(file, 'renewed');
      renew = false;
    }
    return { account: 'test@example.invalid', token: 'test', expires: Date.now() + 3600000,
      revision: cacheRevision(dir, 'primary') };
  }, async () => ({
    async close() {},
    async call(name, args) {
      assert.equal(name, 'create-draft-email');
      assert.equal(args.confirm, true);
      writes++;
      return { content: [] };
    }
  }));
  let connection = await rebuild();
  t.after(() => connection.close());
  const refresh = async () => {
    await connection.close();
    connection = await rebuild();
  };
  const request = { name: 'create-draft-email', arguments: { accountAlias: 'primary', body: { subject: 'Demo' } } };
  const signal = new AbortController().signal;
  async function card() {
    const result = await connection.call(request, signal, { requestState: () => undefined });
    assert.equal(result.resultType, 'input_required');
    return () => connection.call(request, signal, { requestState: () => result.requestState,
      inputResponses: { review: { action: 'accept', content: { decision: 'approve' } } } });
  }
  const before = cacheRevision(dir, 'primary');
  const approve = await card();
  assert.notEqual(cacheRevision(dir, 'primary'), before);
  await refresh();
  assert.equal(writes, 0);
  await approve();
  await assert.rejects(approve(), /no longer matches/);
  const replaced = await card();
  writeFileSync(file, 'different-session');
  await refresh();
  await assert.rejects(replaced(), /no longer matches/);
  const changed = await card();
  saveSettings(dir, { ...config, tools: [...config.tools, 'list-mail-messages'] });
  await refresh();
  await assert.rejects(changed(), /no longer matches/);
  assert.equal(writes, 1);
});

test('route separate accounts, retry reads only and review the exact draft account', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'm365-alias-'));
  t.after(() => rmSync(dir, { recursive: true, maxRetries: 3 }));
  saveSettings(dir, { ...starter(), mode: 'live', tools: ['list-planner-tasks', 'create-draft-email'] });
  mkdirSync(storage(dir), { recursive: true });
  const save = alias => writeFileSync(join(storage(dir), cacheName(alias)), 'synthetic-' + alias);
  save('primary');
  save('lab');
  const requests = [];
  let statuses = [503, 200, 429, 200, 503, 503, 429];
  const graph = createServer((req, res) => {
    requests.push([req.method, req.headers.authorization, Date.now(), req.url]);
    const status = statuses.shift();
    res.writeHead(status || 500, { 'Content-Type': 'application/json', 'Retry-After': '1' });
    res.end(status === 200 ? '{"value":[]}' : '{"error":{"code":"UnknownError","message":"<html>private</html>"}}');
  });
  graph.listen(0, '127.0.0.1');
  await once(graph, 'listening');
  t.after(() => graph.close());
  const approval = approvalGate();
  const auth = async (home, config, alias) => ({
    account: alias + '@example.invalid', token: 'test-' + alias, expires: Date.now() + 3600000, revision: cacheRevision(home, alias)
  });
  const connection = await createBridge(dir, auth,
    (config, token) => startUpstream(config, token, 'http://127.0.0.1:' + graph.address().port),
    (operation, args, identity, signal, context) => {
      assert.equal(identity, 'lab · lab@example.invalid');
      assert.deepEqual(args, { body: { subject: 'Demo' } });
      const result = approval(operation, args, identity, signal, context);
      if (result === true && requests.length === 7) save('other');
      return result;
    });
  t.after(() => connection.close());
  const call = (name, args, mcpReq) => connection.call({ name, arguments: args }, new AbortController().signal, mcpReq);
  const read = 'list-planner-tasks';
  const draft = async decision => {
    const args = { accountAlias: 'lab', body: { subject: 'Demo' } };
    const first = await call('create-draft-email', args, { requestState: () => undefined });
    assert.equal(first.resultType, 'input_required');
    return call('create-draft-email', args, {
      requestState: () => first.requestState,
      inputResponses: { review: { action: 'accept', content: { decision } } }
    });
  };
  for (const { inputSchema } of connection.tools) {
    assert(inputSchema.required.includes('accountAlias'));
    assert.deepEqual(inputSchema.properties.accountAlias.enum, ['lab', 'primary']);
  }
  for (const args of [{}, { accountAlias: 'missing' }, { accountAlias: '../lab' }, { accountAlias: 'lab', account: 'primary' }]) {
    await assert.rejects(call(read, args), /alias|disabled/i);
  }
  assert.equal(requests.length, 0);
  for (const accountAlias of ['lab', 'primary', 'lab']) {
    const result = await call(read, { accountAlias });
    assert.equal(result.content.at(-1).text, 'Account alias: ' + accountAlias);
    if (requests.length === 6) {
      assert.match(result.content[0].text, /503/);
      assert.doesNotMatch(JSON.stringify(result), /private|html/);
    } else assert.equal(result.isError, false);
  }
  assert.ok(requests[3][2] - requests[2][2] >= 950);
  await assert.rejects(draft('cancel'), /No approval/);
  assert.equal(requests.length, 6);
  assert.match((await draft('approve')).content[0].text, /429/);
  await assert.rejects(draft('approve'), /changed/);
  assert.deepEqual(requests.map(([method, token]) => [method, token]), [
    ['GET', 'Bearer test-lab'], ['GET', 'Bearer test-lab'],
    ['GET', 'Bearer test-primary'], ['GET', 'Bearer test-primary'],
    ['GET', 'Bearer test-lab'], ['GET', 'Bearer test-lab'], ['POST', 'Bearer test-lab']
  ]);
  assert.ok(requests.every(req => !req[3].includes('accountAlias')));
});
