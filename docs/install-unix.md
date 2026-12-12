# Install Microsoft 365 on macOS and Linux

Install on the computer that runs your Hermes agent. For a remote agent, run these steps on its host.
Use the same operating system account as the agent. Keep your checkout in a trusted, permanent folder.
Hermes runs code directly from this folder.

## Requirements

- Install [Hermes Agent](https://hermesagent.com/docs/getting-started/installation) with [portable plugin support](https://hermesagent.com/docs/developer-guide/plugins#portable-agent-plugins-v1-packages).
- Make Node.js 24 or newer available to both your shell and the Hermes gateway. The plugin includes its JavaScript dependencies.
- For macOS, unlock your login Keychain. For desktop Linux, install `xdg-open` and `secret-tool` and unlock Secret Service.
- For headless Linux, configure the [private key file](sign-in.md) before live access. The demo needs no credentials.

## Install and try the demo

For a [Market installation](../README.md#install-from-hermes-market), skip the link installer. Use one installation method per profile.
For a checkout, open a terminal in the extracted plugin folder. Check the version and the profile first.

```sh
node --version
hermes config path
node scripts/install-hermes.mjs --preview
```

For Canary, replace `hermes` with `hermes-canary` and append `--canary` to each installer command.
For another profile, export its absolute `HERMES_HOME` before running these commands. Check the returned path ends in the expected `config.yaml`.
Standalone account and diagnostic commands use `hermes` when `HERMES_HOME` is unset. For Canary, set it to the directory containing the reported configuration file.

Preview validates the package and checks for name conflicts. Hermes can initialize its own cache.
Check the profile, checkout and link paths. Continue if they match your agent.

```sh
node scripts/install-hermes.mjs
hermes plugins list --enabled --user --json
node bin/demo.mjs
```

Expect `microsoft365` in the enabled list and a fictional Harbor briefing in the terminal.
The terminal demo uses an isolated profile. Verify the agent separately in a **new** chat with demo mode selected.

> Use microsoft365:m365-briefing to show the demo inbox and calendar. Report which Microsoft 365 tools you used.

If tools are missing, check that the host can run `node` and that the agent allows the plugin.
If the gateway missed the reload, restart it when other work has finished.
An existing direct `mcp_servers.m365` entry overrides the plugin. Resolve conflicts in Hermes before installing.

## Connect an account

Open the plugin settings in Desktop or run `hermes plugins config microsoft365` in an interactive terminal.
Choose your tools and follow the [sign-in guide](sign-in.md). Start with read access.

- **Desktop** — Start a new chat and select `m365-setup`.
- **Headless** — First register the [private key path](sign-in.md#headless-linux) in the same profile as the gateway.
  Use `node bin/account.mjs login` from the plugin folder in a private terminal on the host.
  Complete device sign-in on a trusted device. Keep codes out of chat and log files.

Only an interactive client with MCP form support can approve a write.

## Update, pause or remove

Manage a Market installation through Market. For a linked checkout, finish active operations first.
Update the trusted files in the original folder, including `runtime/`, then reload.
This reload disables and re-enables Microsoft 365 in the selected profile.

```sh
node scripts/install-hermes.mjs --preview
node scripts/install-hermes.mjs
```

To pause access, run `hermes plugins disable microsoft365`.
To remove saved sessions, disconnect each account before unlinking. Run `node bin/account.mjs logout primary` or substitute the relevant alias.

```sh
node scripts/install-hermes.mjs --remove --preview
node scripts/install-hermes.mjs --remove
```

The installer removes only its matching symbolic link under the profile's real `plugins` directory.
It preserves the checkout, settings and saved sessions. If activation failed after linking, rerun setup or use these removal commands.
Use this installer to manage the link. Hermes refuses to change checkout files outside its own plugins directory.

## Repeat the isolated integration checks

With `hermes` on your path, run these checks from a separate development checkout.
Each uses a temporary Hermes home, a loopback model and synthetic data.

```sh
npm ci --ignore-scripts --omit=optional
node tests/hermes.mjs
node tests/hermes.mjs --approval
node tests/hermes.mjs --setup-only
```

The checks cover the installer, settings, skills, demo inbox, unattended approval refusal and tool refresh after configuration changes.
Desktop sign-in and real Microsoft access require separate verification.
