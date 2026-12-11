# Microsoft 365 for Hermes Agent

A planned [Hermes Agent plugin](https://hermesagent.com/docs/developer-guide/plugins) for working with Outlook, Teams, OneDrive, SharePoint and Planner through [Softeria’s Microsoft 365 MCP server](https://github.com/Softeria/ms-365-mcp-server).

**Status** · Design stage. This repository has no installable release yet.

## Sign in with Microsoft

Both planned options use delegated access. Microsoft Graph checks the permissions granted to the app and the signed-in user’s access to each resource.

| Option | How it works | When to use it |
| --- | --- | --- |
| Built-in registration | Sign in with Softeria’s existing Microsoft client. | Start with the permissions its registration supports. |
| Custom registration | Supply the tenant ID and client ID of your own Entra public client. | Manage app permissions, consent and access policies in your tenant. |

Either option may require administrator consent. The first implementation milestone is to verify the permissions available through each option using the same workflows.

## Planned controls

- Select operations by service. For example, enable Outlook drafts while keeping Send disabled.
- Preview the Microsoft Graph permissions required by the selected tools before sign-in.
- Show which actions need additional consent or a custom registration.
- Keep sign-in local and use the operating system’s credential protection for token storage.

## Workflows to verify

| Service | Examples |
| --- | --- |
| Outlook | Search mail, read attachments, draft replies and work with shared mailboxes. |
| Calendar | Check availability, schedule meetings and update invitations. |
| Teams | Search chats and channels, reply to messages and retrieve meeting transcripts. |
| OneDrive and SharePoint | Find documents, transfer files and update list items. |
| Planner | Browse plans and buckets, create tasks and update assignments. |

This independent project builds on Softeria’s MCP server. See the [upstream endpoint definitions](https://github.com/Softeria/ms-365-mcp-server/blob/main/src/endpoints.json) for the available Graph operations.
