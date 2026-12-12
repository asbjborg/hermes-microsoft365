import { Server } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { bridge } from '../lib/bridge.mjs';
import { setupPreview, setupTool } from '../lib/setup.mjs';
import { profile, readSetup, SetupError, version } from '../lib/config.mjs';

try {
  const dir = profile();
  const setup = readSetup(dir);
  const connection = setup.invalidIds.length ? null : await bridge(dir);
  const tools = connection === null
    ? (setup.tools.length ? [setupTool] : [])
    : (connection.tools.length ? [...connection.tools, setupTool] : []);
  const server = new Server({ name: 'hermes-microsoft365', version }, { capabilities: { tools: {} } });
  server.setRequestHandler('tools/list', async () => ({ tools }));
  server.setRequestHandler('tools/call', async (request, ctx) => {
    try {
      if (tools.length && request.params.name === setupTool.name) {
        return setupPreview(dir, request.params.arguments);
      }
      if (connection === null) throw new SetupError('Setup only. Save valid custom IDs, then disable and re-enable the plugin.');
      return await connection.call(request.params, ctx.mcpReq.signal);
    } catch (error) {
      const text = error instanceof SetupError ? error.message :
        'Request failed. Check npm run doctor and sign-in. Verify any change in Microsoft 365 before retrying.';
      return { isError: true, content: [{ type: 'text', text }] };
    }
  });
  if (connection !== null) server.onclose = () => connection.close().catch(() => {
    console.error('Microsoft 365 cleanup failed.');
    process.exitCode = 1;
  });
  await server.connect(new StdioServerTransport());
} catch (error) {
  console.error(error instanceof SetupError ? error.message : 'Microsoft 365 startup failed. Run npm run doctor.');
  process.exitCode = 1;
}
