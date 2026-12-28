/** Talk to the opencode server on the user's own computer. It may read the project and ask the map; it may not change anything. */
import dns from 'node:dns/promises';
import { config } from './config.js';
import { HARMLESS, SECRET } from './grep.js';
import { fail } from './util.js';

// The address opencode answers at. When something else already sits on 4096, the next port is tried as well.
let base = config.opencodeUrl;
const places = () => [config.opencodeUrl, ...(/:4096$/.test(config.opencodeUrl) ? [config.opencodeUrl.replace(/6$/, '7')] : [])];
// The oldest version we have seen keep a session read-only. Older ones are refused rather than trusted.
const OLDEST = [1, 1, 65];
const tooOld = (v) => { const n = /^(\d+)\.(\d+)\.(\d+)/.exec(v || ''); if (!n || /^0\.0\.0-/.test(v)) return false; for (let i = 0; i < 3; i++) if (Number(n[i + 1]) !== OLDEST[i]) return Number(n[i + 1]) < OLDEST[i]; return false; };

const headers = () => ({ 'content-type': 'application/json', ...(config.opencodePassword ? { authorization: `Basic ${Buffer.from(`opencode:${config.opencodePassword}`).toString('base64')}` } : {}) });

async function call(method, path, body, { signal, ms = 15_000 } = {}) {
  let res;
  try { res = await fetch(base + path, { method, headers: headers(), body: body === undefined ? undefined : JSON.stringify(body), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms) }); } catch (e) {
    if (signal?.aborted) throw e;
    throw fail(502, e.name === 'TimeoutError' ? 'opencode-busy' : 'opencode-off', base);
  }
  if (res.status === 401) throw fail(502, 'opencode-password');
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { throw stranger(res, text); }
  if (!res.ok) throw fail(502, 'opencode-error', data?.data?.message || data?.message || data?.name || `HTTP ${res.status}`);
  return data;
}
/** What answered instead: early versions of opencode send their web page for anything they do not know. */
function stranger(res, text = '') {
  const title = /<title[^>]*>([^<]{1,80})/i.exec(text)?.[1].trim();
  if (/opencode/i.test(title || '')) return fail(502, 'opencode-old');
  return fail(502, 'opencode-other', [base, `HTTP ${res.status}`, title || text.replace(/\s+/g, ' ').trim().slice(0, 80)].filter(Boolean).join('  ·  '));
}
const at = (dir) => `?directory=${encodeURIComponent(dir)}`;

/** Is it there, and which models can it use? */
/** On Linux a container reaches the computer through Docker's own network, where opencode does not listen unless told to. */
async function bridge() {
  if (new URL(config.opencodeUrl).hostname !== 'host.docker.internal') return undefined;
  const { address } = await dns.lookup('host.docker.internal', 4).catch(() => ({}));
  return /^172\.(1[6-9]|2\d|3[01])\./.test(address || '') ? address : undefined;
}
export async function status() {
  let first;
  for (const url of places()) {
    base = url;
    const s = await statusAt();
    if (s.ok) return s;
    // Report the first address, unless only the second one had something to say or is still getting ready.
    if (!first || (first.error === 'opencode-off' && s.error !== 'opencode-off') || s.error === 'opencode-busy') first = s;
  }
  base = first.url;
  return { ...first, listen: await bridge() };
}
async function healthOf() {
  let odd;
  try {
    const h = await call('GET', '/global/health', undefined, { ms: 3000 });
    if (h?.healthy) return h;
  } catch (e) { if (!['opencode-other', 'opencode-old', 'opencode-error'].includes(e.code)) throw e; odd = e; }
  // Version two answers everything it does not know with its web page, so ask at its own address before judging that page.
  if (await call('GET', '/api/health', undefined, { ms: 3000 }).then((h) => h?.healthy === true, (e) => e.code === 'opencode-password')) throw fail(502, 'opencode-two');
  if (await isOpencode()) throw fail(502, 'opencode-old');
  throw odd?.code === 'opencode-other' || odd?.code === 'opencode-old' ? odd : fail(502, 'opencode-other', base);
}
const isOpencode = () => call('GET', '/config/providers', undefined, { ms: 8000 }).then((p) => Array.isArray(p?.providers), () => false);
async function statusAt() {
  try {
    const health = await healthOf();
    if (tooOld(health.version)) throw fail(502, 'opencode-old', health.version);
    const { providers = [], default: first = {} } = await call('GET', '/config/providers', undefined, { ms: 20_000 });
    const models = providers.flatMap((p) => Object.values(p.models || {}).filter((m) => m.capabilities?.toolcall !== false && m.tool_call !== false).map((m) => ({ id: `${p.id}/${m.id}`, name: m.name || m.id, provider: p.name || p.id })));
    const main = await call('GET', '/config').then((c) => c?.model).catch(() => null);
    return { ok: true, url: base, version: health.version, models, model: models.some((m) => m.id === main) ? main : null, defaults: Object.entries(first).map(([p, m]) => `${p}/${m}`) };
  } catch (e) { return { ok: false, url: base, error: e.code || 'opencode-error', detail: e.detail }; }
}

const may = (permission, action = 'allow', pattern = '*') => ({ permission, pattern, action });
/**
 * Later rules win: nothing is allowed except looking, and secrets stay unread. They also outrank the user's own settings.
 * The built-in grep stays off because it prints lines of .env files; fathom_grep takes its place.
 * Do not send a `tools` list with the prompt: opencode turns it into rules that replace these, and .env opens up again.
 */
const RULES = [may('*', 'deny'), ...['read', 'glob', 'list', 'lsp', 'todowrite', 'todoread', 'fathom_*'].map((p) => may(p)), ...SECRET.map((s) => may('read', 'deny', s.startsWith('*') ? s : `*${s}`)), ...HARMLESS.map((s) => may('read', 'allow', `*${s}`))];
const system = (project, lang, brief) => [
  `You answer questions about the code project "${project.name}" for its owner, inside a tool called fathom that has already mapped it.`,
  'You can only read. You cannot edit files or run commands, so never say that you changed something; show the change or the command instead.',
  'The fathom_* tools hold a finished analysis that follows every import to its real source. Use them first for who uses what, what is unused, duplicated or tangled, and what a change would affect. To search text use fathom_grep. Read the source itself before you explain what code does or before you call something safe to delete.',
  'An unused file can still be loaded in a way no import shows (a config, a string, another project). Say how sure you are and what you checked.',
  'Write file names as `path/to/file.ts:12` so they become links. Be brief: the answer first, then the evidence. No headings for short answers.',
  lang === 'ar' ? 'Answer in casual Saudi Arabic, the way a colleague talks. Keep code, file names and technical terms in English.' : 'Answer in plain English.',
  brief && `Summary of the analysis:\n${brief}`,
].filter(Boolean).join('\n\n');

/**
 * Ask one question and pass on what happens until the answer is complete.
 * @param emit called with { type: 'session'|'text'|'think'|'tool'|'error'|'done', … }
 */
export async function question({ project, text, session, model, lang, brief, signal }, emit) {
  const dir = at(project.full), [providerID, ...rest] = (model || '').split('/'), modelID = rest.join('/');
  const chosen = providerID && modelID ? { providerID, modelID } : undefined;
  let mapped = false;
  try {
    const all = await call('POST', `/mcp${dir}`, { name: 'fathom', config: { type: 'remote', url: `${config.selfUrl}/mcp/${project.id}`, enabled: true, oauth: false, timeout: 60_000 } }, { signal, ms: 30_000 });
    mapped = all?.fathom?.status === 'connected';
  } catch (e) { if (e.code !== 'opencode-error') throw e; }
  if (session && !(await call('GET', `/session/${encodeURIComponent(session)}${dir}`, undefined, { signal }).catch((e) => { if (e.code === 'opencode-error') return null; throw e; }))) session = null;
  if (!session) session = (await call('POST', `/session${dir}`, { title: `fathom: ${text.slice(0, 60)}`, permission: RULES }, { signal })).id;
  emit({ type: 'session', session, mapped });

  // Listen first, then ask, so that the first words are not missed.
  const stop = new AbortController(), quit = () => stop.abort();
  signal?.addEventListener('abort', quit);
  let finished = false;
  try {
    const events = await fetch(`${base}/event${dir}`, { headers: headers(), signal: stop.signal });
    if (!events.ok || !events.body) throw fail(502, 'opencode-error', `HTTP ${events.status}`);
    await call('POST', `/session/${session}/prompt_async${dir}`, { model: chosen, system: system(project, lang, brief), parts: [{ type: 'text', text }] }, { signal });
    const kinds = new Map(), mine = new Set(), sent = new Map();
    let busy = false;
    const word = (id, delta) => { if (delta) { sent.set(id, (sent.get(id) || 0) + delta.length); emit({ type: kinds.get(id) === 'reasoning' ? 'think' : 'text', id, delta }); } };
    for await (const { type, properties: p } of parse(events.body)) {
      const sid = p?.sessionID || p?.info?.sessionID || p?.part?.sessionID;
      if (sid !== session) continue;
      if (type === 'message.updated') { if (p.info.role === 'assistant') { mine.add(p.info.id); busy = true; if (p.info.error && p.info.error.name !== 'MessageAbortedError') emit({ type: 'error', detail: p.info.error.data?.message || p.info.error.name }); } } else if (type === 'message.part.updated') {
        const part = p.part;
        if (!mine.has(part.messageID)) continue;
        kinds.set(part.id, part.type);
        if (part.type === 'text' || part.type === 'reasoning') word(part.id, (part.text || '').slice(sent.get(part.id) || 0));
        else if (part.type === 'tool') emit({ type: 'tool', id: part.callID || part.id, name: part.tool, state: part.state?.status, input: brief1(part.state?.input), error: part.state?.status === 'error' ? String(part.state.error).slice(0, 300) : undefined });
      } else if (type === 'message.part.delta') { if (mine.has(p.messageID) && p.field === 'text') word(p.partID, p.delta); } else if (type === 'permission.asked') { await call('POST', `/permission/${encodeURIComponent(p.id)}/reply${dir}`, { reply: 'reject', message: 'Not allowed here. Carry on without it.' }).catch(() => {}); } else if (type === 'session.status') busy ||= p.status?.type === 'busy';
      else if (type === 'session.error') { if (p.error?.name !== 'MessageAbortedError') emit({ type: 'error', detail: p.error?.data?.message || p.error?.name }); busy = true; } else if (type === 'session.idle' && busy) { finished = true; break; }
    }
    if (!finished && !signal?.aborted) throw fail(502, 'opencode-off', base);
    emit({ type: 'done' });
  } finally {
    signal?.removeEventListener('abort', quit);
    stop.abort();
    if (!finished) await call('POST', `/session/${session}/abort${dir}`, {}).catch(() => {});
  }
}

const brief1 = (input) => (input && typeof input === 'object' ? Object.values(input).filter((v) => typeof v === 'string' || typeof v === 'number').join(' ').slice(0, 160) : '');

/** Server-sent events, one JSON object each. */
export async function* parse(body) {
  const dec = new TextDecoder();
  let rest = '';
  for await (const chunk of body) {
    rest += dec.decode(chunk, { stream: true });
    const blocks = rest.split(/\r?\n\r?\n/);
    rest = blocks.pop();
    for (const b of blocks) {
      const data = b.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
      if (data) try { const e = JSON.parse(data); yield e.payload || e; } catch { /* not ours */ }
    }
  }
}
