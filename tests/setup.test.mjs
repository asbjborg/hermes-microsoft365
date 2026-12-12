import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkGrant, identity } from '../lib/auth.mjs';
import { catalog, readSettings, scopes, starter, updateProfile, validate } from '../lib/config.mjs';
import manifest from '../plugin.json' with { type: 'json' };
import { saveSettings } from './profile.mjs';
import { liveBridgeFactory } from '../lib/bridge.mjs';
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
  assert.equal(Object.keys(schema).length, catalog.length + 5);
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

test('presets override manual picks without losing them or carrying writes into read-only mode', t => {
  const dir = directory(t);
  const schema = manifest.extensions['com.nousresearch.hermes'].config_schema;
  assert.equal(schema.selection.default, 'Manual');
  const select = selection => {
    saveSettings(dir, { ...starter(), tools: ['delete-mail-message'], selection });
    return readSettings(dir);
  };
  const reads = catalog.filter(entry => entry.risk === 'read').map(entry => entry.name);
  assert.equal(reads.length, 42);
  assert.equal(catalog.length, 59);
  const choices = {
    Manual: ['delete-mail-message'], Starter: starter().tools, 'All reads': reads,
    'All 59 (send + delete)': catalog.map(entry => entry.name), None: []
  };
  assert.deepEqual(schema.selection.choices, Object.keys(choices));
  for (const [selection, expected] of Object.entries(choices)) {
    const saved = select(selection);
    assert.deepEqual(saved.config.tools, expected);
    assert.equal(saved.selection, selection);
    assert.deepEqual(readSettings(dir), saved);
  }
  assert.equal(scopes(select('All reads').config).length, 12);
  assert.deepEqual(scopes(select('None').config), []);
  assert.throws(() => select('all'), /Invalid tool selection/);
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
  const session = await liveBridgeFactory(dir)();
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
  const custom = { ...config, client: 'custom', tenantId: 'one' };
  const grant = { ...result, tenantId: 'one', scopes: [...result.scopes, 'https://graph.microsoft.com/User.Read'] };
  checkGrant(custom, grant);
  checkGrant(custom, { ...result, tenantId: 'one' });
  assert.throws(() => checkGrant(config, grant), /Unexpected User.Read/);
  assert.throws(() => checkGrant(custom, { ...grant, scopes: ['User.Read', 'Mail.Read'] }), /Missing Calendars.Read/);
  for (const extra of ['User.Read.All', 'User.ReadBasic.All', 'Mail.Send', 'https://example.invalid/User.Read']) {
    assert.throws(() => checkGrant(custom, { ...grant, scopes: [...grant.scopes, extra] }),
      error => error.message.includes('Unexpected ') && !error.message.includes('example.invalid'));
  }
  assert.throws(() => checkGrant(config, { ...result, scopes: ['Mail.Read'] }), /differ/);
  assert.throws(() => checkGrant(config, { ...result, scopes: [...result.scopes, 'Mail.Send'] }), /differ/);
  assert.throws(() => checkGrant({ ...config, client: 'custom', tenantId: 'one' }, { ...result, tenantId: 'two' }), /tenant/);
});
