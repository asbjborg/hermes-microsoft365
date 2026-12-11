import { demo } from '../lib/demo.mjs';
import { demoReview } from '../lib/windows.mjs';

console.log(await demo());
if (process.argv.includes('--approval')) {
  const approved = await demoReview();
  console.log(approved ? 'Example approved. No changes made.' : 'Example cancelled.');
}
