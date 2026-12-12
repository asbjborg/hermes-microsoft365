import { createInterface } from 'node:readline/promises';
import { signInWorker } from '../lib/account.mjs';
import { profile, SetupError } from '../lib/config.mjs';
import { runAccount, terminalAction, terminalDevice } from '../lib/terminal.mjs';

async function main() {
  const args = terminalAction(process.argv.slice(2));
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) throw new SetupError('Run account commands in a private interactive terminal.');
  const dir = profile();
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => controller.abort();
  // Use native line input on Windows. Raw mode can wait for an extra Enter on close.
  const rl = createInterface({ input: stdin, output: stdout, historySize: 0, terminal: process.platform !== 'win32' });
  rl.once('close', stop);
  rl.on('SIGINT', stop);
  process.on('SIGINT', stop);
  try {
    await runAccount(dir, args, signal, prompt => rl.question(prompt, { signal }),
      text => stdout.write(text + '\n'),
      (config, method, lifetime) => terminalDevice(config, method, lifetime, stdout, signInWorker));
  } finally {
    process.off('SIGINT', stop);
    rl.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof SetupError ? error.message :
    error.name === 'AbortError' ? 'Cancelled. No account change was saved.' :
      'Account operation failed. Check device sign-in policy, consent and app registration.');
  process.exitCode = 1;
}
