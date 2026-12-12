import { mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './upstream.mjs';
import { starter } from './config.mjs';

export const script = fileURLToPath(new URL('../bin/server.mjs', import.meta.url));

export async function demo() {
  const dir = mkdtempSync(join(tmpdir(), 'm365-briefing-'));
  let client;
  try {
    client = await connect(script, [], { HERMES_HOME: dir }, dir);
    const { tools } = await client.listTools();
    if (tools.map(t => t.name).sort().join() !== [...starter().tools, 'setup-preview'].sort().join()) {
      throw new Error('Unexpected starter tools.');
    }
    async function read(name, args) {
      const result = await client.callTool({ name, arguments: args });
      if (result.isError) throw new Error(result.content[0].text);
      return JSON.parse(result.content[0].text);
    }
    const day = new Date().toISOString().slice(0, 10);
    const mail = await read('list-mail-messages', { top: 2 });
    const first = await read('get-mail-message', { messageId: mail.value[0].id });
    const agenda = await read('get-calendar-view', { startDateTime: day + 'T00:00:00Z', endDateTime: day + 'T23:59:59Z' });
    const meeting = agenda.value[0];
    return [
      'Harbor · Offline morning brief',
      '',
      first.subject,
      first.body.content,
      '',
      meeting.start.dateTime.slice(11, 16) + ' UTC · ' + meeting.subject,
      mail.value[1].bodyPreview,
      '',
      'Next step · Review the blue cover and reply to ' + first.from.emailAddress.name + '.',
      '3 MCP reads · Synthetic data · Nothing sent'
    ].join('\n');
  } finally {
    if (client) await client.close();
    rmdirSync(dir);
  }
}
