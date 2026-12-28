/**
 * Talks to the opencode server on this computer (`opencode serve`) straight from the page: opencode accepts
 * pages on localhost by default, so there is nothing to configure and nothing for Docker to reach.
 * It may read the project and ask the map. It may not change anything, run anything, or open files with secrets.
 */
const kept = new Map(); // for private windows, where nothing can be stored
const store = (k, v) => {
  if (v !== undefined) kept.set(k, v);
  try { if (v === undefined) return localStorage.getItem(k) ?? kept.get(k); if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { return kept.get(k); }
  return v;
};
/** Made once and kept in this browser, so that the command to copy already carries a password the page knows. */
const own = () => store('opencode-own') || store('opencode-own', [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join(''));
export const settings = {
  get port() { return store('opencode-port') || '4096'; }, set port(v) { store('opencode-port', v); },
  get password() { return store('opencode-password') || own(); }, set password(v) { store('opencode-password', v); },
  get model() { return store('opencode-model') || ''; }, set model(v) { store('opencode-model', v); },
};
/**
 * opencode 2 always has a password; both generations read it from this variable. The project's path tells which
 * terminal it goes into: a browser on Windows may well be looking at a project inside WSL.
 */
export function startCommand(dir = '') {
  const port = settings.port === '4096' ? '' : ` --port ${settings.port}`;
  return /^[a-z]:/i.test(dir) ? `$env:OPENCODE_SERVER_PASSWORD='${own()}'; opencode serve${port}` : `OPENCODE_SERVER_PASSWORD=${own()} opencode serve${port}`;
}
/** People paste what they have: the password alone, the line the terminal shows, or a whole start command. */
export const passwordIn = (text) => /OPENCODE_SERVER_PASSWORD\s*=\s*['"]?([^\s'";]+)/.exec(text)?.[1] || text.trim().replace(/^server password:?\s+/i, '');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (code, detail) => Object.assign(new Error(code), { code, detail });
const at = (path) => new URL(`http://localhost:${settings.port}${path}`);
const auth = () => ({ authorization: `Basic ${btoa(`opencode:${settings.password}`)}` });

let generation = 1; // opencode 1 and 2 have different APIs; health() finds out which one answers
const v2 = () => generation === 2;

export async function call(method, path, { dir, body, query = {}, timeout = 30_000, signal } = {}) {
  const url = at(path);
  if (dir) url.searchParams.set(v2() ? 'location[directory]' : 'directory', dir);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  let res, text;
  try {
    const late = AbortSignal.timeout(timeout);
    res = await fetch(url, { method, headers: { ...auth(), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body), signal: signal ? AbortSignal.any([signal, late]) : late });
    text = await res.text();
  } catch (e) {
    if (signal?.aborted) throw e;
    throw fail(e.name === 'TimeoutError' ? 'opencode-busy' : 'opencode-off', e.message);
  }
  if (res.status === 401) throw fail('opencode-password');
  let data = null;
  // Unknown addresses are answered with a web page, which must not pass for an answer.
  try { data = text ? JSON.parse(text) : null; } catch { throw fail('opencode-version', `${method} ${path}`); }
  if (!res.ok) throw fail('opencode-error', data?.data?.message || data?.message || data?.name || text.slice(0, 300) || `HTTP ${res.status}`);
  return data;
}

export async function health() {
  try { return await hello(); } catch (e) {
    // A pasted password is gone once opencode restarts; the one in our own command may fit again.
    if (e.code !== 'opencode-password' || !store('opencode-password')) throw e;
    settings.password = '';
    return hello();
  }
}
async function hello() {
  try { return await version(); } catch (e) {
    if (e.code !== 'opencode-off') throw e;
    // opencode 1 refuses a wrong password in a way the browser reports as nobody there. Knock without looking.
    const there = await fetch(at('/global/health'), { mode: 'no-cors', signal: AbortSignal.timeout(3000) }).then(() => true, () => false);
    throw there ? fail('opencode-password') : e;
  }
}
// The oldest version we have seen keep a session read-only. Older ones are refused rather than trusted.
const OLDEST = [1, 1, 65];
function tooOld(v) {
  const n = /^(\d+)\.(\d+)\.(\d+)/.exec(v);
  if (!n || v.startsWith('0.0.0-')) return false; // built from source
  for (let i = 0; i < 3; i++) if (Number(n[i + 1]) !== OLDEST[i]) return Number(n[i + 1]) < OLDEST[i];
  return false;
}
async function version() {
  const one = await call('GET', '/global/health', { timeout: 4000 }).catch((e) => { if (['opencode-version', 'opencode-error'].includes(e.code)) return null; throw e; });
  if (one?.version) { if (tooOld(one.version)) throw fail('opencode-version', one.version); generation = 1; return { version: one.version }; }
  const two = await call('GET', '/api/info', { timeout: 4000 });
  if (!two?.version) throw fail('opencode-version', `localhost:${settings.port}`);
  generation = 2;
  return { version: two.version };
}

/** opencode has to see the same folder as we do, under the path it has on this computer. */
export async function sees(dir, entry) {
  try {
    const list = v2() ? (await call('GET', '/api/fs/list', { dir })).data.map((f) => f.path.replace(/\/$/, '')) : (await call('GET', '/file', { dir, query: { path: '.' } })).map((f) => f.name);
    return list.includes(entry);
  } catch (e) { if (e.code === 'opencode-error') return false; throw e; }
}
const sorted = (groups) => groups.filter((g) => g.models.length).map((g) => ({ ...g, models: g.models.sort((a, b) => a.name.localeCompare(b.name)) }));
export async function models(dir) {
  if (!v2()) {
    const [config, all] = await Promise.all([call('GET', '/config', { dir }), call('GET', '/config/providers', { dir })]);
    return { current: config.model || '', groups: sorted(all.providers.map((p) => ({ name: p.name || p.id, models: Object.values(p.models || {}).filter((m) => m.capabilities?.toolcall !== false && m.tool_call !== false).map((m) => ({ id: `${p.id}/${m.id}`, name: String(m.name || m.id) })) }))) };
  }
  // Providers load after the first question about a folder, so an empty list is asked for again.
  let list = [];
  for (let i = 0; i < 8 && !list.length; i++) {
    if (i) await wait(700);
    list = (await call('GET', '/api/model', { dir })).data.filter((m) => m.enabled && m.status !== 'deprecated' && (m.type || 'chat') === 'chat' && m.capabilities?.tools !== false);
  }
  const { data: main } = await call('GET', '/api/model/default', { dir });
  return { current: main ? `${main.providerID}/${main.id}` : '', groups: sorted([...Map.groupBy(list, (m) => m.providerID)].map(([name, ms]) => ({ name, models: ms.map((m) => ({ id: `${m.providerID}/${m.id}`, name: String(m.name || m.id) })) }))) };
}

/* ---------- asking ---------- */
/**
 * Later rules win: nothing is allowed except looking, and secrets stay unread. They also outrank the user's own settings.
 * The built-in search stays off because it prints lines of .env files; fathom_grep takes its place.
 * Do not send a `tools` list with a prompt to opencode 1: it turns that into rules that replace these, and .env opens up again.
 */
export const rules = ({ secret, harmless }) => [
  ['*', '*', 'deny'], ...['read', 'glob', 'list', 'todowrite', 'todoread', 'fathom_*'].map((p) => [p, '*', 'allow']),
  ['external_directory', '*', 'deny'], ...secret.map((s) => ['read', s.startsWith('*') ? s : `*${s}`, 'deny']), ...harmless.map((s) => ['read', `*${s}`, 'allow']),
];
const rules1 = (b) => rules(b).map(([permission, pattern, action]) => ({ permission, pattern, action }));
const rules2 = (b) => rules(b).map(([action, resource, effect]) => ({ action, resource, effect }));

const system = (brief, lang) => [
  `You answer questions about the code project "${brief.name}" for its owner, inside a tool called fathom that has already mapped it.`,
  'You can only read. You cannot edit files or run commands, so never say that you changed something; show the change or the command instead.',
  'The fathom_* tools hold a finished analysis that follows every import to its real source. Use them first for who uses what, what is unused, duplicated or tangled, and what a change would affect. To search text use fathom_grep. Read the source itself before you explain what code does or before you call something safe to delete.',
  'An unused file can still be loaded in a way no import shows (a config, a string, another project). Say how sure you are and what you checked.',
  'Write file names as `path/to/file.ts:12` so they become links. Be brief: the answer first, then the evidence. No headings for short answers.',
  lang === 'ar' ? 'Answer in casual Saudi Arabic, the way a colleague talks. Keep code, file names and technical terms in English.' : 'Answer in plain English.',
  `Summary of the analysis:\n${brief.text}`,
].join('\n\n');

const ref = (model) => { const i = (model || '').indexOf('/'); return i > 0 ? { providerID: model.slice(0, i), id: model.slice(i + 1) } : null; };
const words = (input) => (input && typeof input === 'object' ? Object.values(input).filter((v) => typeof v === 'string' || typeof v === 'number').join(' ').slice(0, 160) : '');

/** Give opencode the map to ask. It runs on this computer, so it reaches fathom where this page does. */
async function share(dir, url, signal) {
  if (!v2()) { const all = await call('POST', '/mcp', { dir, signal, body: { name: 'fathom', config: { type: 'remote', url, enabled: true, oauth: false, timeout: 60_000 } } }); return all?.fathom?.status === 'connected'; }
  // Without `codemode: false` the tools would hide behind one that runs code, which stays off.
  await call('PUT', '/api/experimental/mcp/fathom', { dir, signal, body: { config: { type: 'remote', url, oauth: false, codemode: false } } });
  for (let i = 0; i < 25; i++) {
    const { status } = (await call('GET', '/api/mcp', { dir, signal })).data.find((s) => s.name === 'fathom') || {};
    if (status?.status !== 'pending') return status?.status === 'connected';
    await wait(300);
  }
  return false;
}

/** Server-sent events, one JSON object each. */
export async function* parse(body) {
  const reader = body.getReader(), dec = new TextDecoder();
  for (let rest = ''; ;) {
    const { value, done } = await reader.read();
    if (done) return;
    const blocks = (rest + dec.decode(value, { stream: true })).split(/\r?\n\r?\n/);
    rest = blocks.pop();
    for (const b of blocks) {
      const data = b.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
      if (data) try { const e = JSON.parse(data); yield e.payload || e; } catch { /* not ours */ }
    }
  }
}

/**
 * Ask one question and pass on what happens until the answer is complete.
 * @param brief what fathom's server says about the project: { name, dir, text, secret, harmless }
 * @param emit called with { type: 'session'|'text'|'tool'|'retry'|'error'|'done', … }
 */
export async function question({ brief, mcp, text, session, model, lang, signal }, emit) {
  const { dir } = brief, two = v2(), chosen = ref(model), root = two ? '/api/session' : '/session';
  let mapped = false;
  try { mapped = await share(dir, mcp, signal); } catch (e) { if (e.code !== 'opencode-error') throw e; }
  if (session) try { await call('GET', `${root}/${session}`, { dir: two ? undefined : dir, signal }); } catch (e) { if (!['opencode-error', 'opencode-version'].includes(e.code)) throw e; session = null; }
  const title = `fathom: ${text.slice(0, 60)}`;
  if (!session) session = two ? (await call('POST', root, { signal, body: { title, location: { directory: dir }, permissions: rules2(brief), ...(chosen && { model: chosen }) } })).data.id : (await call('POST', root, { dir, signal, body: { title, permission: rules1(brief) } })).id;
  else if (two && chosen) await call('POST', `${root}/${session}/model`, { signal, body: { model: chosen } });
  if (two) await call('PUT', `/api/experimental/session/${session}/instructions/entries/fathom`, { signal, body: { value: system(brief, lang) } });
  emit({ type: 'session', session, mapped });

  // Listen first, then ask, so that the first words are not missed.
  const stop = new AbortController(), quit = () => stop.abort(), url = at(two ? '/api/event' : '/event');
  if (!two) url.searchParams.set('directory', dir);
  signal?.addEventListener('abort', quit);
  let finished = false;
  try {
    const events = await fetch(url, { headers: auth(), signal: stop.signal }).catch((e) => { if (signal?.aborted) throw e; throw fail('opencode-off', e.message); });
    if (!events.ok || !events.body) throw fail('opencode-error', `HTTP ${events.status}`);
    if (two) await call('POST', `${root}/${session}/prompt`, { signal, body: { text } });
    else await call('POST', `${root}/${session}/prompt_async`, { dir, signal, body: { system: system(brief, lang), parts: [{ type: 'text', text }], ...(chosen && { model: { providerID: chosen.providerID, modelID: chosen.id } }) } });
    const read = two ? listen2(session, emit) : listen1(session, dir, emit);
    try { for await (const e of parse(events.body)) if (read(e)) { finished = true; break; } } catch (e) { if (signal?.aborted) throw e; }
    if (!finished) { signal?.throwIfAborted(); throw fail('opencode-off', 'the connection ended'); }
    emit({ type: 'done' });
  } finally {
    signal?.removeEventListener('abort', quit);
    stop.abort();
    if (!finished) await call('POST', two ? `${root}/${session}/interrupt` : `${root}/${session}/abort`, { dir: two ? undefined : dir }).catch(() => {});
  }
}
const NO = 'Not allowed here. Carry on without it.';

/** Both return a function that takes one event and says whether the answer is complete. */
function listen1(session, dir, emit) {
  const kinds = new Map(), mine = new Set(), sent = new Map();
  let busy = false;
  const word = (id, delta) => { if (!delta) return; sent.set(id, (sent.get(id) || 0) + delta.length); if (kinds.get(id) === 'text') emit({ type: 'text', id, delta }); };
  return ({ type, properties: p }) => {
    if ((p?.sessionID || p?.info?.sessionID || p?.part?.sessionID) !== session) return false;
    if (type === 'message.updated' && p.info.role === 'assistant') {
      mine.add(p.info.id); busy = true;
      if (p.info.error && p.info.error.name !== 'MessageAbortedError') emit({ type: 'error', code: 'model-error', detail: p.info.error.data?.message || p.info.error.name });
    } else if (type === 'message.part.updated' && mine.has(p.part.messageID)) {
      const { part } = p;
      kinds.set(part.id, part.type);
      if (part.type === 'text' || part.type === 'reasoning') word(part.id, (part.text || '').slice(sent.get(part.id) || 0));
      else if (part.type === 'tool') emit({ type: 'tool', id: part.callID || part.id, name: part.tool, state: part.state?.status, input: words(part.state?.input) });
    } else if (type === 'message.part.delta' && mine.has(p.messageID) && p.field === 'text') word(p.partID, p.delta);
    else if (type === 'permission.asked') call('POST', `/permission/${p.id}/reply`, { dir, body: { reply: 'reject', message: NO } }).catch(() => {});
    else if (type === 'session.status') { busy ||= p.status?.type === 'busy'; if (p.status?.type === 'retry') emit({ type: 'retry', detail: p.status.message }); } else if (type === 'session.error') {
      busy = true;
      if (p.error?.name !== 'MessageAbortedError') emit({ type: 'error', code: 'model-error', detail: p.error?.data?.message || p.error?.name });
    }
    return type === 'session.idle' && busy;
  };
}
function listen2(session, emit) {
  const tools = new Map();
  const tool = (id, change) => { const t = { ...tools.get(id), ...change }; tools.set(id, t); emit({ type: 'tool', id, name: t.name, state: t.state, input: t.input || '' }); };
  return ({ type, data: d }) => {
    if (d?.sessionID !== session) return false;
    if (type === 'session.text.delta') emit({ type: 'text', id: `${d.assistantMessageID}/${d.ordinal}`, delta: d.delta });
    else if (type === 'session.tool.input.started') tools.set(d.id, { name: d.name });
    else if (type === 'session.tool.called') tool(d.id, { state: 'running', input: words(d.input) });
    else if (type === 'session.tool.success') tool(d.id, { state: 'completed' });
    else if (type === 'session.tool.failed') tool(d.id, { state: 'error' });
    else if (type === 'session.retry.scheduled') emit({ type: 'retry', detail: d.error?.message });
    else if (type === 'permission.asked') call('POST', `/api/session/${session}/permission/${d.id}/reply`, { body: { decision: 'reject', message: NO } }).catch(() => {});
    else if (type === 'session.execution.failed') { emit({ type: 'error', code: 'model-error', detail: d.error?.message }); return true; }
    return type === 'session.execution.succeeded' || type === 'session.execution.interrupted';
  };
}
