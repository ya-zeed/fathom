import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'fathom-server-')));
const root = path.join(tmp, 'projects');
const write = async (f, v) => { await fs.mkdir(path.dirname(path.join(root, f)), { recursive: true }); await fs.writeFile(path.join(root, f), v); };
await write('one/package.json', '{"name":"one","scripts":{"start":"node main.js"}}');
await write('one/main.js', "import { a } from './a.js';\na();\n");
await write('one/a.js', 'export const a = () => 1;\n');
await write('one/lost.js', 'export const lost = 1;\n');
await fs.writeFile(path.join(tmp, 'secret.js'), 'secret');
await write('one/.env', 'TOKEN=hush\n');
await write('one/.env.example', 'TOKEN=\n');
await write('one/notes.md', 'the token goes in .env\naaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!\n');

Object.assign(process.env, { PROJECTS_ROOT: root, DATA_DIR: path.join(tmp, 'data') });
delete process.env.PROJECTS_HOST;

const { server } = await import('../src/server.js');
const { forget } = await import('../src/engine.js');
let port, id;
const call = (p, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ port, host: '127.0.0.1', path: p, method, headers: { host: `localhost:${port}`, ...headers } }, (res) => { let s = ''; res.on('data', (c) => { s += c; }).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: s, json: () => JSON.parse(s) })); });
  req.on('error', reject); req.end(body);
});
const post = (p, body) => call(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const scanned = async () => { for (let i = 0; i < 200; i++) { const j = (await call(`/api/projects/${id}/scan`)).json(); if (j.state !== 'running') return j; await new Promise((r) => setTimeout(r, 25)); } throw new Error('scan never ended'); };

before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', () => { port = server.address().port; r(); }));
  await post('/api/projects', { path: path.join(root, 'one') });
  id = (await call('/api/projects')).json().projects[0].id;
  assert.equal((await call(`/api/projects/${id}/report`)).status, 409);
  await post(`/api/projects/${id}/scan`, {});
  assert.equal((await scanned()).state, 'done');
});
after(async () => { forget(id); server.close(); server.closeAllConnections(); await fs.rm(tmp, { recursive: true, force: true }); });

test('a scan answers every page', async () => {
  for (const p of ['report', 'map', 'modules', 'clean', 'dupes', 'knots', 'packages', 'report.md', 'place?key=f:a.js', 'search?q=lost', 'source?p=a.js']) assert.equal((await call(`/api/projects/${id}/${p}`)).status, 200, p);
  assert.deepEqual((await call(`/api/projects/${id}/clean`)).json().files.map((f) => f.p), ['lost.js']);
});
test('files outside the project cannot be read', async () => {
  for (const p of ['../../secret.js', '/etc/passwd', '../two/x.js', 'package.json/../../../secret.js']) assert.equal((await call(`/api/projects/${id}/source?p=${encodeURIComponent(p)}`)).status, 404, p);
  assert.equal((await call('/..%2f..%2fpackage.json')).status, 404);
  for (const p of ['..', '/etc']) assert.equal((await post('/api/projects', { path: p })).status, 400, p);
});
test('other sites cannot reach the data', async () => {
  assert.equal((await call('/api/projects', { headers: { host: 'evil.test' } })).status, 403);
  assert.equal((await call('/api/projects', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await call(`/mcp/${id}`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
  assert.match((await call('/')).headers['content-security-policy'], /default-src 'self'; connect-src 'self' http:\/\/localhost:\*/);
});
test('marking a file as used clears it, and undo brings it back', async () => {
  const dead = async () => { await scanned(); return (await call(`/api/projects/${id}/clean`)).json().files.map((f) => f.p); };
  assert.deepEqual((await post(`/api/projects/${id}/keep`, { add: ['lost.js'] })).json().keep, ['lost.js']);
  assert.deepEqual(await dead(), []);
  await post(`/api/projects/${id}/keep`, { remove: ['lost.js'] });
  assert.deepEqual(await dead(), ['lost.js']);
});
test('marking a second file while scanning is not lost', async () => {
  await Promise.all([post(`/api/projects/${id}/scan`, {}), post(`/api/projects/${id}/keep`, { add: ['lost.js'] })]);
  await scanned();
  assert.deepEqual((await call(`/api/projects/${id}/clean`)).json().files, []);
});
test('MCP: an assistant can list the tools and use them', async () => {
  const rpc = async (method, params) => (await post(`/mcp/${id}`, { jsonrpc: '2.0', id: 1, method, params })).json();
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
  assert.ok((await rpc('tools/list')).result.tools.some((t) => t.name === 'who_uses'));
  assert.match((await rpc('tools/call', { name: 'who_uses', arguments: { path: 'a.js' } })).result.content[0].text, /main\.js/);
  assert.equal((await rpc('tools/call', { name: 'inspect', arguments: { path: 'nope.js' } })).result.isError, true);
  assert.equal((await rpc('nope')).error.code, -32601);
});
test('text search leaves secrets out and cannot be made to hang', async () => {
  const find = async (args) => (await post(`/mcp/${id}`, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'grep', arguments: args } })).json().result.content[0].text;
  const all = await find({ pattern: 'token' });
  assert.match(all, /\.env\.example:1/); assert.match(all, /notes\.md:1/); assert.doesNotMatch(all, /hush/);
  assert.doesNotMatch(await find({ pattern: 'hush', under: '.env' }), /hush/);
  assert.match(await find({ pattern: 'a(' }), /main\.js:2/);
  assert.match(await find({ pattern: '^(a+)+$' }), /Stopped/);
});
test('the page learns what opencode has to know: the real path, the summary, and which files hold secrets', async () => {
  const b = (await call(`/api/projects/${id}/brief`)).json();
  assert.equal(b.dir, path.join(root, 'one'));
  assert.ok((await fs.readdir(b.dir)).includes(b.entry) && !b.entry.startsWith('.'));
  assert.match(b.text, /Unused: \d+ files/);
  assert.ok(b.secret.includes('.env') && b.harmless.includes('.env.example'));
});
