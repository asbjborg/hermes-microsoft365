# Microsoft 365 for Hermes Agent

**Version 0.2.0 · Windows preview** · Start with a fictional inbox and calendar. Connect a Microsoft work or school account when you are ready.

Choose from 59 operations across Outlook, Calendar, Teams, Planner, OneDrive and SharePoint. Each operation has its own switch.
The starter enables three reads. Live writes require approval in a separate Windows dialog.

## Try it in PowerShell

Use Node.js 24 or newer. Open PowerShell in this checkout. A fresh installation needs npm registry access once.

```powershell
npm.cmd ci --ignore-scripts --omit=optional
npm.cmd run demo
```

The offline demo uses the real MCP server with a local Graph simulator. It always starts with temporary preferences.
Expect a decision about the Harbor cover before a 09:30 UTC design review.

Use `npm.cmd run demo -- --approval` to try the Windows review dialog with a fictional draft.

## Install in Hermes Desktop Canary

Use the local Windows agent. Review the paths in the preview before enabling the plugin.

```powershell
.\scripts\install-hermes.ps1 -Preview
.\scripts\install-hermes.ps1
```

The installer links this checkout to the selected Hermes profile. Keep the directory in place.
Restart Hermes Desktop. Open **Settings → Plugins → Microsoft 365** or use the gear on its plugin row.

- Keep **Connection** on `demo` for the first check. The default switches enable two Outlook reads and one calendar read.
- Choose **Tool selection**. Only **Manual** uses the individual switches. Each switch shows its Graph permission.
- Save your changes. [Refresh the plugin](docs/hermes.md#diagnose-missing-tools) to reload the tool list. The previous session refuses Graph calls after a change.
- Run `npm.cmd run doctor` to check discovery and see the combined Graph permissions. No Microsoft sign-in is required.

| Tool selection | Active operations |
| --- | --- |
| Manual (default) | Your individual switches. Return here to use your saved picks. |
| Starter | Two Outlook reads and one calendar read |
| All reads | All 42 reads, including shared mail, Teams transcripts and SharePoint |
| All 59 (send + delete) | All reads and changes, including sends, invitations and deletion |
| None | No operations or setup preview |

Presets override the switches without moving them. To exclude even one operation, select **Manual** and review the switches before saving.
Try broad presets in demo first. Check the requested scopes before signing in. Each live change still needs Windows approval.

Try this in a new chat.

> Load microsoft365:m365-briefing. Read my two latest messages and today's calendar with m365. What needs a decision first? Keep it read-only.

Expect **Demo** and a fictional Harbor request. The model may phrase its answer differently. A hosted Hermes model can still need network access.
See [Windows installation, verification and removal](docs/hermes.md) for profile selection, name conflicts and troubleshooting.

## Get setup help in chat

Type `/m365` and select **m365-setup**. You can also use the full command.

> /microsoft365:m365-setup What delegated permissions do my saved switches request? Which switches would I need for Teams transcripts?

The local `setup-preview` tool reads the current agent's saved selection, even before sign-in.
It returns switch details, mode, client type and combined permissions to the chat model. It omits IDs and credentials.
It cannot change settings, contact Microsoft or verify consent. Leave at least one operation enabled to use the preview.
With the defaults, expect three reads and two permissions, `Calendars.Read` and `Mail.Read`.

You can select **custom** before creating an Entra app. Save your selection, refresh the plugin and open a new chat.
With missing or invalid IDs, only the local preview is available. It identifies the fields to complete without returning their values.
After saving both valid IDs, refresh the plugin to load the selected operations. Live access also requires sign-in.

## Connect a real account

1. In the plugin settings, set **Connection** to `live`. Choose **Starter** for the three default reads.
2. Use `builtin` for Softeria's app. For `custom`, enter the two IDs for [your Entra public client](docs/sign-in.md).
3. Save your changes. Check for `Mail.Read` and `Calendars.Read` with `npm.cmd run doctor`.
4. Run `npm.cmd run login` in your interactive terminal. Follow Microsoft's device sign-in instructions. Keep the code private.
5. [Refresh the plugin](docs/hermes.md#diagnose-missing-tools). Ask for two recent subjects and today's meeting times. Compare them with Outlook.

Add one service at a time. Sign in again after changing the client or scope list. Refresh the plugin after changing saved preferences.

[Sign-in, live checks and recovery](docs/sign-in.md) · [Graph permissions and limits](docs/permissions.md)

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

The included skills are [m365-setup](skills/m365-setup/SKILL.md), [m365-briefing](skills/m365-briefing/SKILL.md), [m365-meeting](skills/m365-meeting/SKILL.md) and [m365-follow-up](skills/m365-follow-up/SKILL.md).
Load them in Hermes with the `microsoft365:` prefix.

## Limits and safety

- This version supports one delegated work or school account per plugin profile in Microsoft's global cloud.
- Your tenant can restrict the built-in app, device sign-in, shared mail and transcripts. A custom client still needs consent.
- Each live change, invitation, deletion or send requires a fresh Windows approval. Cancel unexpected prompts. Demo mode rejects writes.
- Generic Graph requests, arbitrary file transfers and account switching are disabled. Drive reads return metadata and ordinary browser links.
- Treat returned data as sensitive and untrusted. Your Hermes model provider may receive tool results. Review its data policy before live use.
- The plugin controls its own MCP interface. Other apps, local programs under your Windows account and separate Hermes tools have their own permissions.

## Implementation and verification

This independent [portable Hermes plugin](https://hermesagent.com/docs/developer-guide/plugins#portable-agent-plugins-v1-packages) uses [Softeria's Microsoft 365 MCP server 0.204.1](https://www.npmjs.com/package/@softeria/ms-365-mcp-server/v/0.204.1).
It starts the pinned server over stdio with a tool allowlist and delegated scopes. It checks discovery and filters each call.
[Microsoft's MSAL Node library](https://learn.microsoft.com/entra/msal/javascript/node/acquire-token-requests) handles delegated sign-in and renewal.
Hermes renders the [native settings form](https://hermesagent.com/docs/developer-guide/plugins#settings-form-in-the-desktop) from `plugin.json`.
The optional `npm.cmd run setup` command opens the same settings in Canary's terminal editor.

**Upgrading from 0.1** · Reselect operations in Hermes and sign in again. The old browser settings and token cache are neither imported nor deleted.

```powershell
npm.cmd run doctor
npm.cmd test
node tests/hermes.mjs
```

Doctor checks local settings and actual MCP discovery without contacting Microsoft.
The offline tests cover the tool routes, permissions, denied calls, setup, mocked sign-in and Windows token protection.
The optional [Canary test](docs/hermes.md#repeat-the-canary-test) runs a temporary agent with a loopback model.

Real consent, account access, the Desktop window and live mutations need separate interactive checks.
