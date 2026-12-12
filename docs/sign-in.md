# Sign in and test Microsoft 365

Start with the [Windows installer](../README.md#start-in-hermes-desktop-canary). Use the same local Hermes agent throughout setup.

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

## Sign in locally

Select **m365-setup** from the chat skill list. Use one of these requests.

| Request | What happens |
| --- | --- |
| Sign in with Microsoft | Windows shows the profile, application and permissions before opening Microsoft. |
| Use device sign-in | A private dialog shows the code. Enter it on Microsoft's page. |
| Show my saved account | Windows shows the identity for 20 seconds. Chat returns immediately without the account name. |
| Switch account | Sign in again. Confirm the new identity before replacing the previous session. |
| Disconnect | Approve local session removal. Microsoft consent remains. |

Keep the dialog open during device sign-in. Cancel unexpected prompts. Check the publisher and account before granting consent.
Return to Windows and select **Use account**. The plugin saves the session only after confirmation.
The account tool requires live mode, valid settings and at least one operation. Sign-in expires after 165 seconds.
The plugin checks for changes every two seconds. Discovery can take longer. Use a fresh chat after switching accounts.

## Multiple accounts

Start with `primary`. In **m365-setup**, ask to add `lab`. Choose a registration and sign-in method.
Use a neutral alias of 1–31 lowercase letters, digits or hyphens. Start with a letter. Aliases cannot contain email addresses.
Setup returns aliases to the model. Ask to show an alias to check its identity privately in Windows.

| Registration for the new alias | What to enter |
| --- | --- |
| Profile | Reuse the current app. A single-tenant app limits which accounts can sign in. |
| Built-in | Use the private device code from Windows. |
| Custom | Enter the new tenant and client IDs locally. Use browser or device sign-in. |

Profile settings control the primary registration. Each additional alias keeps its registration from sign-in.
To change an additional registration, disconnect that alias and add it again.
All aliases share the same operation list. A changed scope set requires fresh sign-in for each affected alias.
Use separate agents for different tool policies. The model can see results from all accounts in this agent.

With multiple sessions, specify an alias on every request. A single additional account still needs its alias after disconnecting primary.
Calls run sequentially. Each account has separate upstream processes for enabled reads and changes, started on demand.
A shared mailbox is a resource accessed through an authorized alias. It does not need its own sign-in.

Ask setup to disconnect one alias at a time before uninstalling. Approve only the intended alias.
Terminal login and logout target `primary` only.

### Optional terminal alternative

```powershell
npm.cmd run doctor
npm.cmd run login
```

Verify the scopes in the terminal. Only use the code from a sign-in you started yourself.
Complete the prompt on Microsoft's sign-in site. Check the account and publisher before consenting. Never send a device code to the agent.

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
| Approval | “Save a new empty-recipient draft titled Plugin test. Do not send it.” | Enable only the draft write. Cancel the Windows prompt first. Verify no draft appeared. |

If you want a real write, repeat the draft test. Inspect the complete payload and approve once.
Check Drafts in Outlook. Remove the test draft manually. Leave send, invitations and deletion disabled during this trial.

## Storage and recovery

Hermes stores the selections in `plugins.entries.microsoft365.settings` within the active agent's `config.yaml`.
Only Hermes writes these settings. The bridge reads them for discovery and checks them again before each call.
Hermes passes the active profile in `HERMES_HOME`. Without that variable, terminal commands use `hermes-canary.exe config path`.
For another agent or stable Hermes, set `HERMES_HOME` in PowerShell to that agent's configuration directory before running account commands.

Each profile keeps its sessions under `plugin-data\microsoft365`.

- `msal.dpapi` holds the primary token cache. Each additional account uses `account-<alias>.dpapi` for its cache and registration. [Windows DPAPI](https://learn.microsoft.com/dotnet/api/system.security.cryptography.protecteddata) protects it for the current Windows user.
- Programs running under the same Windows identity can access that user's data. Protect the checkout, profile, model provider and desktop session.
- The bridge gives the pinned child process a short-lived access token through [Softeria's token interface](https://github.com/Softeria/ms-365-mcp-server#3-bring-your-own-token-byot).
  It renews access through MSAL. It never gives the refresh token to Softeria.

| Symptom | Action |
| --- | --- |
| Dependencies missing or unexpected version | Run `npm.cmd ci --ignore-scripts --omit=optional` and `npm.cmd run doctor`. |
| Settings missing | Check the selected agent and the enabled plugin. Use `hermes-canary.exe plugins config microsoft365` to inspect native settings. |
| Invalid settings | Check the two ID fields for custom sign-in. Verify that Hermes can load the agent configuration. |
| Preferences changed | Wait a few seconds and open a new chat. |
| Profile busy | Retry after other operations finish. If a crash left `update.lock`, close all plugin processes before removing that file. |
| Sign-in blocked | Check the selected app, public client flow, admin consent and Conditional Access. Do not weaken tenant policy. |
| Grant differs from the preview | Review existing consent. Retry with a dedicated public client limited to the required Graph permissions. |
| Session expired, wrong account or unreadable cache | Ask **m365-setup** to disconnect, then sign in again. |
| Graph 403 or missing resource | Verify access in Microsoft 365, the selected mailbox, meeting policies, permissions and resource IDs. |
| Graph 412 or uncertain write outcome | Read the target again. Review the new ETag and contents before any retry. |
| Graph 429, 503 or 504 | Wait before another read. Check the Microsoft app if failures persist. Never repeat an uncertain change automatically. |
| Missing tools | Follow the [Hermes profile checks](hermes.md#diagnose-missing-tools). |

Set **Connection** to `demo` in Hermes plugin settings. Save and open a new chat.
Switching modes keeps saved sessions. Disconnect individual aliases in live mode. Only Microsoft or the tenant administrator can revoke consent.

## Verification

Run `npm.cmd test` for the installed server and mock Graph tests. Windows also exercises the real Microsoft library with simulated identity responses.
Run `node tests/windows-dialog.mjs` on an interactive Windows desktop to check dialog visibility and cancellation.
Leave both test windows untouched. They use fictional data and close automatically.
Tests use temporary directories. The local demo uses fixed sample records. It does not emulate Graph search, ordering, filtering, pagination or availability calculations.

Use `node tests/hermes.mjs` with [Hermes Desktop Canary](hermes.md#repeat-the-canary-test) to exercise the agent with a loopback model.
The test also reads the native form through the Canary CLI and checks all 64 fields.

These checks cannot establish access in your tenant. Verify the Desktop window, consent and real service responses with the live checks above.
