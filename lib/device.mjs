import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { SetupError } from './config.mjs';

export function validateDeviceCode(code) {
  if (typeof code !== 'string' || !/^[A-Z0-9-]{4,24}$/i.test(code)) throw new SetupError('Unexpected device sign-in response.');
  return code;
}

// A device code must never pass through the MCP client, including form prompts.
// Serve one local browser tab. Use a random path and never put the code in the URL.
export async function devicePage(code, signal, open) {
  signal.throwIfAborted();
  validateDeviceCode(code);
  const path = '/' + randomUUID();
  const nonce = randomUUID();
  let shown = false;
  const server = createServer((req, res) => {
    if (shown || req.method !== 'GET' || req.url !== path || req.headers.host !== '127.0.0.1:' + server.address().port) {
      res.writeHead(404).end();
      return;
    }
    shown = true;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'nonce-" + nonce + "'; script-src 'nonce-" + nonce + "'"
    });
    res.end(`<!doctype html><meta charset="utf-8"><title>Microsoft 365 · Device sign-in</title>
<style nonce="${nonce}">
body{font:17px/1.55 system-ui;margin:12vh auto;max-width:30em;padding:1.5em;color:#202743}
small{font-weight:650;color:#4540be}h1{font-size:1.8rem;line-height:1.2}
code{display:block;letter-spacing:.13em;font-size:2rem;padding:.7em;background:#f1f3fc;text-align:center;user-select:all;border-radius:12px}
a{display:block;background:#3834bd;border-radius:9px;color:white;text-decoration:none;padding:.75em;text-align:center}
</style><small>Hermes / Microsoft 365</small><h1>Finish signing in</h1>
<p>Copy this code. Enter it only at Microsoft if you started this sign-in in Hermes. Never share it in chat.</p>
<code>${code}</code><p>After signing in, return to Hermes to confirm the account.</p>
<a href="https://www.microsoft.com/devicelogin" rel="noreferrer">Continue to Microsoft →</a>
<script nonce="${nonce}">function clearCode(){document.querySelector('code').textContent='Code hidden'}
addEventListener('pagehide',clearCode);setTimeout(clearCode,165000)</script>`);
    server.close();
  });
  const close = () => { server.close(); server.closeAllConnections(); };
  signal.addEventListener('abort', close, { once: true });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal });
    signal.throwIfAborted();
    await open('http://127.0.0.1:' + server.address().port + path);
  } catch (error) {
    close();
    throw error;
  }
}
