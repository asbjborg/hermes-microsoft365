import { PublicClientApplication } from '@azure/msal-node';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { catalog, digest, readOptional, readSettings, scopes, SetupError, updateProfile, writePrivate } from './config.mjs';
import { protect, unprotect } from './windows.mjs';

// Public application identifier from the pinned Softeria global-cloud registration.
export const builtinId = '084a3e9f-a9f4-43f7-89f9-d229cf97853e';
const storage = dir => join(dir, 'plugin-data', 'microsoft365');
const cacheName = 'msal.dpapi';

export function identity(config) {
  return config.client === 'builtin'
    ? { clientId: builtinId, authority: 'https://login.microsoftonline.com/organizations' }
    : { clientId: config.clientId, authority: 'https://login.microsoftonline.com/' + config.tenantId };
}

function binding(config) {
  return digest(JSON.stringify([identity(config), scopes(config)]));
}

// Only report known permission names. Never echo arbitrary identity response data.
const knownScopes = new Map([...catalog.flatMap(entry => entry.scopes), 'User.Read', 'User.Read.All', 'User.ReadBasic.All']
  .map(name => [name.toLowerCase(), name]));

export function checkGrant(config, result) {
  if (!result || !result.accessToken || !result.account || !result.account.username ||
      !(result.expiresOn instanceof Date && result.expiresOn.getTime() > Date.now()) || !Array.isArray(result.scopes)) {
    throw new SetupError('Microsoft did not return a usable delegated session. Run npm run login.');
  }
  if (config.client === 'custom' && result.tenantId.toLowerCase() !== config.tenantId.toLowerCase()) {
    throw new SetupError('Microsoft returned an unexpected tenant. Check the custom registration.');
  }
  const requested = scopes(config);
  const allowed = new Set(['openid', 'profile', 'offline_access', 'email', ...requested.map(s => s.toLowerCase())]);
  // Entra can include its default delegated permission. Never request it or enable a profile tool.
  if (config.client === 'custom') allowed.add('user.read');
  const granted = new Set(result.scopes.map(s => s.toLowerCase().replace(/^https:\/\/graph\.microsoft\.com\//, '')));
  const missing = requested.filter(s => !granted.has(s.toLowerCase()));
  const extra = [...granted].filter(s => !allowed.has(s));
  if (missing.length || extra.length) {
    const details = [];
    if (missing.length) details.push('Missing ' + missing.join(', '));
    if (extra.length) details.push('Unexpected ' + extra.map(s => knownScopes.get(s) || '[unrecognized scope]').join(', '));
    throw new SetupError('Granted Graph scopes differ from the preview. ' + details.join('. ') + '. Access refused.');
  }
}

export function cacheRevision(dir) {
  const raw = readOptional(join(storage(dir), cacheName));
  return raw === null ? null : digest(raw);
}

export function logout(dir, expected) {
  updateProfile(storage(dir), () => {
    if (expected !== undefined && expected !== cacheRevision(dir)) throw new SetupError('Account changed. Review it again.');
    rmSync(join(storage(dir), cacheName), { force: true });
  });
}

export function persist(dir, config, msal, expected, settingsRevision) {
  const data = { binding: binding(config), msal };
  const ciphertext = protect(JSON.stringify(data));
  return updateProfile(storage(dir), () => {
    if (cacheRevision(dir) !== expected || readSettings(dir).revision !== settingsRevision) {
      throw new SetupError('Local session or preferences changed. Start again.');
    }
    writePrivate(storage(dir), cacheName, ciphertext);
    return digest(ciphertext);
  });
}

export async function login(dir, settings, showCode) {
  const { config, revision } = settings;
  if (config.mode !== 'live') throw new SetupError('Select live in Hermes plugin settings before signing in.');
  if (!config.tools.length) throw new SetupError('Enable at least one Microsoft 365 operation before signing in.');
  const expected = cacheRevision(dir);
  if (unprotect(protect('probe')) !== 'probe') throw new SetupError('Windows cache check failed.');
  const app = new PublicClientApplication({ auth: identity(config) });
  const result = await app.acquireTokenByDeviceCode({ scopes: scopes(config), deviceCodeCallback: showCode });
  checkGrant(config, result);
  persist(dir, config, app.getTokenCache().serialize(), expected, revision);
}

export async function savedAccount(dir) {
  const encrypted = readOptional(join(storage(dir), cacheName));
  if (encrypted === null) return null;
  const saved = JSON.parse(unprotect(encrypted));
  const app = new PublicClientApplication({ auth: { clientId: builtinId } });
  app.getTokenCache().deserialize(saved.msal);
  const accounts = await app.getTokenCache().getAllAccounts();
  if (accounts.length !== 1) throw new SetupError('Could not identify a single saved account.');
  return accounts[0].username;
}

export async function delegated(dir, config) {
  const settingsRevision = readSettings(dir).revision;
  const encrypted = readOptional(join(storage(dir), cacheName));
  if (encrypted === null) throw new SetupError('Sign in with the m365-setup skill.');
  const saved = JSON.parse(unprotect(encrypted));
  if (saved.binding !== binding(config)) throw new SetupError('Client or permissions changed. Sign in again with m365-setup.');
  const app = new PublicClientApplication({ auth: identity(config) });
  const cache = app.getTokenCache();
  cache.deserialize(saved.msal);
  const accounts = await cache.getAllAccounts();
  if (accounts.length !== 1) throw new SetupError('Expected one account. Use m365-setup to disconnect and sign in again.');
  const result = await app.acquireTokenSilent({ account: accounts[0], scopes: scopes(config) });
  checkGrant(config, result);
  let revision = digest(encrypted);
  if (cache.serialize() !== saved.msal) revision = persist(dir, config, cache.serialize(), revision, settingsRevision);
  if (cacheRevision(dir) !== revision) throw new SetupError('Local session changed. Retry from a new chat.');
  return { token: result.accessToken, expires: result.expiresOn.getTime(),
    account: result.account.username, revision };
}
