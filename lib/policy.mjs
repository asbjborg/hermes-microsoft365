import { operations, SetupError } from './config.mjs';

const hidden = new Set(['confirm', 'account', 'includeHeaders', 'excludeResponse', 'fetchAllPages',
  'fileName', 'expandExtendedProperties', 'skiptoken', 'token', 'includeHiddenMessages']);
const fields = new Set(['list-sharepoint-site-list-items', 'get-sharepoint-site-list-item']);
const itemBodies = new Set(['create-draft-email', 'create-shared-mailbox-draft',
  'create-calendar-event', 'update-calendar-event',
  'send-chat-message', 'send-channel-message', 'reply-to-channel-message']);
const envelopes = new Set(['send-mail', 'send-shared-mailbox-mail', 'create-reply-draft', 'create-shared-mailbox-reply-draft']);

// Canonicalize only Graph item bodies before review. Leave attachments and user-defined fields untouched.
export function reviewArguments(name, args) {
  if (!itemBodies.has(name) && !envelopes.has(name)) return args;
  const copy = structuredClone(args);
  const items = envelopes.has(name) ? [copy.body.message, copy.body.Message] : [copy.body];
  for (const item of items) {
    if (!item || !item.body || !Object.hasOwn(item.body, 'contentType')) continue;
    const type = item.body.contentType;
    if (typeof type !== 'string' || !/^(text|html)$/i.test(type)) {
      throw new SetupError('Use text or html for body.contentType. No request sent.');
    }
    item.body.contentType = type.toLowerCase();
  }
  return copy;
}

const mail = 'subject, body {contentType, content}, toRecipients [{emailAddress: {address}}], ccRecipients, bccRecipients';
const bodyHelp = {
  'send-mail': 'message {' + mail + '}, saveToSentItems',
  'create-draft-email': mail,
  'create-reply-draft': 'comment (plain text)',
  'create-calendar-event': 'subject, start and end {dateTime, timeZone}, optional attendees, location, body',
  'update-calendar-event': 'changed event fields only, such as subject, start, end or attendees',
  'send-chat-message': 'body {contentType, content}',
  'send-channel-message': 'body {contentType, content}, optional subject',
  'reply-to-channel-message': 'body {contentType, content}',
  'create-planner-task': 'title, planId, bucketId, optional assignments and dueDateTime',
  'update-planner-task': 'changed fields, such as title, assignments or percentComplete',
  'create-onedrive-folder': 'name and folder: {}. No conflict override.',
  'create-sharepoint-list-item': 'fields {Title, ...} with internal column names',
  'update-sharepoint-list-item': 'fields {Title, ...} with internal column names',
  'get-schedule': 'schedules (array of addresses), startTime and endTime {dateTime, timeZone}, availabilityViewInterval (minutes)'
};
bodyHelp['send-shared-mailbox-mail'] = bodyHelp['send-mail'];
bodyHelp['create-shared-mailbox-draft'] = mail;
bodyHelp['create-shared-mailbox-reply-draft'] = bodyHelp['create-reply-draft'];

const tips = {
  'get-calendar-view': 'Use ISO timestamps with UTC offsets. Select onlineMeeting for Teams join URLs. ' +
    'For own-calendar comparisons select subject,start,end,iCalUId,organizer,showAs,isCancelled,sensitivity. ' +
    'For availability only omit subject and organizer. Otherwise show titles unless private or confidential. ' +
    'Ignore free or cancelled events for conflicts. Count matching nonempty iCalUId and times across aliases once. ' +
    'Matching titles, organizers and times suggest likely mirrors. Keep copies blocking time and report only distinct clashes.',
  'list-online-meetings': "Use filter JoinWebUrl eq '<join URL>' with the event's onlineMeeting.joinUrl.",
  'get-meeting-transcript-content': 'Read WebVTT from rawResponse. Cite timestamps.',
  'get-schedule': 'Use addresses for people and rooms. Provide a time zone on both boundaries.',
  'get-mail-message': 'Select body,subject,from,webLink for a full read.',
  'get-planner-task': 'Keep the returned @odata.etag for If-Match.',
  'search-sharepoint-sites': 'Pass a simple keyword to search.',
  'list-sharepoint-site-list-items': 'Set expand to fields to include column values.'
};

export function surface(tool, mode) {
  const { name } = tool;
  const entry = operations.get(name);
  const schema = structuredClone(tool.inputSchema);
  const props = schema.properties;
  for (const key of hidden) delete props[key];
  if (fields.has(name)) props.expand = { type: 'string', enum: ['fields'] };
  else delete props.expand;
  if (props.top) props.top = { type: 'integer', minimum: 1, maximum: 50, description: 'Page size. Start with 5.' };
  if (props.count) props.count.description = 'Request a result count for supported queries.';
  if (props.body) {
    // Graph's recursive entity schemas can consume a whole model context.
    props.body = { type: 'object', additionalProperties: true, description: 'Graph JSON object with ' + bodyHelp[name] };
    if (itemBodies.has(name) || envelopes.has(name)) props.body.description += '. Use lowercase text or html for body.contentType.';
  }
  delete schema.$defs;
  delete schema.definitions;
  if (name === 'update-sharepoint-list-item') schema.required.push('If-Match');
  schema.additionalProperties = false;
  const read = entry.risk === 'read';
  const notice = mode === 'demo' ? 'DEMO. Synthetic data only. Writes blocked. ' :
    read ? '' : 'LIVE. Ask the user first. Hermes approval card required for every call. For a preview, show the full text and wait for the user to request a card. Never retry cancellation. ';
  const hints = [notice + entry.service + ' · ' + entry.label + '.', entry.note, tips[name]];
  if (entry.service === 'Shared mail') hints.push('Set userId to the mailbox address.');
  if (props.search && /mail.*messages$/.test(name)) hints.push('Quote the search expression, e.g. "subject:review".');
  return {
    name, title: entry.label, description: hints.filter(Boolean).join(' '),
    inputSchema: schema,
    annotations: { readOnlyHint: read, destructiveHint: entry.risk === 'delete' || entry.risk === 'send' ||
      name.startsWith('update-'), openWorldHint: mode === 'live' }
  };
}

function checkTree(value, depth) {
  if (depth > 20) throw new SetupError('Request is too deeply nested.');
  if (typeof value !== 'object' || value === null) return;
  for (const [key, child] of Object.entries(value)) {
    if (/^(?:__proto__|prototype|constructor|from|sender|@odata\.id)$|@odata\.bind$/i.test(key)) {
      throw new SetupError('Unsupported field. Use the mailbox or service selected by this operation.');
    }
    checkTree(child, depth + 1);
  }
}

export function checkArguments(tool, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new SetupError('Expected an argument object.');
  const { properties, required = [] } = tool.inputSchema;
  for (const key of required) {
    if (!Object.hasOwn(args, key)) throw new SetupError('Missing required parameter: ' + key);
  }
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(properties, key)) throw new SetupError('Parameter disabled or unknown. Check the tool schema.');
    if (key === 'body') {
      if (!value || Array.isArray(value) || typeof value !== 'object') throw new SetupError('Use a JSON object for body.');
      checkTree(value, 0);
    } else if (key === 'select' || key === 'orderby') {
      const values = Array.isArray(value) ? value : [value];
      const pattern = key === 'select' ? /^[\w ,]+$/ : /^[\w ,/]+$/;
      if (!values.every(v => typeof v === 'string' && pattern.test(v))) throw new SetupError('Use simple field names.');
    } else if (key === 'expand') {
      if (value !== 'fields') throw new SetupError('Only SharePoint fields can be expanded.');
    } else if (key.endsWith('Id')) {
      if (typeof value !== 'string' || !value || /[/\\%?#\x00-\x20]|\.\.|^\.$/.test(value)) {
        throw new SetupError('Use a single raw identifier, without paths or query parameters.');
      }
    } else if (key === 'q') {
      if (typeof value !== 'string' || !/^[\p{L}\p{N} _.-]+$/u.test(value) || value.includes('..')) {
        throw new SetupError('Use simple search terms for OneDrive.');
      }
    } else if (key === 'If-Match') {
      if (typeof value !== 'string' || !/^(?:W\/)?"[^"\r\n]+"$/.test(value)) throw new SetupError('Use the current ETag.');
    } else if (key === 'top') {
      if (!Number.isInteger(value) || value < 1 || value > 50) throw new SetupError('Choose a page size from 1 to 50.');
    } else if (typeof value === 'object' || /[\r\n]/.test(String(value))) {
      throw new SetupError('Expected a single-line parameter.');
    }
  }
  if (tool.name === 'create-onedrive-folder') {
    const { body } = args;
    if (Object.keys(body).sort().join() !== 'folder,name' || typeof body.name !== 'string'
      || !body.name || JSON.stringify(body.folder) !== '{}') {
      throw new SetupError('Only a name and an empty folder object are allowed.');
    }
  }
  if (/[\u202a-\u202e\u2066-\u2069]/u.test(JSON.stringify(args))) throw new SetupError('Remove text direction overrides.');
}

// Preserve ordinary web links. Never forward a drive's preauthenticated URL.
export function cleanResult(result, mode) {
  if (mode === 'live' && result.isError) {
    if (result.content.some(block => block.type === 'text' && block.text.startsWith('Input validation error: Invalid arguments for tool '))) {
      return { isError: true, content: [{ type: 'text', text:
        'Softeria rejected the tool arguments before contacting Microsoft Graph. Check field names, types and allowed values.' }] };
    }
    const match = /Microsoft Graph API error:\s*(\d{3})\b/.exec(result.content.map(block => block.text).join(' '));
    const status = match ? match[1] : '';
    const messages = {
      401: 'Sign in again with m365-setup.',
      403: 'Check delegated permissions, tenant policy and access to this resource.',
      404: 'Check the account and resource identifier.',
      412: 'The item changed. Read the current version and review before changing it.',
      429: 'Microsoft throttled this operation. Wait before trying again.',
      503: 'Service temporarily unavailable. Continue with other services and retry reads later.',
      504: 'Microsoft timed out. Check service availability.'
    };
    const text = (status ? 'Microsoft Graph ' + status : 'Microsoft 365') + ' · ' + (messages[status] || 'Request failed. Check the selected operation and inputs.') +
      ' Verify any change before retrying.';
    return { isError: true, content: [{ type: 'text', text }] };
  }
  const content = result.content.map(block => {
    if (block.type !== 'text' || !/downloadurl|contentbytes/i.test(block.text)) return block;
    try {
      const parsed = JSON.parse(block.text);
      return { type: 'text', text: JSON.stringify(parsed, (key, value) =>
        /downloadurl$/i.test(key) ? undefined : value) };
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw new SetupError('Could not safely parse the Graph response.');
    }
  });
  if (mode === 'demo') content.push({ type: 'text', text: 'DEMO · Synthetic sample. No Microsoft account accessed.' });
  return { content, isError: result.isError === true };
}
