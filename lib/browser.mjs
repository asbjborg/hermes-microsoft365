import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SetupError } from './config.mjs';
import { devicePage } from './device.mjs';
import { openWindowsPage } from './windows.mjs';

export function desktopAvailable(platform, env) {
  if (platform === 'win32') return true;
  if (env.SSH_CONNECTION || env.SSH_TTY) return false;
  return platform === 'darwin' || (platform === 'linux' && Boolean(env.DISPLAY || env.WAYLAND_DISPLAY));
}

export const terminalHint = 'No local desktop detected. Run npm run login in a private interactive terminal on the Hermes host. Never share device codes.';

export function browserCommand(platform) {
  if (platform === 'darwin') return '/usr/bin/open';
  if (platform === 'linux') return '/usr/bin/xdg-open';
  throw new SetupError('Unsupported browser platform.');
}

// Only validated Microsoft URLs and the loopback page created by devicePage reach this function.
async function openPage(url, signal) {
  signal.throwIfAborted();
  if (!desktopAvailable(process.platform, process.env)) throw new SetupError(terminalHint);
  if (process.platform === 'win32') return openWindowsPage(url);
  try {
    // xdg-open can stay attached to the browser. The sign-in signal owns its lifetime.
    await promisify(execFile)(browserCommand(process.platform), [url], { signal });
  } catch {
    throw new SetupError('Cannot open a browser. Check the default browser and desktop launcher, or run npm run login in a private terminal.');
  }
}

export function openMicrosoft(url, signal) {
  const parsed = URL.parse(url);
  if (!parsed || parsed.origin !== 'https://login.microsoftonline.com' || parsed.username || parsed.password ||
      !/^\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/oauth2\/v2\.0\/authorize$/i.test(parsed.pathname)) {
    throw new SetupError('Unexpected Microsoft sign-in destination.');
  }
  return openPage(parsed.href, signal);
}

export function showDeviceCode(code, signal) {
  return devicePage(code, signal, url => openPage(url, signal));
}
