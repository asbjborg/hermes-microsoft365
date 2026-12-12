import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { load, JSON_SCHEMA } from '../runtime/dist/sdk.mjs';
import plugin from '../plugin.json' with { type: 'json' };
import { dirname, isAbsolute, join } from 'node:path';
import catalog from './catalog.json' with { type: 'json' };
import manifest from '../package.json' with { type: 'json' };

export { catalog };
export const version = manifest.version;
export const pinned = manifest.dependencies['@softeria/ms-365-mcp-server'];
export const operations = new Map(catalog.map(entry => [entry.name, entry]));

// Softeria 0.204.1's collapseRedundantScopes, checked against --list-permissions.
export const hierarchy = {
  'Chat.ReadWrite': ['Chat.Read', 'Chat.ReadBasic', 'ChatMessage.Read'],
  'Chat.Read': ['Chat.ReadBasic', 'ChatMessage.Read'],
  'Mail.ReadWrite': ['Mail.Read'],
  'Calendars.ReadWrite': ['Calendars.Read'],
  'Files.ReadWrite': ['Files.Read'],
  'Tasks.ReadWrite': ['Tasks.Read'],
  'Contacts.ReadWrite': ['Contacts.Read']
};

export class SetupError extends Error {}

export function profile() {
  // Hermes injects the active agent home into stdio servers. Standalone
  // account commands use the default CLI for this platform.
  let dir = process.env.HERMES_HOME;
  if (!dir) {
    const cli = process.platform === 'win32' ? 'hermes-canary.exe' : 'hermes';
    let path;
    try {
      path = execFileSync(cli, ['config', 'path'], {
        encoding: 'utf8', windowsHide: true, timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'],
        env: { ...process.env, HERMES_DISABLE_LAZY_INSTALLS: '1' }
      }).trim();
    } catch {
      throw new SetupError('Cannot find the Hermes profile. Check ' + cli + ' config path or set HERMES_HOME.');
    }
    if (!/[/\\]config\.yaml$/.test(path) || /[\r\n]/.test(path)) throw new SetupError('Unexpected Hermes config path.');
    dir = dirname(path);
  }
  if (!isAbsolute(dir)) throw new SetupError('HERMES_HOME must be an absolute path.');
  return dir;
}

export function starter() {
  return {
    mode: 'demo', client: 'builtin', tenantId: '', clientId: '',
    tools: catalog.filter(entry => entry.starter).map(entry => entry.name)
  };
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function checkSelection(config) {
  if (!config || Object.keys(config).sort().join() !== 'client,clientId,mode,tenantId,tools'
      || !['demo', 'live'].includes(config.mode) || !['builtin', 'custom'].includes(config.client)) {
    throw new SetupError('Invalid settings. Review Microsoft 365 in Hermes plugin settings.');
  }
  if (config.client === 'builtin' && (config.tenantId !== '' || config.clientId !== '')) {
    throw new SetupError('Clear custom IDs before selecting the built-in registration.');
  }
  if (!Array.isArray(config.tools)
      || new Set(config.tools).size !== config.tools.length || config.tools.some(name => !operations.has(name))) {
    throw new SetupError('Unknown or repeated tools are not allowed.');
  }
  return ['tenantId', 'clientId'].filter(key => config.client === 'custom' &&
    (typeof config[key] !== 'string' || !uuid.test(config[key])));
}

export function validate(config) {
  if (checkSelection(config).length) {
    throw new SetupError('Enter both the tenant ID and the public client ID as GUIDs.');
  }
  return config;
}

export function scopes(config) {
  const set = new Set(config.tools.flatMap(name => operations.get(name).scopes));
  for (const [higher, lower] of Object.entries(hierarchy)) {
    if (set.has(higher)) lower.forEach(scope => set.delete(scope));
  }
  return [...set].sort();
}

export function digest(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function readOptional(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export function writePrivate(dir, name, data) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = join(dir, name + '.' + randomUUID() + '.tmp');
  writeFileSync(temp, data, { mode: 0o600, flag: 'wx' });
  renameSync(temp, join(dir, name));
}

// A sign-in, logout or refresh may race another Hermes process.
// Keep network, secure storage, and interactive work outside this short section.
export function updateProfile(dir, update) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = join(dir, 'update.lock');
  try {
    writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code === 'EEXIST') throw new SetupError('Profile busy. Retry shortly or check update.lock in the plugin profile.');
    throw error;
  }
  try {
    return update();
  } finally {
    unlinkSync(lock);
  }
}

const schema = plugin.extensions['com.nousresearch.hermes'].config_schema;

function nativeFields(raw) {
  if (raw === null) return {};
  let section;
  try {
    section = load(raw, { schema: JSON_SCHEMA });
  } catch {
    // YAML errors can quote unrelated private settings.
    throw new SetupError('Cannot parse the Hermes profile. Check config.yaml.');
  }
  if (section === undefined) return {};
  for (const key of ['plugins', 'entries', plugin.name, 'settings']) {
    if (!section || typeof section !== 'object' || Array.isArray(section)) throw new SetupError('Invalid Hermes plugin configuration.');
    if (!Object.hasOwn(section, key)) return {};
    section = section[key];
  }
  if (!section || typeof section !== 'object' || Array.isArray(section)) throw new SetupError('Invalid Microsoft 365 settings.');
  for (const [key, value] of Object.entries(section)) {
    if (!Object.hasOwn(schema, key) || typeof value !== schema[key].type) {
      throw new SetupError('Unexpected Microsoft 365 setting or type. Check Hermes plugin settings.');
    }
  }
  return section;
}

function savedSelection(dir) {
  const values = nativeFields(readOptional(join(dir, 'config.yaml')));
  const get = key => Object.hasOwn(values, key) ? values[key] : schema[key].default;
  const client = get('client');
  const selection = get('selection');
  let tools;
  switch (selection) {
    case 'Manual':
      tools = catalog.filter(entry => get(entry.name)).map(entry => entry.name);
      break;
    case 'Starter':
      tools = starter().tools;
      break;
    case 'All reads':
      tools = catalog.filter(entry => entry.risk === 'read').map(entry => entry.name);
      break;
    case 'All 59 (send + delete)':
      tools = catalog.map(entry => entry.name);
      break;
    case 'None':
      tools = [];
      break;
    default:
      throw new SetupError('Invalid tool selection. Review Tool selection in Hermes plugin settings.');
  }
  const config = {
    mode: get('mode'), client,
    tenantId: client === 'custom' ? get('tenantId').trim() : '',
    clientId: client === 'custom' ? get('clientId').trim() : '',
    tools
  };
  return { config, selection };
}

// Setup must work before the user creates an app. Keep IDs out of the preview.
export function readSetup(dir) {
  const { config, selection } = savedSelection(dir);
  const invalidIds = checkSelection(config);
  const { mode, client, tools } = config;
  return { mode, client, tools, selection, invalidIds, revision: digest(JSON.stringify(config)) };
}

export function readSettings(dir) {
  const { config, selection } = savedSelection(dir);
  validate(config);
  return { config, selection, revision: digest(JSON.stringify(config)) };
}
