# Sign in and test Microsoft 365

Start with [Hermes Market](../README.md#install-from-hermes-market), the [Windows installer](../README.md#start-in-hermes-desktop-canary) or the [macOS and Linux guide](install-unix.md).
Use the same OS user and Hermes profile throughout setup.

## Choose a client

**Built-in app** is the shortest path. It uses Softeria's published client ID and the Microsoft organizations authority.
Start with just the three starter operations. The app registration, administrator consent and your tenant's policies determine availability.

**Custom public client** gives your organization control of the registration. Use a dedicated test app and account where possible.

1. Ask the app owner for an approved [Entra registration](https://learn.microsoft.com/graph/auth-register-app-v2). For one organization, choose a single tenant.
2. For [system browser sign-in](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-registration), add **Authentication → Add a platform → Mobile and desktop applications → http://localhost**.
   For device sign-in, enable [public client flows](https://learn.microsoft.com/entra/identity-platform/msal-client-applications) under Authentication.
3. Review the [delegated Microsoft Graph permissions](permissions.md) against the native switch descriptions. Request any required administrator consent through your normal process.
4. Copy the **Directory (tenant) ID** and **Application (client) ID** from Overview. Both must be GUIDs.
5. In Hermes plugin settings, select `live` and `custom`. Enter both IDs and save.

Do not create a client secret. Browser sign-in uses MSAL with PKCE and a temporary loopback listener.
Built-in sign-in uses the [device authorization flow](https://learn.microsoft.com/entra/identity-platform/v2-oauth2-device-code).
It does not accept application credentials, pasted tokens or tenant-wide application permissions.

## Sign in on a desktop

Unlock your login Keychain on macOS. On Linux, run Hermes in your graphical session with an unlocked Secret Service collection.
For Debian or Ubuntu desktops, install `libsecret-tools`, a provider such as `gnome-keyring`, and `xdg-utils`.
The browser must run on the agent host. For SSH or a remote gateway, use [terminal sign-in](#terminal-sign-in).

Select **m365-setup** from the chat skill list. Use one of these requests.

| Request | What happens |
| --- | --- |
| Sign in with Microsoft | Hermes shows the alias, application and permissions before opening Microsoft. |
| Use device sign-in | A one-use local browser page shows the code. Enter it on Microsoft's page. |
| Show my saved account | Hermes displays the identity on a card. The tool result omits the name. |
| Switch account | Sign in again. Confirm the new identity before replacing the previous session. |
| Disconnect | Approve local session removal. Microsoft consent remains. |

For device sign-in, copy the code and select **Continue to Microsoft**. Cancel unexpected prompts. Check the publisher and account before granting consent.
Return to Hermes and select **Use account**. The plugin saves the session only after confirmation.
The account tool requires live mode, valid settings and at least one operation. The Microsoft sign-in step has a separate 165-second limit.
The plugin checks for changes every two seconds. Discovery can take longer. Use a fresh chat after switching accounts.

## Multiple accounts

Start with `primary`. In **m365-setup**, ask to add `lab`. Choose a registration and sign-in method.
Use a neutral alias of 1–31 lowercase letters, digits or hyphens. Start with a letter. Aliases cannot contain email addresses.
Setup returns aliases to the model. Ask to show an alias to check its identity in the Hermes card.

| Registration for the new alias | What to enter |
| --- | --- |
| Profile | Reuse the current app. A single-tenant app limits which accounts can sign in. |
| Built-in | Use the device code shown in your browser. |
| Custom | Enter the new tenant and client IDs locally. Use browser or device sign-in. |

Profile settings control the primary registration. Each additional alias keeps its registration from sign-in.
To change an additional registration, disconnect that alias and add it again.
All aliases share the same operation list. A changed scope set requires fresh sign-in for each affected alias.
Use separate agents for different tool policies. The model can see results from all accounts in this agent.

With multiple sessions, specify an alias on every request. A single additional account still needs its alias after disconnecting primary.
Calls run sequentially. Each account has separate upstream processes for enabled reads and changes, started on demand.
A shared mailbox is a resource accessed through an authorized alias. It does not need its own sign-in.

Ask setup to disconnect one alias at a time before uninstalling. Approve only the intended alias.

## Headless Linux

Use the service account that runs Hermes. Confirm the profile with `hermes config path`.
Configure storage **before** the first sign-in. A graphical keyring is unnecessary with a private key file.
Use a persistent, randomly generated 32-byte binary key. Keep it outside the checkout and the Hermes profile.
The file must belong to that user, have mode 0400 or 0600, and have no symlinks or extra hard links.

For a new key, use a private directory. This example refuses to overwrite an existing file.

```sh
mkdir -p -m 700 "$HOME/.config/hermes-m365"
node --input-type=module -e 'import {writeFileSync} from "node:fs"; import {randomBytes} from "node:crypto"; writeFileSync(process.argv[1], randomBytes(32), {flag:"wx",mode:0o600})' "$HOME/.config/hermes-m365/session.key"
node bin/key-file.mjs "$HOME/.config/hermes-m365/session.key"
```

For a provisioned key, run only the last command with its absolute path.
This registers the path in the selected profile. It does not copy the key.
Alternatively, set `M365_KEY_FILE` to the same absolute path in both the gateway and the login terminal.
If both settings exist, they must match. Never place the key itself in an environment variable or chat.
Protect backups of the key separately. Losing the key requires new sign-ins.

## Terminal sign-in

Run these commands in the plugin directory on the agent host.
Set **Connection** to `live` and choose **Starter** in the settings editor. For a custom client, enter both IDs.
Device sign-in requires the app and tenant to allow the public client device flow.

```sh
node bin/setup.mjs
node bin/doctor.mjs
node bin/account.mjs login
```

Check the alias, registration and permissions. Confirm with `y`. Open the displayed Microsoft address on a trusted device.
Use the code only for that sign-in. Return to the terminal, verify the identity and confirm with `y` to save.
Use a private, interactive terminal without session recording. Piped account commands are refused.
Never ask an agent to run these commands or capture the screen for you.

| Action | Command |
| --- | --- |
| Add a second account using a different app | `node bin/account.mjs login lab custom` |
| Add with the profile or built-in app | `node bin/account.mjs login lab profile` or `node bin/account.mjs login lab builtin` |
| Renew or replace a saved account | `node bin/account.mjs login lab` |
| Check the saved identity | `node bin/account.mjs show lab` |
| Disconnect one alias | `node bin/account.mjs logout lab` |

Omit the alias to target `primary`. Use a new chat for the first read.
Unattended clients cannot approve writes. Keep read-only tools selected for unattended jobs.

The Microsoft authentication library also requests `openid`, `profile` and `offline_access`.
The plugin checks the Graph scopes Microsoft reports. For custom apps, it accepts Entra's default delegated `User.Read` if returned.
You do not need to add it. Missing scopes and all other extra Graph permissions block access.
The terminal lists missing permissions and recognized unexpected permissions. Review these names before changing the registration.
Changing the client, tenant or requested scopes requires another sign-in. See [missing tools](hermes.md#diagnose-missing-tools) if discovery stalls.

## First live checks

Keep each check small. Compare results with the Microsoft app. Enable only the operations needed for the next check.

| Check | Request to try | Verify |
| --- | --- | --- |
| Starter | “Show two recent subjects and today's meetings in my time zone. Use m365. Read only.” | Compare with Outlook across folders and your default calendar. |
| Free/busy | “Check my availability tomorrow from 09:00 to 11:00. Do not book anything.” | Check time zone, working hours and busy periods. Supply your address if needed. |
| Shared mail | “Read the latest two subjects in this shared mailbox.” | Supply a mailbox you can already open. Verify the mailbox and sender. |
| Teams | “List my teams. Show the last three posts in the channel I select.” | Verify the team and channel first. Check thread replies separately. |
| Transcript | “Use microsoft365:m365-meeting on this completed meeting. Cite two timestamps.” | Use an accessible meeting with a known transcript. Check attribution and times. |
| Planner | “List my open tasks due this week. Keep the plan and bucket IDs.” | Compare deadlines with Planner. Results can span several pages. |
| Files | “Find a named file in my drive. Show its link. Find a named SharePoint list and read one item.” | Open the ordinary web link. Compare the list columns. |
| Approval | “Save a new empty-recipient draft titled Plugin test. Do not send it.” | Enable only the draft write. Cancel the Hermes card first. Verify no draft appeared. |

If you want a real write, repeat the draft test. Inspect the complete payload and approve once.
Check Drafts in Outlook. Remove the test draft manually. Leave send, invitations and deletion disabled during this trial.

## Storage and recovery

Hermes stores the selections in `plugins.entries.microsoft365.settings` within the active agent's `config.yaml`.
Only Hermes writes these settings. The bridge reads them for discovery and checks them again before each call.
Hermes passes the active profile in `HERMES_HOME`. Terminal commands otherwise use `hermes config path` on Unix or `hermes-canary.exe config path` on Windows.
For another agent or CLI, set `HERMES_HOME` to the absolute directory containing that agent's configuration file.

Each profile keeps its sessions under `plugin-data/microsoft365`.

- `msal.dpapi` holds the primary token cache. Each additional account uses `account-<alias>.dpapi` for its cache and registration. [Windows DPAPI](https://learn.microsoft.com/dotnet/api/system.security.cryptography.protecteddata) protects it for the current Windows user.
- macOS and Linux use `msal.sealed` and `account-<alias>.sealed`. AES-256-GCM binds each session to the profile path and alias.
  Keep the original profile directory and `vault.id`. The desktop stores the encryption key in Keychain or Secret Service.
  Headless Linux can use the private key above. Moving a profile requires signing in again.
- Programs running under the same OS identity may access that user's data. Protect the checkout, profile, model provider and session.
- The bridge gives the pinned child process a short-lived access token through [Softeria's token interface](https://github.com/Softeria/ms-365-mcp-server#3-bring-your-own-token-byot).
  It renews access through MSAL. It never gives the refresh token to Softeria.

| Symptom | Action |
| --- | --- |
| Missing bundled files or unexpected version | Restore the complete release, including `runtime/`. Run `node bin/doctor.mjs` from that folder. |
| Settings missing | Check the selected agent and the enabled plugin. Run `node bin/setup.mjs` to inspect settings. |
| Invalid settings | Check the two ID fields for custom sign-in. Verify that Hermes can load the agent configuration. |
| Preferences changed | Wait a few seconds and open a new chat. |
| Profile busy | Retry after other operations finish. If a crash left `update.lock`, close all plugin processes before removing that file. |
| Sign-in blocked | Check the selected app, public client flow, admin consent and Conditional Access. Do not weaken tenant policy. |
| Grant differs from the preview | Review existing consent. Retry with a dedicated public client limited to the required Graph permissions. |
| Session expired or wrong account | Renew the selected alias. Confirm its identity before saving. |
| Storage changed or unavailable | Unlock the keyring or restore the original file, permissions, path and profile. See lost-key recovery below. |
| Graph 403 or missing resource | Verify access in Microsoft 365, the selected mailbox, meeting policies, permissions and resource IDs. |
| Graph 412 or uncertain write outcome | Read the target again. Review the new ETag and contents before any retry. |
| Graph 429, 503 or 504 | Wait before another read. Check the Microsoft app if failures persist. Never repeat an uncertain change automatically. |
| Missing tools | Follow the [Hermes profile checks](hermes.md#diagnose-missing-tools). |

Set **Connection** to `demo` in Hermes plugin settings. Save and open a new chat.
Switching modes keeps saved sessions. Disconnect individual aliases in live mode. Only Microsoft or the tenant administrator can revoke consent.

### Lost-key recovery on macOS and Linux

First try restoring access to the original key. A temporary keyring outage does not require a reset.
If the key is permanently lost, stop pending sign-ins and writes. Confirm the profile before removing any session.

1. Run `node bin/account.mjs logout primary` and repeat for each additional alias. Review each confirmation.
2. Run `node bin/key-file.mjs --reset`. Check the displayed profile and confirm only if it is correct.
3. Configure storage again, then sign in separately for each alias.

Reset refuses to run while any sealed session remains. It archives the old references under `previous-vault-*`.
It leaves the actual key, OS keyring and Microsoft consent unchanged.

## Verification

In a separate checkout, run `npm ci --ignore-scripts --omit=optional` before `npm test` for the server and mock Graph tests.
CI exercises MSAL with simulated identity responses on each platform.
Run `node tests/hermes.mjs --approval` to verify that an unattended agent declines the simulated approval.
Tests use temporary directories. The local demo uses fixed sample records. It does not emulate Graph search, ordering, filtering, pagination or availability calculations.

Use `node tests/hermes.mjs` with [Windows Canary](hermes.md#repeat-the-canary-test) or the [Unix CLI](acceptance.md#offline) to exercise the agent with a loopback model.
The test also reads the native form through the Hermes CLI and checks all 64 fields.

These checks cannot establish access in your tenant. Verify the Desktop window, consent and real service responses with the live checks above.
