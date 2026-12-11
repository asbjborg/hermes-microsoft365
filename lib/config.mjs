import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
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
  const dir = process.env.HERMES_M365_HOME || join(homedir(), '.hermes-microsoft365');
  if (!isAbsolute(dir)) throw new SetupError('HERMES_M365_HOME must be an absolute path.');
  return dir;
}

export function starter() {
  return {
    mode: 'demo', client: 'builtin', tenantId: '', clientId: '',
    tools: catalog.filter(entry => entry.starter).map(entry => entry.name)
  };
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function validate(config) {
  if (!config || Object.keys(config).sort().join() !== 'client,clientId,mode,tenantId,tools'
      || !['demo', 'live'].includes(config.mode) || !['builtin', 'custom'].includes(config.client)) {
    throw new SetupError('Invalid settings. Restore the demo starter in npm run setup.');
  }
  if (config.client === 'custom') {
    for (const id of [config.tenantId, config.clientId]) {
      if (typeof id !== 'string' || !uuid.test(id)) {
        throw new SetupError('Enter both the tenant ID and the public client ID as GUIDs.');
      }
    }
  } else if (config.tenantId !== '' || config.clientId !== '') {
    throw new SetupError('Clear custom IDs before selecting the built-in registration.');
  }
  if (!Array.isArray(config.tools) || !config.tools.length
      || new Set(config.tools).size !== config.tools.length || config.tools.some(name => !operations.has(name))) {
    throw new SetupError('Choose at least one operation. Unknown or repeated tools are not allowed.');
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

// A settings save, sign-in or refresh may race another Hermes process.
// Keep network, DPAPI, and interactive work outside this short section.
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

function revisionOf(raw) {
  return raw === null ? 'new' : digest(raw);
}

export function readSettings(dir, recovery = false) {
  const raw = readOptional(join(dir, 'settings.json'));
  const revision = revisionOf(raw);
  if (raw === null) return { config: starter(), revision };
  try {
    return { config: validate(JSON.parse(raw)), revision };
  } catch (error) {
    if (!(error instanceof SyntaxError || error instanceof SetupError)) throw error;
    if (recovery) return { config: starter(), revision, damaged: true };
    throw new SetupError('Invalid settings. Use npm run setup to restore the demo starter.');
  }
}

export function saveSettings(dir, config, revision) {
  validate(config);
  updateProfile(dir, () => {
    const old = readOptional(join(dir, 'settings.json'));
    if (revision !== revisionOf(old)) throw new SetupError('Settings changed. Reload this page and try again.');
    if (old !== null && readSettings(dir, true).damaged) {
      writePrivate(dir, 'settings.invalid-' + randomUUID() + '.json', old);
    }
    writePrivate(dir, 'settings.json', JSON.stringify(config, null, 2) + '\n');
  });
}
