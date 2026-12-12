# Third-party notices

The [runtime](runtime/) bundles third-party JavaScript and Softeria resources for offline use.
See [licenses and notices](runtime/NOTICES.txt) for the included packages.
The [lockfile](package-lock.json) records source versions and integrity hashes.

Maintainers can reproduce the bundles with Node.js 24. Run `npm ci --ignore-scripts --include=optional`, then `npm run build`.
Review the generated changes with the lockfile. The build tool needs its platform-specific optional binary.
The plugin uses delegated access only. Softeria’s optional application credentials and keytar integrations are excluded.

| Package | Version | License |
| --- | --- | --- |
| [Softeria MS 365 MCP Server](https://github.com/Softeria/ms-365-mcp-server) | 0.204.1 | MIT · Copyright (c) 2025 Softeria |
| [Microsoft Authentication Library for Node](https://github.com/AzureAD/microsoft-authentication-library-for-js) | 7.2.4 | MIT |
| [MCP TypeScript SDK client and server](https://github.com/modelcontextprotocol/typescript-sdk) | 2.5.0 | Apache-2.0 |
| [js-yaml](https://github.com/nodeca/js-yaml) | 4.3.3 | MIT |

Hermes Desktop and Node.js are separately installed prerequisites. Microsoft 365 services require their own access and terms.
