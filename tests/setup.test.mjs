import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkGrant, identity } from '../lib/auth.mjs';
import { catalog, readSettings, starter, updateProfile, validate } from '../lib/config.mjs';
import manifest from '../plugin.json' with { type: 'json' };
import { saveSettings } from './profile.mjs';
import { bridge } from '../lib/bridge.mjs';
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

test('native switches match all catalog defaults, permissions and labels', t => {
  const dir = directory(t);
  const schema = manifest.extensions['com.nousresearch.hermes'].config_schema;
  assert.equal(Object.keys(schema).length, catalog.length + 4);
  for (const entry of catalog) {
    const field = schema[entry.name];
    assert.equal(field.type, 'boolean');
    assert.equal(field.default, entry.starter);
    assert.ok(field.label.includes(entry.service));
    assert.ok(field.description.includes(entry.scopes.join(', ')));
    if (entry.risk !== 'read') assert.match(field.description, /approval/);
  }
  assert.deepEqual(readSettings(dir).config, starter());
  assert.deepEqual(readdirSync(dir), []);
});

test('native profile changes are isolated, sparse and independent of unrelated settings', t => {
  const dir = directory(t);
  const other = directory(t);
  const config = join(dir, 'config.yaml');
  const yaml = 'plugins:\n  entries:\n    microsoft365:\n      settings:\n        get-mail-message: false\n        create-draft-email: true\n';
  writeFileSync(config, yaml);
  const result = readSettings(dir);
  assert.deepEqual(result.config.tools, ['list-mail-messages', 'create-draft-email', 'get-calendar-view']);
  assert.deepEqual(readSettings(other).config, starter());
  writeFileSync(config, yaml + 'unrelated: 1\n');
  assert.equal(readSettings(dir).revision, result.revision);
  writeFileSync(config, yaml.replace('false', 'true'));
  assert.notEqual(readSettings(dir).revision, result.revision);
});

test('invalid Hermes settings fail closed without quoting profile content', t => {
  const dir = directory(t);
  for (const settings of ['{send-mail: "false"}', '{graph-batch: true}', '{client: custom}', '[]', 'invalid', '[private-value']) {
    writeFileSync(join(dir, 'config.yaml'), 'plugins:\n  entries:\n    microsoft365:\n      settings: ' + settings);
    assert.throws(() => readSettings(dir), error => !error.message.includes('private-value'));
  }
});

test('turning every tool off exposes no operations', async t => {
  const dir = directory(t);
  saveSettings(dir, { ...starter(), tools: [] });
  const session = await bridge(dir);
  assert.deepEqual(session.tools, []);
  await assert.rejects(session.call(), /disabled/);
  await session.close();
});

test('configuration is a closed contract, with no arbitrary scopes or client secrets', () => {
  const config = starter();
  for (const bad of [{ client: 'custom' }, { tenantId: 'other' }, { clientSecret: 'invalid' },
    { tools: ['.*'] }, { tools: [...config.tools, ...config.tools] },
    { scope: 'Mail.Send' }, { mode: 'auto' }, { tools: ['login'] }]) {
    assert.throws(() => validate({ ...config, ...bad }));
  }
  assert.equal(identity(config).clientId, getDefaultClientId());
});

test('concurrent changes are refused and the profile lock is released on error', t => {
  const dir = directory(t);
  assert.throws(() => updateProfile(dir, () => updateProfile(dir, assert.fail)), /busy/);
  assert.deepEqual(readdirSync(dir), []);
  assert.equal(updateProfile(dir, () => 'ok'), 'ok');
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
