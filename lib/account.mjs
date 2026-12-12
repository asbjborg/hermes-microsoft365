import { randomUUID } from 'node:crypto';
import { inputRequired, inputResponse } from '@modelcontextprotocol/server';
import { Worker } from 'node:worker_threads';
import { accountConfig, aliasPattern, cacheRevision, checkAlias, logout, persist, resolveAlias, savedAccount } from './auth.mjs';
import { readSettings, scopes, SetupError, validate } from './config.mjs';
import { desktopAvailable, openMicrosoft, showDeviceCode, terminalHint } from './browser.mjs';
import { checkVault } from './vault.mjs';

const actions = ['connect', 'device', 'add', 'add-device', 'show', 'disconnect'];
export const accountTool = {
  name: 'manage-account',
  description: 'Only on user request. Add another account under a new alias with add or add-device. Connect or device signs into primary or renews the selected alias. Show the identity on a Hermes card or disconnect one alias. Use setup-preview for aliases. Keep codes and app IDs out of chat.',
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  inputSchema: { type: 'object', additionalProperties: false, required: ['action'],
    properties: { action: { type: 'string', enum: actions },
      accountAlias: { type: 'string', pattern: aliasPattern, description: 'Non-sensitive label. Required for add and when several accounts exist.' },
      registration: { type: 'string', enum: ['profile', 'custom', 'builtin'], description: 'Required when adding. Profile uses current app, custom asks for IDs in Hermes.' }
    } }
};

const cancelled = () => new SetupError('Cancelled or timed out. No account change was saved.');
const reply = text => ({ content: [{ type: 'text', text }] });

export async function signInWindow(config, method, signal) {
  if (!desktopAvailable(process.platform, process.env)) throw new SetupError(terminalHint);
  return signInWorker(config, method, signal, (prompt, lifetime) => method === 'browser'
    ? openMicrosoft(prompt.url, lifetime) : showDeviceCode(prompt.code, lifetime));
}

export async function signInWorker(config, method, signal, present) {
  signal.throwIfAborted();
  const worker = new Worker(new URL('../bin/sign-in-worker.mjs', import.meta.url), {
    workerData: { config, method }, stdout: true, stderr: true
  });
  const page = new AbortController();
  const { promise, resolve, reject } = Promise.withResolvers();
  const cancel = () => reject(cancelled());
  signal.addEventListener('abort', cancel, { once: true });
  worker.once('error', () => reject(new SetupError('Unable to start local sign-in.')));
  worker.once('exit', cancel);
  worker.on('message', message => {
    try {
      if (signal.aborted || page.signal.aborted) return;
      if (message.failure) return reject(new SetupError(message.failure));
      if (message.session) return resolve(message.session);
      Promise.resolve(present(message.prompt, page.signal)).catch(reject);
    } catch (error) { reject(error); }
  });
  try {
    return await promise;
  } finally {
    signal.removeEventListener('abort', cancel);
    page.abort();
    await worker.terminate();
  }
}

export async function* accountSteps(dir, args, signal, signIn) {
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
  signal.throwIfAborted();
  const settings = readSettings(dir);
  const { revision } = settings;
  let config = settings.config;
  if (!config.tools.length || config.mode !== 'live') throw new SetupError('Select live access and at least one operation first.');
  const location = 'Account alias: ' + alias;
  function check() {
    if (signal.aborted || expected !== cacheRevision(dir, alias) || revision !== readSettings(dir).revision) throw cancelled();
  }
  function* review(title, details, button) {
    check();
    if (!(yield { title, details, button })) throw cancelled();
    check();
  }
  if (args.action === 'show' || args.action === 'disconnect') {
    if (expected === null) return reply('No local Microsoft session saved.');
    if (args.action === 'show') {
      const details = await savedAccount(dir, alias);
      check();
      yield { button: 'Done', details, title: 'Saved account · ' + alias + ' · Access has not been verified.' };
      return reply('Account shown in Hermes. No identity returned to the model.');
    }
    yield* review('Disconnect this Microsoft account?', location + '\r\n\r\nRemove this local session only. Microsoft consent remains.', 'Disconnect');
    logout(dir, alias, expected);
    return reply('Disconnected ' + alias + '. Microsoft consent remains.');
  }
  if (adding && args.registration === 'custom') {
    const ids = yield { registration: true, title: 'Add a custom public client · ' + alias,
      details: location + '\r\n\r\nEnter the two IDs from Entra Overview. Never enter a secret.', button: 'Review' };
    check();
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
  yield* review('Sign in to Microsoft 365 for this Hermes profile?\r\nReview the app and delegated permissions before continuing.',
    [location, client, scopes(config).join('\r\n'), method === 'device' ? 'Use the code in your browser only at Microsoft.' :
      'Requires http://localhost under Mobile and desktop applications.'].join('\r\n\r\n'), 'Open Microsoft');
  checkVault(dir);
  check();
  const session = await signIn(config, method, AbortSignal.any([signal, AbortSignal.timeout(165000)]));
  yield* review('Use this Microsoft account for this alias?', [session.username, location,
    expected === null ? 'Add this session on this computer.' : 'Replace only the session for this alias.'].join('\r\n\r\n'), 'Use account');
  persist(dir, alias, config, session.msal, expected, revision);
  return reply('Signed in as ' + alias + '. No Microsoft 365 content was read.');
}

// One interactive flow per profile server. Only a matching MCP continuation can
// advance the generator. Credentials stay in the generator until final consent.
export function accountCards(dir, signIn) {
  let pending;
  return async (args, signal, mcpReq) => {
    signal.throwIfAborted();
    const id = mcpReq.requestState();
    // Account tool inputs are flat. A client may reorder fields on continuation.
    const key = JSON.stringify(args, Object.keys(args).sort());
    let flow, controller, value;
    if (id !== undefined || mcpReq.inputResponses !== undefined) {
      if (!pending || pending.id !== id || pending.key !== key) throw cancelled();
      ({ flow, controller } = pending);
      const { registration, timer } = pending;
      clearTimeout(timer);
      pending = undefined;
      const answer = inputResponse(mcpReq.inputResponses, 'account');
      if (answer.kind !== 'elicit' || answer.action !== 'accept' || !answer.content) throw cancelled();
      value = registration ? answer.content : answer.content.decision === 'approve';
    } else {
      if (pending) {
        clearTimeout(pending.timer);
        pending.controller.abort();
        pending = undefined;
      }
      controller = new AbortController();
      flow = accountSteps(dir, args, controller.signal, signIn);
    }
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort, { once: true });
    let step;
    try { step = await flow.next(value); }
    finally { signal.removeEventListener('abort', abort); }
    if (step.done) return step.value;
    const { title, details, button, registration } = step.value;
    const properties = registration ? {
      tenantId: { type: 'string', title: 'Directory (tenant) ID', description: details },
      clientId: { type: 'string', title: 'Application (client) ID' }
    } : {
      decision: { type: 'string', title, description: details, oneOf: [
        { const: 'cancel', title: 'Cancel' },
        { const: 'approve', title: button }
      ] }
    };
    const requestState = randomUUID();
    // Discard abandoned sign-in material after Canary's input deadline.
    const timer = setTimeout(() => {
      if (pending && pending.id === requestState) {
        pending = undefined;
        controller.abort();
      }
    }, 420000);
    timer.unref();
    pending = { id: requestState, key, flow, controller, registration, timer };
    return inputRequired({ requestState, inputRequests: { account: inputRequired.elicit({
      message: 'Microsoft 365 · Account setup',
      requestedSchema: { type: 'object', properties, required: Object.keys(properties) }
    }) } });
  };
}
