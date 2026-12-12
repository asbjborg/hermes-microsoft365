import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { cacheName, cacheRevision, storage } from '../lib/auth.mjs';
import { browserCommand, desktopAvailable, openMicrosoft } from '../lib/browser.mjs';
import { starter } from '../lib/config.mjs';
import { runAccount, terminalAction, terminalDevice } from '../lib/terminal.mjs';
import { isolateVault, saveSettings, vaultTest } from './profile.mjs';

function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'm365-tty-'));
  t.after(() => rmSync(dir, { recursive: true, maxRetries: 3 }));
  return dir;
}

test('only local desktops launch browsers, with fixed commands on Unix', () => {
  assert.equal(browserCommand('darwin'), '/usr/bin/open');
  assert.equal(browserCommand('linux'), '/usr/bin/xdg-open');
  assert.throws(() => browserCommand('unknown'), /Unsupported/);
  assert.equal(desktopAvailable('win32', {}), true);
  assert.equal(desktopAvailable('darwin', {}), true);
  assert.equal(desktopAvailable('linux', { DISPLAY: ':1' }), true);
  assert.equal(desktopAvailable('linux', { WAYLAND_DISPLAY: 'wayland-0' }), true);
  assert.equal(desktopAvailable('linux', {}), false);
  assert.equal(desktopAvailable('linux', { SSH_CONNECTION: 'remote', DISPLAY: ':1' }), false);
  assert.equal(desktopAvailable('darwin', { SSH_TTY: '/dev/ttys004' }), false);
});

test('validate Microsoft destinations before launch and respect cancelled requests', async () => {
  const path = '/00000000-0000-0000-0000-000000000001/oauth2/v2.0/authorize';
  const signal = AbortSignal.abort();
  for (const host of ['http://login.microsoftonline.com', 'https://login.microsoftonline.com.example.invalid',
    'https://login.microsoftonline.com:123', 'https://user@login.microsoftonline.com', 'file://', 'bad input']) {
    assert.throws(() => openMicrosoft(host + path, signal), /Unexpected/);
  }
  assert.throws(() => openMicrosoft('https://login.microsoftonline.com/other', signal), /Unexpected/);
  await assert.rejects(openMicrosoft('https://login.microsoftonline.com' + path, signal), { name: 'AbortError' });
});

test('terminal commands never emit credentials to a pipe or accept app IDs on argv', () => {
  const result = spawnSync(process.execPath, ['bin/account.mjs', 'login'], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /private interactive terminal/);
  assert.equal(result.stdout, '');
  assert.deepEqual(terminalAction(['login']), { action: 'device', accountAlias: 'primary' });
  assert.deepEqual(terminalAction(['login', 'lab']), { action: 'device', accountAlias: 'lab' });
  for (const registration of ['custom', 'builtin', 'profile']) {
    assert.deepEqual(terminalAction(['login', 'lab', registration]), { action: 'add-device', accountAlias: 'lab', registration });
  }
  for (const args of [['login', 'primary', 'custom'], ['show', 'lab', 'custom'], ['logout', '../lab'],
    ['login', 'lab', 'custom', 'id'], ['login', 'lab', 'unexpected'], []]) {
    assert.throws(() => terminalAction(args), /alias|Use/);
  }
});

test('only the validated device code reaches the temporary terminal screen', async () => {
  const output = { isTTY: true, text: '', write(text) { this.text += text; } };
  const signal = new AbortController().signal;
  const worker = async (config, method, lifetime, show) => {
    assert.equal(method, 'device');
    assert.equal(lifetime, signal);
    show({ code: 'OFFLINE', message: 'untrusted', verificationUri: 'https://example.invalid' });
    throw new Error('test cancellation');
  };
  await assert.rejects(terminalDevice({}, 'device', signal, output, worker), /test cancellation/);
  assert.ok(output.text.startsWith('\x1b[?1049h') && output.text.endsWith('\x1b[?1049l'));
  assert.match(output.text, /https:\/\/www.microsoft.com\/devicelogin[\s\S]+OFFLINE/);
  assert.doesNotMatch(output.text, /untrusted|example.invalid/);
  output.text = '';
  await assert.rejects(terminalDevice({}, 'device', signal, output, (c, m, s, show) => show({ code: 'bad\nvalue' })), /Unexpected/);
  assert.equal(output.text, '');
  await assert.rejects(terminalDevice({}, 'device', signal, { isTTY: false }, assert.fail), /private/);
});

test('custom terminal sign-in previews permissions and requires approval before contacting Microsoft', async t => {
  const dir = profile(t);
  saveSettings(dir, { ...starter(), mode: 'live' });
  const answers = ['00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', ''];
  const prompts = [];
  await assert.rejects(runAccount(dir, terminalAction(['login', 'lab', 'custom']), new AbortController().signal,
    () => answers.shift(), text => prompts.push(text), assert.fail), /Cancelled/);
  assert.equal(answers.length, 0);
  assert.match(prompts.at(-1), /Account alias: lab[\s\S]*Calendars.Read[\s\S]*Mail.Read/);
  assert.equal(cacheRevision(dir, 'lab'), null);
});

test('terminal sign-in requires final identity confirmation and preserves a cancelled session', vaultTest, async t => {
  const dir = profile(t);
  isolateVault(t);
  saveSettings(dir, { ...starter(), mode: 'live' });
  const prompts = [];
  const signIn = async (config, method) => {
    assert.equal(config.client, 'builtin');
    assert.equal(method, 'device');
    return { username: 'test@example.invalid', msal: 'synthetic-only' };
  };
  const run = (argv, answers) => runAccount(dir, terminalAction(argv), new AbortController().signal,
    () => answers.shift(), text => prompts.push(text), signIn);
  await run(['login', 'lab', 'builtin'], ['y', 'y']);
  const revision = cacheRevision(dir, 'lab');
  assert.ok(revision);
  assert.match(prompts.at(-2), /test@example.invalid/);
  assert.doesNotMatch(prompts.join(' '), /synthetic-only/);
  await assert.rejects(run(['login', 'lab'], ['y', 'n']), /Cancelled/);
  assert.equal(cacheRevision(dir, 'lab'), revision);
  assert.equal(cacheRevision(dir, 'primary'), null);
});

test('terminal logout works without live mode and only removes a confirmed, unchanged alias', async t => {
  const dir = profile(t);
  mkdirSync(storage(dir), { recursive: true });
  const save = (alias, text) => writeFileSync(join(storage(dir), cacheName(alias)), text);
  save('primary', 'starter');
  save('lab', 'original');
  const original = cacheRevision(dir, 'primary');
  const run = answer => runAccount(dir, terminalAction(['logout', 'lab']), new AbortController().signal, answer, () => {}, assert.fail);
  await run(() => '');
  assert.ok(cacheRevision(dir, 'lab'));
  await assert.rejects(run(() => { save('lab', 'changed'); return 'y'; }), /changed/);
  assert.ok(cacheRevision(dir, 'lab'));
  await run(() => 'y');
  assert.equal(cacheRevision(dir, 'lab'), null);
  assert.equal(cacheRevision(dir, 'primary'), original);
});
