# Microsoft 365 for Hermes Agent

**Version 1.0.0-rc.2** · Start with a fictional inbox and calendar. Connect one or more Microsoft work or school accounts when you are ready.

Choose from 59 operations across Outlook, Calendar, Teams, Planner, OneDrive and SharePoint. Each operation has its own switch.
The starter enables three reads. Live writes require a one-time decision on a Hermes card.

## Install from Hermes Market

The agent host needs **Node.js 24 or newer** and Hermes with portable plugin support.
RC2 includes the JavaScript dependencies. You can start the plugin without running npm.

1. In Hermes Desktop, open **Hermes Market → Plugins → +**.
2. Paste this URL into **Repository** and select **Review repository**.

   ```text
   https://github.com/asbjborg/hermes-microsoft365
   ```

3. Check the owner, repository and plugin name `microsoft365`. Market can label custom sources **Unverified**.
4. Under **Advanced**, check **Install for agent**. Choose a profile without an existing copy. Leave **Force reinstall** off.
5. Select **Install**. Open a new chat with that agent and keep **Connection** on `demo`.
6. Ask for the [demo briefing](#choose-tools). Expect the fictional Harbor launch. No Microsoft account is needed.

The URL follows the default branch. For a fixed version, enter the release's full 40-character commit SHA under **Pin to commit**.
If you already linked a checkout, [update that checkout](docs/hermes.md#install-from-a-checkout) or test Market in a separate profile.

## Install from a ZIP or checkout

Extract the [RC2 ZIP](https://github.com/asbjborg/hermes-microsoft365/archive/refs/tags/v1.0.0-rc.2.zip) into a trusted, permanent folder on the agent host.
The following installers link that folder to Hermes. Keep it in place.

| Host | Start here | Session protection |
| --- | --- | --- |
| Windows Desktop Canary | [Double-click installer](#start-in-hermes-desktop-canary) | Windows DPAPI |
| macOS | [Install from Terminal](docs/install-unix.md) | Login Keychain |
| Linux desktop | [Install from a shell](docs/install-unix.md) | Secret Service |
| Linux server or SSH | [Install](docs/install-unix.md), then [configure a key and device sign-in](docs/sign-in.md#headless-linux) | Private key file |

Use the demo before connecting a real account. The demo needs no credential store.

## Start in Hermes Desktop Canary

1. Open the extracted folder.
2. Double-click **Install Microsoft 365.cmd**. Review the profile and folder before approving.
3. Open a new chat. Type `/m365` and select **m365-setup**.
4. Ask for the demo or choose [live sign-in](#connect-a-real-account).

**Upgrading a linked checkout** · Finish pending calls, update the original folder and run the same installer once to reload the plugin.
Your saved switches and accounts stay in place. Subsequent settings and session changes refresh automatically.

The installer uses Windows PowerShell internally. No typed commands are needed.

## Start on macOS and Linux

Run these commands from the extracted folder. Check the profile and link paths before enabling.

```sh
node scripts/install-hermes.mjs --preview
node scripts/install-hermes.mjs
```

In a new Hermes chat, ask for a demo briefing. Use `hermes plugins config microsoft365` to change settings.
For Canary, custom profiles, updates and removal, see the [Unix guide](docs/install-unix.md).

## Optional terminal demo

Open a terminal in the plugin folder.

```sh
node bin/demo.mjs
```

The offline demo uses the real MCP server with a local Graph simulator. It always starts with temporary preferences.
Expect a decision about the Harbor cover before a 09:30 UTC design review.

To test approval in Hermes, ask **m365-setup** to show the offline approval example. It cannot create a draft.

## Optional Windows terminal installation

Use the local Windows agent. Review the paths in the preview before enabling the plugin.

```powershell
.\scripts\install-hermes.ps1 -Preview
.\scripts\install-hermes.ps1
```

## Choose tools

Open **Settings → Plugins → microsoft365** or run `node bin/setup.mjs` from the plugin folder.

- Keep **Connection** on `demo` for the first check. The default switches enable two Outlook reads and one calendar read.
- Choose **Tool selection**. Only **Manual** uses the individual switches. Each switch shows its Graph permission.
- Save changes and wait a few seconds. Open a new chat if your session still shows the old tools.
- Run `node bin/doctor.mjs` to check discovery and see the combined Graph permissions. No Microsoft sign-in is required.

| Tool selection | Active operations |
| --- | --- |
| Manual (default) | Your individual switches. Return here to use your saved picks. |
| Starter | Two Outlook reads and one calendar read |
| All reads | All 42 reads, including shared mail, Teams transcripts and SharePoint |
| All 59 (send + delete) | All reads and changes, including sends, invitations and deletion |
| None | No operations or setup preview |

Presets override the switches without moving them. To exclude even one operation, select **Manual** and review the switches before saving.
Try broad presets in demo first. Check the requested scopes before signing in. Each live change still needs Hermes approval.

Try this in a new chat.

> Load microsoft365:m365-briefing. Read my two latest messages and today's calendar with m365. What needs a decision first? Keep it read-only.

Expect **Demo** and a fictional Harbor request. The model may phrase its answer differently. A hosted Hermes model can still need network access.
See [Windows installation, verification and removal](docs/hermes.md) for profile selection, name conflicts and troubleshooting.

## Get setup help in chat

Type `/m365` and select **m365-setup**. You can also use the full command.

> /microsoft365:m365-setup What delegated permissions do my saved switches request? Which switches would I need for Teams transcripts?

The local `setup-preview` tool reads the current agent's saved selection, even before sign-in.
It returns saved live aliases, switch details, mode, client type and combined permissions to the chat model. It omits IDs and credentials.
It cannot change settings, contact Microsoft or verify consent. Leave at least one operation enabled to use the preview.
With the defaults, expect three reads and two permissions, `Calendars.Read` and `Mail.Read`.

You can select **custom** before creating an Entra app. Save your selection and open a new chat.
With missing or invalid IDs, only the local preview is available. It identifies the fields to complete without returning their values.
After saving both valid IDs, the plugin loads your selected operations. Live access also requires sign-in.

## Connect a real account

For SSH and browserless hosts, follow [terminal sign-in](docs/sign-in.md#terminal-sign-in).
For a local desktop, use the account cards below.

1. In the plugin settings, set **Connection** to `live`. Choose **Starter** for the three default reads.
2. Use `builtin` for Softeria's app. For `custom`, enter the two IDs for [your Entra public client](docs/sign-in.md).
3. Save changes. In **m365-setup**, ask to sign in. Review the permissions and click **Open Microsoft**.
4. Finish in your browser. Review the account in Hermes and click **Use account**.
5. In a new chat, ask for two recent subjects and today's meeting times. Compare them with Outlook.

Custom browser sign-in requires a desktop redirect of `http://localhost`. For an existing device-only registration, ask for **device sign-in**.
Built-in sign-in uses a one-time code on a local browser page. Enter it only at Microsoft. Keep codes out of chat.

Ask **m365-setup** to show your account privately, add an account or disconnect one alias.
**Connections** controls the local MCP server. Its Connected badge does not verify Graph access.

Add one service at a time. Sign in again after changing the client, tenant or scope list.

[Sign-in, live checks and recovery](docs/sign-in.md) · [Graph permissions and limits](docs/permissions.md)

## Use two accounts in one agent

Your existing account stays signed in as `primary`. Use **m365-setup** in the same agent.

> Add another account called lab with its own custom registration. Keep primary connected. Use device sign-in.

Choose the profile registration to reuse the current app, or select a different built-in or custom registration.
Enter any new IDs on the Hermes form. Use neutral aliases. Aliases appear in chat and local filenames.
Review the permissions for the new account. Check the identity in Hermes before you select **Use account**.


In a new chat, try these requests.

> Show my next meeting for lab. Read only.

> Compare tomorrow’s calendar for primary and lab. Keep the results separate. Do not book anything.

With multiple accounts, each Graph request needs an explicit alias. Unknown aliases fail.
The setup skill can show, renew, replace or disconnect one alias at a time.
All aliases share the agent’s tool selection and model context. Use separate agents for different access policies.
See [account controls](docs/sign-in.md#multiple-accounts) for scope changes and removal.

## What to try next

| Service | Example request |
| --- | --- |
| Outlook | Find the latest message about the design review. Show the attachment names. Prepare a reply in chat. |
| Shared mail | Check the specified shared inbox for new requests. Group them by sender. |
| Calendar | Compare free/busy for two people and a room. Suggest two slots. |
| Teams | Read the latest replies in a named channel. Summarize decisions from an accessible meeting transcript. |
| Planner | Find overdue assignments. Propose a task update with its current version. |
| OneDrive | Locate the project brief and give me its web link. |
| SharePoint | Find a site, browse its lists and show the fields on one item. |

Type `/m365` to choose from [ten skills](skills). Use the full `microsoft365:` prefix when needed.

| Goal | Skills |
| --- | --- |
| Connect accounts and review access | m365-setup |
| Prepare for the day or week | m365-briefing, m365-weekly |
| Review mail and draft responses | m365-inbox, m365-follow-up |
| Prepare and schedule meetings | m365-meeting, m365-schedule |
| Extract decisions and review work | m365-transcript, m365-planner |
| Find mail, discussions and files | m365-search |

## Review a change in Hermes

Review the alias, identity, target and content on the [Hermes card](https://hermesagent.com/docs/user-guide/features/mcp).
Choose **Cancel**, the one-time action, or **Read in chat first**. Nothing changes until you explicitly approve that request.
Large requests automatically return a chat preview. Read it at your own pace. Ask for the approval card when ready.
Check the full content before approving. Cancel if a client hides details.

Canary gives an individual card about five minutes. The chat preview has no countdown.
After a timeout, restart or session change, request a fresh review. Never repeat an uncertain write without checking its destination.
Clients without interactive MCP form support cannot approve changes.

## Limits and safety

- This version supports delegated work or school accounts in Microsoft's global cloud.
- Your tenant can restrict the built-in app, device sign-in, shared mail and transcripts. A custom client still needs consent.
- Each live change, invitation, deletion or send requires a fresh Hermes approval. Cancel unexpected prompts. Demo mode rejects writes.
- Generic Graph requests, arbitrary file transfers and arbitrary account credentials are disabled. Drive reads return metadata and ordinary browser links.
- Treat returned data as sensitive and untrusted. Your Hermes model provider may receive tool results. Review its data policy before live use.
- The plugin controls its own MCP interface. Other apps, local programs under your OS account and separate Hermes tools have their own permissions.
- Planner can return HTTP 503. Report tasks as unavailable. Meeting transcripts require an accessible recording transcript and appropriate permissions.

## Implementation and verification

This independent [portable Hermes plugin](https://hermesagent.com/docs/developer-guide/plugins#portable-agent-plugins-v1-packages) uses [Softeria's Microsoft 365 MCP server 0.204.1](https://www.npmjs.com/package/@softeria/ms-365-mcp-server/v/0.204.1).
It starts the pinned server over stdio with a tool allowlist and delegated scopes. It checks discovery and filters each call.
[Microsoft's MSAL Node library](https://learn.microsoft.com/entra/msal/javascript/node/acquire-token-requests) handles delegated sign-in and renewal.
Hermes renders the [native settings form](https://hermesagent.com/docs/developer-guide/plugins#settings-form-in-the-desktop) from `plugin.json`.
The optional `node bin/setup.mjs` command opens the terminal editor using Windows Canary or the Unix `hermes` CLI.

**Upgrading from 0.1** · Reselect operations in Hermes and sign in again. The old browser settings and token cache are neither imported nor deleted.

Run `node bin/doctor.mjs` to check settings and MCP discovery without contacting Microsoft.
To run the developer tests, install test dependencies in a separate checkout. Use `npm.cmd` for `npm` in Windows PowerShell.

```sh
npm ci --ignore-scripts --omit=optional
npm test
node tests/hermes.mjs
```

The offline tests cover routes, permissions, denied calls, setup and mocked sign-in.
CI uses isolated credential stores. Local tests skip native desktop keyrings on Unix.
The optional [Windows](docs/hermes.md#repeat-the-canary-test) and [Unix](docs/install-unix.md#repeat-the-isolated-integration-checks) checks use a temporary agent and a loopback model.

Use the [release checklist](docs/acceptance.md) for interactive consent, account access and live checks.

[Changes](CHANGELOG.md) · [Security and privacy](SECURITY.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md)
