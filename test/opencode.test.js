import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as oc from '../public/opencode.js';

/* A stand-in for opencode. `answer` returns [status, body] or a page of HTML for addresses it does not know. */
let answer, seen, stream, password;
const page = '<!doctype html><title>OpenCode</title>';
const server = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const url = new URL(req.url, 'http://x'), key = `${req.method} ${url.pathname}`;
  seen.push({ key, query: Object.fromEntries(url.searchParams), body: body && JSON.parse(body) });
  if (/\/event$/.test(url.pathname)) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.flushHeaders(); stream = res; return; }
  if (password && req.headers.authorization !== `Basic ${btoa(`opencode:${password}`)}` && key !== 'GET /global/health') { res.writeHead(401, { 'content-type': 'application/json' }).end('{}'); return; }
  const a = answer(key, url);
  if (a === undefined) { res.writeHead(200, { 'content-type': 'text/html' }).end(page); return; }
  res.writeHead(a === null ? 204 : 200, { 'content-type': 'application/json' }).end(a === null ? '' : JSON.stringify(a));
});
await new Promise((r) => server.listen(0, r));
oc.settings.port = String(server.address().port);
after(() => { server.close(); server.closeAllConnections(); });
beforeEach(() => { seen = []; password = ''; oc.settings.password = ''; });

const brief = { name: 'shop', dir: '/me/shop', text: 'Unused: 3 files', secret: ['.env', '.env.*', '*.pem'], harmless: ['.env.example'] };
const say = (e) => stream.write(`data: ${JSON.stringify(e)}\n\n`);
const ask = async (more = {}) => { const events = []; await oc.question({ brief, mcp: 'http://127.0.0.1:7171/mcp/abc', text: 'hi', session: null, model: 'p/m', lang: 'en', ...more }, (e) => events.push(e)); await new Promise((r) => setTimeout(r, 50)); return events; };
const text = (events) => events.filter((e) => e.type === 'text').map((e) => e.delta).join('');
/** What the rules say about one action, the way opencode reads them: the last match wins. */
const verdict = (list, action, resource) => list.map((r) => ({ a: r.action && r.effect ? r.action : r.permission, p: r.resource ?? r.pattern, e: r.effect ?? r.action })).findLast((r) => [[r.a, action], [r.p, resource]].every(([p, v]) => new RegExp(`^${p.replace(/[.]/g, '\\.').replace(/\*/g, '.*')}$`).test(v))).e;
function readOnly(list) {
  for (const a of ['bash', 'shell', 'edit', 'write', 'task', 'subagent', 'webfetch', 'grep', 'execute', 'other_tool', 'external_directory']) assert.equal(verdict(list, a, 'x'), 'deny', a);
  for (const f of ['.env', 'api/.env', '/me/shop/.env.local', 'keys/a.pem']) assert.equal(verdict(list, 'read', f), 'deny', f);
  for (const f of ['src/a.ts', '.env.example', 'api/.env.example']) assert.equal(verdict(list, 'read', f), 'allow', f);
  assert.equal(verdict(list, 'fathom_who_uses', 'x'), 'allow');
}

const one = (key) => {
  if (key === 'GET /global/health') return { healthy: true, version: '1.19.6' };
  if (key === 'POST /mcp') return { fathom: { status: 'connected' } };
  if (key === 'POST /session') return { id: 'ses_1' };
  if (key === 'GET /config') return { model: 'p/m' };
  if (key === 'GET /config/providers') return { providers: [{ id: 'p', name: 'P', models: { m: { id: 'm', name: 'M' }, blind: { id: 'blind', capabilities: { toolcall: false } } } }] };
  if (key === 'GET /file') return [{ name: 'src' }];
  if (key.endsWith('/prompt_async')) {
    const s = 'ses_1';
    setImmediate(() => {
      say({ type: 'message.updated', properties: { info: { id: 'other', role: 'assistant', sessionID: 'ses_2' } } });
      say({ type: 'message.updated', properties: { info: { id: 'm1', role: 'assistant', sessionID: s } } });
      say({ type: 'permission.asked', properties: { id: 'per_1', sessionID: s } });
      say({ type: 'message.part.updated', properties: { part: { id: 't', messageID: 'm1', sessionID: s, type: 'tool', callID: 'c', tool: 'fathom_unused', state: { status: 'completed', input: { kind: 'files' } } } } });
      say({ type: 'message.part.updated', properties: { part: { id: 'x', messageID: 'm1', sessionID: s, type: 'text', text: 'he' } } });
      say({ type: 'message.part.delta', properties: { sessionID: s, messageID: 'm1', partID: 'x', field: 'text', delta: 'llo' } });
      say({ type: 'message.part.updated', properties: { part: { id: 'x', messageID: 'm1', sessionID: s, type: 'text', text: 'hello' } } });
      say({ type: 'session.idle', properties: { sessionID: s } });
    });
    return null;
  }
  return key.startsWith('POST') ? true : undefined;
};
let ending = { type: 'session.execution.succeeded', data: { sessionID: 'ses_9' } }, pending = 1;
const two = (key) => {
  if (key === 'GET /api/info') return { version: '2.6.7' };
  if (key === 'GET /api/mcp') return { data: [{ name: 'fathom', status: { status: pending-- > 0 ? 'pending' : 'connected' } }] };
  if (key === 'POST /api/session') return { data: { id: 'ses_9' } };
  if (key === 'GET /api/session/ses_9') return { data: { id: 'ses_9' } };
  if (key === 'GET /api/model') return { data: [{ id: 'm', providerID: 'p', name: 'M', enabled: true, status: 'active', capabilities: { tools: true } }, { id: 'off', providerID: 'p', name: 'Off', enabled: false }] };
  if (key === 'GET /api/model/default') return { data: { id: 'm', providerID: 'p' } };
  if (key === 'GET /api/fs/list') return { data: [{ path: 'src/', type: 'directory' }] };
  if (key.endsWith('/prompt')) {
    const d = { sessionID: 'ses_9', assistantMessageID: 'm1' };
    setImmediate(() => {
      say({ type: 'session.text.delta', data: { ...d, sessionID: 'ses_other', ordinal: 0, delta: 'no' } });
      say({ type: 'permission.asked', data: { ...d, id: 'per_2' } });
      say({ type: 'session.tool.input.started', data: { ...d, id: 'c', name: 'fathom_unused' } });
      say({ type: 'session.tool.called', data: { ...d, id: 'c', input: { kind: 'files' } } });
      say({ type: 'session.tool.success', data: { ...d, id: 'c' } });
      for (const delta of ['hel', 'lo']) say({ type: 'session.text.delta', data: { ...d, ordinal: 0, delta } });
      say(ending);
    });
    return { data: {} };
  }
  return /^(PUT|POST)/.test(key) ? null : undefined;
};

test('opencode 1: found, asked, answered', async () => {
  answer = one;
  assert.equal((await oc.health()).version, '1.19.6');
  assert.deepEqual(await oc.models('/me/shop'), { current: 'p/m', groups: [{ name: 'P', models: [{ id: 'p/m', name: 'M' }] }] });
  assert.equal(await oc.sees('/me/shop', 'src'), true);
  const events = await ask();
  assert.deepEqual(events[0], { type: 'session', session: 'ses_1', mapped: true });
  assert.equal(text(events), 'hello');
  assert.equal(events.at(-1).type, 'done');
  readOnly(seen.find((r) => r.key === 'POST /session').body.permission);
  const { body, query } = seen.find((r) => r.key.endsWith('/prompt_async'));
  assert.equal(body.tools, undefined); // it would replace the rules above
  assert.match(body.system, /Unused: 3 files/);
  assert.equal(query.directory, '/me/shop');
  assert.equal(seen.find((r) => r.key === 'POST /permission/per_1/reply').body.reply, 'reject');
});
test('opencode 2: found behind its web page, asked, answered', async () => {
  answer = two;
  assert.equal((await oc.health()).version, '2.6.7');
  assert.deepEqual(await oc.models('/me/shop'), { current: 'p/m', groups: [{ name: 'p', models: [{ id: 'p/m', name: 'M' }] }] });
  assert.equal(await oc.sees('/me/shop', 'src'), true);
  assert.equal(await oc.sees('/me/shop', 'lib'), false);
  const events = await ask();
  assert.deepEqual(events[0], { type: 'session', session: 'ses_9', mapped: true });
  assert.equal(text(events), 'hello');
  assert.deepEqual(events.filter((e) => e.type === 'tool').at(-1), { type: 'tool', id: 'c', name: 'fathom_unused', state: 'completed', input: 'files' });
  const made = seen.find((r) => r.key === 'POST /api/session').body;
  readOnly(made.permissions);
  assert.deepEqual([made.location, made.model], [{ directory: '/me/shop' }, { providerID: 'p', id: 'm' }]);
  assert.equal(seen.find((r) => r.key === 'PUT /api/experimental/mcp/fathom').body.config.codemode, false);
  assert.match(seen.find((r) => /instructions/.test(r.key)).body.value, /Unused: 3 files/);
  assert.equal(seen.find((r) => r.key === 'POST /api/session/ses_9/permission/per_2/reply').body.decision, 'reject');
});
test('opencode 2: a second question stays in the chat, and a failing model says why', async () => {
  answer = two;
  await oc.health(); seen = [];
  ending = { type: 'session.execution.failed', data: { sessionID: 'ses_9', error: { message: 'no credit' } } };
  const events = await ask({ session: 'ses_9' });
  assert.ok(!seen.some((r) => r.key === 'POST /api/session'));
  assert.ok(seen.some((r) => r.key === 'POST /api/session/ses_9/model'));
  assert.deepEqual(events.find((e) => e.type === 'error'), { type: 'error', code: 'model-error', detail: 'no credit' });
});
test('stopping tells opencode to stop', async () => {
  answer = (key) => (key.endsWith('/prompt') ? { data: {} } : two(key));
  await oc.health();
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  await assert.rejects(ask({ signal: stop.signal }));
  assert.ok(seen.some((r) => r.key === 'POST /api/session/ses_9/interrupt'));
});
test('a wrong password, an old version and a stranger are told apart', async () => {
  answer = two; password = 'right';
  await assert.rejects(oc.health(), { code: 'opencode-password' });
  oc.settings.password = 'right';
  assert.equal((await oc.health()).version, '2.6.7');
  password = '';
  answer = (key) => (key === 'GET /global/health' ? { healthy: true, version: '1.0.224' } : undefined);
  await assert.rejects(oc.health(), { code: 'opencode-version', detail: '1.0.224' });
  answer = () => undefined;
  await assert.rejects(oc.health(), { code: 'opencode-version' });
});
test('the password is found in whatever was pasted, and the start command carries ours', () => {
  for (const t of ['abc123', ' server password abc123 ', 'OPENCODE_SERVER_PASSWORD=abc123 opencode serve', "$env:OPENCODE_SERVER_PASSWORD='abc123'; opencode serve"]) assert.equal(oc.passwordIn(t), 'abc123', t);
  assert.match(oc.startCommand('C:/code/shop'), /^\$env:/);
  assert.match(oc.startCommand('/home/me/shop'), /^OPENCODE_SERVER_PASSWORD=/);
  assert.match(oc.startCommand(), new RegExp(`${oc.settings.password}.*opencode serve`));
});
