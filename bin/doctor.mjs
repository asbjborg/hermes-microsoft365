import { profile, readSettings, scopes, SetupError } from '../lib/config.mjs';

try {
  if (process.argv[2] === '--runtime-only') {
    const { installedVersion } = await import('../lib/upstream.mjs');
    console.log('Bundled Softeria ' + installedVersion());
    process.exit(0);
  }
  const { state } = await import('../lib/status.mjs');
  const { liveBridgeFactory } = await import('../lib/bridge.mjs');
  const dir = profile();
  for (const { status, label, detail } of state(dir).diagnostics) {
    console.log('[' + status + '] ' + label + ' · ' + detail);
    if (status === 'error') process.exitCode = 1;
  }
  const { config } = readSettings(dir);
  const check = await liveBridgeFactory(dir)();
  const count = check.tools.length;
  console.log(count ? '[ok] MCP · ' + count + ' selected tool' + (count === 1 ? '' : 's') + ' matched Softeria discovery'
    : '[ok] MCP · No tools enabled. Softeria stayed offline.');
  console.log('Graph scopes · ' + (count ? scopes(config).join(', ') : 'None'));
  console.log('No request sent to Microsoft.');
  await check.close();
} catch (error) {
  console.error(error instanceof SetupError ? error.message :
    'Offline check failed. Verify profile access and reinstall the complete plugin.');
  process.exitCode = 1;
}
