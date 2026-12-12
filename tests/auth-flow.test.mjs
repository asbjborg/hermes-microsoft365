import { saveSettings } from './profile.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { builtinId, cacheRevision, delegated, login, logout } from '../lib/auth.mjs';
import { starter, readSettings } from '../lib/config.mjs';

const tenant = '00000000-0000-0000-0000-000000000001';
const client = '00000000-0000-0000-0000-000000000002';
const user = '00000000-0000-0000-0000-000000000003';
const account = 'demo@example.invalid';
const origin = 'https://login.microsoftonline.com';
const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');

// MSAL Node 7 uses the global fetch transport. No request in this test can
// reach a network. Block direct socket connections as a separate safeguard.
function fakeIdentity(t, registration, onRefresh) {
  const authority = registration === 'builtin' ? 'organizations' : tenant;
  const clientId = registration === 'builtin' ? builtinId : client;
  const root = origin + '/' + authority;
  const calls = [];
  t.mock.method(Socket.prototype, 'connect', () => assert.fail('Unexpected socket in offline test'));
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { origin: host, pathname } = new URL(url);
    assert.equal(host, origin);
    calls.push(pathname);
    if (options.method === 'GET') {
      assert.equal(pathname, '/' + authority + '/v2.0/.well-known/openid-configuration');
      return Response.json({
        authorization_endpoint: root + '/oauth2/v2.0/authorize',
        token_endpoint: root + '/oauth2/v2.0/token',
        issuer: root + '/v2.0',
        jwks_uri: root + '/discovery/v2.0/keys'
      });
    }

    assert.equal(options.method, 'POST');
    const body = new URLSearchParams(options.body);
    assert.equal(body.get('client_id'), clientId);
    assert.equal(body.has('client_secret'), false);
    assert.deepEqual(body.get('scope').split(' ').sort(), ['Calendars.Read', 'Mail.Read', 'offline_access', 'openid', 'profile']);
    if (pathname === '/' + authority + '/oauth2/v2.0/devicecode') {
      return Response.json({
        verification_uri: 'https://example.invalid/', message: 'Offline sign-in',
        user_code: 'OFFLINE', device_code: 'synthetic', expires_in: 60, interval: 1
      });
    }
    assert.equal(pathname, '/' + authority + '/oauth2/v2.0/token');
    const refresh = body.get('grant_type') === 'refresh_token';
    if (refresh) {
      assert.equal(registration, 'custom');
      assert.equal(body.get('refresh_token'), 'offline-refresh');
      if (onRefresh) onRefresh();
    } else {
      assert.equal(body.get('grant_type'), 'device_code');
      assert.equal(body.get('device_code'), 'synthetic');
    }
    const claims = {
      aud: clientId, preferred_username: account, oid: user, sub: user, tid: tenant,
      iss: origin + '/' + tenant + '/v2.0', exp: Math.floor(Date.now() / 1000) + 3600
    };
    return Response.json({
      token_type: 'Bearer', scope: 'Mail.Read Calendars.Read profile openid' + (registration === 'custom' ? ' User.Read' : ''),
      // Force one silent refresh on the custom registration.
      expires_in: !refresh && registration === 'custom' ? 30 : 3600,
      access_token: refresh ? 'offline-renewed' : 'offline-access', refresh_token: 'offline-refresh',
      client_info: encode({ uid: user, utid: tenant }),
      id_token: encode({ alg: 'none' }) + '.' + encode(claims) + '.'
    });
  });
  return calls;
}

test('a concurrent logout prevents a pending token refresh from restoring access', { skip: process.platform !== 'win32' }, async t => {
  const prefix = join(tmpdir(), 'hermes-m365-race-');
  const dir = mkdtempSync(prefix);
  t.after(() => {
    assert.ok(dir.startsWith(prefix) && dir.length === prefix.length + 6);
    rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  fakeIdentity(t, 'custom', () => logout(dir));
  const config = { ...starter(), mode: 'live', client: 'custom', tenantId: tenant, clientId: client };
  saveSettings(dir, config);
  await login(dir, readSettings(dir), () => {});
  await assert.rejects(delegated(dir, config), /changed/);
  assert.equal(cacheRevision(dir), null);
});

for (const registration of ['builtin', 'custom']) {
  test(`offline MSAL device flow and protected cache for ${registration}`, { skip: process.platform !== 'win32' }, async t => {
    const calls = fakeIdentity(t, registration);
    const prefix = join(tmpdir(), 'hermes-m365-auth-');
    const dir = mkdtempSync(prefix);
    t.after(() => {
      assert.ok(dir.startsWith(prefix) && dir.length === prefix.length + 6);
      rmSync(dir, { recursive: true, maxRetries: 3 });
    });
    const config = { ...starter(), mode: 'live', client: registration };
    if (registration === 'custom') Object.assign(config, { tenantId: tenant, clientId: client });
    saveSettings(dir, config);
    let prompts = 0;
    await login(dir, readSettings(dir), response => {
      assert.equal(response.message, 'Offline sign-in');
      prompts++;
    });
    assert.equal(prompts, 1);
    const initial = cacheRevision(dir);
    assert.ok(initial);
    const before = calls.length;
    const session = await delegated(dir, config);
    assert.equal(session.account, account);
    assert.equal(session.revision, cacheRevision(dir));
    if (registration === 'custom') {
      assert.equal(session.token, 'offline-renewed');
      assert.notEqual(session.revision, initial);
      assert.equal(calls.at(-1), '/' + tenant + '/oauth2/v2.0/token');
      const afterRefresh = calls.length;
      assert.equal((await delegated(dir, config)).token, 'offline-renewed');
      assert.equal(calls.length, afterRefresh);
    } else {
      assert.equal(session.token, 'offline-access');
      assert.equal(calls.length, before);
    }
    await assert.rejects(delegated(dir, { ...config, tools: ['get-calendar-view'] }), /permissions changed/);
    logout(dir);
    assert.equal(cacheRevision(dir), null);
    await assert.rejects(delegated(dir, config), /Sign in locally/);
  });
}
