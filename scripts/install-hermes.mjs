import { spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, symlinkSync, unlinkSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const root = realpathSync(join(import.meta.dirname, '..'));
const name = 'microsoft365';

function install() {
  const { values } = parseArgs({ options: {
    preview: { type: 'boolean' }, remove: { type: 'boolean' }, canary: { type: 'boolean' }, help: { type: 'boolean' }
  } });
  if (values.help) {
    console.log('node scripts/install-hermes.mjs [--preview] [--canary] [--remove]');
    console.log('Link and enable this checkout. Repeat to reload. Preview checks without changing the link or activation.');
    return;
  }
  if (!['darwin', 'linux'].includes(process.platform)) throw Error('On Windows use Install Microsoft 365.cmd.');
  if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Install Node.js 24 or newer.');
  const cli = values.canary ? 'hermes-canary' : 'hermes';
  const env = { ...process.env, HERMES_DISABLE_LAZY_INSTALLS: '1' };
  function run(...args) {
    const result = spawnSync(cli, args, { env, encoding: 'utf8', timeout: 90000, stdio: ['ignore', 'pipe', 'inherit'] });
    if (result.error && result.error.code === 'ENOENT') throw Error('Cannot find ' + cli + ' on PATH.');
    if (result.status !== 0) throw Error('Hermes failed. Check ' + cli + ' ' + args.slice(0, 2).join(' ') + '.');
    return result.stdout.trim();
  }
  function rows(...args) {
    let data;
    try { data = JSON.parse(run(...args, '--json')); }
    catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw Error('Expected Hermes JSON output. Check your Hermes version.');
    }
    if (!Array.isArray(data) || data.some(row => !row || typeof row.name !== 'string')) {
      throw Error('Unexpected Hermes list format. Check your Hermes version.');
    }
    return data;
  }

  const config = run('config', 'path');
  if (!isAbsolute(config) || /[\r\n]/.test(config) || basename(config) !== 'config.yaml') {
    throw Error('Expected one absolute Hermes config.yaml path.');
  }
  const home = dirname(config);
  if (env.HERMES_HOME && (!isAbsolute(env.HERMES_HOME) || resolve(env.HERMES_HOME) !== home)) {
    throw Error('HERMES_HOME differs from the selected Hermes profile. Check your CLI and profile.');
  }
  env.HERMES_HOME = home;
  const plugins = join(home, 'plugins');
  const link = join(plugins, name);
  console.log('Hermes    ' + cli + '\nProfile   ' + home + '\nCheckout  ' + root + '\nLink      ' + link);

  // lstat also sees dangling links. Never follow or replace another installation.
  function linked() {
    const parent = lstatSync(plugins, { throwIfNoEntry: false });
    if (parent && !parent.isDirectory()) throw Error('Expected a real plugins directory in the selected profile.');
    const entry = lstatSync(link, { throwIfNoEntry: false });
    if (!entry) return false;
    if (!entry.isSymbolicLink() || readlinkSync(link) !== root) {
      throw Error('A different installation occupies ' + link + '. Use its original installer.');
    }
    return true;
  }
  const exists = linked();
  if (values.remove) {
    if (!exists) throw Error('No matching link in this profile.');
    console.log('Disable microsoft365 and remove only this link. Keep settings, sessions and checkout.');
    if (values.preview) return;
    console.log(run('plugins', 'disable', name));
    if (!linked()) throw Error('The link disappeared. Check the profile.');
    unlinkSync(link);
    console.log('Removed. Start a new Hermes chat.');
    return;
  }

  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  for (const [dependency, version] of Object.entries(pkg.dependencies)) {
    const file = join(root, 'node_modules', dependency, 'package.json');
    if (!lstatSync(file, { throwIfNoEntry: false }) || JSON.parse(readFileSync(file, 'utf8')).version !== version) {
      throw Error('Install locked dependencies first. Run npm ci --ignore-scripts --omit=optional in the checkout.');
    }
  }
  if (rows('mcp', 'list').some(row => row.name === 'm365')) {
    throw Error('An existing mcp_servers.m365 entry takes precedence. Resolve the name conflict first.');
  }
  if (!exists && rows('plugins', 'list', '--user').some(row => row.name === name)) {
    throw Error('Hermes already reports another microsoft365 installation in this profile.');
  }
  console.log(run('plugins', 'validate', root));
  console.log(exists ? 'Reload microsoft365 from this checkout.' : 'Link and enable microsoft365 from this checkout.');
  if (values.preview) return;
  if (exists) {
    if (!linked()) throw Error('The link disappeared. Check the profile.');
    console.log(run('plugins', 'disable', name));
  } else {
    mkdirSync(plugins, { recursive: true, mode: 0o700 });
    if (linked()) throw Error('The link appeared during installation. Check the profile.');
    symlinkSync(root, link, 'dir');
  }
  if (!linked()) throw Error('The link disappeared. Check the profile.');
  console.log(run('plugins', 'enable', name));
  if (!rows('plugins', 'list', '--enabled', '--user').some(row => row.name === name && row.status === 'enabled')) {
    throw Error('Hermes did not confirm activation. Check the profile and retry or use --remove.');
  }
  console.log('Enabled. Keep this checkout in place. Start a new chat and select m365-setup.');
}

try {
  install();
} catch (error) {
  console.error(error instanceof SyntaxError ? 'Invalid package metadata. Check the checkout and dependencies.' : error.message);
  process.exitCode = 1;
}
