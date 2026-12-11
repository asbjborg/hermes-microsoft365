import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';

// All identifiers, links, messages and decisions in this workspace are fictional.
function sample(path, query, day) {
  const at = time => day + 'T' + time + ':00';
  const date = time => ({ dateTime: at(time), timeZone: 'UTC' });
  const mail = [
    { id: 'm1', subject: 'Harbor launch • decision needed by 09:00 UTC',
      bodyPreview: 'Choose a cover for the launch page before the design review.',
      body: { contentType: 'text', content: 'Please choose the blue or green cover by 09:00 UTC. Blue passed the accessibility review.' },
      from: { emailAddress: { name: 'Ari', address: 'ari@example.invalid' } },
      receivedDateTime: at('07:40') + 'Z', isRead: false, hasAttachments: false },
    { id: 'm2', subject: 'Studio booked', bodyPreview: 'Room 2 is confirmed. No action needed.',
      body: { contentType: 'text', content: 'Room 2 is confirmed. The room details are attached. No action needed.' },
      from: { emailAddress: { name: 'Jo', address: 'jo@example.invalid' } },
      receivedDateTime: at('07:15') + 'Z', isRead: true, hasAttachments: true }
  ];
  const meeting = { id: 'e1', subject: 'Harbor design review', start: date('09:30'), end: date('10:00'),
    onlineMeeting: { joinUrl: 'https://example.invalid/join/harbor' } };
  const task = { id: 'task1', title: 'Publish the approved cover', dueDateTime: at('12:00') + 'Z',
    planId: 'plan1', bucketId: 'bucket1', percentComplete: 0, '@odata.etag': 'W/"sample"' };
  const file = { id: 'file1', name: 'Harbor brief.docx', webUrl: 'https://example.invalid/harbor/brief' };
  const plan = { id: 'plan1', title: 'Harbor', owner: 'team1' };
  const drive = { id: 'drive1', name: 'Studio' };
  const site = { id: 'site1', displayName: 'Studio', webUrl: 'https://example.invalid/studio' };
  const item = { id: '1', fields: { Title: 'Harbor' }, '@odata.etag': '"sample"' };
  const post = { id: 'post1', body: { contentType: 'text', content: 'The blue cover passed review.' } };
  const list = (...items) => ({ value: items.slice(0, Number(query.get('$top') || 10)) });
  const shared = path.startsWith('/users/');
  const messages = shared ? [{ ...mail[1], id: 'shared1', subject: 'Shared inbox • print proof ready',
    bodyPreview: 'Bring the proof to the review.',
    body: { contentType: 'text', content: 'Please bring the attached proof to the review.' } }] : mail;
  const route = path.replace(/^\/(?:me|users\/[^/]+)/, '');
  if (route === '/messages' || route === '/mailFolders/inbox/messages') return list(...messages);
  if (route === '/mailFolders') return list({ id: 'inbox', displayName: 'Inbox' });
  if (route.startsWith('/messages/')) {
    const [, , id, resource, attachment, format] = route.split('/');
    const message = messages.find(entry => entry.id === id);
    if (!resource) return message;
    if (!message || resource !== 'attachments') return;
    if (!message.hasAttachments) return list();
    if (!attachment) return list({ id: 'a1', name: 'details.txt', contentType: 'text/plain' });
    if (attachment === 'a1' && format === '$value') return Buffer.from(shared ? 'Proof 2 · Harbor' : 'Studio · Room 2');
    return;
  }
  if (path.startsWith('/drives/drive1/search(')) return list(file);
  return ({
    '/me/calendarView': list(meeting),
    '/me/events/e1': meeting,
    '/me/calendar/getSchedule': list({ scheduleId: 'ari@example.invalid', availabilityView: '0022' }),
    '/me/planner/tasks': list(task),
    '/groups/team1/planner/plans': list(plan),
    '/planner/plans/plan1': plan,
    '/planner/tasks/task1': task,
    '/planner/tasks/task1/details': { id: 'task1', description: 'Wait for design approval.' },
    '/planner/plans/plan1/tasks': list(task),
    '/planner/plans/plan1/buckets': list({ id: 'bucket1', name: 'Launch' }),
    '/me/chats': list({ id: 'chat1', topic: 'Harbor' }),
    '/chats/chat1/messages': list(post),
    '/me/joinedTeams': list({ id: 'team1', displayName: 'Studio' }),
    '/teams/team1/channels': list({ id: 'channel1', displayName: 'Design' }),
    '/teams/team1/channels/channel1/messages': list(post),
    '/teams/team1/channels/channel1/messages/post1/replies': list({ id: 'reply1', body: { content: 'Review at 09:30 UTC.' } }),
    '/me/onlineMeetings': list({ id: 'meeting1', subject: meeting.subject }),
    '/me/onlineMeetings/meeting1/transcripts': list({ id: 'transcript1' }),
    '/me/onlineMeetings/meeting1/transcripts/transcript1/content':
      'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nAri: We need a decision on the cover by nine.\n',
    '/me/drives': list(drive),
    '/drives/drive1/root': { id: 'root1', name: 'Files' },
    '/drives/drive1/items/root1/children': list(file),
    '/drives/drive1/items/file1': file,
    '/sites': list(site),
    '/sites/site1': site,
    '/sites/site1/drives': list(drive),
    '/sites/site1/lists': list({ id: 'list1', displayName: 'Launches' }),
    '/sites/site1/lists/list1/items': list(item),
    '/sites/site1/lists/list1/items/1': item
  })[path];
}

export async function simulator() {
  const token = randomUUID();
  const day = new Date().toISOString().slice(0, 10);
  const server = createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer ' + token || !req.url.startsWith('/v1.0/')) {
      res.writeHead(403).end();
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    const path = url.pathname.slice('/v1.0'.length);
    if (!(req.method === 'GET' || (req.method === 'POST' && path === '/me/calendar/getSchedule'))) {
      res.writeHead(403).end();
      return;
    }
    const result = sample(path, url.searchParams, day);
    if (!result) {
      res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        error: { code: 'NoFixture', message: 'No sample for this request. Try the Harbor starter.' }
      }));
    } else if (Buffer.isBuffer(result)) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(result);
    } else if (typeof result === 'string') {
      res.writeHead(200, { 'Content-Type': 'text/vtt' }).end(result);
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { token, url: 'http://127.0.0.1:' + server.address().port, close: () => server.close() };
}
