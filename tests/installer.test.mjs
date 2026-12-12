import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const root = realpathSync(join(import.meta.dirname, '..'));
const script = join(root, 'scripts', 'install-hermes.mjs');
const unix = { skip: process.platform === 'win32' };

// Keep the real user's executable and home out of the mock CLI environment.
function fixture(t) {
  const tmp = mkdtempSync(join(realpathSync(tmpdir()), 'm365 unix installer '));
  t.after(() => rmSync(tmp, { recursive: true, maxRetries: 3 }));
  const home = join(tmp, 'Hermes profile');
  const plugins = join(home, 'plugins');
  const link = join(plugins, 'microsoft365');
  mkdirSync(home);
  const config = join(home, 'config.yaml');
  writeFileSync(config, 'test: true\n');
  const env = { HOME: tmp, PATH: tmp, TEST_HOME: home, TEST_ROOT: root };
  symlinkSync(process.execPath, join(tmp, 'node'));
  const fake = `#!/usr/bin/env node
const fs = require('node:fs');
const { join, basename } = require('node:path');
const { TEST_ROOT, TEST_HOME, HERMES_HOME, HERMES_DISABLE_LAZY_INSTALLS, MODE } = process.env;
const args = process.argv.slice(2);
const command = args.join(' ');
const link = join(TEST_HOME, 'plugins', 'microsoft365');
if (HERMES_DISABLE_LAZY_INSTALLS !== '1') process.exit(2);
fs.appendFileSync(join(TEST_HOME, 'calls'), basename(process.argv[1]) + ' ' + command + '\\n');
if (command === 'config path') {
  console.log(MODE === 'bad-path' ? 'relative/config.yaml' : join(TEST_HOME, 'config.yaml'));
  process.exit(0);
}
if (HERMES_HOME !== TEST_HOME) process.exit(3);
switch (command) {
  case 'mcp list --json':
    console.log(MODE === 'conflict' ? '[{"name":"m365"}]' : MODE === 'malformed' ? 'secret-trace' : '[]');
    break;
  case 'plugins list --user --json':
    console.log(MODE === 'duplicate' ? '[{"name":"microsoft365"}]' : '[]');
    break;
  case 'plugins validate ' + TEST_ROOT:
    if (args.length !== 3 || MODE === 'bad-plugin') process.exit(4);
    break;
  case 'plugins disable microsoft365':
    if (MODE === 'disable-error') process.exit(5);
    if (MODE === 'swap') {
      fs.unlinkSync(link);
      fs.writeFileSync(link, 'replacement');
    }
    break;
  case 'plugins enable microsoft365':
    if (fs.readlinkSync(link) !== TEST_ROOT) process.exit(6);
    break;
  case 'plugins list --enabled --user --json':
    console.log(MODE === 'inactive' ? '[]' : '[{"name":"microsoft365","status":"enabled"}]');
    break;
  default: process.exit(7);
}`;
  for (const cli of ['hermes', 'hermes-canary']) writeFileSync(join(tmp, cli), fake, { mode: 0o700 });
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env, cwd: tmp });
  const calls = () => readFileSync(join(home, 'calls'), 'utf8');
  return { home, plugins, link, config, env, run, calls };
}

test('installer help requires no profile or Hermes executable', () => {
  const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--preview.*--canary.*--remove/);
});

test('Unix installer previews, links, reloads and removes just its own link', unix, t => {
  const { config, link, run, calls } = fixture(t);
  const ok = (...args) => {
    const result = run('--canary', ...args);
    assert.equal(result.status, 0, result.stderr);
  };
  ok('--preview');
  assert(!existsSync(link));
  assert.doesNotMatch(calls(), /plugins (enable|disable) /);
  ok();
  assert.equal(readlinkSync(link), root);
  ok();
  assert.match(calls(), /hermes-canary plugins disable microsoft365\nhermes-canary plugins enable microsoft365/);
  ok('--remove', '--preview');
  assert.equal(readlinkSync(link), root);
  ok('--remove');
  assert(!existsSync(link));
  assert.equal(readFileSync(config, 'utf8'), 'test: true\n');
});

test('Unix installer stops on conflicting profiles, server names and invalid CLI output', unix, t => {
  const { env, run, link, calls } = fixture(t);
  for (const mode of ['bad-path', 'conflict', 'malformed', 'duplicate', 'bad-plugin']) {
    env.MODE = mode;
    const result = run();
    assert.equal(result.status, 1, mode);
    assert.doesNotMatch(result.stderr, /secret-trace/);
    assert(!existsSync(link));
  }
  delete env.MODE;
  env.HERMES_HOME = env.HOME;
  assert.match(run().stderr, /differs/);
  assert.doesNotMatch(calls(), /plugins (enable|disable) /);
});

test('Unix installer rejects foreign folders and links, including dangling links', unix, t => {
  const { plugins, link, home, run, calls } = fixture(t);
  symlinkSync(home, plugins);
  assert.match(run().stderr, /real plugins directory/);
  unlinkSync(plugins);
  mkdirSync(plugins);
  symlinkSync(join(home, 'missing'), link);
  assert.match(run().stderr, /different installation/);
  assert.match(run('--remove').stderr, /different installation/);
  assert(lstatSync(link).isSymbolicLink());
  unlinkSync(link);
  mkdirSync(link);
  assert.match(run('--remove').stderr, /different installation/);
  assert(lstatSync(link).isDirectory());
  assert.doesNotMatch(calls(), /plugins (enable|disable) /);
});

test('Unix installer confirms activation and preserves a swapped link on removal', unix, t => {
  const { env, link, run } = fixture(t);
  env.MODE = 'inactive';
  assert.match(run().stderr, /did not confirm activation/);
  env.MODE = 'disable-error';
  assert.equal(run('--remove').status, 1);
  assert.equal(readlinkSync(link), root);
  env.MODE = 'swap';
  assert.match(run('--remove').stderr, /different installation/);
  assert.equal(readFileSync(link, 'utf8'), 'replacement');
});

test('Unix profile discovery uses the Hermes CLI or the explicit absolute agent home', unix, t => {
  const { env, home } = fixture(t);
  const discover = () => spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { profile } from './lib/config.mjs'; console.log(profile())"], { env, cwd: root, encoding: 'utf8' });
  assert.equal(discover().stdout.trim(), home);
  env.HERMES_HOME = env.HOME;
  assert.equal(discover().stdout.trim(), env.HOME);
  env.HERMES_HOME = 'relative';
  assert.match(discover().stderr, /absolute path/);
});
