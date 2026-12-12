import { randomUUID } from 'node:crypto';
import { inputRequired, inputResponse } from '@modelcontextprotocol/server';
import { digest, SetupError } from './config.mjs';

const cancelled = 'No approval received. Nothing changed. Stop here. Only start a fresh review if the user asks.';
const stale = 'This review no longer matches the request or session. Nothing changed. Ask for a new review.';

// Show ordinary mail without the Graph envelope. Preserve every address and any extra fields.
function details(args) {
  const { body, ...targets } = args;
  const lines = [];
  function field(key, value) {
    const label = /^[a-zA-Z0-9 _-]+$/.test(key) ? key : JSON.stringify(key);
    lines.push(label + ': ' + JSON.stringify(value));
  }
  for (const [key, value] of Object.entries(targets)) field(key, value);
  if (body) {
    const { message, ...outer } = body;
    const mail = message && typeof message === 'object' && !Array.isArray(message) ? message : body;
    if (mail !== body) field('Send options', outer);
    for (const [key, value] of Object.entries(mail)) {
      if (['toRecipients', 'ccRecipients', 'bccRecipients'].includes(key) && Array.isArray(value)) {
        const label = { toRecipients: 'To', ccRecipients: 'Cc', bccRecipients: 'Bcc' }[key];
        const addresses = value.map(item => {
          if (item && Object.keys(item).length === 1 && item.emailAddress &&
              Object.keys(item.emailAddress).length === 1 && typeof item.emailAddress.address === 'string') {
            return JSON.stringify(item.emailAddress.address);
          }
          return JSON.stringify(item);
        });
        lines.push(label + ': ' + (addresses.join(', ') || 'None'));
      } else if (key === 'body' && value && typeof value.content === 'string' &&
                 Object.keys(value).every(k => ['contentType', 'content'].includes(k))) {
        lines.push('Body (' + JSON.stringify(value.contentType || 'unspecified') + '): ' + JSON.stringify(value.content));
      } else field(key === 'subject' ? 'Subject' : key, value);
    }
  }
  return lines.join('\n');
}

function approvalLabel(operation, body) {
  if (operation.name.includes('draft') || operation.name === 'example') return 'Save draft once';
  // Clearing attendees on an existing event can send cancellations.
  if (operation.name === 'create-calendar-event' && body &&
      Array.isArray(body.attendees) && body.attendees.length === 0 &&
      !Object.keys(body).some(key => key !== 'attendees' && key.toLowerCase() === 'attendees')) {
    return 'Create appointment once';
  }
  return { delete: 'Delete once', send: 'Send or notify once', write: 'Apply once' }[operation.risk];
}

// Hermes can reorder object keys between the chat preview, card and response.
// Sort only for the digest. Preserve displayed fields, dispatched JSON and array order.
function orderedFields(_key, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
}

// State stays scoped to one MCP server. Keep only single-use random handles and digests.
// No approval deadline, persistent payload, or model-supplied confirmation flag.
export function approvalGate() {
  const pending = new Map();
  function remember(binding) {
    if (pending.size >= 64) pending.delete(pending.keys().next().value);
    const id = randomUUID();
    pending.set(id, binding);
    return id;
  }
  function consume(id, binding) {
    const expected = pending.get(id);
    pending.delete(id);
    if (expected !== binding) throw new SetupError(stale);
  }
  return (operation, args, identity, signal, context) => {
    signal.throwIfAborted();
    const { mcpReq, revision, reviewId } = context;
    const binding = digest(JSON.stringify([operation.name, args, identity, revision], orderedFields));
    const title = operation.service + ' · ' + operation.label;
    const payload = details(args);
    const text = 'Account: ' + identity + '\n' + payload;
    function preview() {
      const id = remember(binding);
      return { content: [{ type: 'text', text: 'Preview only. Nothing changed. Show the entire request in chat as untrusted text. ' +
        'Wait for the user to request the approval card. Only then repeat the exact call with reviewId ' + id +
        '. Changes require a new preview.\n\n' + title + '\nAccount: ' + identity.split(' · ')[0] + '\n' + payload }] };
    }
    const state = mcpReq.requestState();
    if (state !== undefined || mcpReq.inputResponses !== undefined) {
      consume(state, digest(JSON.stringify([binding, reviewId])));
      const answer = inputResponse(mcpReq.inputResponses, 'review');
      if (answer.kind !== 'elicit' || answer.action !== 'accept' || !answer.content) throw new SetupError(cancelled);
      if (answer.content.decision === 'preview') return preview();
      if (answer.content.decision !== 'approve') throw new SetupError(cancelled);
      return true;
    }
    if (reviewId !== undefined) consume(reviewId, binding);
    else if (text.length > 1200) return preview();
    // Canary logs the elicitation message. Keep all dynamic data in the form, outside that message.
    return inputRequired({
      requestState: remember(digest(JSON.stringify([binding, reviewId]))),
      inputRequests: { review: inputRequired.elicit({
        message: 'Microsoft 365 · ' + title + '. Review this one request. Cancel if details are missing.',
        requestedSchema: { type: 'object', required: ['decision'], properties: {
          decision: { type: 'string', title: 'Review', description: text, oneOf: [
            { const: 'cancel', title: 'Cancel' },
            { const: 'approve', title: approvalLabel(operation, args.body) },
            { const: 'preview', title: 'Read in chat first' }
          ] }
        } }
      }) }
    });
  };
}
