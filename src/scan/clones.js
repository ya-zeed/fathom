/** Copied code: whole files, functions (even with renamed variables), and long runs of the same tokens. */
import { push } from '../util.js';

const MIN_LINES = 8, MIN_TOKENS = 75, MAX_SEEN = 24;

export function findClones({ code, facts, entry }) {
  const groups = [];
  const testy = (i) => entry[i]?.kind === 'test' || entry[i]?.kind === 'story';
  const add = (kind, at, more) => {
    const lines = Math.max(...at.map((a) => a.e - a.l + 1));
    groups.push({ kind, at: at.sort((a, b) => a.f - b.f || a.l - b.l), lines, extra: lines * (at.length - 1), ...(at.every((a) => testy(a.f)) ? { test: 1 } : {}), ...more });
  };

  /* whole files */
  const byHash = new Map(), twin = new Map();
  facts.forEach((f, i) => { if (!f.gen && f.lines >= 6 && f.hash !== undefined && !/\.d\.ts$/.test(code[i])) push(byHash, `${f.hash}:${f.lines >> 2}`, i); });
  for (const list of byHash.values()) if (list.length > 1) { add('file', list.map((f) => ({ f, l: 1, e: facts[f].lines }))); list.slice(1).forEach((i) => twin.set(i, list[0])); }

  /* functions */
  const covered = new Map(); // file -> [[l, e]]
  const fns = new Map();
  facts.forEach((f, i) => { if (!f.gen && !twin.has(i)) for (const x of f.fns) if (x.e - x.l + 1 >= 5) push(fns, x.h, { f: i, l: x.l, e: x.e, n: x.n }); });
  const inside = (a) => covered.get(a.f)?.some(([l, e]) => a.l >= l && a.e <= e);
  for (const list of [...fns.values()].filter((x) => x.length > 1).sort((a, b) => (b[0].e - b[0].l) - (a[0].e - a[0].l))) {
    const uniq = list.filter((a, i) => !list.some((b, j) => j < i && b.f === a.f && b.l === a.l));
    if (uniq.length < 2 || uniq.every(inside)) continue;
    uniq.forEach((a) => push(covered, a.f, [a.l, a.e]));
    add('function', uniq);
  }

  /* runs of tokens */
  const marks = new Map();
  facts.forEach((f, i) => {
    if (!f.fp || twin.has(i) || f.gen) return;
    for (let k = 0; k < f.fp.length; k += 4) { const h = f.fp[k], old = marks.get(h); if (old === undefined) marks.set(h, [i, k]); else old.push(i, k); }
  });
  const pairs = new Map(); // file pair and offset -> matching marks
  for (const list of marks.values()) {
    if (list.length < 4 || list.length > MAX_SEEN * 2) continue;
    for (let a = 0; a < list.length; a += 2) for (let b = a + 2; b < list.length; b += 2) {
      const [fa, ka, fb, kb] = [list[a], list[a + 1], list[b], list[b + 1]];
      const d = facts[fb].fp[kb + 1] - facts[fa].fp[ka + 1];
      if (fa === fb && Math.abs(d) < MIN_TOKENS) continue; // a table repeating itself
      push(pairs, `${fa}:${fb}:${d}`, ka);
    }
  }
  const runs = [];
  const near = 40;
  for (const [key, ks] of pairs) {
    const [fa, fb, d] = key.split(':').map(Number), A = facts[fa].fp, B = facts[fb].fp;
    ks.sort((x, y) => x - y);
    let from = ks[0], to = ks[0];
    const close = () => {
      const tokens = A[to + 1] - A[from + 1] + 45;
      if (tokens < MIN_TOKENS) return;
      const at = (F, k) => { for (let i = 0; i < F.length; i += 4) if (F[i + 1] === k) return i; return -1; };
      const b1 = at(B, A[from + 1] + d), b2 = at(B, A[to + 1] + d);
      if (b1 < 0 || b2 < 0) return;
      const x = { f: fa, l: A[from + 2], e: A[to + 3] }, y = { f: fb, l: B[b1 + 2], e: B[b2 + 3] };
      if (x.e - x.l + 1 >= MIN_LINES && y.e - y.l + 1 >= MIN_LINES && !(inside(x) && inside(y))) runs.push([x, y]);
    };
    for (const k of ks.slice(1)) { if (A[k + 1] - A[to + 1] <= near) to = k; else { close(); from = to = k; } }
    close();
  }
  // Pairs that share a place are one group.
  const parent = [];
  const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const places = new Map();
  const spots = [];
  const place = (a) => {
    for (const j of places.get(a.f) || []) { const b = spots[j], over = Math.min(a.e, b.e) - Math.max(a.l, b.l) + 1; if (over >= 0.7 * Math.max(a.e - a.l + 1, b.e - b.l + 1)) return j; }
    spots.push(a); parent.push(spots.length - 1); push(places, a.f, spots.length - 1);
    return spots.length - 1;
  };
  for (const [x, y] of runs.sort((a, b) => (b[0].e - b[0].l) - (a[0].e - a[0].l))) { const a = root(place(x)), b = root(place(y)); if (a !== b) parent[b] = a; }
  const sets = new Map();
  spots.forEach((s, i) => push(sets, root(i), s));
  const label = (a) => { const f = facts[a.f].fns.filter((x) => x.l <= a.l + 2 && x.e >= a.e - 2).sort((x, y) => (x.e - x.l) - (y.e - y.l))[0]; return f ? { ...a, n: f.n } : a; };
  for (const at of sets.values()) if (at.length > 1 && !at.every(inside)) add('block', at.map(label));

  return groups.sort((a, b) => (a.test || 0) - (b.test || 0) || b.extra - a.extra);
}
