# Changelog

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
