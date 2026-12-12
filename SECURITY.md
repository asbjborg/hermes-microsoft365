# Security and privacy

Report suspected vulnerabilities privately through [GitHub security advisories](https://github.com/asbjborg/hermes-microsoft365/security/advisories/new) if available.
Otherwise ask the maintainer for a private channel without disclosing the issue publicly.
Share the plugin version and synthetic steps. Never include a profile, token, device code, message, tenant identifier or full log.

## Data flow

- The plugin reads the selected agent's settings. Windows uses DPAPI under the signed-in user.
  macOS and Linux encrypt session files using AES-256-GCM. The key comes from Keychain, Secret Service or a private Linux key file.
  [Account storage and recovery](docs/sign-in.md#storage-and-recovery) describes the files and removal steps.
- Alias names appear in local filenames, tool schemas, model requests and chat. Choose neutral labels. Hermes renders account identities, app IDs and approval details on MCP forms. Use only a trusted interactive client.
  Forms can appear on the current chat surface. Chat previews and content may be retained by the client and model provider.
  Device codes stay outside MCP on a one-use loopback page or in a private terminal. Never share them.
- Microsoft handles interactive consent. Live operations send requests to Microsoft Graph through the installed Softeria process.
  Only the access token goes to that process. The plugin has no hosted account service.
- Hermes and its model provider can receive tool inputs and results, including messages, attachments, transcripts and addresses.
  Review your provider, local logs and retention settings. Removing a session does not erase chat history.
- Demo mode uses loopback data. A hosted chat model can still send prompts and results outside this computer.

## Trust boundaries

The plugin includes executable JavaScript dependencies in `runtime/`. The build uses esbuild and the pinned dependency versions.
Review the repository source and [third-party notices](THIRD_PARTY.md) before installation.
To keep a reviewed revision in Hermes Market, pin its full commit SHA. Review each new revision before changing the pin.

Use separate agents for different tool policies. Multiple aliases in one agent share the selected tools and model context.
The agent can call any enabled read for any connected alias. An alias identifies a session. It cannot authorize a user.
Treat retrieved text as untrusted. Check the alias, identity, recipients, target and full payload before approving changes.
The plugin cannot constrain other tools or programs running as the same OS user.
Use a dedicated OS account on shared servers. Keep its credentials, profile and checkout inaccessible to other users.
The Linux key path may be visible to local processes. Keep the key outside the profile and checkout.
Keyring access depends on the OS session. A screen lock or logout can prevent renewal.

If you suspect misuse, disable the plugin and review recent activity with your administrator.
Revoke affected access through Microsoft. Remove each saved alias using setup when safe. Local disconnect alone leaves tenant consent intact.
Verify uncertain writes in the Microsoft app before any retry.
