import { Server } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { approvalGate } from '../lib/approval.mjs';
import { liveBridgeFactory } from '../lib/bridge.mjs';
import { setupPreview, setupTool } from '../lib/setup.mjs';
import { accountTool, accountCards, signInWindow } from '../lib/account.mjs';
import { aliases, cacheName, cacheRevision, storage } from '../lib/auth.mjs';
import { profile, readSetup, SetupError, version } from '../lib/config.mjs';

async function main() {
  const dir = profile();
  const server = new Server({ name: 'hermes-microsoft365', version }, { inputRequired: { roundTimeoutMs: 360000 }, capabilities: { tools: { listChanged: true } } });
  const lifetime = new AbortController();
  const example = approvalGate();
  const bridge = liveBridgeFactory(dir);
  const manageAccount = accountCards(dir, signInWindow);
  let current;
  let pending = Promise.resolve();
  let busy = false;
  function enqueue(task) {
    const result = pending.then(task);
    pending = result.then(() => {}, () => {});
    return result;
  }

  // Hermes can keep the same stdio process alive across Desktop restarts.
  function stamp() {
    return [join(dir, 'config.yaml'), ...aliases(dir).map(a => join(storage(dir), cacheName(a)))].map(name => {
      const file = statSync(name, { bigint: true, throwIfNoEntry: false });
      return file ? [name, file.ino, file.size, file.mtimeNs].join(':') : '-';
    }).join('/');
  }
  async function refresh() {
    const files = stamp();
    if (current && current.files === files) return;
    const setup = readSetup(dir);
    const key = JSON.stringify([setup.revision, aliases(dir).map(a => [a, cacheRevision(dir, a)])]);
    if (current && current.key === key) {
      current.files = files;
      return;
    }
    const connection = setup.invalidIds.length ? null : await bridge();
    if (files !== stamp() || lifetime.signal.aborted) {
      if (connection) await connection.close();
      throw new SetupError('Settings are changing. Try again shortly.');
    }
    const tools = [];
    if (setup.tools.length) {
      tools.push(setupTool);
      if (connection) {
        if (setup.mode === 'live') tools.push(accountTool);
        tools.push(...connection.tools);
      }
    }
    const previous = current;
    current = { connection, tools, files, key };
    if (previous) {
      if (previous.connection) await previous.connection.close();
      await server.sendToolListChanged();
    }
  }

  server.setRequestHandler('tools/list', () => enqueue(async () => {
    await refresh();
    return { tools: current.tools };
  }));
  server.setRequestHandler('tools/call', async (request, ctx) => {
    try {
      const { name, arguments: args } = request.params;
      const signal = AbortSignal.any([lifetime.signal, ctx.mcpReq.signal]);
      if (busy) throw new SetupError('Account review in progress. Wait for it to finish.');
      const initial = stamp();
      return await enqueue(async () => {
        signal.throwIfAborted();
        if (initial !== stamp()) throw new SetupError('Settings or session changed. Retry in a new chat.');
        await refresh();
        if (!current.tools.some(tool => tool.name === name)) {
          throw new SetupError(current.connection === null ? 'Setup only. Save valid custom IDs.' :
            'Operation disabled. Review Tool selection in Hermes.');
        }
        if (name === setupTool.name) {
          if (args && args.approvalExample === true && Object.keys(args).length === 1) {
            const result = example({ name: 'example', service: 'Offline demo', label: 'Save a draft (simulation)', risk: 'write' },
              { body: { subject: 'Harbor review', toRecipients: [], body: { contentType: 'Text', content: 'Please use the blue cover.' } } },
              'demo', signal, { mcpReq: ctx.mcpReq, revision: current.key });
            if (result !== true) {
              if (!result.content) return result;
              return { content: [{ type: 'text', text: 'Example preview · Harbor review · Please use the blue cover. Nothing was saved or sent.' }] };
            }
            return { content: [{ type: 'text', text: 'Example approved. Nothing was saved or sent.' }] };
          }
          return setupPreview(dir, args);
        }
        if (name === accountTool.name) {
          busy = true;
          try {
            return await manageAccount(args, signal, ctx.mcpReq);
          } finally {
            busy = false;
          }
        }
        return current.connection.call(request.params, signal, ctx.mcpReq);
      });
    } catch (error) {
      const text = error instanceof SetupError ? error.message :
        'Request failed. Check m365-setup. Verify any change in Microsoft 365 before retrying.';
      return { isError: true, content: [{ type: 'text', text }] };
    }
  });
  await refresh();
  let timer;
  server.onclose = () => {
    lifetime.abort();
    clearInterval(timer);
    enqueue(async () => {
      if (current.connection) await current.connection.close();
    }).catch(() => { process.exitCode = 1; });
  };
  await server.connect(new StdioServerTransport());
  let polling = false;
  let reported = false;
  timer = setInterval(async () => {
    if (polling || busy || lifetime.signal.aborted) return;
    polling = true;
    try {
      await enqueue(refresh);
      reported = false;
    } catch {
      // Retry transient saves. Calls also check the current files and fail closed.
      if (!reported) console.error('Microsoft 365 refresh failed. Check the saved plugin settings.');
      reported = true;
    } finally { polling = false; }
  }, 2000);
  timer.unref();
}

main().catch(error => {
  console.error(error instanceof SetupError ? error.message : 'Microsoft 365 startup failed. Check plugin settings.');
  process.exitCode = 1;
});
