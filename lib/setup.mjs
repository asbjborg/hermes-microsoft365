import { desktopAvailable } from './browser.mjs';
import { catalog, operations, readSetup, scopes, SetupError } from './config.mjs';
import { aliases } from './auth.mjs';

const services = [...new Set(catalog.map(entry => entry.service))];

export const setupTool = {
  name: 'setup-preview',
  description: 'Show local account aliases, saved Microsoft 365 switches and requested delegated Graph permissions for this agent. Optionally list available switches for one service. Local only. Does not verify consent.',
  annotations: { readOnlyHint: true, openWorldHint: false },
  inputSchema: {
    type: 'object', additionalProperties: false,
    properties: { approvalExample: { type: 'boolean', description: 'Only when requested. Try a fictional draft approval card. Nothing is saved or sent.' }, service: { type: 'string', enum: services } }
  }
};

export function setupPreview(dir, args) {
  if (args === undefined) args = {};
  if (Object.keys(args).some(key => key !== 'service' && !(key === 'approvalExample' && args[key] === false)) ||
      (Object.hasOwn(args, 'service') && !services.includes(args.service))) {
    throw new SetupError('Choose one listed service or omit service.');
  }
  const config = readSetup(dir);
  if (!config.tools.length) throw new SetupError('All Microsoft 365 operations disabled.');
  // Only return catalog data and validated enums. Never serialize the profile or authentication state.
  const accountAliases = config.mode === 'live' ? aliases(dir) : [];
  const report = {
    signInSurface: desktopAvailable(process.platform, process.env) ? 'desktop' : 'terminal',
    mode: config.mode, client: config.client, selection: config.selection,
    invalidIds: config.invalidIds,
    accountAliases, localSessionPresent: accountAliases.length > 0,
    operationCount: config.tools.length,
    requestedDelegatedScopes: scopes(config),
    selected: config.tools.map(name => operations.get(name))
  };
  if (args.service) {
    report.availableToEnable = catalog.filter(entry =>
      entry.service === args.service && !config.tools.includes(entry.name));
  }
  return { content: [{ type: 'text', text: JSON.stringify(report) }] };
}
