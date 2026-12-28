/** Read every code file on a few threads. */
import { Worker } from 'node:worker_threads';
import { config } from '../config.js';

const BATCH = 40;

/** @param files [{ path, opts }] */
export async function readAll(root, files, progress = () => {}) {
  const facts = new Array(files.length), mentions = new Set();
  let next = 0, done = 0;
  const count = Math.max(1, Math.min(config.workers, Math.ceil(files.length / BATCH)));
  await Promise.all(Array.from({ length: files.length ? count : 0 }, () => new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.js', import.meta.url), { workerData: { root } });
    const give = () => {
      if (next >= files.length) { w.terminate(); resolve(); return; }
      const id = next;
      next += BATCH;
      w.postMessage({ id, files: files.slice(id, id + BATCH) });
    };
    w.on('message', ({ id, out, mentions: m }) => {
      out.forEach((f, i) => { facts[id + i] = f; });
      for (const x of m) mentions.add(x);
      done += out.length;
      progress(done, files.length);
      give();
    });
    w.on('error', reject);
    give();
  })));
  return { facts, mentions };
}
