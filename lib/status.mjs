import { desktopAvailable } from './browser.mjs';
import { vaultStatus } from './vault.mjs';
import { readSettings, version } from './config.mjs';
import { aliases } from './auth.mjs';
import { installedVersion } from './upstream.mjs';

export function state(dir) {
  const { config, selection } = readSettings(dir);
  const diagnostics = [];
  function check(label, status, detail) {
    diagnostics.push({ label, status, detail });
  }
  check('Node.js', Number(process.versions.node.split('.')[0]) >= 24 ? 'ok' : 'error', process.version + ' · Requires 24 or newer');
  check('Softeria', 'ok', installedVersion() + ' · Pinned npm release');
  check('Hermes settings', config.tools.length ? 'ok' : 'warn', selection + ' · ' + config.tools.length + ' enabled operations · ' + config.mode);
  if (config.mode === 'live') {
    const vault = vaultStatus(dir);
    check('Session storage', vault.ok ? 'ok' : 'error', vault.detail);
    const desktop = desktopAvailable(process.platform, process.env);
    check('Sign-in method', 'ok', desktop ? 'Local browser or terminal device sign-in.' :
      'Use npm run login in a private terminal on this host.');
    const signedOut = aliases(dir).length === 0;
    check('Sign-in', signedOut ? 'warn' : 'ok', signedOut
      ? 'No saved account. Use m365-setup or npm run login.' : 'Local session present. Sign in again after changing client or permissions.');
    check('Consent', 'warn', 'Offline check only. Microsoft verifies access when you sign in and use each tool.');
  } else {
    check('Offline demo', 'ok', 'Uses synthetic samples. No sign-in or live writes.');
  }
  return { diagnostics, version };
}
