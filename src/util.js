import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const fail = (status, code, detail) => Object.assign(new Error(code), { status, code, detail });

export async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value));
  await fs.rename(tmp, file);
}

export const dirOf = (p) => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
export const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);
export const stemOf = (p) => baseOf(p).replace(/(\.d)?\.[^.]+$/, '');
export const join = (a, b) => (a ? (b ? `${a}/${b}` : a) : b);
export const under = (p, dir) => dir === '' || p === dir || p.startsWith(`${dir}/`);

/** Normalise a posix path relative to the project. Returns null when it leaves the project. */
export function norm(p) {
  const out = [];
  for (const s of p.split('/')) {
    if (!s || s === '.') continue;
    if (s === '..') { if (!out.length) return null; out.pop(); } else out.push(s);
  }
  return out.join('/');
}
export const push = (map, key, ...values) => { const l = map.get(key); if (l) l.push(...values); else map.set(key, values); };

/** Glob to RegExp: **, *, ?, {a,b} and [set]. */
export function globRe(glob) {
  let re = '', depth = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') { i++; if (glob[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*'; } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') { re += '(?:'; depth++; } else if (c === '}' && depth) { re += ')'; depth--; } else if (c === ',' && depth) re += '|';
    else if (c === '[') { const end = glob.indexOf(']', i); if (end < 0) re += '\\['; else { re += `[${glob.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`; i = end; } } else re += c.replace(/[.+^$()|\\\]}]/g, '\\$&');
  }
  try { return new RegExp(`^${re}$`); } catch { return /^\b$/; }
}

/** Tarjan, without recursion: big projects have chains deeper than the call stack. */
export function components(n, next) {
  const index = new Int32Array(n).fill(-1), low = new Int32Array(n), on = new Uint8Array(n), stack = [], out = [];
  let count = 0;
  for (let root = 0; root < n; root++) {
    if (index[root] >= 0) continue;
    const work = [[root, 0]];
    while (work.length) {
      const top = work[work.length - 1], v = top[0];
      if (top[1] === 0) { index[v] = low[v] = count++; stack.push(v); on[v] = 1; }
      const list = next(v);
      let deeper = false;
      while (top[1] < list.length) {
        const w = list[top[1]++];
        if (index[w] < 0) { work.push([w, 0]); deeper = true; break; }
        if (on[w]) low[v] = Math.min(low[v], index[w]);
      }
      if (deeper) continue;
      work.pop();
      if (work.length) { const u = work[work.length - 1][0]; low[u] = Math.min(low[u], low[v]); }
      if (low[v] === index[v]) {
        const c = [];
        let w;
        do { w = stack.pop(); on[w] = 0; c.push(w); } while (w !== v);
        out.push(c);
      }
    }
  }
  return out;
}
