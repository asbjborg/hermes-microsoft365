import { Worker } from 'node:worker_threads';
import { cacheRevision, logout, persist, savedAccount } from './auth.mjs';
import { readSettings, scopes, SetupError } from './config.mjs';
import { openMicrosoft, showReview } from './windows.mjs';

const actions = ['connect', 'device', 'show', 'disconnect'];
export const accountTool = {
  name: 'manage-account',
  description: 'Only after a user asks. Open a local Windows dialog for this agent. Connect or switch accounts (custom browser, built-in device), use device for a custom app without localhost, show the saved account privately, or disconnect. Never ask for codes in chat.',
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  inputSchema: { type: 'object', additionalProperties: false, required: ['action'],
    properties: { action: { type: 'string', enum: actions } } }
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
  if (!args || Object.keys(args).length !== 1 || !actions.includes(args.action)) {
    throw new SetupError('Choose connect, device, show or disconnect. No other inputs are accepted.');
  }
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(165000)]);
  const { config, revision } = readSettings(dir);
  if (!config.tools.length || config.mode !== 'live') throw new SetupError('Select live access and at least one operation first.');
  const expected = cacheRevision(dir);
  const review = async (title, details, button) => {
    signal.throwIfAborted();
    if (!await ui.review({ caption, title, details, button }, signal)) throw cancelled();
    if (signal.aborted || expected !== cacheRevision(dir) || revision !== readSettings(dir).revision) throw cancelled();
  };
  if (args.action === 'show' || args.action === 'disconnect') {
    if (expected === null) return reply('No local Microsoft session saved.');
    if (args.action === 'show') {
      const details = await savedAccount(dir);
      if (signal.aborted || expected !== cacheRevision(dir) || revision !== readSettings(dir).revision) throw cancelled();
      await ui.review({ caption, displayOnly: true, button: 'Done', details,
        title: 'Saved Microsoft account · This window closes after 20 seconds.\r\nAccess has not been verified.' }, signal);
      return reply('Account displayed in Windows for up to 20 seconds. No account details shared.');
    }
    await review('Disconnect Microsoft 365 from this Hermes profile?', dir + '\r\n\r\nRemove the local session only. Microsoft consent remains.', 'Disconnect');
    logout(dir, expected);
    return reply('Local session removed. Microsoft consent remains.');
  }
  const method = args.action === 'device' || config.client === 'builtin' ? 'device' : 'browser';
  const client = config.client === 'custom'
    ? 'Tenant: ' + config.tenantId + '\r\nApplication: ' + config.clientId + '\r\nEntra may also return User.Read.'
    : 'Softeria built-in public client';
  await review('Sign in to Microsoft 365 for this Hermes profile?\r\nReview the app and delegated permissions before continuing.',
    [dir, client, scopes(config).join('\r\n'), method === 'device' ? 'Use the private Windows code only at Microsoft.' :
      'Requires http://localhost under Mobile and desktop applications.'].join('\r\n\r\n'), 'Open Microsoft');
  const session = await ui.signIn(config, method, signal);
  await review('Use this Microsoft account for this Hermes profile?', [session.username, dir,
    expected === null ? 'Save this session on this computer.' : 'Replace the saved session for this profile.'].join('\r\n\r\n'), 'Use account');
  persist(dir, config, session.msal, expected, revision);
  return reply('Signed in. Open a new chat for this account. No Microsoft 365 content was read.');
}
