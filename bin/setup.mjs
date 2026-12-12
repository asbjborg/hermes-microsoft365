import { spawnSync } from 'node:child_process';

const cli = process.platform === 'win32' ? 'hermes-canary.exe' : 'hermes';
const result = spawnSync(cli, ['plugins', 'config', 'microsoft365'], { stdio: 'inherit' });
if (result.error) console.error('Cannot start ' + cli + '. Check the Hermes installation and PATH.');
process.exitCode = result.status === null ? 1 : result.status;
