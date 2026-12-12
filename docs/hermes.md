# Hermes Desktop on Windows

Use the local agent on the same Windows account as sign-in. A remote agent needs its own installation and account.
The [Windows guide](https://hermesagent.com/docs/user-guide/windows-native) covers the signed Desktop package for Windows 11 22H2 or later.
[Canary](https://hermesagent.com/docs/getting-started/updating) uses the `hermes-canary.exe` CLI alias.

## Install from Hermes Market

Follow the [Git installation steps](../README.md#install-from-hermes-market). Make sure the gateway can run Node.js 24 or newer.
Market installs its own copy for the selected agent. Leave **Force reinstall** off.

If you already linked a checkout, use a separate agent to test the Git installation.
To switch installation methods in the same profile, finish pending calls and [remove only the matching junction](#disable-or-remove) first.
Check the profile before enabling the new copy. Existing settings can include live access.

## Install from a checkout

Double-click **Install Microsoft 365.cmd** with Node.js 24 and Canary installed. Verify the proposed agent profile before accepting.
The installer honors Windows execution policy. The plugin includes its JavaScript dependencies.
To upgrade, finish pending operations and update the code in the original folder, including `runtime/`.
Run the same installer to reload the linked checkout. This replaces the running server after a code update.
The manual commands below also support preview and removal.

1. Select the intended local agent in Hermes. Check the CLI profile with `hermes-canary.exe config path`.
2. Open PowerShell in this checkout. Confirm that `node --version` reports version 24 or newer.
3. Check the proposed profile and source paths. Then enable the plugin.

```powershell
.\scripts\install-hermes.ps1 -Preview
.\scripts\install-hermes.ps1
```

For stable Hermes, set `HERMES_HOME` to its agent directory and add `-HermesCommand hermes.exe` to both installer commands. Check support for portable plugins in that build first.
The preview runs Hermes validation without linking or enabling the plugin. Hermes can initialize its own cache.

The installer creates a directory junction at `plugins\microsoft365` under the profile reported by the CLI.
It calls Hermes to enable the plugin and checks the enabled list. It keeps existing installations intact.
This checkout stays executable. Review changes before switching branches or updating dependencies. Keep it in a trusted, local directory.

## Verify the plugin

Open a new chat in the same local profile. Confirm **Connection** is set to `demo` before using the example.

> Load microsoft365:m365-briefing. Use the m365 tools to brief me on today's inbox, schedule and Planner tasks. Report missing sources.

Expect the fictional Harbor launch. The [portable plugin loader](https://hermesagent.com/docs/developer-guide/plugins#portable-agent-plugins-v1-packages)
registers skills under `microsoft365:` and the stdio server as `m365`.
For example, Hermes presents `list-mail-messages` as `mcp__m365__list_mail_messages`.
The model may discover tools through Hermes tool search.

## Diagnose missing tools

The plugin checks saved settings and local sessions automatically. It sends MCP `notifications/tools/list_changed` after rebuilding the available operations.
An existing conversation can retain its original tools. Wait a few seconds, then try a new chat.
Reopening Desktop can reconnect to a gateway that still runs the previous plugin code.
Run the double-click installer to reload a linked checkout, or use these CLI recovery steps.
If the setup skill loads but cannot find `setup_preview`, check the profile with `hermes-canary.exe config path`.
After pending Microsoft 365 calls finish, refresh just this plugin in that profile. Run each command separately.

```powershell
hermes-canary.exe plugins disable microsoft365
hermes-canary.exe plugins enable microsoft365
```

Check that the gateway acknowledged the reload. Open a new chat and select **m365-setup**.
If the gateway did not answer, plan a gateway restart when other agents are idle.

### Other checks

Open PowerShell in the plugin folder. Check that the CLI targets the same agent before interpreting the results.

```powershell
hermes-canary.exe config path
hermes-canary.exe plugins list --enabled --user
hermes-canary.exe plugins doctor microsoft365 --ci
node bin/doctor.mjs
node bin/demo.mjs
```

- Check the profile path and confirm `microsoft365` appears in the enabled list.
- Plugin Doctor can report zero native Python tools and hooks. This package provides MCP tools.
- In Canary 26.1209.6.5445, `mcp list`, `mcp get` and `mcp test` inspect the profile's direct server entries.
  An empty result there is normal for this package.
- A direct `mcp_servers.m365` entry takes precedence. A second plugin with the same server name also causes a conflict.
  Resolve the conflict before using the tools. Avoid adding another server manually.
- Check the agent's tool settings if the plugin is enabled but the tools remain hidden.
  Hermes can further restrict the tools selected in plugin settings.
- Check that the account and CLI use the same `HERMES_HOME` if you override it.

## Repeat the Canary test

In a separate checkout, install test dependencies with `npm.cmd ci --ignore-scripts --omit=optional`.
Run `node tests/hermes.mjs`. Allow about two minutes.
The test uses temporary homes for Hermes and Microsoft 365. It uses separate gateway locks, a loopback model and synthetic mail.
It checks installation, plugin discovery, native settings, all ten skills, the local permission preview, all 59 demo operations and removal.
Tool Search stays off in this test so it can inspect the exact list that reaches the model.
Run `node tests/hermes.mjs --setup-only` to test **live** and **custom** with both IDs blank.
The test checks preview-only discovery, then supplies synthetic IDs and verifies the gateway registers account and calendar tools without a restart.
This tests the Canary CLI and gateway. The Desktop window and interactive sign-in still need a user check.

## Disable or remove

Disconnect any unwanted aliases through **m365-setup** before removal.
Run `hermes-canary.exe plugins disable microsoft365` to pause the integration.
Use Hermes Market to manage a Market installation. For a linked checkout, remove its junction from the original directory.

```powershell
.\scripts\install-hermes.ps1 -Remove -Preview
.\scripts\install-hermes.ps1 -Remove
```

Restart Desktop. The script disables the plugin and removes only the matching junction.
It leaves your checkout and account settings in place. Use `node bin/account.mjs logout` to clear only the primary session.
If installation stopped after creating the junction, retry the installer or use the same removal command.
