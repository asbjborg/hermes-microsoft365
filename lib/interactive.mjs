import { PublicClientApplication } from '@azure/msal-node';
import { identity, checkGrant } from './auth.mjs';
import { scopes, SetupError } from './config.mjs';

export async function acquire(config, method, present) {
  const app = new PublicClientApplication({ auth: identity(config) });
  const requested = scopes(config);
  let result;
  if (method === 'browser' && config.client === 'custom') {
    result = await app.acquireTokenInteractive({
      scopes: requested, prompt: 'select_account',
      openBrowser: async url => present({ url }),
      successTemplate: '<title>Microsoft 365</title><h2>Return to Hermes</h2><p>Close this tab and confirm your account in the Windows dialog.</p>',
      errorTemplate: '<title>Microsoft 365</title><h2>Sign-in incomplete</h2><p>Return to Hermes to review your setup.</p>'
    });
  } else if (method === 'device') {
    result = await app.acquireTokenByDeviceCode({
      scopes: requested,
      deviceCodeCallback: response => present({ code: response.userCode })
    });
  } else throw new SetupError('Use device sign-in for the built-in app.');
  checkGrant(config, result);
  return { username: result.account.username, msal: app.getTokenCache().serialize() };
}
