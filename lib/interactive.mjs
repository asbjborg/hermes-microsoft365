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

export function signInFailure(error, method) {
  if (error instanceof SetupError) return error.message;
  switch (error.errorCode) {
    case 'access_denied':
    case 'authorization_declined':
      return 'Microsoft sign-in was declined or blocked. Check tenant policy before trying again.';
    case 'expired_token':
    case 'device_code_expired':
      return 'The device code expired. Ask m365-setup for a new sign-in. Never reuse a previous code.';
    case 'consent_required':
    case 'invalid_scope':
      return 'Review the requested delegated permissions with m365-setup and check administrator consent.';
    case 'invalid_client':
    case 'unauthorized_client':
      return 'Check the tenant, application ID and public client settings. Never enter a client secret.';
    default:
      return method === 'browser'
        ? 'Check the desktop http://localhost redirect and tenant policy. Ask m365-setup about device sign-in.'
        : 'Check device sign-in policy and public client settings. Never share device codes.';
  }
}
