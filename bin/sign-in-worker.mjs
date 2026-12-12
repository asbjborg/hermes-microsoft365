import { parentPort, workerData } from 'node:worker_threads';
import { acquire, signInFailure } from '../lib/interactive.mjs';

// The parent owns consent and storage. Termination closes MSAL's temporary listener.
try {
  const session = await acquire(workerData.config, workerData.method, prompt => parentPort.postMessage({ prompt }));
  parentPort.postMessage({ session });
} catch (error) {
  parentPort.postMessage({ failure: signInFailure(error, workerData.method) });
}
