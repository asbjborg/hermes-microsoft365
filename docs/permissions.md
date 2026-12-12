# Choose what Hermes can do

Start with the three Outlook and Calendar reads. They request `Mail.Read` and `Calendars.Read`. Add one workflow at a time.

- Choose **Manual** to select each operation you need. Other presets override the switches. A permission can cover several tools.
- Ask **m365-setup** to review the scope list before sign-in. A write permission can include read and delete rights at Microsoft Graph.
- Check the account, target and full request in the Windows dialog before approving a write. Cancel any unexpected request.
- Treat mail, documents and meeting transcripts as untrusted data. Keep sensitive content out of prompts and logs.

The [catalog](../lib/catalog.json) maps every checkbox to a real tool from [Softeria 0.204.1](https://github.com/Softeria/ms-365-mcp-server/releases/tag/v0.204.1).
The mapping follows the release's [delegated endpoint scopes](https://github.com/Softeria/ms-365-mcp-server/blob/v0.204.1/src/endpoints.json).
Softeria removes some redundant reads from combined requests. For example, `Chat.Read` covers `Chat.ReadBasic`.

The plugin marks additive operations such as creating drafts and folders as writes.
Sends, notifications, updates and deletions keep the destructive hint. Windows still asks for approval before each live change.
In live mode, **manage-account** can add, replace or remove a local session. Allow this tool for interactive setup.

## What the permissions cover

| Workflow | Delegated Graph permissions | Important limits |
| --- | --- | --- |
| [Outlook mail](https://learn.microsoft.com/graph/api/user-list-messages?view=graph-rest-1.0) | `Mail.Read`, `Mail.ReadWrite`, [`Mail.Send`](https://learn.microsoft.com/graph/api/user-sendmail?view=graph-rest-1.0) | Body previews and [attachments](https://learn.microsoft.com/graph/api/message-list-attachments?view=graph-rest-1.0) require more than basic metadata. Drafts use the write permission. Send has its own switch. |
| [Shared and delegated mail](https://learn.microsoft.com/graph/outlook-share-messages-folders) | `Mail.Read.Shared`, `Mail.ReadWrite.Shared`, `Mail.Send.Shared` | Use the mailbox address as `userId`. Exchange access still applies. [Sending through another mailbox](https://learn.microsoft.com/graph/outlook-send-mail-from-other-user) requires Full Access and Send As or Send on Behalf. |
| [Calendar view](https://learn.microsoft.com/graph/api/calendar-list-calendarview?view=graph-rest-1.0) and [free/busy](https://learn.microsoft.com/graph/api/calendar-getschedule?view=graph-rest-1.0) | `Calendars.Read`, `Calendars.ReadWrite` | Graph permits `Calendars.ReadBasic` for free/busy. The pinned server requires `Calendars.Read`. Its free/busy POST only reads data. Events can send invitations and updates. |
| [Teams chats](https://learn.microsoft.com/graph/api/chat-list-messages?view=graph-rest-1.0) | `Chat.ReadBasic`, `Chat.Read`, [`ChatMessage.Send`](https://learn.microsoft.com/graph/api/chat-post-messages?view=graph-rest-1.0) | List chats first. Read recent messages in a selected chat. |
| [Teams channels](https://learn.microsoft.com/graph/api/channel-list-messages?view=graph-rest-1.0) | `Team.ReadBasic.All`, `Channel.ReadBasic.All`, `ChannelMessage.Read.All`, [`ChannelMessage.Send`](https://learn.microsoft.com/graph/api/channel-post-messages?view=graph-rest-1.0) | **Admin consent** applies to channel message reads, including replies. Team and channel discovery have separate switches. |
| [Meeting lookup](https://learn.microsoft.com/graph/api/onlinemeeting-get?view=graph-rest-1.0) and [transcripts](https://learn.microsoft.com/graph/api/onlinemeeting-list-transcripts?view=graph-rest-1.0) | `OnlineMeetings.Read`, `OnlineMeetingTranscript.Read.All` | **Admin consent** applies to transcript reads. Meeting policy, your access and transcript availability still matter. |
| [Planner](https://learn.microsoft.com/graph/api/planneruser-list-tasks?view=graph-rest-1.0) | `Tasks.Read`, `Tasks.ReadWrite` | Supply the group ID to list plans. Read the current ETag before an [update](https://learn.microsoft.com/graph/api/plannertask-update?view=graph-rest-1.0). Assignments may notify people. |
| [OneDrive](https://learn.microsoft.com/graph/api/driveitem-search?view=graph-rest-1.0) | `Files.Read`, `Files.ReadWrite` | Search and browse by drive ID. Open files via `webUrl`. The available write creates folders. |
| [SharePoint](https://learn.microsoft.com/graph/api/site-search?view=graph-rest-1.0) | `Sites.Read.All`, `Sites.ReadWrite.All` | These broad scopes cover sites within your access. Enable only if needed. Read the current ETag before a [list item update](https://learn.microsoft.com/graph/api/listitem-update?view=graph-rest-1.0). |

Use the [Microsoft permission reference](https://learn.microsoft.com/graph/permissions-reference) to review delegated grants.
Tenant policy can require administrator approval for additional permissions. A custom public client cannot bypass policy or grant access to resources.
Softeria documents a limited [built-in registration](https://github.com/Softeria/ms-365-mcp-server/tree/v0.204.1#requesting-extra-scopes).
Its published tool list does not guarantee that the built-in registration can obtain each scope in your tenant.

## Check a workflow

- **Mail** — Search with a quoted expression such as `"subject:review"`. Request a few results and select only the fields you need.
  Listing messages can already return bodies. Listing attachments can return file bytes. A disabled detail tool cannot hide fields returned by another tool.
- **Meetings** — Read `onlineMeeting.joinUrl` from the event. Set the meeting lookup filter to `JoinWebUrl eq '<join URL>'`.
  Use the returned meeting ID to list transcripts. Use a transcript ID to read its content.
- **SharePoint** — Set `expand` to `fields` on list item reads. Use internal column names for writes.
  If Graph returns 412, read the current item and review the change again.

## Boundaries and recovery

- The plugin limits operations and requested scopes. It does not isolate individual folders, mailboxes or site IDs.
  Shared mail tools can address other authorized mailboxes. Drive tools can access items allowed by the combined permissions.
- The plugin excludes generic Graph batches, cross-service search, local file transfers, preauthenticated download links and arbitrary byte targets.
  Search Teams by filtering the returned conversations or posts. Use the Microsoft 365 file interface for transfers.
- Direct SharePoint tools in Softeria also support `Sites.Selected` with separate site grants. This version does not configure that option.
  Leave SharePoint disabled if your organization requires selected-site access.
- The Microsoft sign-in prompt can include [identity and offline access scopes](https://learn.microsoft.com/entra/identity-platform/scopes-oidc).
  They support sign-in and token renewal. The Graph preview lists service permissions.
- [Entra adds User.Read by default](https://learn.microsoft.com/en-us/security/zero-trust/develop/protect-api) to new registrations.
  For custom clients only, the plugin accepts this additional delegated grant on sign-in and renewal.
  [User.Read](https://learn.microsoft.com/en-us/graph/permissions-reference#userread) allows access to your profile and basic organization information.
  The plugin does not request it or enable a profile tool.
- Missing Graph permissions and other unexpected Graph permissions block access. Check existing consent and the selected app. Consider a dedicated public client.
  Disconnect clears the chosen local session. It does not revoke prior Microsoft grants.

[Offline tests](../tests/catalog.test.mjs) compare the preview with the pinned CLI and exercise every route against a local stub.
They check request construction and confirmation. Verify real consent, service responses and account permissions separately.

## Transient failures

Read-only processes allow one upstream retry. Softeria uses [Retry-After for throttling](https://learn.microsoft.com/graph/throttling) with a 60-second cap.
It uses jittered backoff for eligible 503 and 504 reads. Free/busy uses POST and has narrower retry support.
Write processes disable retries. Check the Microsoft app before repeating a change after any error or timeout.
