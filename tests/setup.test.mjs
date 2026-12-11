import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkGrant, identity } from '../lib/auth.mjs';
import { readSettings, saveSettings, starter, updateProfile, validate } from '../lib/config.mjs';
import { setup } from '../lib/setup.mjs';
import { getDefaultClientId } from '@softeria/ms-365-mcp-server/dist/cloud-config.js';

function directory(t) {
  const prefix = join(tmpdir(), 'm365-settings-');
  const dir = mkdtempSync(prefix);
  t.after(() => {
    assert.ok(dir.startsWith(prefix) && dir.length === prefix.length + 6);
    rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  return dir;
}

test('setup serves local resources and blocks foreign saves, bad revisions and bad data', async t => {
  const dir = directory(t);
  const local = await setup(dir);
  t.after(() => local.close());
  const { origin, hash } = new URL(local.url);
  const session = { 'X-M365-Setup': hash.slice(1) };
  const page = await fetch(origin);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await page.text(), /Choose what Hermes can do/);
  const url = origin + '/api/state';
  assert.equal((await fetch(url)).status, 403);
  const info = await (await fetch(url, { headers: session })).json();
  assert.deepEqual(info.config, starter());
  assert.equal(info.revision, 'new');
  const config = { ...starter(), tools: ['get-schedule'], mode: 'live' };
  const save = (data, source, headers) => fetch(origin + '/api/save', { method: 'POST',
    headers: { Origin: source, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });
  const body = { config, revision: info.revision };
  assert.equal((await save(body, 'https://example.invalid', session)).status, 403);
  assert.equal((await save(body, origin, {})).status, 403);
  assert.equal((await save({ ...body, config: { ...config, tools: ['graph-batch'] } }, origin, session)).status, 400);
  assert.equal(readdirSync(dir).length, 0);
  assert.equal((await save(body, origin, session)).status, 200);
  assert.equal((await save(body, origin, session)).status, 400);
  assert.deepEqual(readSettings(dir).config, config);
  assert.deepEqual(readdirSync(dir), ['settings.json']);
});

test('damaged preferences stop the server but setup can back them up and restore the starter', async t => {
  const dir = directory(t);
  writeFileSync(join(dir, 'settings.json'), '{invalid');
  assert.throws(() => readSettings(dir), /Invalid settings/);
  const local = await setup(dir);
  t.after(() => local.close());
  const { origin, hash } = new URL(local.url);
  const headers = { 'X-M365-Setup': hash.slice(1), Origin: origin, 'Content-Type': 'application/json' };
  const { config, revision, diagnostics } = await (await fetch(origin + '/api/state', { headers })).json();
  assert.ok(diagnostics.some(check => check.status === 'error'));
  assert.deepEqual(config, starter());
  const result = await fetch(origin + '/api/save', { method: 'POST', headers, body: JSON.stringify({ config, revision }) });
  assert.equal(result.status, 200);
  assert.deepEqual(readSettings(dir).config, starter());
  assert.equal(readdirSync(dir).filter(name => name.startsWith('settings.invalid-')).length, 1);
});

test('configuration is a closed contract, with no arbitrary scopes or client secrets', () => {
  const config = starter();
  for (const bad of [{ client: 'custom' }, { tenantId: 'other' }, { clientSecret: 'invalid' },
    { tools: [] }, { tools: ['.*'] }, { tools: [...config.tools, ...config.tools] },
    { scope: 'Mail.Send' }, { mode: 'auto' }, { tools: ['login'] }]) {
    assert.throws(() => validate({ ...config, ...bad }));
  }
  assert.equal(identity(config).clientId, getDefaultClientId());
});

test('concurrent changes are refused and the profile lock is released on error', t => {
  const dir = directory(t);
  assert.throws(() => updateProfile(dir, () => saveSettings(dir, starter(), 'new')), /busy/);
  assert.deepEqual(readdirSync(dir), []);
  saveSettings(dir, starter(), 'new');
  assert.deepEqual(readdirSync(dir), ['settings.json']);
});

test('reject missing and extra Graph grants and a mismatched tenant', () => {
  const config = starter();
  const result = { accessToken: 'synthetic', account: { username: 'test@example.invalid' }, expiresOn: new Date(Date.now() + 3600000),
    scopes: ['https://graph.microsoft.com/mail.read', 'Calendars.Read', 'profile', 'openid', 'offline_access'] };
  checkGrant(config, result);
  assert.throws(() => checkGrant(config, { ...result, scopes: ['Mail.Read'] }), /differ/);
  assert.throws(() => checkGrant(config, { ...result, scopes: [...result.scopes, 'Mail.Send'] }), /differ/);
  assert.throws(() => checkGrant({ ...config, client: 'custom', tenantId: 'one' }, { ...result, tenantId: 'two' }), /tenant/);
});
