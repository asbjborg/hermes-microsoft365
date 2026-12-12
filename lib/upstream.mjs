import { Client } from '../runtime/dist/sdk.mjs';
import { StdioClientTransport } from '../runtime/dist/sdk.mjs';
import { accessSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { operations, pinned, scopes, SetupError, validate, version } from './config.mjs';

export const executable = fileURLToPath(new URL('../runtime/dist/index.mjs', import.meta.url));

export function installedVersion() {
  accessSync(executable);
  accessSync(join(executable, '..', 'endpoints.json'));
  const pkg = JSON.parse(readFileSync(join(executable, '..', '..', 'package.json'), 'utf8'));
  if (pkg.version !== pinned) throw new SetupError('Unexpected Softeria version. Reinstall the complete plugin from a trusted release.');
  return pkg.version;
}

export function flags(config) {
  validate(config);
  if (!config.tools.length) throw new SetupError('No operations selected.');
  const args = ['--org-mode', '--strict-params',
    '--enabled-tools', '^(?:' + config.tools.join('|') + ')$',
    '--allowed-scopes', scopes(config).join(' ')];
  if (config.tools.every(name => operations.get(name).risk === 'read')) args.push('--read-only');
  return args;
}

export async function connect(script, args, env, cwd) {
  const transport = new StdioClientTransport({
    command: process.execPath, args: [script, ...args], env, cwd, stderr: 'ignore'
  });
  const client = new Client({ name: 'hermes-microsoft365', version });
  try {
    await client.connect(transport, { timeout: 20000 });
    return client;
  } catch (error) {
    await client.close();
    throw error;
  }
}

// The SDK inherits OS essentials only. Never let Softeria load a caller's .env,
// global auth cache, alternative Graph URL, presets, or additional scopes.
export async function startUpstream(config, token, graphBase) {
  installedVersion();
  const args = flags(config);
  const env = {
    MS365_MCP_OAUTH_TOKEN: token,
    MS365_MCP_USE_KEYTAR: '0',
    MS365_MCP_REQUIRE_CONFIRM: 'true',
    MS365_MCP_GRAPH_MAX_RETRIES: args.includes('--read-only') ? '1' : '0',
    MS365_MCP_GRAPH_TIMEOUT_MS: '40000',
    LOG_LEVEL: 'error',
    MS365_MCP_GRAPH_BASE_URL: graphBase
  };
  const prefix = join(tmpdir(), 'hermes-m365-');
  const cwd = mkdtempSync(prefix);
  function cleanup() {
    if (!cwd.startsWith(prefix) || cwd.length !== prefix.length + 6) throw new Error('Bad temp path');
    rmSync(cwd, { recursive: true, maxRetries: 3 });
  }
  Object.assign(env, { HOME: cwd, USERPROFILE: cwd, APPDATA: cwd, LOCALAPPDATA: cwd, XDG_CONFIG_HOME: cwd });
  let client;
  try {
    client = await connect(executable, args, env, cwd);
    const { tools } = await client.listTools();
    const actual = new Set(tools.map(tool => tool.name));
    if (actual.size !== config.tools.length || config.tools.some(name => !actual.has(name))) {
      throw new SetupError('Softeria discovery differs from your selection. Run npm run doctor.');
    }
    return {
      tools,
      // A read can take two 40-second attempts and a throttling delay of up to 60 seconds.
      call: (name, params, signal) => client.callTool({ name, arguments: params }, {
        timeout: args.includes('--read-only') ? 145000 : 45000, signal
      }),
      async close() {
        await client.close();
        cleanup();
      }
    };
  } catch (error) {
    if (client) await client.close();
    cleanup();
    throw error;
  }
}
