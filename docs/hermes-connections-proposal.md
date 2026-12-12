# Proposal for Hermes Desktop • Local plugin account controls

## User problem

Connections shows a connected local MCP server even when the user has no Microsoft session.
Hosted connectors provide account actions. Portable plugins currently need a separate entry point such as a setup skill.

## Requested behavior

Let a portable plugin opt into an **Account** section on its own Connections card.
Bind the controls to the current agent profile. Distinguish server availability, saved session and verified access.

- Let the user start sign-in, switch accounts or disconnect from the card.
- Map each action to a declared plugin tool with fixed arguments. Respect existing agent and tool restrictions.
- Require a user click for interactive actions. Never launch a sign-in during discovery or status checks.
- Keep authorization URLs, account identifiers, codes and tokens outside model context.
- Let single-account plugins show **Switch account**. Show **Add another account** only for plugins supporting concurrent accounts.
- Refresh the card on completion. Reuse MCP tool-list notifications for changes to available operations.

## Acceptance test

Enable the plugin on two profiles. Connect one and confirm the other remains signed out.
Cancel a switch and verify the original session still works. Disconnect locally and verify the server remains available.
Disable the account tool and verify the card cannot bypass that restriction.

This is a proposal for upstream review. The current plugin uses the setup skill and local Windows prompts.
