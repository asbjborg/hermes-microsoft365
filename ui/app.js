const id = key => document.getElementById(key);
const presetButtons = document.querySelectorAll('[data-preset]');
const icons = {
  Outlook: 'mail', 'Shared mail': 'shared', Calendar: 'calendar', Teams: 'chat',
  Planner: 'tasks', OneDrive: 'cloud', SharePoint: 'site'
};
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
let state;
let selected;
let groups;

function node(tag, ...children) {
  const element = document.createElement(tag);
  element.append(...children);
  return element;
}

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add(name);
  return svg;
}

async function request(path, data) {
  const options = { headers: { 'X-M365-Setup': location.hash.slice(1) } };
  if (data !== undefined) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(data);
  }
  const response = await fetch('/api/' + path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function toolRow(tool) {
  const check = node('input');
  check.type = 'checkbox';
  check.value = tool.name;
  check.addEventListener('change', () => {
    if (check.checked) selected.add(tool.name);
    else selected.delete(tool.name);
    update();
  });
  const description = node('span', tool.label);
  if (tool.note) description.append(node('small', tool.note));
  description.append(node('code', [tool.name, ...tool.scopes].join(' · ')));
  const risk = node('span', tool.risk);
  risk.className = 'tag ' + tool.risk;
  const label = node('label', check, description, risk);
  label.className = 'tool';
  const keywords = [tool.label, tool.name, tool.service, tool.risk, ...tool.scopes].join(' ').toLowerCase();
  return { check, label, keywords, tool };
}

function serviceGroup([service, tools]) {
  const count = node('span');
  const summary = node('summary', icon(icons[service]), node('strong', service), count, icon('next'));
  const rows = tools.map(toolRow);
  const reads = tools.filter(tool => tool.risk === 'read');
  const allReads = node('input');
  allReads.type = 'checkbox';
  allReads.addEventListener('change', () => {
    for (const tool of reads) {
      if (allReads.checked) selected.add(tool.name);
      else selected.delete(tool.name);
    }
    update();
  });
  const bulk = node('label', allReads, 'All ' + service + ' reads');
  bulk.className = 'bulk';
  const details = node('details', summary, bulk, ...rows.map(row => row.label));
  details.className = 'group';
  return { details, rows, count, bulk, allReads, reads };
}

function filter() {
  const query = id('find').value.trim().toLowerCase();
  for (const group of groups) {
    for (const row of group.rows) row.label.hidden = !row.keywords.includes(query);
    group.details.hidden = group.rows.every(row => row.label.hidden);
    group.details.open = Boolean(query) && !group.details.hidden;
    group.bulk.hidden = Boolean(query) || !group.reads.length;
  }
  id('empty').hidden = groups.some(group => !group.details.hidden);
}

function preset(name) {
  if (name === 'empty') return [];
  return state.catalog.filter(tool => name === 'starter' ? tool.starter : tool.risk === 'read')
    .map(tool => tool.name);
}

function restore(config) {
  document.querySelector('input[name=mode][value=' + config.mode + ']').checked = true;
  id('client').value = config.client;
  id('tenantId').value = config.tenantId;
  id('clientId').value = config.clientId;
  id('find').value = '';
  selected = new Set(config.tools);
  filter();
  update();
}

function getConfig() {
  const mode = document.querySelector('input[name=mode]:checked').value;
  const client = id('client').value;
  const custom = client === 'custom';
  return {
    mode, client,
    tenantId: custom ? id('tenantId').value.trim() : '',
    clientId: custom ? id('clientId').value.trim() : '',
    tools: state.catalog.filter(tool => selected.has(tool.name)).map(tool => tool.name)
  };
}

function permissions(tools) {
  const scopes = new Set(tools.flatMap(tool => tool.scopes));
  const covered = new Map();
  for (const [higher, lower] of Object.entries(state.hierarchy)) {
    if (!scopes.has(higher)) continue;
    for (const scope of lower) {
      scopes.delete(scope);
      covered.set(scope, higher);
    }
  }
  const active = new Set([...id('permissions').querySelectorAll('details[open]')].map(item => item.dataset.scope));
  const list = [...scopes].sort().map(scope => {
    const uses = tools.filter(tool => tool.scopes.some(s => s === scope || covered.get(s) === scope));
    const entry = node('details', node('summary', icon('next'), node('code', scope)),
      node('ul', ...uses.map(tool => node('li', tool.label))));
    entry.dataset.scope = scope;
    entry.open = active.has(scope);
    return entry;
  });
  id('permissions').replaceChildren(...list);
  id('scopeInfo').hidden = !list.length;
  const changes = ['write', 'send', 'delete'].flatMap(risk => {
    const count = tools.filter(tool => tool.risk === risk).length;
    return count ? [count + ' ' + risk + (count === 1 ? '' : 's')] : [];
  });
  id('count').textContent = tools.length === 1 ? '1 tool' : tools.length + ' tools';
  id('impact').textContent = !tools.length ? 'Select at least one tool.' :
    changes.length ? 'Selected actions · ' + changes.join(' · ') : 'Read-only tools. Open a permission to see which tools use it.';
  id('approval').hidden = !changes.length;
  id('admin').hidden = !scopes.has('ChannelMessage.Read.All') && !scopes.has('OnlineMeetingTranscript.Read.All');
}

function update() {
  const config = getConfig();
  const live = config.mode === 'live';
  const custom = config.client === 'custom';
  const dirty = Object.keys(config).some(key => key === 'tools'
    ? selected.size !== state.config.tools.length || state.config.tools.some(name => !selected.has(name))
    : config[key] !== state.config[key]);
  id('live').hidden = !live && !custom;
  id('issue').hidden = !state.diagnostics.some(check => check.status === 'error');
  id('demoInfo').hidden = live;
  id('ids').hidden = !custom;
  id('builtin').hidden = custom;
  id('revert').disabled = !dirty;
  id('error').hidden = true;
  id('next').hidden = true;
  id('save').disabled = !selected.size;
  id('status').textContent = dirty ? 'Unsaved changes' : 'Preferences stay on this device.';
  id('review').textContent = 'Review ' + (selected.size === 1 ? '1 tool' : selected.size + ' tools');
  for (const button of presetButtons) {
    const tools = preset(button.dataset.preset);
    button.setAttribute('aria-pressed', tools.length === selected.size && tools.every(name => selected.has(name)));
  }
  for (const { count, rows, reads, allReads } of groups) {
    const enabled = rows.filter(row => selected.has(row.tool.name)).length;
    count.textContent = enabled + ' / ' + rows.length;
    count.title = enabled + ' of ' + rows.length + ' tools selected';
    count.classList.toggle('on', enabled > 0);
    for (const row of rows) row.check.checked = selected.has(row.tool.name);
    const readCount = reads.filter(tool => selected.has(tool.name)).length;
    allReads.indeterminate = readCount > 0 && readCount < reads.length;
    allReads.checked = readCount === reads.length;
  }
  permissions(state.catalog.filter(tool => selected.has(tool.name)));
}

function showDiagnostics() {
  id('version').textContent = 'Plugin ' + state.version + ' · Saved settings';
  id('checks').replaceChildren(...state.diagnostics.map(({ label, status, detail }) => {
    const badge = node('span', status);
    badge.className = 'tag ' + status;
    return node('div', badge, node('div', node('strong', label), node('p', detail)));
  }));
  id('diagnostics').showModal();
}

async function showBriefing() {
  id('sample').textContent = 'Preparing the offline briefing…';
  id('demo').disabled = true;
  id('briefing').showModal();
  try {
    const result = await request('demo', {});
    id('sample').textContent = result.text;
  } catch (error) {
    id('sample').textContent = error.message + ' Check Diagnostics or run npm run demo in the plugin directory.';
  } finally {
    id('demo').disabled = false;
  }
}

async function save() {
  const config = getConfig();
  if (config.client === 'custom') {
    for (const key of ['tenantId', 'clientId']) {
      if (guid.test(config[key])) continue;
      id('error').textContent = 'Check both IDs. Use the GUID format xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.';
      id('error').hidden = false;
      id(key).focus();
      return;
    }
  }
  id('setup').inert = true;
  id('status').textContent = 'Saving…';
  id('error').hidden = true;
  id('next').hidden = true;
  try {
    state = await request('save', { config, revision: state.revision });
    restore(state.config);
    id('status').textContent = 'Preferences saved on this device.';
    id('login').hidden = state.config.mode !== 'live';
    id('prompt').hidden = !preset('starter').every(name => selected.has(name));
    id('next').hidden = false;
  } catch (error) {
    id('error').textContent = error.message;
    id('error').hidden = false;
    id('status').textContent = 'Save not confirmed. Reload to check the latest settings.';
  } finally {
    id('setup').inert = false;
    id('save').focus({ preventScroll: true });
    document.querySelector('.actions').scrollIntoView({ block: 'nearest' });
  }
}

async function init() {
  state = await request('state');
  groups = Object.entries(Object.groupBy(state.catalog, tool => tool.service)).map(serviceGroup);
  id('services').replaceChildren(...groups.map(group => group.details));
  restore(state.config);
  for (const button of presetButtons) {
    button.addEventListener('click', () => {
      selected = new Set(preset(button.dataset.preset));
      id('find').value = '';
      filter();
      update();
    });
  }
  for (const input of document.querySelectorAll('#preview input, #client')) {
    input.addEventListener('input', update);
  }
  id('advanced').addEventListener('change', () => id('services').classList.toggle('advanced', id('advanced').checked));
  id('find').addEventListener('input', filter);
  id('review').addEventListener('click', () => {
    id('preview').focus();
    id('preview').scrollIntoView();
  });
  id('demo').addEventListener('click', showBriefing);
  id('health').addEventListener('click', showDiagnostics);
  id('health').disabled = false;
  id('save').addEventListener('click', save);
  id('revert').addEventListener('click', () => restore(state.config));
  id('reset').addEventListener('click', () => {
    restore({ mode: 'demo', client: 'builtin', tenantId: '', clientId: '', tools: preset('starter') });
    id('diagnostics').close();
    id('save').focus();
  });
  for (const button of document.querySelectorAll('.close')) {
    button.addEventListener('click', () => button.closest('dialog').close());
  }
  id('setup').hidden = false;
  id('loading').hidden = true;
}

init().catch(error => {
  id('loading').hidden = true;
  id('loadError').textContent = error.message + ' Run npm run doctor and reopen setup from the plugin directory.';
  id('loadError').hidden = false;
});
