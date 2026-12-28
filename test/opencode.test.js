import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

let answer = () => null;
const fake = http.createServer((req, res) => { const a = answer(req.url); if (a === 'hang') return; const [code, type, body] = a || [404, 'text/plain', '']; res.writeHead(code, { 'content-type': type }).end(body); });
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
process.env.OPENCODE_URL = `http://127.0.0.1:${fake.address().port}`;
const { status } = await import('../src/opencode.js');
test.after(() => { fake.close(); fake.closeAllConnections(); });
const json = (v) => [200, 'application/json', JSON.stringify(v)];
const providers = { providers: [{ id: 'p', models: { m: { id: 'm' } } }] };

test('an opencode from before the health check is called old, not a stranger', async () => {
  answer = (u) => (u === '/config/providers' ? json(providers) : [200, 'text/html', '<title>OpenCode</title>']);
  assert.equal((await status()).error, 'opencode-old');
  answer = (u) => (u === '/config/providers' ? json(providers) : [200, 'text/html', '<html></html>']);
  assert.equal((await status()).error, 'opencode-old');
});
test('a version that ignores the read-only rules is refused, later and unreleased ones are not', async () => {
  let version;
  answer = (u) => ({ '/global/health': json({ healthy: true, version }), '/config/providers': json(providers), '/config': json({}) })[u];
  for (const [v, ok] of [['1.0.224', false], ['0.15.31', false], ['1.1.64', false], ['1.1.65', true], ['1.19.6', true], ['2.0.0', true], ['0.0.0-dev-202611170722', true], ['local', true]]) { version = v; assert.equal((await status()).ok, ok, v); }
});
test('version two is named', async () => {
  answer = (u) => (u === '/api/health' ? [401, 'application/json', '{}'] : null);
  assert.equal((await status()).error, 'opencode-two');
  // As released: a web page for every unknown address, with or without a password.
  for (const health of [[401, 'application/json', '{}'], json({ healthy: true })]) for (const page of ['<!-- the <title> tags. -->', '<title>OpenCode</title>']) { answer = (u) => (u === '/api/health' ? health : [200, 'text/html', page]); assert.equal((await status()).error, 'opencode-two'); }
});
test('a real stranger is described', async () => {
  answer = () => [200, 'text/html', '<title>My shop</title>'];
  const s = await status();
  assert.equal(s.error, 'opencode-other');
  assert.match(s.detail, /HTTP 200.*My shop/);
});
test('one that is still starting is called busy, not missing', async () => {
  answer = () => 'hang';
  assert.equal((await status()).error, 'opencode-busy');
});
