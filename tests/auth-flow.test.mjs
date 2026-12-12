import { saveSettings, vaultTest, isolateVault } from './profile.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { Socket } from 'node:net';
import { createHash } from 'node:crypto';
import { request } from 'node:http';
import { accountSteps } from '../lib/account.mjs';
import { acquire, signInFailure } from '../lib/interactive.mjs';
import { openMicrosoft } from '../lib/browser.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { aliases, builtinId, cacheRevision, delegated, logout, savedAccount } from '../lib/auth.mjs';
import { starter } from '../lib/config.mjs';

async function login(dir, show) {
  return manageAccount(dir, { action: 'device', accountAlias: 'primary' }, new AbortController().signal, {
    review: () => true,
    signIn: (settings, method) => acquire(settings, method, show)
  });
}

async function manageAccount(dir, args, signal, ui) {
  const flow = accountSteps(dir, args, signal, ui.signIn);
  let step = await flow.next();
  while (!step.done) step = await flow.next(ui.review(step.value));
  return step.value;
}

const tenant = '00000000-0000-0000-0000-000000000001';
const client = '00000000-0000-0000-0000-000000000002';
const user = '00000000-0000-0000-0000-000000000003';
const account = 'demo@example.invalid';
const origin = 'https://login.microsoftonline.com';
const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');

// MSAL Node 7 uses the global fetch transport. No request in this test can
// reach a network. Block direct socket connections as a separate safeguard.
function fakeIdentity(t, registration, onRefresh, browser, identity) {
  const authority = registration === 'builtin' ? 'organizations' : tenant;
  const clientId = registration === 'builtin' ? builtinId : client;
  const root = origin + '/' + authority;
  const calls = [];
  if (!browser) t.mock.method(Socket.prototype, 'connect', () => assert.fail('Unexpected socket in offline test'));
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
    } else if (browser) {
      assert.equal(body.get('grant_type'), 'authorization_code');
      assert.equal(body.get('code'), 'mock-code');
      assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), browser.challenge);
    } else {
      assert.equal(body.get('grant_type'), 'device_code');
      assert.equal(body.get('device_code'), 'synthetic');
    }
    const claims = {
      aud: clientId, preferred_username: identity ? identity.name : account, oid: user, sub: user, tid: tenant,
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

test('custom browser uses a real MSAL loopback callback, state and PKCE with mocked identity', { timeout: 15000 }, async t => {
  const browser = {};
  fakeIdentity(t, 'custom', undefined, browser);
  const config = { ...starter(), mode: 'live', client: 'custom', tenantId: tenant, clientId: client };
  const session = await acquire(config, 'browser', async ({ url }) => {
    const target = new URL(url);
    assert.equal(target.origin, origin);
    assert.equal(target.pathname, '/' + tenant + '/oauth2/v2.0/authorize');
    const params = target.searchParams;
    assert.equal(params.get('code_challenge_method'), 'S256');
    assert.equal(params.get('prompt'), 'select_account');
    browser.challenge = params.get('code_challenge');
    const redirect = new URL(params.get('redirect_uri'));
    assert.equal(redirect.hostname, 'localhost');
    function post(state) {
      return new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port: redirect.port, method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, res => {
          res.resume();
          resolve(res.statusCode);
        });
        req.on('error', reject);
        req.end(new URLSearchParams({ state, code: 'mock-code' }).toString());
      });
    }
    assert.equal(await post('wrong-state'), 400);
    assert.equal(await post(params.get('state')), 200);
  });
  assert.equal(session.username, account);
  assert.ok(session.msal.includes('offline-access'));
  assert.throws(() => openMicrosoft('https://example.invalid/'), /Unexpected/);
});

test('Account actions require review, preserve existing sessions and never return credentials', vaultTest, async t => {
  isolateVault(t);
  const dir = mkdtempSync(join(tmpdir(), 'hermes-local-ui-'));
  t.after(() => rmSync(dir, { recursive: true, maxRetries: 3 }));
  const config = { ...starter(), mode: 'live' };
  saveSettings(dir, config);
  fakeIdentity(t, 'builtin');
  const run = (action, review) => manageAccount(dir, { action }, new AbortController().signal, {
    review, signIn: (settings, method) => acquire(settings, method, prompt => assert.equal(prompt.code, 'OFFLINE'))
  });
  await assert.rejects(run('connect', () => false), /Cancelled/);
  assert.equal(cacheRevision(dir, 'primary'), null);
  const success = await run('connect', () => true);
  assert.doesNotMatch(JSON.stringify(success), /example.invalid|offline|token/i);
  const saved = cacheRevision(dir, 'primary');
  assert.ok(saved);
  const shown = await run('show', prompt => prompt.details === account);
  assert.doesNotMatch(JSON.stringify(shown), /example.invalid/);
  await assert.rejects(run('connect', prompt => prompt.button === 'Open Microsoft'), /Cancelled/);
  await assert.rejects(run('disconnect', () => false), /Cancelled/);
  assert.equal(cacheRevision(dir, 'primary'), saved);
  await run('disconnect', () => true);
  assert.equal(cacheRevision(dir, 'primary'), null);
});

test('a concurrent logout prevents a pending token refresh from restoring access', vaultTest, async t => {
  isolateVault(t);
  const prefix = join(tmpdir(), 'hermes-m365-race-');
  const dir = mkdtempSync(prefix);
  t.after(() => {
    assert.ok(dir.startsWith(prefix) && dir.length === prefix.length + 6);
    rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  fakeIdentity(t, 'custom', () => logout(dir, 'primary'));
  const config = { ...starter(), mode: 'live', client: 'custom', tenantId: tenant, clientId: client };
  saveSettings(dir, config);
  await login(dir, () => {});
  await assert.rejects(delegated(dir, config, 'primary'), /changed/);
  assert.equal(cacheRevision(dir, 'primary'), null);
});

for (const registration of ['builtin', 'custom']) {
  test(`offline MSAL device flow and protected cache for ${registration}`, vaultTest, async t => {
    isolateVault(t);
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
    await login(dir, response => {
      assert.equal(response.code, 'OFFLINE');
      prompts++;
    });
    assert.equal(prompts, 1);
    assert.equal(await savedAccount(dir, 'primary'), account);
    const initial = cacheRevision(dir, 'primary');
    assert.ok(initial);
    const before = calls.length;
    const session = await delegated(dir, config, 'primary');
    assert.equal(session.account, account);
    assert.equal(session.revision, cacheRevision(dir, 'primary'));
    if (registration === 'custom') {
      assert.equal(session.token, 'offline-renewed');
      assert.notEqual(session.revision, initial);
      assert.equal(calls.at(-1), '/' + tenant + '/oauth2/v2.0/token');
      const afterRefresh = calls.length;
      assert.equal((await delegated(dir, config, 'primary')).token, 'offline-renewed');
      assert.equal(calls.length, afterRefresh);
    } else {
      assert.equal(session.token, 'offline-access');
      assert.equal(calls.length, before);
    }
    await assert.rejects(delegated(dir, { ...config, tools: ['get-calendar-view'] }, 'primary'), /permissions changed/);
    logout(dir, 'primary');
    assert.equal(cacheRevision(dir, 'primary'), null);
    await assert.rejects(delegated(dir, config, 'primary'), /m365-setup/);
  });
}

test('add a separate custom client, renew, reject ambiguity and disconnect one alias', vaultTest, async t => {
  isolateVault(t);
  const dir = mkdtempSync(join(tmpdir(), 'm365-multiple-'));
  t.after(() => rmSync(dir, { recursive: true, maxRetries: 3 }));
  const config = { ...starter(), mode: 'live' };
  saveSettings(dir, config);
  const identity = { name: account };
  const run = (action, options) => manageAccount(dir, { action, ...options }, new AbortController().signal, {
    review: prompt => prompt.registration ? { tenantId: tenant, clientId: client } : true,
    signIn: (settings, method) => acquire(settings, method, () => {})
  });
  fakeIdentity(t, 'builtin', undefined, undefined, identity);
  await run('connect');
  const original = cacheRevision(dir, 'primary');
  t.mock.restoreAll();
  identity.name = 'lab@example.invalid';
  fakeIdentity(t, 'custom', undefined, undefined, identity);
  const lab = { accountAlias: 'lab' };
  const response = await run('add-device', { ...lab, registration: 'custom' });
  assert.doesNotMatch(JSON.stringify(response), /example.invalid|offline|00000000/);
  assert.deepEqual(aliases(dir), ['lab', 'primary']);
  for (const action of ['connect', 'show', 'disconnect']) await assert.rejects(run(action), /accountAlias/);
  for (const accountAlias of ['lab', 'primary', 'Lab', 'a/b', '', '..', 'a'.repeat(32)]) {
    await assert.rejects(run('add', { accountAlias, registration: 'profile' }), /alias/);
  }
  await run('device', lab);
  assert.equal((await delegated(dir, config, 'lab')).account, identity.name);
  assert.equal(await savedAccount(dir, 'primary'), account);
  await run('disconnect', lab);
  assert.deepEqual(aliases(dir), ['primary']);
  assert.equal(cacheRevision(dir, 'primary'), original);
  await assert.rejects(run('show', lab), /accountAlias/);
});

test('sign-in guidance includes no provider messages, codes or arbitrary identifiers', () => {
  for (const [errorCode, expected] of [['expired_token', /expired/], ['invalid_client', /public client/],
    ['consent_required', /consent/], ['access_denied', /blocked/], ['private', /localhost/]]) {
    const hint = signInFailure({ errorCode, message: 'private' }, 'browser');
    assert.match(hint, expected);
    assert.doesNotMatch(hint, /private/);
  }
  assert.match(signInFailure(new Error('private'), 'device'), /device sign-in policy/);
});
