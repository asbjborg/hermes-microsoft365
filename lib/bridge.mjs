import { operations, readSettings, SetupError } from './config.mjs';
import { simulator } from './fixtures.mjs';
import { startUpstream } from './upstream.mjs';
import { checkArguments, cleanResult, surface } from './policy.mjs';
import { cacheRevision, delegated } from './auth.mjs';
import { authorize } from './windows.mjs';

export async function execute(tool, args, session, confirm, checkCurrent, signal) {
  const operation = operations.get(tool.name);
  checkArguments(tool, args);
  const write = operation.risk !== 'read';
  if (write) {
    if (session.mode === 'demo') throw new SetupError('DEMO · No changes allowed.');
    if (!await confirm(operation, args, session.account, signal)) {
      throw new SetupError('Cancelled. No request sent.');
    }
  }
  signal.throwIfAborted();
  checkCurrent();
  const result = await session.upstream.call(tool.name, write ? { ...args, confirm: true } : args);
  return cleanResult(result, session.mode);
}

export async function bridge(dir) {
  const { config, revision } = readSettings(dir);
  const { mode } = config;
  if (!config.tools.length) {
    return {
      tools: [],
      async call() { throw new SetupError('All Microsoft 365 operations disabled.'); },
      async close() {}
    };
  }
  // Discovery must work before consent, and must never implicitly sign in.
  const mock = await simulator();
  let active;
  let tools;
  try {
    const discovery = await startUpstream(config, mock.token, mock.url);
    tools = discovery.tools.map(tool => surface(tool, mode));
    if (mode === 'demo') active = { mode, upstream: discovery };
    else await discovery.close();
  } finally {
    if (!active) mock.close();
  }
  const enabled = new Map(tools.map(tool => [tool.name, tool]));
  let closed = false;
  function checkCurrent() {
    if (closed || readSettings(dir).revision !== revision) {
      throw new SetupError('Preferences changed. Disable and re-enable the Microsoft 365 plugin, then open a new chat.');
    }
    if (mode === 'live' && active && active.revision !== cacheRevision(dir)) {
      throw new SetupError('Local session changed. Disable and re-enable the Microsoft 365 plugin, then open a new chat.');
    }
  }

  async function run({ name, arguments: args = {} }, signal) {
    const tool = enabled.get(name);
    if (!tool) throw new SetupError('Operation disabled. Review permissions in Hermes plugin settings.');
    checkCurrent();
    signal.throwIfAborted();
    if (mode === 'live' && (!active || active.expires < Date.now() + 120000)) {
      if (active) {
        await active.upstream.close();
        active = undefined;
      }
      const auth = await delegated(dir, config);
      const upstream = await startUpstream(config, auth.token, 'https://graph.microsoft.com');
      active = { mode, upstream, account: auth.account, expires: auth.expires, revision: auth.revision };
      checkCurrent();
    }
    return execute(tool, args, active, authorize, checkCurrent, signal);
  }

  // At most one dialog and one token refresh per bridge at a time.
  let pending = Promise.resolve();
  return {
    tools,
    call(params, signal) {
      const result = pending.then(() => run(params, signal));
      pending = result.then(() => {}, () => {});
      return result;
    },
    async close() {
      closed = true;
      await pending;
      if (active) await active.upstream.close();
      mock.close();
    }
  };
}
