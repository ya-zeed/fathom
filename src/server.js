import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { addProjects, browse, hostPath, pickedProjects, readKeep, readLast, removeProject, writeKeep, writeLast } from './library.js';
import { ask, forget, isReady, jobOf, startScan } from './engine.js';
import { handleMcp } from './mcp.js';
import { question, status } from './opencode.js';
import { fail } from './util.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const HEADERS = {
  'content-security-policy': "default-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin',
};

async function projectById(id) {
  const p = (await pickedProjects()).find((x) => x.id === id);
  if (!p) throw fail(404, 'project-not-found');
  if (p.error) throw fail(422, p.error, p.full);
  return p;
}
/** Resolves once the scan has begun, so that whoever asks next is told it is running. */
const scan = async (project) => { const keep = await readKeep(project.id); startScan(project, keep, (last) => writeLast(project.id, last)); };
const text = (q, name, max = 1000) => (q.get(name) || '').slice(0, max);
const about = (method, args) => async ({ id }, query) => ask(id, method, ...args(query));

const routes = {
  'GET /api/projects': async () => ({
    root: hostPath('.'),
    projects: await Promise.all((await pickedProjects()).map(async ({ dir: _, ...p }) => ({ ...p, scanning: jobOf(p.id).state === 'running', ready: isReady(p.id), last: await readLast(p.id) }))),
  }),
  'POST /api/projects': async (_p, _q, body) => addProjects(body.path, body.split === true),
  'POST /api/projects/:id/remove': async ({ id }) => { await removeProject(id); forget(id); return { ok: true }; },
  'GET /api/folders': async (_p, q) => browse(q.get('path') || '.'),
  'POST /api/projects/:id/scan': async ({ id }) => { await scan(await projectById(id)); return { state: 'running' }; },
  'GET /api/projects/:id/scan': async ({ id }) => jobOf(id),
  'POST /api/projects/:id/keep': async ({ id }, _q, body) => { const p = await projectById(id), keep = await writeKeep(id, body); await scan(p); return { keep }; },
  'GET /api/projects/:id/report': about('report', () => []),
  'GET /api/projects/:id/map': about('map', (q) => [text(q, 'at')]),
  'GET /api/projects/:id/place': about('place', (q) => [text(q, 'key')]),
  'GET /api/projects/:id/edge': about('edge', (q) => [text(q, 'a'), text(q, 'b')]),
  'GET /api/projects/:id/trace': about('trace', (q) => [text(q, 'a'), text(q, 'b')]),
  'GET /api/projects/:id/search': about('search', (q) => [text(q, 'q', 200)]),
  'GET /api/projects/:id/modules': about('moduleRows', () => []),
  'GET /api/projects/:id/clean': about('clean', () => []),
  'GET /api/projects/:id/dupes': about('dupes', (q) => [{ tests: q.get('tests') === '1' }]),
  'GET /api/projects/:id/knots': about('knots', () => []),
  'GET /api/projects/:id/packages': about('packs', () => []),
  'GET /api/projects/:id/source': about('source', (q) => [text(q, 'p'), Number(q.get('from')) || 1, Number(q.get('to')) || undefined]),
  'GET /api/ai': async () => status(),
};

const compile = (pattern) => new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[a-f0-9]{12})')}$`);
const compiled = Object.entries(routes).map(([k, fn]) => { const [method, pattern] = k.split(' '); return { method, fn, re: compile(pattern) }; });
const ASK = compile('/api/projects/:id/ask'), MCP = compile('/mcp/:id'), FILE = compile('/api/projects/:id/report.md');

const OWN = new Set(['localhost', '127.0.0.1', '[::1]', new URL(config.selfUrl).hostname]);
/** Reject requests from other sites (CSRF) and names that merely resolve to this machine (DNS rebinding). */
function guard(req, isData) {
  const host = (req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
  if (!OWN.has(host)) throw fail(403, 'bad-host');
  // The page itself holds no data and may be opened from a link anywhere; only the data behind it is private.
  if (!isData) return;
  const site = req.headers['sec-fetch-site'];
  if (site && !['same-origin', 'none'].includes(site)) throw fail(403, 'cross-site');
  if (req.method === 'POST' && !(req.headers['content-type'] || '').startsWith('application/json')) throw fail(415, 'json-only');
}

async function readBody(req) {
  let size = 0;
  const parts = [];
  for await (const c of req) {
    if ((size += c.length) > 500_000) throw fail(413, 'too-large');
    parts.push(c);
  }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(parts)) || {}; } catch { throw fail(400, 'bad-json'); }
}

async function serveStatic(pathname, res) {
  const file = path.join(PUBLIC, path.normalize(pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(PUBLIC + path.sep)) throw fail(404, 'not-found');
  const data = await fs.readFile(file).catch(() => { throw fail(404, 'not-found'); });
  res.writeHead(200, { ...HEADERS, 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': file.includes('fonts') ? 'max-age=604800' : 'no-cache' });
  res.end(data);
}

/** One line of JSON per event, while the answer is being written. */
async function answer(id, body, res) {
  const project = await projectById(id);
  if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 20_000) throw fail(400, 'no-question');
  const brief = await ask(id, 'tool', 'overview', {});
  const gone = new AbortController();
  res.on('close', () => { if (!res.writableEnded) gone.abort(); });
  const emit = (e) => {
    if (!res.headersSent) res.writeHead(200, { ...HEADERS, 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
    if (!res.destroyed) res.write(`${JSON.stringify(e)}\n`);
  };
  try {
    await question({ project, text: body.text, session: typeof body.session === 'string' ? body.session : null, model: typeof body.model === 'string' ? body.model : null, lang: body.lang === 'en' ? 'en' : 'ar', brief: brief.slice(0, 6000), signal: gone.signal }, emit);
  } catch (e) {
    if (gone.signal.aborted) return;
    if (!res.headersSent) throw e;
    if (!e.status) console.error(e);
    emit({ type: 'error', code: e.code, detail: e.detail || e.message });
  }
  res.end();
}

export const server = http.createServer(async (req, res) => {
  const json = (code, body) => { res.writeHead(code, { ...HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  try {
    const url = new URL(req.url, 'http://localhost'), at = url.pathname;
    if (at === '/health') return json(200, { ok: true });
    const isApi = at.startsWith('/api/'), mcp = MCP.exec(at);
    guard(req, isApi || Boolean(mcp));
    if (mcp) {
      if (req.method !== 'POST') { res.writeHead(405, { ...HEADERS, allow: 'POST' }); return res.end(); }
      const reply = await handleMcp(mcp.groups.id, await readBody(req));
      if (reply) return json(200, reply);
      res.writeHead(202, HEADERS); return res.end();
    }
    if (!isApi) return await serveStatic(decodeURIComponent(at), res);
    const q = ASK.exec(at), f = FILE.exec(at);
    if (q && req.method === 'POST') return await answer(q.groups.id, await readBody(req), res);
    if (f && req.method === 'GET') {
      const md = await ask(f.groups.id, 'markdown', url.searchParams.get('lang') === 'en' ? 'en' : 'ar');
      res.writeHead(200, { ...HEADERS, 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': 'attachment; filename="fathom-report.md"', 'cache-control': 'no-store' });
      return res.end(md);
    }
    for (const r of compiled) {
      const m = r.method === req.method && r.re.exec(at);
      if (m) return json(200, await r.fn(m.groups || {}, url.searchParams, req.method === 'POST' ? await readBody(req) : {}));
    }
    throw fail(404, 'not-found');
  } catch (e) {
    // Expected failures carry a status; anything else is a bug.
    const known = e.status && e.code;
    if (!known) console.error(e);
    if (res.headersSent) return res.end();
    json(known ? e.status : 500, { error: e.code || 'internal', detail: e.detail || (known ? null : e.message) });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.requestTimeout = 0;
  server.listen(config.port, config.host, () => console.log(`fathom is ready: http://localhost:${config.port}  (folder: ${hostPath('.')})`));
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(0));
}
