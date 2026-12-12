import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dump } from 'js-yaml';
import { catalog } from '../lib/config.mjs';

export function fields({ tools, ...connection }) {
  const toggles = catalog.map(({ name }) => [name, tools.includes(name)]);
  return { ...connection, ...Object.fromEntries(toggles) };
}

export function saveSettings(dir, config) {
  const settings = fields(config);
  writeFileSync(join(dir, 'config.yaml'), dump({ plugins: { entries: { microsoft365: { settings } } } }));
}

// Never use a developer's personal keychain or configured Linux key in tests.
export const vaultTest = {
  skip: process.platform === 'darwin' && process.env.M365_TEST_NATIVE_VAULT !== '1',
  timeout: 60000
};

export function isolateVault(t) {
  if (process.platform !== 'linux' || process.env.M365_TEST_NATIVE_VAULT === '1') return;
  const dir = mkdtempSync(join(tmpdir(), 'm365-key-'));
  const key = join(dir, 'key');
  writeFileSync(key, randomBytes(32), { mode: 0o600 });
  const previous = process.env.M365_KEY_FILE;
  process.env.M365_KEY_FILE = key;
  t.after(() => {
    if (previous === undefined) delete process.env.M365_KEY_FILE;
    else process.env.M365_KEY_FILE = previous;
    rmSync(dir, { recursive: true });
  });
}
