import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { catalog, hierarchy, readSettings, version } from './config.mjs';
import { cacheRevision } from './auth.mjs';
import { installedVersion } from './upstream.mjs';

export function state(dir) {
  const { config, revision, damaged } = readSettings(dir, true);
  const diagnostics = [];
  function check(label, status, detail) {
    diagnostics.push({ label, status, detail });
  }
  check('Node.js', Number(process.versions.node.split('.')[0]) >= 24 ? 'ok' : 'error', process.version + ' · Requires 24 or newer');
  check('Softeria', 'ok', installedVersion() + ' · Pinned npm release');
  if (damaged) check('Preferences', 'error', 'Unreadable settings. Saving the starter will keep a copy of the damaged file.');
  else check('Preferences', 'ok', revision === 'new' ? 'Using the default demo starter.' : 'Saved on this device.');
  if (config.mode === 'live') {
    const windows = process.platform === 'win32' && existsSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'));
    check('Windows', windows ? 'ok' : 'error', 'Live access needs Windows PowerShell, DPAPI and an interactive desktop.');
    const signedOut = cacheRevision(dir) === null;
    check('Sign-in', signedOut ? 'warn' : 'ok', signedOut
      ? 'Run npm run login from this checkout.' : 'Local session present. Sign in again after changing client or permissions.');
    check('Consent', 'warn', 'Offline check only. Microsoft verifies access when you sign in and use each tool.');
  } else {
    check('Offline demo', 'ok', 'Uses synthetic samples. No sign-in or live writes.');
  }
  return { catalog, config, hierarchy, revision, diagnostics, version };
}
