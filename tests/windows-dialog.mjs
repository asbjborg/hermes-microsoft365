// Interactive Windows smoke test. Both dialogs contain fictional data and close automatically.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { showReview } from '../lib/windows.mjs';

assert.equal(process.platform, 'win32');
const example = {
  caption: 'Hermes | Offline dialog test',
  title: 'Visibility test. No action needed. This window closes automatically.',
  details: 'demo@example.invalid',
  button: 'Done'
};
const display = new AbortController();
try {
  const start = Date.now();
  assert.equal(await showReview({ ...example, displayOnly: true }, display.signal), true);
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 10000);
  console.log('Windows confirmed visibility after ' + elapsed + ' ms. Display returned before dismissal.');
  await sleep(1200);
} finally {
  display.abort();
}

const review = new AbortController();
const pending = showReview({ ...example, button: 'Test only' }, review.signal);
try {
  assert.equal(await Promise.race([pending, sleep(2500, 'waiting')]), 'waiting');
} finally {
  review.abort();
}
await assert.rejects(pending, /cancelled/);
console.log('Approval stayed pending until cancellation.');
