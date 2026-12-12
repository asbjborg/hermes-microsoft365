import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { SetupError } from '../lib/config.mjs';
import { checkVault, configureKeyFile, guardVault, protect, resetEmptyVault, unprotect, vaultStatus } from '../lib/vault.mjs';

const linux = process.platform === 'linux';
const native = process.env.M365_TEST_NATIVE_VAULT === '1';
const sample = 'Synthetic session · 📅'.repeat(1000);

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hermes vault '));
  const key = process.env.M365_KEY_FILE;
  delete process.env.M365_KEY_FILE;
  t.after(() => {
    if (key !== undefined) process.env.M365_KEY_FILE = key;
    else delete process.env.M365_KEY_FILE;
    rmSync(dir, { recursive: true, maxRetries: 3 });
  });
  return dir;
}

function roundTrip(dir) {
  checkVault(dir);
  const encrypted = protect(dir, 'lab', sample);
  assert.ok(!encrypted.includes('Synthetic session'));
  assert.ok(encrypted !== protect(dir, 'lab', sample));
  assert.equal(unprotect(dir, 'lab', encrypted), sample);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { unprotect } from ${JSON.stringify(new URL('../lib/vault.mjs', import.meta.url).href)};
    import { readFileSync } from 'node:fs';
    process.stdout.write(unprotect(process.argv[1], 'lab', readFileSync(0, 'utf8')));
  `, dir], { input: encrypted, encoding: 'utf8', windowsHide: true, timeout: 25000 });
  assert.equal(child.status, 0, 'A separate server process must open the same test key.');
  assert.ok(child.stdout === sample);
  const altered = encrypted.slice(0, 40) + (encrypted[40] === 'A' ? 'B' : 'A') + encrypted.slice(41);
  assert.throws(() => unprotect(dir, 'lab', altered), SetupError);
  if (process.platform !== 'win32') {
    assert.throws(() => unprotect(dir, 'primary', encrypted), SetupError);
    assert.throws(() => unprotect(dir, 'lab', encrypted + '='), SetupError);
    assert.throws(() => unprotect(dir, 'lab', 'v2.' + encrypted.slice(3)), SetupError);
    const ref = join(dir, 'plugin-data', 'microsoft365', 'vault.id');
    const original = readFileSync(ref);
    writeFileSync(ref, 'bad reference');
    assert.throws(() => protect(dir, 'lab', sample), SetupError);
    assert.equal(readFileSync(ref, 'utf8'), 'bad reference');
    writeFileSync(ref, original);
    assert.ok(unprotect(dir, 'lab', encrypted) === sample);
  }
  return encrypted;
}

// CI explicitly provisions disposable Keychain and Secret Service environments.
test('native vault round-trips across processes without exposing the session', {
  skip: process.platform !== 'win32' && !native
}, t => {
  const dir = temporary(t);
  assert.equal(vaultStatus(dir).ok, true);
  assert.equal(existsSync(join(dir, 'plugin-data')), false);
  roundTrip(dir);
});

test('Linux file key binds sessions to the configured key, profile and alias', { skip: !linux }, t => {
  const dir = temporary(t);
  const key = join(dir, 'private key');
  writeFileSync(key, randomBytes(32), { mode: 0o400 });
  process.env.M365_KEY_FILE = key;
  assert.equal(vaultStatus(dir).ok, true);
  assert.equal(existsSync(join(dir, 'plugin-data')), false);
  assert.throws(() => unprotect(dir, 'lab', 'malformed'), SetupError);
  assert.equal(existsSync(join(dir, 'plugin-data')), false);
  const encrypted = roundTrip(dir);
  const second = join(dir, 'other');
  checkVault(second);
  assert.throws(() => unprotect(second, 'lab', encrypted), SetupError);
  const ref = join(dir, 'plugin-data', 'microsoft365', 'key.path');
  writeFileSync(ref, key + '\n', { mode: 0o600 });
  delete process.env.M365_KEY_FILE;
  assert.ok(unprotect(dir, 'lab', encrypted) === sample);
  process.env.M365_KEY_FILE = join(dir, 'different');
  assert.throws(() => checkVault(dir), SetupError);
  delete process.env.M365_KEY_FILE;
  chmodSync(ref, 0o644);
  assert.throws(() => checkVault(dir), SetupError);
  chmodSync(ref, 0o600);
  chmodSync(key, 0o600);
  writeFileSync(key, randomBytes(32));
  assert.throws(() => protect(dir, 'lab', sample), SetupError);
  assert.throws(() => unprotect(dir, 'lab', encrypted), SetupError);
  assert.equal(vaultStatus(dir).ok, false);
});

test('Linux rejects unsafe key paths and permissions before creating storage', { skip: !linux }, t => {
  const dir = temporary(t);
  const key = join(dir, 'private');
  const linked = join(dir, 'link');
  writeFileSync(key, randomBytes(32), { mode: 0o600 });
  symlinkSync(key, linked);
  for (const value of ['', 'relative', dir, linked, join(dir, 'missing')]) {
    process.env.M365_KEY_FILE = value;
    assert.throws(() => checkVault(dir), SetupError);
  }
  process.env.M365_KEY_FILE = key;
  chmodSync(key, 0o644);
  assert.throws(() => checkVault(dir), SetupError);
  chmodSync(key, 0o600);
  for (const size of [0, 31, 33, 64]) {
    writeFileSync(key, randomBytes(size));
    assert.throws(() => checkVault(dir), SetupError);
  }
  writeFileSync(key, randomBytes(32));
  linkSync(key, join(dir, 'extra'));
  assert.throws(() => checkVault(dir), SetupError);
  assert.equal(existsSync(join(dir, 'plugin-data')), false);
  const folder = join(dir, 'plugin-data', 'microsoft365');
  mkdirSync(folder, { recursive: true });
  symlinkSync(key, join(folder, 'key.path'));
  assert.throws(() => checkVault(dir), SetupError);
});

test('lost-key reset requires an empty profile and invalidates pending writes', { skip: !linux }, t => {
  const dir = temporary(t);
  const key = join(dir, 'disposable');
  const cache = join(dir, 'plugin-data', 'microsoft365', 'account-lab.sealed');
  writeFileSync(key, randomBytes(32), { mode: 0o600 });
  configureKeyFile(dir, key);
  checkVault(dir);
  const guard = guardVault(dir);
  guard();
  writeFileSync(cache, protect(dir, 'lab', sample));
  rmSync(key);
  assert.throws(() => resetEmptyVault(dir), /Disconnect/);
  rmSync(cache);
  resetEmptyVault(dir);
  assert.throws(guard, /storage changed/);
  writeFileSync(key, randomBytes(32), { mode: 0o600 });
  configureKeyFile(dir, key);
  checkVault(dir);
  assert.throws(guard, /storage changed/);
  resetEmptyVault(dir);
  assert.equal(existsSync(key), true);
});

test('Linux key configuration writes only a path and refuses to replace an active key', { skip: !linux }, t => {
  const dir = temporary(t);
  const first = join(dir, 'first');
  const other = join(dir, 'other');
  const folder = join(dir, 'plugin-data', 'microsoft365');
  const ref = join(folder, 'key.path');
  for (const path of [first, other]) writeFileSync(path, randomBytes(32), { mode: 0o600 });
  assert.throws(() => configureKeyFile(dir, 'relative'), SetupError);
  assert.equal(existsSync(ref), false);
  configureKeyFile(dir, first);
  assert.ok(readFileSync(ref, 'utf8') === first + '\n');
  assert.equal(existsSync(join(folder, 'vault.id')), false);
  assert.throws(() => configureKeyFile(dir, other), SetupError);
  const encrypted = protect(dir, 'primary', sample);
  configureKeyFile(dir, first);
  assert.throws(() => configureKeyFile(dir, other), SetupError);
  assert.ok(unprotect(dir, 'primary', encrypted) === sample);
  rmSync(ref);
  assert.throws(() => configureKeyFile(dir, other), SetupError);
  writeFileSync(join(folder, 'msal.sealed'), encrypted);
  rmSync(join(folder, 'vault.id'));
  process.env.M365_KEY_FILE = first;
  assert.equal(vaultStatus(dir).ok, false);
  assert.throws(() => configureKeyFile(dir, first), SetupError);
  assert.throws(() => checkVault(dir), SetupError);
  assert.equal(existsSync(join(folder, 'vault.id')), false);
});
