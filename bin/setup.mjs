import open from 'open';
import { profile } from '../lib/config.mjs';
import { setup } from '../lib/setup.mjs';

const page = await setup(profile());
console.log('Microsoft 365 setup · Local only · Closes after 30 minutes idle');
console.log(page.url);
console.log('Save your choices. Press Ctrl+C here when finished.');
process.on('SIGINT', () => page.close());
if (!process.argv.includes('--no-open')) {
  try {
    await open(page.url);
  } catch {
    console.error('Browser launch failed. Open the private link above in your browser.');
  }
}
