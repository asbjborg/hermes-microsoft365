// Optional. Install Playwright separately and run node --test tests/ui.browser.mjs.
// Set M365_TEST_BROWSER=msedge to use installed Edge. Playwright creates a temporary profile.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { catalog, hierarchy, readSettings, scopes, starter, validate, version } from '../lib/config.mjs';
import { setup } from '../lib/setup.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');

test('real loopback setup, saved settings and synthetic MCP briefing', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'm365-browser-'));
  const settings = join(dir, 'settings.json');
  t.after(() => {
    if (existsSync(settings)) unlinkSync(settings);
    rmdirSync(dir);
  });
  const server = await setup(dir);
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: process.env.M365_TEST_BROWSER, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const origin = new URL(server.url).origin;
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(server.url);
  await page.locator('#setup').waitFor();
  if (process.env.M365_UI_SCREENSHOT) await page.screenshot({ path: process.env.M365_UI_SCREENSHOT });
  await page.locator('#demo').click();
  await page.getByText('Harbor · Offline morning brief').waitFor();
  assert.match(await page.locator('#sample').textContent(), /3 MCP reads/);
  assert.equal(existsSync(settings), false);
  await page.keyboard.press('Escape');
  await page.locator('#find').fill('free/busy');
  await page.locator('[value=get-schedule]').check();
  await page.locator('#save').click();
  await page.locator('#next').waitFor();
  const { config } = readSettings(dir);
  assert.equal(config.mode, 'demo');
  assert.deepEqual(config.tools, [...starter().tools, 'get-schedule']);
  await page.reload();
  await page.locator('#setup').waitFor();
  assert.equal(await page.locator('.tool input:checked').count(), config.tools.length);
  await page.locator('#health').click();
  await page.getByText('Saved on this device.', { exact: true }).waitFor();
});

test('configure tools, preview permissions, save, recover and run a sample', async t => {
  const browser = await chromium.launch({ channel: process.env.M365_TEST_BROWSER, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const diagnostics = [{ label: 'Settings', status: 'ok', detail: 'Starter tools ready.' }];
  const state = { catalog, config: starter(), diagnostics, hierarchy, version, revision: 'new' };
  let conflict = false;
  await page.route('**/*', route => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    assert.equal(origin, 'https://setup.invalid');
    if (['/index.html', '/style.css', '/app.js'].includes(pathname)) {
      return route.fulfill({
        path: fileURLToPath(new URL('../ui' + pathname, import.meta.url)),
        headers: { 'Content-Security-Policy': "default-src 'self'" }
      });
    }
    assert.equal(request.headers()['x-m365-setup'], 'ui-test');
    if (pathname === '/api/state') return route.fulfill({ json: state });
    assert.equal(request.method(), 'POST');
    assert.equal(request.headers()['content-type'], 'application/json');
    if (pathname === '/api/demo') return route.fulfill({ json: { text: 'Offline sample <strong>safe</strong>' } });
    assert.equal(pathname, '/api/save');
    const { config, revision } = request.postDataJSON();
    assert.equal(revision, state.revision);
    if (conflict) return route.fulfill({ status: 409, json: { error: 'Reload settings.' } });
    state.config = validate(config);
    state.revision = 'saved';
    return route.fulfill({ json: state });
  });

  const select = selector => page.locator(selector);
  const preview = () => select('#permissions summary code').allTextContents();
  await page.goto('https://setup.invalid/index.html#ui-test');
  await select('#setup').waitFor();
  assert.deepEqual(await preview(), scopes(starter()));
  assert.equal(await select('.tool input:checked').count(), starter().tools.length);
  await select('#demo').click();
  await page.getByText('Offline sample <strong>safe</strong>').waitFor();
  assert.equal(await select('#sample strong').count(), 0);
  await page.keyboard.press('Escape');
  assert.equal(state.revision, 'new');

  await select('[data-preset=reads]').click();
  const reads = catalog.filter(tool => tool.risk === 'read').map(tool => tool.name);
  assert.deepEqual(await preview(), scopes({ tools: reads }));
  assert.deepEqual(await select('.tool input:checked').evaluateAll(nodes => nodes.map(n => n.value)), reads);
  assert.ok(await select('#admin').isVisible());
  await select('[data-preset=empty]').click();
  assert.ok(await select('#save').isDisabled());
  await select('#revert').click();
  await select('#find').fill('create-draft-email');
  await select('#advanced').check();
  assert.equal(await select('.tool:visible').count(), 1);
  assert.ok(await select('.tool:visible code').isVisible());
  await select('.tool:visible input').check();
  assert.ok(await select('#approval').isVisible());
  assert.deepEqual(await preview(), ['Calendars.Read', 'Mail.ReadWrite']);
  await page.getByText('Mail.ReadWrite', { exact: true }).click();
  assert.equal(await select('#permissions details[open] li').count(), 3);

  await select('[value=live]').check();
  await select('#client').selectOption('custom');
  await select('#save').click();
  assert.ok(await select('#error').isVisible());
  assert.equal(state.revision, 'new');
  await select('#tenantId').fill('11111111-1111-4111-8111-111111111111');
  await select('#clientId').fill('22222222-2222-4222-8222-222222222222');
  await select('#save').click();
  await select('#login').waitFor();
  assert.equal(state.config.client, 'custom');
  assert.equal(state.config.mode, 'live');
  assert.deepEqual(await preview(), scopes(state.config));
  await page.reload();
  await select('#clientId').waitFor();
  assert.equal(await select('#clientId').inputValue(), state.config.clientId);
  await select('[value=demo]').check();
  assert.equal(await select('#clientId').inputValue(), state.config.clientId);
  await select('#health').click();
  await select('#checks .ok').waitFor();
  await select('#reset').click();
  assert.equal(state.config.mode, 'live');
  await select('#save').click();
  await select('#next').waitFor();
  assert.deepEqual(state.config, starter());

  await page.setViewportSize({ width: 360, height: 760 });
  await select('#find').fill('transcript');
  assert.equal(await select('.group:visible').count(), 1);
  await select('.tool:visible input').first().check();
  assert.ok(await select('.review').isVisible());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await select('.review').click();
  assert.equal(new URL(page.url()).hash, '#ui-test');
  conflict = true;
  await select('#save').click();
  await page.getByText('Reload settings.', { exact: true }).waitFor();
  assert.deepEqual(state.config, starter());
  assert.deepEqual(errors, []);
});
