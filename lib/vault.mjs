import { spawnSync } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { closeSync, constants, existsSync, fstatSync, mkdtempSync, openSync, readdirSync, readSync, realpathSync, renameSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { digest, SetupError, updateProfile, writePrivate } from './config.mjs';
import * as windows from './windows.mjs';

const service = 'org.hermes.microsoft365';
const keyHelp = 'Use a private 32-byte key file. Set M365_KEY_FILE to its absolute path. Only the current user may own and read it (0400 or 0600).';
const mismatch = 'Microsoft 365 storage changed. Restore the original key source and profile before signing in.';
const mac = process.platform === 'darwin';
const desktopTool = mac ? '/usr/bin/security' : '/usr/bin/secret-tool';
const desktopHelp = mac ? 'Unlock your macOS Keychain and allow Microsoft 365 key access.' :
  'Install secret-tool and unlock Secret Service in your desktop session. On a headless server, configure M365_KEY_FILE.';

// Inspect the open descriptor, never a separate stat of the supplied path.
function privateFile(path, limit, optional) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = fstatSync(fd);
    if (!info.isFile() || info.uid !== process.getuid() || info.nlink !== 1 ||
        ![0o400, 0o600].includes(info.mode & 0o7777) || info.size < 1 || info.size > limit) {
      throw new SetupError(keyHelp);
    }
    const bytes = Buffer.alloc(info.size + 1);
    if (readSync(fd, bytes) !== info.size) throw new SetupError(keyHelp);
    return bytes.subarray(0, info.size);
  } catch (error) {
    if (optional && fd === undefined && error.code === 'ENOENT') return null;
    throw new SetupError(keyHelp);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function keyPath(folder) {
  const ref = privateFile(join(folder, 'key.path'), 4096, true);
  return ref === null ? null : ref.toString('utf8').replace(/\n$/, '');
}

function readKey(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || /[\r\n\0]/.test(path) || Buffer.byteLength(path) >= 4096) {
    throw new SetupError(keyHelp);
  }
  const env = process.env.M365_KEY_FILE;
  if (env !== undefined && path !== env) throw new SetupError(mismatch);
  const key = privateFile(path, 32, false);
  if (key.length !== 32) throw new SetupError(keyHelp);
  return key;
}

function keyFile(folder) {
  if (mac) return null;
  const path = keyPath(folder);
  if (path !== null) return readKey(path);
  if (process.env.M365_KEY_FILE !== undefined) return readKey(process.env.M365_KEY_FILE);
  return null;
}

function vaultId(folder) {
  const ref = privateFile(join(folder, 'vault.id'), 96, true);
  if (ref !== null) return ref.toString('utf8');
  if (existsSync(folder) && readdirSync(folder).some(name => name.endsWith('.sealed'))) {
    throw new SetupError(mismatch);
  }
  return null;
}

// Capture the reference before encrypting. Recheck under the profile lock before publishing.
export function guardVault(dir) {
  if (process.platform === 'win32') return () => {};
  const folder = join(dir, 'plugin-data', 'microsoft365');
  const id = vaultId(folder);
  if (id === null) throw new SetupError(mismatch);
  return () => {
    if (vaultId(folder) !== id) throw new SetupError(mismatch);
  };
}

export function resetEmptyVault(dir) {
  if (!mac && process.platform !== 'linux') throw new SetupError('This reset is only for macOS and Linux.');
  const folder = join(dir, 'plugin-data', 'microsoft365');
  updateProfile(folder, () => {
    const names = readdirSync(folder);
    if (names.some(name => name.endsWith('.sealed'))) {
      throw new SetupError('Disconnect every saved account before resetting storage.');
    }
    const refs = ['vault.id', 'key.path'].filter(name => names.includes(name));
    if (!refs.length) throw new SetupError('No saved key references to reset.');
    for (const name of refs) privateFile(join(folder, name), 4096, false);
    const backup = mkdtempSync(join(folder, 'previous-vault-'));
    for (const name of refs) renameSync(join(folder, name), join(backup, name));
  });
}

export function configureKeyFile(dir, path) {
  if (process.platform !== 'linux') throw new SetupError('Key files are supported on Linux only.');
  const folder = join(dir, 'plugin-data', 'microsoft365');
  updateProfile(folder, () => {
    const key = readKey(path);
    const existing = keyPath(folder);
    const id = vaultId(folder);
    if (existing === path && (id === null || id === 'file-' + digest(key))) return;
    if (existing !== null || id !== null) throw new SetupError(mismatch);
    writePrivate(folder, 'key.path', path + '\n');
  });
}

function desktop(args, input) {
  // Never include command output in errors. The key travels over private pipes.
  const result = spawnSync(desktopTool, args, {
    input, timeout: 15000, maxBuffer: 4096, stdio: ['pipe', 'pipe', 'ignore'], encoding: 'utf8'
  });
  if (result.status !== 0 || result.error) throw new SetupError(desktopHelp);
  return result.stdout.trim();
}

function nativeKey(id, create) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new SetupError(mismatch);
  const attrs = mac ? ['-s', service, '-a', id] : ['service', service, 'account', id];
  let hex;
  if (create) {
    // macOS security -i takes one command on stdin. All dynamic tokens are generated hex.
    hex = randomBytes(32).toString('hex');
    if (mac) desktop(['-i'], 'add-generic-password ' + attrs.join(' ') + ' -w ' + hex + '\n');
    else desktop(['store', '--label=Hermes Microsoft 365', ...attrs], hex);
  }
  const value = desktop(mac ? ['find-generic-password', ...attrs, '-w'] : ['lookup', ...attrs]);
  if (!/^[0-9a-f]{64}$/.test(value) || (create && value !== hex)) throw new SetupError(desktopHelp);
  return Buffer.from(value, 'hex');
}

// Pin the key source on first use. A failed lookup must never replace a saved key.
function unixVault(dir, action) {
  if (!mac && process.platform !== 'linux') throw new SetupError('Unsupported credential store.');
  const folder = join(dir, 'plugin-data', 'microsoft365');
  const file = keyFile(folder);
  const detail = file ? 'Private Linux key file' : mac ? 'macOS Keychain' : 'Linux Secret Service';
  let id = vaultId(folder);
  const fileId = file && 'file-' + digest(file);
  if (id === null && action === 'create') {
    const candidate = file ? fileId : randomBytes(16).toString('hex');
    if (!file) nativeKey(candidate, true);
    // Keep platform prompts outside the short profile lock. A concurrent creator
    // always uses the winning reference, never a second key for this profile.
    updateProfile(folder, () => {
      if (vaultId(folder) === null) {
        const current = keyFile(folder);
        if ((current && 'file-' + digest(current)) !== fileId) throw new SetupError(mismatch);
        writePrivate(folder, 'vault.id', candidate);
      }
    });
    id = vaultId(folder);
  }
  if (id !== null && (file ? id !== fileId : !/^[0-9a-f]{32}$/.test(id))) throw new SetupError(mismatch);
  if (action === 'status') {
    if (!file && !existsSync(desktopTool)) throw new SetupError(desktopHelp);
    return { detail: file ? detail : detail + '. Access is checked during sign-in and use.' };
  }
  if (id === null) throw new SetupError(mismatch);
  return { key: file || nativeKey(id, false) };
}

export function vaultStatus(dir) {
  if (process.platform === 'win32') {
    const ok = existsSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'));
    return { ok, detail: 'Windows DPAPI requires Windows PowerShell.' };
  }
  try {
    return { ok: true, detail: unixVault(dir, 'status').detail };
  } catch (error) {
    if (!(error instanceof SetupError)) throw error;
    return { ok: false, detail: error.message };
  }
}

function context(dir, alias) {
  return Buffer.from(JSON.stringify([service, 'v1', realpathSync(dir), alias]));
}

export function protect(dir, alias, text) {
  if (process.platform === 'win32') return windows.protect(text);
  const { key } = unixVault(dir, 'create');
  const iv = randomBytes(12);
  const enc = createCipheriv('aes-256-gcm', key, iv);
  enc.setAAD(context(dir, alias));
  const payload = Buffer.concat([iv, enc.update(text, 'utf8'), enc.final(), enc.getAuthTag()]);
  return 'v1.' + payload.toString('base64url');
}

export function unprotect(dir, alias, ciphertext) {
  if (process.platform === 'win32') return windows.unprotect(ciphertext);
  const { key } = unixVault(dir, 'open');
  const payload = Buffer.from(ciphertext.slice(3), 'base64url');
  if (payload.length < 28 || 'v1.' + payload.toString('base64url') !== ciphertext) throw new SetupError(mismatch);
  const dec = createDecipheriv('aes-256-gcm', key, payload.subarray(0, 12), { authTagLength: 16 });
  dec.setAAD(context(dir, alias));
  dec.setAuthTag(payload.subarray(-16));
  try {
    return Buffer.concat([dec.update(payload.subarray(12, -16)), dec.final()]).toString('utf8');
  } catch {
    throw new SetupError('Cannot authenticate the saved Microsoft 365 session. Check the profile, alias and key.');
  }
}

export function checkVault(dir) {
  if (unprotect(dir, 'primary', protect(dir, 'primary', 'probe')) !== 'probe') {
    throw new SetupError('Microsoft 365 secure storage check failed.');
  }
}
