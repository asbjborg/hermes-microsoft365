import { writeFileSync } from 'node:fs';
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
