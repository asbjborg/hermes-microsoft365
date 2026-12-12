import { login, logout } from '../lib/auth.mjs';
import { profile, readSettings, scopes, SetupError } from '../lib/config.mjs';

try {
  const dir = profile();
  if (process.argv[2] === 'logout') {
    logout(dir);
    console.log('Removed the local session. Disable and re-enable the plugin. Tenant consent remains unchanged.');
  } else if (process.argv[2] === 'login') {
    if (!process.stdout.isTTY || !process.stdin.isTTY) throw new SetupError('Run login in an interactive Windows terminal.');
    const settings = readSettings(dir);
    console.log('Delegated Graph permissions · ' + scopes(settings.config).join(', '));
    if (settings.config.client === 'custom') {
      console.log('Custom app · Entra may also return User.Read (profile and basic organization details). The plugin accepts it without requesting it.');
    }
    console.log('Use only the code shown in this terminal. Do not share it.');
    await login(dir, settings, response => console.log(response.message));
    console.log('Signed in. Disable and re-enable the plugin. Try a small read in a new chat.');
  } else {
    throw new SetupError('Use npm run login or npm run logout.');
  }
} catch (error) {
  const code = /^[a-z0-9_]{1,60}$/i.test(error.errorCode) && error.errorCode ? ' (' + error.errorCode + ')' : '';
  console.error(error instanceof SetupError ? error.message :
    'Sign-in or local session operation failed' + code + '. Check device code policy, consent and app registration.');
  process.exitCode = 1;
}
