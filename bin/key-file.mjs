import { profile, SetupError } from '../lib/config.mjs';
import { configureKeyFile, resetEmptyVault } from '../lib/vault.mjs';
import { createInterface } from 'node:readline/promises';

try {
  if (process.argv.length === 3 && process.argv[2] === '--reset') {
    if (!['darwin', 'linux'].includes(process.platform) || !process.stdin.isTTY || !process.stdout.isTTY) {
      throw new SetupError('Run reset from a private terminal on macOS or Linux.');
    }
    const dir = profile();
    console.log('Hermes profile', JSON.stringify(dir));
    const rl = createInterface({ input: process.stdin, output: process.stdout, historySize: 0 });
    try {
      const answer = await rl.question('Archive the empty profile’s key references? Keys stay in place. [y/N] ');
      if (answer.trim().toLowerCase() !== 'y') throw new SetupError('Cancelled.');
      resetEmptyVault(dir);
      console.log('References archived. Configure session storage before signing in again.');
    } finally {
      rl.close();
    }
  } else if (process.platform !== 'linux' || process.argv.length !== 3) {
    throw new SetupError('On Linux, use node bin/key-file.mjs /absolute/path/to/key. Supply only the path.');
  } else {
    configureKeyFile(profile(), process.argv[2]);
    console.log('Saved the key path for this Hermes profile. Run npm run doctor before signing in.');
  }
} catch (error) {
  console.error(error instanceof SetupError ? error.message : 'Cannot configure the key path. Check profile permissions.');
  process.exitCode = 1;
}
