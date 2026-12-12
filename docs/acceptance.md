# Release checks

Record the build, date and pass, fail or blocked for each row. Use synthetic fixtures or an approved test tenant.
Keep evidence private. Never publish account details. A successful mock test cannot establish tenant access.

## Release candidate coverage

- Windows Desktop Canary has live custom Entra account coverage, including two accounts and an authorized mail send.
- The automated checks use simulated Microsoft responses. Test real browser launch and consent separately on macOS and Linux.
- Headless Linux requires a trusted interactive terminal for device login. Unattended changes must fail without approval.
- Built-in app consent and live Teams transcripts remain unverified. Planner returned HTTP 503 in Graph Explorer and Hermes.
- The automated installer tests cover CLI installation. Fresh Windows double-click installation and Market installation need separate checks.

## Offline

- Run `node bin/demo.mjs` from a clean checkout without `node_modules`. Expect three synthetic MCP reads.
- For the test suite, run `npm ci --ignore-scripts --omit=optional` and `npm test`. Use `npm.cmd` in Windows PowerShell.
- Run `node tests/hermes.mjs` and `node tests/hermes.mjs --setup-only` in Windows Canary.
- Run `node tests/hermes.mjs --approval`. Check that the unattended session declines. Test the fictional card in Desktop too.
- Repeat all three Hermes checks on macOS and Linux. In disposable CI environments, append `--prepare-runtime` to install Hermes dependencies before the offline checks.
- Check the [CI result](https://github.com/asbjborg/hermes-microsoft365/actions) for the release commit before tagging.
- Verify the Desktop installer on a clean Windows profile. Confirm the selected paths before accepting.
- Test [Market installation from Git](../README.md#install-from-hermes-market) in a fresh profile. Leave **Force reinstall** off.
- Confirm the installed commit and version. Check setup preview, the fictional inbox and calendar without installing any dependencies manually.

## Interactive acceptance

Start with Starter. Follow [sign-in and first live checks](sign-in.md#first-live-checks). Add only the switches required by each check.
Use a new chat after account changes. Keep different organizations in separate agents unless both allow shared model context.

| Check | Expected result |
| --- | --- |
| Custom browser and device methods | Cancel preserves the previous session. Successful sign-in shows only the chosen alias in setup. |
| Built-in device method | Confirm delegated consent or document a tenant restriction. Keep device codes out of chat. |
| Add another tenant as lab | Enter its IDs on the Hermes form. Verify both identities with Show account. Both aliases remain available. |
| Ask for mail without specifying an alias | Hermes asks which account to use. Check each inbox separately against Outlook. |
| Scope change and renewal | Each affected account needs fresh sign-in. Cancelling leaves the other account intact. |
| Shared mailbox and free/busy | Confirm delegated mailbox subjects and a known busy period in the correct time zone. |
| Teams | Check a named chat, channel reply and two transcript timestamps against the source. |
| Files | Find a drive file and a SharePoint list item. Check ordinary browser links and field values. |
| Planner | Compare assigned tasks and deadlines. On a persistent 503, record unavailable coverage and continue the briefing. |
| Draft | Use a recipient-free test draft. Cancel first. Verify no draft. Approve once only if authorized. Check exactly one draft. |
| Disconnect lab | Only primary remains. Lab requests fail. Check primary again. Remove test sessions after acceptance. |

Keep sends, invitations and deletions disabled in this trial. Test these only in an explicitly authorized disposable environment.
Do not tag 1.0 until the supported paths pass or documented limitations narrow the release scope.
