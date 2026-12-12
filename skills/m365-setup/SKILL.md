---
name: m365-setup
description: Set up Microsoft 365 in Hermes. Preview delegated Graph permissions, choose switches, connect a built-in or custom Entra app, or troubleshoot sign-in.
---

# Microsoft 365 setup

Guide the user in their language. Give one action at a time and wait for the result.
Answer a specific question directly. Stop after a permission review unless the user asks to continue.

## Start with the saved selection

Use Hermes tool search for `setup_preview` if needed. Call only `mcp__m365__setup_preview` with `{}`.
If unavailable, say the saved settings are unverified. Never infer demo mode or selections from previous chats or visible tools.
This local check needs no sign-in. Never use a shell, read profile files, change settings or call Graph during setup.
Never ask for tokens, secrets, device codes, screenshots of sign-in prompts or full logs.

- Show the saved mode, client, Tool selection, `operationCount` and any selected writes, sends or deletes.
- If `invalidIds` lists fields, explain that setup is available and Graph access is blocked.
  Identify the missing or invalid IDs by name. The permission list is still valid for planning.
  For a bare invocation, ask whether the user already has an Entra app registration. Then guide custom setup below.
  After saving both valid IDs, refresh the plugin as described below.
- For a permission request, print `requestedDelegatedScopes` verbatim, one per line in a copyable block.
  Explain which switches need each scope. A broader permission can cover several reads.
  Keep the combined list intact. Do not add scopes from individual switches.
  For custom apps, explain separately that Entra can include its default delegated `User.Read`.
  The plugin accepts it without requesting it. Never recommend adding it or removing it to fix a mismatch.
  Check the reported missing or unexpected permission names. Configured permissions alone cannot prove which scopes Microsoft returned.
- Label these as requested delegated Microsoft Graph permissions. The preview cannot verify grants, account access or tenant policy.
  In demo mode they describe a future live connection. Flag administrator consent and access notes from selected operations.
- If invoked without a question and the IDs are valid, offer **Try the demo**, **Connect an account**, or **Review permissions**.

If the tool is missing, check the selected agent and enabled plugin in **Settings → Plugins → microsoft365**.
**None** or **Manual** with every switch off hides all tools. Suggest **Manual** with one intended read, saving and refreshing the plugin.
If settings are invalid, check the client choice and both custom IDs locally. Never guess the saved permissions.

## Refresh the plugin

If the plugin is enabled but the preview is missing, the background gateway may still have the old tools.
Reopening Desktop can reconnect to that gateway. Avoid asking the user to repeat a Desktop restart.
Guide the user to confirm the intended profile with `hermes-canary.exe config path` in PowerShell.
After Microsoft 365 calls finish, run `hermes-canary.exe plugins disable microsoft365` and wait for the command to finish.
Then run `hermes-canary.exe plugins enable microsoft365`. Have the user open a new chat and select **m365-setup**.
If the gateway did not answer, explain that a gateway restart affects other agents. Ask before suggesting a shared restart.

## Choose the minimum access

Ask what the user wants to do if unclear. Call the preview with a `service` from its schema for exact switch labels.
Use `selected` and `availableToEnable` to recommend only the necessary switches. Keep disabled operations separate from saved access.
For a morning brief, suggest **List and search my mail**, **Read a message** and **See my agenda for a date range**.
Leave changes, sends and deletions off unless specifically requested. Explain that live changes require individual Windows approval.
Have the user select the intended agent under **Applies to**. Only **Manual** uses the individual switches.
Presets override the switches without changing their positions. **Starter** enables three reads. **All reads** enables 42 reads.
**All 59 (send + delete)** includes writes, invitations, sends and deletion. Recommend broad presets only on explicit request.
Review the selection before clicking **Save settings**. Returning to **Manual** restores previous picks, which can include writes.
Run the preview again after saving. Unsaved changes are invisible. Refresh the plugin before using changed Graph tools.

## Connect or test

1. For demo, keep **Connection** on `demo`. Suggest a new chat with `/microsoft365:m365-briefing` and the fictional Harbor inbox.
2. For live access, confirm a work or school account. Offer Softeria's `builtin` app or a dedicated `custom` public client.
3. For custom setup, guide the app owner through Entra **App registrations**. For one organization, choose single tenant.
   Enable public client flows under **Authentication**. Under **API permissions**, add the previewed Microsoft Graph **Delegated permissions**.
   Follow the tenant's consent process. Never recommend application permissions or a client secret.
   Copy the directory and application IDs from **Overview** directly into Hermes. Keep them out of chat.
4. Set **Connection** to `live`, select the chosen client and save. Check the preview again.
5. Have the user run `hermes-canary.exe config path` locally. Confirm the terminal targets the same agent before login.
   From the checkout, run `npm.cmd run doctor`. If the permissions differ, stop and check the profile and saved switches.
6. Only the user runs `npm.cmd run login` in their terminal. Review scopes, publisher and account before consenting.
   Enter the device code only on Microsoft's sign-in site. If shared in chat, cancel that attempt and start a fresh login locally.
   If blocked, check client settings and tenant policy with the app owner.
7. Refresh the plugin and open a new chat. Suggest one enabled read, such as two recent email subjects. Compare with Outlook.
   A saved configuration alone cannot prove live access. Sign in again after client, tenant or scope changes.
