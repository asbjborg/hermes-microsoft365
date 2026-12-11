import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { saveSettings, SetupError } from './config.mjs';
import { state } from './status.mjs';
import { demo } from './demo.mjs';

const pages = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']]
]);

async function body(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 32768) throw new SetupError('Request too large.');
    chunks.push(chunk);
  }
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new SetupError('Invalid request.');
  return value;
}

export async function setup(dir) {
  const key = randomBytes(32).toString('hex');
  let sample;
  let expiry;
  const server = createServer({ requestTimeout: 15000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'");
    function json(code, data) {
      res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    }
    try {
      if (req.headers.host !== host) return json(403, { error: 'Invalid host.' });
      if (req.method === 'GET' && pages.has(req.url)) {
        const [file, type] = pages.get(req.url);
        const data = readFileSync(new URL('../ui/' + file, import.meta.url));
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(data);
        return;
      }
      if (req.headers['x-m365-setup'] !== key) return json(403, { error: 'Reopen the setup link from your terminal.' });
      expiry.refresh();
      if (req.method === 'GET' && req.url === '/api/state') return json(200, state(dir));
      if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') {
        return json(403, { error: 'Use the local setup page.' });
      }
      const data = await body(req);
      if (req.url === '/api/save') {
        saveSettings(dir, data.config, data.revision);
        return json(200, state(dir));
      }
      if (req.url === '/api/demo') {
        if (!sample) sample = demo().finally(() => { sample = undefined; });
        return json(200, { text: await sample });
      }
      json(404, { error: 'Unknown action.' });
    } catch (error) {
      if (error instanceof SetupError) return json(400, { error: error.message });
      if (error instanceof SyntaxError) return json(400, { error: 'Invalid JSON.' });
      json(500, { error: 'Local operation failed. Run npm run doctor and check profile access.' });
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = '127.0.0.1:' + server.address().port;
  const origin = 'http://' + host;
  expiry = setTimeout(() => server.close(), 30 * 60 * 1000);
  server.on('close', () => clearTimeout(expiry));
  return { url: origin + '/#' + key, close: () => server.close() };
}
