import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
assert.equal(existsSync(join(root, 'node_modules')), false, 'Run on a fresh checkout before npm ci');
const home = mkdtempSync(join(tmpdir(), 'Market smoke '));
try {
  const run = name => execFileSync(process.execPath, [join(root, 'bin', name + '.mjs')], {
    cwd: home, encoding: 'utf8', timeout: 60000, windowsHide: true,
    env: { ...process.env, HERMES_HOME: home, NODE_PATH: '', NODE_OPTIONS: '' }
  });
  const report = run('doctor');
  assert.match(report, /3 selected tools matched Softeria discovery/);
  const demo = run('demo');
  assert.match(demo, /Harbor launch/);
  assert.match(demo, /3 MCP reads/);
  console.log(report, demo);
} finally {
  rmSync(home, { recursive: true, maxRetries: 3 });
}
