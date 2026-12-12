import { devicePage } from './device.mjs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { SetupError } from './config.mjs';

// Fixed PowerShell source only. Pass payloads over standard input, never argv.
function windows(command, bytes, timeout) {
  if (process.platform !== 'win32') throw new SetupError('Live access requires Windows.');
  const result = spawnSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-STA', '-Command',
      "$ErrorActionPreference='Stop';" + command],
    { input: bytes.toString('base64'), windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) throw new SetupError('Windows could not complete the local operation. Check PowerShell and your Windows profile.');
  return result.stdout.toString('ascii').trim();
}

const readBytes = '$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd());';

export function protect(text) {
  return windows(readBytes + 'Add-Type -AssemblyName System.Security;' +
    '[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($bytes,$null,"CurrentUser"))',
    Buffer.from(text), 12000);
}

export function unprotect(encrypted) {
  const output = windows(readBytes + 'Add-Type -AssemblyName System.Security;' +
    '[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($bytes,$null,"CurrentUser"))',
    Buffer.from(encrypted, 'base64'), 12000);
  return Buffer.from(output, 'base64').toString('utf8');
}

export function openMicrosoft(url) {
  const parsed = new URL(url);
  if (url !== 'https://www.microsoft.com/devicelogin' &&
      (parsed.origin !== 'https://login.microsoftonline.com' || parsed.username || parsed.password ||
       !/^\/[a-f0-9-]{36}\/oauth2\/v2\.0\/authorize$/i.test(parsed.pathname))) {
    throw new SetupError('Unexpected Microsoft sign-in destination.');
  }
  openPage(parsed.href);
}

function openPage(url) {
  windows(readBytes + '$info=New-Object Diagnostics.ProcessStartInfo;' +
    '$info.UseShellExecute=$true;$info.FileName=[Text.Encoding]::UTF8.GetString($bytes);' +
    '[void][Diagnostics.Process]::Start($info)', Buffer.from(url), 10000);
}

export function showDeviceCode(code, signal) {
  return devicePage(code, signal, openPage);
}
