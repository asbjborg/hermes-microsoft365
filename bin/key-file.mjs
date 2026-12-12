import { profile, SetupError } from '../lib/config.mjs';
import { configureKeyFile } from '../lib/vault.mjs';

try {
  if (process.platform !== 'linux' || process.argv.length !== 3) {
    throw new SetupError('On Linux, use node bin/key-file.mjs /absolute/path/to/key. Supply only the path.');
  }
  configureKeyFile(profile(), process.argv[2]);
  console.log('Saved the key path for this Hermes profile. Run npm run doctor before signing in.');
} catch (error) {
  console.error(error instanceof SetupError ? error.message : 'Cannot configure the key path. Check profile permissions.');
  process.exitCode = 1;
}
