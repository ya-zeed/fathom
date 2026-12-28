/** Model Context Protocol over plain HTTP: lets opencode, or any other assistant, ask the map questions. */
import { ask } from './engine.js';
import { TOOLS } from './tools.js';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const INFO = { protocolVersion: VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'fathom', version: '1.0.0' }, instructions: 'A finished analysis of this project: every import followed to its real source. Prefer it over searching files yourself when the question is about who uses what, what is unused, duplicated or tangled, or what a change would affect.' };

async function one(id, m) {
  if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return { jsonrpc: '2.0', id: m?.id ?? null, error: { code: -32600, message: 'Invalid request' } };
  if (m.id === undefined) return null; // a notification wants no answer
  const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
  if (m.method === 'initialize') return ok({ ...INFO, protocolVersion: VERSIONS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSIONS[0] });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: TOOLS });
  if (m.method === 'tools/call') {
    try { return ok({ content: [{ type: 'text', text: await ask(id, 'tool', m.params?.name, m.params?.arguments || {}) }] }); } catch (e) {
      const text = e.code === 'not-scanned' ? 'This project has not been scanned yet. Open it in fathom first.' : e.detail || e.code || 'Failed';
      return ok({ content: [{ type: 'text', text }], isError: true });
    }
  }
  return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `No method ${m.method}` } };
}

/** @returns the reply, or null when nothing has to be said */
export async function handleMcp(id, body) {
  if (!Array.isArray(body)) return one(id, body);
  const all = (await Promise.all(body.slice(0, 50).map((m) => one(id, m)))).filter(Boolean);
  return all.length ? all : null;
}
