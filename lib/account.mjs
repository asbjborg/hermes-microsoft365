import { Worker } from 'node:worker_threads';
import { accountConfig, aliasPattern, cacheRevision, checkAlias, logout, persist, resolveAlias, savedAccount } from './auth.mjs';
import { readSettings, scopes, SetupError, validate } from './config.mjs';
import { openMicrosoft, showReview } from './windows.mjs';

const actions = ['connect', 'device', 'add', 'add-device', 'show', 'disconnect'];
export const accountTool = {
  name: 'manage-account',
  description: 'Only on user request. Add another account under a new alias with add or add-device. Connect or device signs into primary or renews the selected alias. Show privately or disconnect one alias. Use setup-preview for aliases. Keep codes and app IDs out of chat.',
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  inputSchema: { type: 'object', additionalProperties: false, required: ['action'],
    properties: { action: { type: 'string', enum: actions },
      accountAlias: { type: 'string', pattern: aliasPattern, description: 'Non-sensitive label. Required for add and when several accounts exist.' },
      registration: { type: 'string', enum: ['profile', 'custom', 'builtin'], description: 'Required when adding. Profile uses current app, custom asks for IDs in Windows.' }
    } }
};

const caption = 'Hermes Microsoft 365 | Account';
const cancelled = () => new SetupError('Cancelled or timed out. No account change was saved.');
const reply = text => ({ content: [{ type: 'text', text }] });

export async function signInWindow(config, method, signal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL('../bin/sign-in-worker.mjs', import.meta.url), {
    workerData: { config, method }, stdout: true, stderr: true
  });
  const dialog = new AbortController();
  const { promise, resolve, reject } = Promise.withResolvers();
  const cancel = () => reject(cancelled());
  signal.addEventListener('abort', cancel, { once: true });
  worker.once('error', () => reject(new SetupError('Unable to start local sign-in.')));
  worker.once('exit', cancel);
  worker.on('message', message => {
    try {
      if (signal.aborted || dialog.signal.aborted) return;
      if (message.failure) return reject(new SetupError(message.failure));
      if (message.session) return resolve(message.session);
      if (method === 'browser') return openMicrosoft(message.prompt.url);
      const code = message.prompt.code;
      if (typeof code !== 'string' || !/^[A-Z0-9-]{4,24}$/i.test(code)) throw new SetupError('Unexpected device sign-in response.');
      openMicrosoft('https://www.microsoft.com/devicelogin');
      showReview({
        caption, title: 'Enter the code below only on the Microsoft sign-in page you just opened. Never paste it in chat.',
        details: code + '\r\n\r\nKeep this window open. It closes when Microsoft responds.',
        button: 'Hide code'
      }, dialog.signal).then(hide => { if (!hide) cancel(); }, cancel);
    } catch (error) { reject(error); }
  });
  try {
    return await promise;
  } finally {
    signal.removeEventListener('abort', cancel);
    dialog.abort();
    await worker.terminate();
  }
}

export const desktop = { review: showReview, signIn: signInWindow };

export async function manageAccount(dir, args, requestSignal, ui) {
  if (!args || Object.keys(args).some(key => !Object.hasOwn(accountTool.inputSchema.properties, key)) || !actions.includes(args.action)) {
    throw new SetupError('Choose an account action. Use only action, accountAlias and registration.');
  }
  const adding = args.action === 'add' || args.action === 'add-device';
  const connecting = args.action === 'connect' || args.action === 'device';
  if (Object.hasOwn(args, 'registration') && (!adding || !['profile', 'builtin', 'custom'].includes(args.registration))) {
    throw new SetupError('Choose a registration only when adding an account.');
  }
  const alias = (adding || (connecting && args.accountAlias === 'primary'))
    ? checkAlias(args.accountAlias) : resolveAlias(dir, args.accountAlias);
  const expected = cacheRevision(dir, alias);
  if (adding && !Object.hasOwn(args, 'registration')) throw new SetupError('Choose profile, custom or builtin when adding an account.');
  if (adding && (alias === 'primary' || expected !== null)) throw new SetupError('Choose a new alias. Existing sessions were left unchanged.');
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(165000)]);
  const settings = readSettings(dir);
  const { revision } = settings;
  let config = settings.config;
  if (!config.tools.length || config.mode !== 'live') throw new SetupError('Select live access and at least one operation first.');
  const location = 'Account alias: ' + alias + '\r\nProfile: ' + dir;
  const review = async (title, details, button) => {
    signal.throwIfAborted();
    if (!await ui.review({ caption, title, details, button }, signal)) throw cancelled();
    if (signal.aborted || expected !== cacheRevision(dir, alias) || revision !== readSettings(dir).revision) throw cancelled();
  };
  if (args.action === 'show' || args.action === 'disconnect') {
    if (expected === null) return reply('No local Microsoft session saved.');
    if (args.action === 'show') {
      const details = await savedAccount(dir, alias);
      if (signal.aborted || expected !== cacheRevision(dir, alias) || revision !== readSettings(dir).revision) throw cancelled();
      await ui.review({ caption, displayOnly: true, button: 'Done', details,
        title: 'Saved account · ' + alias + ' · Closes after 20 seconds.\r\nAccess has not been verified.' }, signal);
      return reply('Account displayed in Windows for up to 20 seconds. No account details shared.');
    }
    await review('Disconnect this Microsoft account?', location + '\r\n\r\nRemove this local session only. Microsoft consent remains.', 'Disconnect');
    logout(dir, alias, expected);
    return reply('Disconnected ' + alias + '. Microsoft consent remains.');
  }
  if (adding && args.registration === 'custom') {
    const ids = await ui.review({ caption, registration: true, title: 'Add a custom public client · ' + alias,
      details: location + '\r\n\r\nEnter the two IDs from Entra Overview. Never enter a secret.', button: 'Review' }, signal);
    if (!ids) throw cancelled();
    config = validate({ ...config, client: 'custom', clientId: ids.clientId, tenantId: ids.tenantId });
  } else if (adding && args.registration === 'builtin') {
    config = { ...config, client: 'builtin', clientId: '', tenantId: '' };
  } else if (!adding && alias !== 'primary') {
    config = accountConfig(dir, config, alias);
  }
  const method = args.action.endsWith('device') || config.client === 'builtin' ? 'device' : 'browser';
  const client = config.client === 'custom'
    ? 'Tenant: ' + config.tenantId + '\r\nApplication: ' + config.clientId + '\r\nEntra may also return User.Read.'
    : 'Softeria built-in public client';
  await review('Sign in to Microsoft 365 for this Hermes profile?\r\nReview the app and delegated permissions before continuing.',
    [location, client, scopes(config).join('\r\n'), method === 'device' ? 'Use the private Windows code only at Microsoft.' :
      'Requires http://localhost under Mobile and desktop applications.'].join('\r\n\r\n'), 'Open Microsoft');
  const session = await ui.signIn(config, method, signal);
  await review('Use this Microsoft account for this alias?', [session.username, location,
    expected === null ? 'Add this session on this computer.' : 'Replace only the session for this alias.'].join('\r\n\r\n'), 'Use account');
  persist(dir, alias, config, session.msal, expected, revision);
  return reply('Signed in as ' + alias + '. No Microsoft 365 content was read.');
}
