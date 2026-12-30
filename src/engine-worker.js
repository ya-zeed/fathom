import { parentPort } from 'node:worker_threads';
import fs from 'node:fs/promises';
import path from 'node:path';
import { analyze } from './analyze.js';
import { markdownReport } from './report.js';
import { callTool } from './tools.js';
import { grep } from './grep.js';
import { fail } from './util.js';

let model = null;
const OPEN = new Set(['report', 'map', 'place', 'edge', 'trace', 'search', 'moduleRows', 'clean', 'dupes', 'knots', 'packs', 'gates', 'route', 'part', 'decorator', 'incoming', 'outgoing', 'services']);

async function source(p, from = 1, to = from + 60) {
  const i = model.id(p), root = await fs.realpath(model.project.root), full = await fs.realpath(path.join(root, model.code[i]));
  if (!full.startsWith(root + path.sep)) throw fail(404, 'file-not-found', p);
  const lines = (await fs.readFile(full, 'utf8')).split(/\r?\n/);
  const a = Math.max(1, from | 0), b = Math.min(lines.length, Math.max(a, to | 0), a + 399);
  return { p, from: a, to: b, total: lines.length, text: lines.slice(a - 1, b).map((l) => (l.length > 400 ? `${l.slice(0, 400)}…` : l)) };
}

const run = async (method, args) => {
  if (method === 'scan') {
    const [project, keep] = args;
    let last = 0;
    model = null; // free the old picture before drawing the new one
    model = await analyze(project, (p) => { const now = Date.now(); if (p.step !== 'read' || now - last > 150) { last = now; parentPort.postMessage({ progress: p }); } }, keep);
    return { at: model.at, took: model.took, total: model.total };
  }
  if (!model) throw fail(409, 'not-scanned');
  if (method === 'entry') { const top = (f) => f.split('/')[0]; return top(model.allFiles.find((f) => !f.startsWith('.')) || model.code[0]); }
  if (method === 'source') return source(...args);
  if (method === 'markdown') return markdownReport(model, ...args);
  if (method === 'tool') return callTool(model, ...args, source, (o) => grep(model.project.root, model.allFiles, o));
  if (OPEN.has(method)) return model[method](...args);
  throw fail(404, 'not-found');
};

parentPort.on('message', async ({ id, method, args }) => {
  try { parentPort.postMessage({ id, value: await run(method, args) }); } catch (e) {
    if (!e.status) console.error(e);
    parentPort.postMessage({ id, error: { status: e.status, code: e.code, detail: e.detail, message: e.message } });
  }
});
