import { parentPort, workerData } from 'node:worker_threads';
import { acquire } from '../lib/interactive.mjs';
import { SetupError } from '../lib/config.mjs';

// The parent owns consent and storage. Termination closes MSAL's temporary listener.
try {
  const session = await acquire(workerData.config, workerData.method, prompt => parentPort.postMessage({ prompt }));
  parentPort.postMessage({ session });
} catch (error) {
  parentPort.postMessage({ failure: error instanceof SetupError ? error.message :
    'Microsoft sign-in did not finish. Check app settings and tenant policy. Browser sign-in requires a desktop http://localhost redirect.' });
}
