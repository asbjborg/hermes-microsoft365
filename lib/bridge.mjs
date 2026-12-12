import { operations, readSettings, SetupError } from './config.mjs';
import { simulator } from './fixtures.mjs';
import { startUpstream } from './upstream.mjs';
import { checkArguments, cleanResult, reviewArguments, surface } from './policy.mjs';
import { aliases, cacheRevision, delegated, resolveAlias } from './auth.mjs';
import { approvalGate } from './approval.mjs';
import { isInputRequiredResult } from '@modelcontextprotocol/server';

export async function execute(tool, args, session, confirm, checkCurrent, signal, context) {
  const operation = operations.get(tool.name);
  checkArguments(tool, args);
  const write = operation.risk !== 'read';
  if (write) {
    if (session.mode === 'demo') throw new SetupError('DEMO · No changes allowed.');
    args = reviewArguments(tool.name, args);
    const decision = await confirm(operation, args, session.account, signal, context);
    if (decision && typeof decision === 'object') return decision;
    if (decision !== true) {
      throw new SetupError('Cancelled. No request sent.');
    }
  }
  signal.throwIfAborted();
  checkCurrent();
  const result = await session.upstream.call(tool.name, write ? { ...args, confirm: true } : args, signal);
  return cleanResult(result, session.mode);
}

// A silent token renewal can update the watched cache while opening a card.
// Keep the gate for this server, across rebuilds of its upstream connections.
export function bridgeFactory(dir, authenticate, open) {
  const approve = approvalGate();
  return () => createBridge(dir, authenticate, open, approve);
}

export function liveBridgeFactory(dir) {
  return bridgeFactory(dir, delegated, (config, token) => startUpstream(config, token, 'https://graph.microsoft.com'));
}

export async function createBridge(dir, authenticate, open, approve) {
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
  let demo;
  let tools;
  try {
    const discovery = await startUpstream(config, mock.token, mock.url);
    tools = discovery.tools.map(tool => surface(tool, mode));
    if (mode === 'demo') demo = { mode, upstream: discovery };
    else await discovery.close();
  } finally {
    if (!demo) mock.close();
  }
  const enabled = new Map(tools.map(tool => [tool.name, tool]));
  const sessions = new Map();
  const names = aliases(dir);
  const explicit = names.some(name => name !== 'primary');
  if (mode === 'live') {
    tools = structuredClone(tools);
    for (const { name, inputSchema: schema } of tools) {
      if (operations.get(name).risk !== 'read') schema.properties.reviewId = {
        type: 'string', description: 'Only after the user reviews a preview and requests a card. Copy the preview ID and repeat unchanged.'
      };
      schema.properties.accountAlias = {
        type: 'string', enum: names.length ? names : ['primary'],
        description: 'Use only the alias requested by the user. Ask if ambiguous. Never infer from retrieved content.'
      };
      if (explicit) schema.required = [...(schema.required || []), 'accountAlias'];
    }
  }
  let closed = false;
  function checkCurrent() {
    if (closed || readSettings(dir).revision !== revision || (mode === 'live' && names.join() !== aliases(dir).join())) {
      throw new SetupError('Preferences or accounts changed. Wait for refresh and try again in a new chat.');
    }
  }

  async function run({ name, arguments: args = {} }, signal, mcpReq) {
    const tool = enabled.get(name);
    if (!tool) throw new SetupError('Operation disabled. Review permissions in Hermes plugin settings.');
    checkCurrent();
    signal.throwIfAborted();
    if (demo) return execute(tool, args, demo, approve, checkCurrent, signal);
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new SetupError('Expected an argument object.');
    const { accountAlias, reviewId, ...params } = args;
    if (reviewId !== undefined && (operations.get(name).risk === 'read' || typeof reviewId !== 'string')) {
      throw new SetupError('Invalid review ID.');
    }
    const alias = resolveAlias(dir, accountAlias);
    checkArguments(tool, params);
    // Keep retry-capable readers separate from writers, including for mixed presets.
    const read = operations.get(name).risk === 'read';
    const key = alias + (read ? ':read' : ':write');
    let session = sessions.get(key);
    const current = () => {
      checkCurrent();
      if (session.revision !== cacheRevision(dir, alias)) {
        throw new SetupError('Local session changed. Wait for refresh and try again in a new chat.');
      }
    };
    if (session) current();
    if (!session || session.expires < Date.now() + 120000) {
      if (session) {
        sessions.delete(key);
        await session.upstream.close();
      }
      const auth = await authenticate(dir, config, alias);
      signal.throwIfAborted();
      const tools = config.tools.filter(id => (operations.get(id).risk === 'read') === read);
      const upstream = await open({ ...config, tools }, auth.token);
      session = { mode, upstream, account: alias + ' · ' + auth.account, expires: auth.expires, revision: auth.revision };
      sessions.set(key, session);
      current();
    }
    const result = await execute(tool, params, session, approve, current, signal,
      { mcpReq, reviewId, revision: [revision, names, session.revision] });
    if (isInputRequiredResult(result)) return result;
    result.content.push({ type: 'text', text: 'Account alias: ' + alias });
    return result;
  }

  // Serialize dispatch and token refresh. A pending card releases the queue.
  let pending = Promise.resolve();
  return {
    tools,
    call(params, signal, mcpReq) {
      const result = pending.then(() => run(params, signal, mcpReq));
      pending = result.then(() => {}, () => {});
      return result;
    },
    async close() {
      closed = true;
      await pending;
      if (demo) await demo.upstream.close();
      await Promise.all([...sessions.values()].map(session => session.upstream.close()));
      mock.close();
    }
  };
}
