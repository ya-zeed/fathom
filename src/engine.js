/** One thread per open project: reading a big one never freezes the page, and closing it frees its memory. */
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { fail } from './util.js';

const KEEP = 3, MAX_SCANS = 2;
const engines = new Map(); // project id -> Engine, least recently used first
let scanning = 0;
const waiting = [];

class Engine {
  constructor(project) {
    this.project = project; this.calls = new Map(); this.next = 1; this.ready = false; this.scan = null;
    const memory = Math.max(2048, Math.min(12288, Math.round(os.totalmem() / 1048576 * 0.7)));
    this.worker = new Worker(new URL('./engine-worker.js', import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: memory } });
    this.worker.on('message', (m) => {
      if (m.progress) { if (this.scan) this.scan.progress = m.progress; return; }
      const c = this.calls.get(m.id);
      if (!c) return;
      this.calls.delete(m.id);
      if (m.error) c.no(fail(m.error.status || 500, m.error.code || 'internal', m.error.detail || m.error.message)); else c.yes(m.value);
    });
    const dead = (e) => { for (const c of this.calls.values()) c.no(e); this.calls.clear(); if (engines.get(project.id) === this) engines.delete(project.id); };
    this.worker.on('error', (e) => { console.error(`${project.path}:`, e); dead(fail(500, e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'out-of-memory' : 'scan-failed', e.message)); });
    this.worker.on('exit', () => dead(fail(500, 'scan-failed')));
  }
  send(method, args) {
    const id = this.next++;
    return new Promise((yes, no) => { this.calls.set(id, { yes, no }); this.worker.postMessage({ id, method, args }); });
  }
}

const jobs = new Map(); // project id -> last scan, kept after its engine is gone
export const jobOf = (id) => { const j = jobs.get(id); return j ? { state: j.state, progress: j.progress, error: j.error } : { state: engines.get(id)?.ready ? 'done' : 'idle' }; };

export function startScan(project, keep, done) {
  const now = jobs.get(project.id);
  if (now?.state === 'running') { now.keep = keep; return now.promise; }
  const job = { keep, state: 'running', progress: { step: 'queue' } };
  jobs.set(project.id, job);
  job.promise = (async () => {
    if (scanning >= MAX_SCANS) await new Promise((go) => waiting.push(go)); else scanning++;
    try {
      const e = engines.get(project.id) || new Engine(project);
      engines.delete(project.id); engines.set(project.id, e);
      e.scan = job;
      let last, used;
      // What the user marked while we were reading still counts: go once more rather than show an old answer.
      do { used = JSON.stringify(job.keep); last = await e.send('scan', [{ id: project.id, name: project.name, path: project.path, dir: project.dir, full: project.full }, job.keep]); } while (used !== JSON.stringify(job.keep));
      e.ready = true;
      await done?.(last);
      job.state = 'done';
      for (const [id, old] of engines) { if (engines.size <= KEEP) break; if (old !== e && jobs.get(id)?.state !== 'running') { engines.delete(id); jobs.delete(id); old.worker.terminate(); } }
    } catch (err) {
      Object.assign(job, { state: 'failed', error: { code: err.code || 'scan-failed', detail: err.detail || err.message } });
    } finally {
      // Hand the slot straight to the next one in line.
      const next = waiting.shift();
      if (next) next(); else scanning--;
    }
  })();
  return job.promise;
}

/** Ask a scanned project something. */
export async function ask(id, method, ...args) {
  const e = engines.get(id);
  if (!e?.ready) throw fail(409, 'not-scanned');
  engines.delete(id); engines.set(id, e);
  return e.send(method, args);
}
export function forget(id) { const e = engines.get(id); engines.delete(id); jobs.delete(id); e?.worker.terminate(); }
export const isReady = (id) => Boolean(engines.get(id)?.ready);
