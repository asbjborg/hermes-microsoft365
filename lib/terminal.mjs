import { cacheRevision, checkAlias, logout, savedAccount } from './auth.mjs';
import { accountSteps } from './account.mjs';
import { SetupError } from './config.mjs';
import { validateDeviceCode } from './device.mjs';

const usage = 'Use node bin/account.mjs login|show|logout [alias]. To add an account, use login <alias> custom|builtin|profile.';

export function terminalAction(argv) {
  const [command, label, registration] = argv;
  const accountAlias = label === undefined ? 'primary' : checkAlias(label);
  if (argv.length > 3 || !['login', 'logout', 'show'].includes(command)) throw new SetupError(usage);
  if (registration !== undefined) {
    if (command !== 'login' || accountAlias === 'primary' || !['custom', 'builtin', 'profile'].includes(registration)) {
      throw new SetupError(usage);
    }
    return { action: 'add-device', accountAlias, registration };
  }
  return { action: command === 'login' ? 'device' : command, accountAlias };
}

// Keep provider-controlled text from writing terminal control sequences.
function plain(text) {
  return text.replace(/\r\n/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '');
}

export async function terminalDevice(config, method, signal, output, worker) {
  if (method !== 'device' || !output.isTTY) throw new SetupError('Use a private interactive terminal for device sign-in.');
  let visible = false;
  try {
    return await worker(config, method, signal, prompt => {
      const code = validateDeviceCode(prompt.code);
      signal.throwIfAborted();
      visible = true;
      // The verification URL is fixed. Never echo the provider's raw response.
      output.write('\x1b[?1049h\x1b[2J\x1b[HMicrosoft 365 device sign-in\n\n' +
        'Open https://www.microsoft.com/devicelogin on a trusted device.\n' +
        'Enter this code only at Microsoft. Never share it in chat.\n\n' + code +
        '\n\nVerify the account and publisher. Return here to confirm. Press Ctrl+C to cancel.\n');
    });
  } finally {
    if (visible) output.write('\x1b[2J\x1b[?1049l');
  }
}

export async function runAccount(dir, args, signal, ask, display, signIn) {
  const alias = args.accountAlias;
  const confirm = async label => (await ask(label + ' [y/N] ')).trim().toLowerCase() === 'y';
  if (args.action === 'logout' || args.action === 'show') {
    const revision = cacheRevision(dir, alias);
    if (revision === null) return display('No saved session for ' + alias + '.');
    if (args.action === 'show') {
      const identity = await savedAccount(dir, alias);
      return display('Saved account for ' + alias + ' · ' + plain(identity) + '\nAccess has not been verified.');
    }
    // Logout must remain possible after disabling live mode or losing the encryption key.
    if (!await confirm('Remove the saved session for ' + alias + '? Microsoft consent remains.')) {
      return display('No account change was saved.');
    }
    signal.throwIfAborted();
    logout(dir, alias, revision);
    return display('Disconnected ' + alias + '. Microsoft consent remains.');
  }

  const flow = accountSteps(dir, args, signal, signIn);
  let step = await flow.next();
  while (!step.done) {
    const { title, details, registration, button } = step.value;
    display('\n' + plain(title) + '\n' + plain(details));
    if (registration) {
      const tenantId = (await ask('Directory (tenant) ID: ')).trim();
      const clientId = (await ask('Application (client) ID: ')).trim();
      step = await flow.next({ tenantId, clientId });
    } else {
      const label = button === 'Open Microsoft' ? 'Request a device code?' : 'Save this account?';
      step = await flow.next(await confirm(label));
    }
  }
  display(step.value.content[0].text);
}
