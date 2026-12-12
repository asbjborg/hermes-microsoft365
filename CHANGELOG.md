# Changelog

## 1.0.0-rc.2 · Self-contained Git installation

- Include the pinned JavaScript dependencies so the plugin can run when Hermes skips npm installation.
- Start the demo or check MCP discovery with Node.js 24 or newer from a fresh checkout.
- Document direct Git installation in Hermes Market and safe updates for linked checkouts.

## 1.0.0-rc.1 · Cross-platform release candidate

- Install on macOS and Linux with a profile-specific link. Keep Windows DPAPI sessions in place.
- Protect macOS sessions with Keychain and Linux sessions with Secret Service or an explicit private key file.
- Sign in, renew, inspect or disconnect a named account from a private terminal. Headless sign-in uses a Microsoft device code.
- Recover from a lost key after disconnecting every alias. The reset archives references and preserves the actual key.
- Preserve approvals when a client reorders JSON fields. Reject changes to values, array order, accounts or settings.
- Verify isolated installations, native storage and Microsoft authentication flows with synthetic identities.

## 0.9.5 · Teams message approvals

- Normalize text and HTML formats before reviewing Teams chat messages, channel posts and replies.
- Test cancellation, single approval and replay rejection for every write against a local Graph simulator.

## 0.9.4 · Calendar approvals

- Show “Create appointment once” when a new event has an explicit empty attendee list. Keep the notification warning for updates.

## 0.9.3 · Draft approval fix

- Normalize Outlook body formats before approval. Report local input failures separately from Microsoft Graph errors.

## 0.9.2 · Approval refresh fix

- Keep an open review valid when the connection reloads after token renewal. Reject changed settings, accounts and payloads.

## 0.9.1 · Native reviews

- Review writes and account changes on Hermes MCP forms. Unsupported clients cannot approve a write.
- Read long requests in chat before opening a fresh one-time card. Try the offline approval example with m365-setup.
- Keep device codes on a one-use local browser page. Retire the Windows Forms demo.

## 0.9.0 · Windows preview

- Keep multiple delegated accounts in one agent. Use a separate public client for another tenant if needed.
- Select an alias on live requests and verify the identity in the Windows approval dialog.
- Add inbox, schedule, search, transcript, Planner and weekly review skills.
- Retry eligible transient reads once. Replace raw Graph error bodies with short recovery steps.
- Add Windows CI, synthetic account routing tests and a [live acceptance checklist](docs/acceptance.md).

Existing 0.3 sessions use the alias `primary`. Reload the linked checkout once after updating.
The selected tools and scope list apply to every account in that agent.

## 0.3.0 · Windows preview

- Connect a delegated account through setup with browser or device sign-in.
- Show a saved identity privately in Windows. Refresh the MCP tool list after settings and session changes.
