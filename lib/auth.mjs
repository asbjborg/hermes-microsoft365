import { PublicClientApplication } from '@azure/msal-node';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { digest, readOptional, readSettings, scopes, SetupError, updateProfile, writePrivate } from './config.mjs';
import { protect, unprotect } from './windows.mjs';

// Public application identifier from the pinned Softeria global-cloud registration.
export const builtinId = '084a3e9f-a9f4-43f7-89f9-d229cf97853e';
const cacheName = 'msal.dpapi';

export function identity(config) {
  return config.client === 'builtin'
    ? { clientId: builtinId, authority: 'https://login.microsoftonline.com/organizations' }
    : { clientId: config.clientId, authority: 'https://login.microsoftonline.com/' + config.tenantId };
}

function binding(config) {
  return digest(JSON.stringify([identity(config), scopes(config)]));
}

export function checkGrant(config, result) {
  if (!result || !result.accessToken || !result.account || !result.account.username ||
      !(result.expiresOn instanceof Date && result.expiresOn.getTime() > Date.now()) || !Array.isArray(result.scopes)) {
    throw new SetupError('Microsoft did not return a usable delegated session. Run npm run login.');
  }
  if (config.client === 'custom' && result.tenantId.toLowerCase() !== config.tenantId.toLowerCase()) {
    throw new SetupError('Microsoft returned an unexpected tenant. Check the custom registration.');
  }
  const requested = scopes(config).map(s => s.toLowerCase());
  const granted = result.scopes.map(s => s.toLowerCase().replace(/^https:\/\/graph\.microsoft\.com\//, ''))
    .filter(s => !['openid', 'profile', 'offline_access', 'email'].includes(s));
  if (requested.some(s => !granted.includes(s)) || granted.some(s => !requested.includes(s))) {
    throw new SetupError('Granted Graph scopes differ from the preview. Check consent or use a dedicated public client. Access refused.');
  }
}

export function cacheRevision(dir) {
  const raw = readOptional(join(dir, cacheName));
  return raw === null ? null : digest(raw);
}

export function logout(dir) {
  updateProfile(dir, () => rmSync(join(dir, cacheName), { force: true }));
}

function persist(dir, config, app, expected, settingsRevision) {
  const data = { binding: binding(config), msal: app.getTokenCache().serialize() };
  const ciphertext = protect(JSON.stringify(data));
  return updateProfile(dir, () => {
    if (cacheRevision(dir) !== expected || readSettings(dir).revision !== settingsRevision) {
      throw new SetupError('Local session or preferences changed. Start again.');
    }
    writePrivate(dir, cacheName, ciphertext);
    return digest(ciphertext);
  });
}

export async function login(dir, settings, showCode) {
  const { config, revision } = settings;
  if (config.mode !== 'live') throw new SetupError('Select Live and save in npm run setup before signing in.');
  const expected = cacheRevision(dir);
  if (unprotect(protect('probe')) !== 'probe') throw new SetupError('Windows cache check failed.');
  const app = new PublicClientApplication({ auth: identity(config) });
  const result = await app.acquireTokenByDeviceCode({ scopes: scopes(config), deviceCodeCallback: showCode });
  checkGrant(config, result);
  persist(dir, config, app, expected, revision);
}

export async function delegated(dir, config) {
  const settingsRevision = readSettings(dir).revision;
  const encrypted = readOptional(join(dir, cacheName));
  if (encrypted === null) throw new SetupError('Sign in locally with npm run login.');
  const saved = JSON.parse(unprotect(encrypted));
  if (saved.binding !== binding(config)) throw new SetupError('Client or permissions changed. Run npm run login.');
  const app = new PublicClientApplication({ auth: identity(config) });
  const cache = app.getTokenCache();
  cache.deserialize(saved.msal);
  const accounts = await cache.getAllAccounts();
  if (accounts.length !== 1) throw new SetupError('Expected one account. Run npm run logout and sign in again.');
  const result = await app.acquireTokenSilent({ account: accounts[0], scopes: scopes(config) });
  checkGrant(config, result);
  let revision = digest(encrypted);
  if (cache.serialize() !== saved.msal) revision = persist(dir, config, app, revision, settingsRevision);
  if (cacheRevision(dir) !== revision) throw new SetupError('Local session changed. Retry from a new chat.');
  return { token: result.accessToken, expires: result.expiresOn.getTime(),
    account: result.account.username, revision };
}
