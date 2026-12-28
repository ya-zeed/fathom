/** Place the cards: whoever uses something stands before what it uses, and lines cross as little as we can manage. */
export const W = 244, H = 94, GHOST_H = 46;
const GAP_X = 118, GAP_Y = 20, SUB = 30;

/** Order the nodes so that as few arrows as possible point backwards. */
function sequence(ids, out, inn) {
  const left = new Set(ids), head = [], tail = [];
  const sum = (m, v) => { let n = 0; for (const [w, c] of m.get(v)) if (left.has(w)) n += c; return n; };
  while (left.size) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const v of [...left]) { if (!sum(out, v)) { tail.unshift(v); left.delete(v); moved = true; } else if (!sum(inn, v)) { head.push(v); left.delete(v); moved = true; } }
    }
    let best = null, top = -Infinity;
    for (const v of left) { const d = sum(out, v) - sum(inn, v); if (d > top) { top = d; best = v; } }
    if (best !== null) { head.push(best); left.delete(best); }
  }
  return [...head, ...tail];
}

/** @returns {{ at: Map<string,{x,y,w,h}>, w, h, alone: {y}|null }} positions from the start edge; the page mirrors them for Arabic */
export function layout(nodes, ghosts, edges) {
  const real = new Set(nodes.map((n) => n.key)), out = new Map(nodes.map((n) => [n.key, []])), inn = new Map(nodes.map((n) => [n.key, []]));
  for (const e of edges) if (real.has(e.a) && real.has(e.b)) { out.get(e.a).push([e.b, e.n]); inn.get(e.b).push([e.a, e.n]); }
  const linked = new Set(edges.flatMap((e) => [e.a, e.b]));
  const alone = nodes.filter((n) => !linked.has(n.key)), ids = nodes.filter((n) => linked.has(n.key)).map((n) => n.key);
  const order = sequence(ids, out, inn), pos = new Map(order.map((k, i) => [k, i])), rank = new Map();
  for (const k of order) rank.set(k, Math.max(0, ...inn.get(k).filter(([a]) => pos.get(a) < pos.get(k)).map(([a]) => rank.get(a) + 1)));
  // Something nobody here uses stands right before the first thing it needs, not far away at the start.
  for (const k of [...order].reverse()) if (!inn.get(k).some(([a]) => pos.get(a) < pos.get(k))) { const next = out.get(k).filter(([b]) => pos.get(b) > pos.get(k)).map(([b]) => rank.get(b)); if (next.length) rank.set(k, Math.max(0, Math.min(...next) - 1)); }

  const side = new Map(ghosts.map((g) => { let n = 0; for (const e of edges) { if (e.a === g.key) n += e.n; if (e.b === g.key) n -= e.n; } return [g.key, n > 0 ? 'in' : 'out']; }));
  const last = Math.max(0, ...rank.values());
  const columns = Array.from({ length: last + 1 }, () => []);
  for (const k of order) columns[rank.get(k)].push(k);
  // A long thin chain cannot be read on a screen: the emptiest neighbours share a column.
  const most = Math.max(5, Math.min(8, Math.round(Math.sqrt(ids.length) * 0.9)));
  let kept = columns.filter((c) => c.length);
  while (kept.length > most) {
    let best = 0;
    for (let i = 1; i < kept.length - 1; i++) if (kept[i].length + kept[i + 1].length < kept[best].length + kept[best + 1].length) best = i;
    kept.splice(best, 2, [...kept[best], ...kept[best + 1]]);
  }
  const cols = kept.map((keys) => ({ keys, h: H }));
  const before = ghosts.filter((g) => side.get(g.key) === 'in').map((g) => g.key), after = ghosts.filter((g) => side.get(g.key) === 'out').map((g) => g.key);
  if (before.length) cols.unshift({ keys: before, h: GHOST_H });
  if (after.length) cols.push({ keys: after, h: GHOST_H });

  // Pull each card level with its neighbours, back and forth, until lines calm down.
  const near = new Map([...ids, ...side.keys()].map((k) => [k, []]));
  for (const e of edges) { near.get(e.a)?.push([e.b, Math.log2(1 + e.n)]); near.get(e.b)?.push([e.a, Math.log2(1 + e.n)]); }
  const level = new Map(), settle = (c) => c.keys.forEach((k, i) => level.set(k, (i + 0.5) / c.keys.length));
  cols.forEach(settle);
  for (let pass = 0; pass < 10; pass++) for (const c of pass % 2 ? [...cols].reverse() : cols) {
    const mean = new Map(c.keys.map((k) => { const l = near.get(k); let s = 0, w = 0; for (const [o, n] of l) { s += level.get(o) * n; w += n; } return [k, w ? s / w : level.get(k)]; }));
    c.keys.sort((a, b) => mean.get(a) - mean.get(b));
    settle(c);
  }

  const total = ids.length, per = Math.max(5, Math.min(11, Math.ceil(Math.sqrt(total) * 1.25)));
  const at = new Map(), tall = Math.max(1, ...cols.map((c) => { const r = Math.ceil(c.keys.length / Math.ceil(c.keys.length / (c.h === H ? per : per * 1.6))); return r * (c.h + GAP_Y) - GAP_Y; }));
  let x = 0;
  for (const c of cols) {
    const wide = Math.ceil(c.keys.length / (c.h === H ? per : per * 1.6)), high = Math.ceil(c.keys.length / wide), used = high * (c.h + GAP_Y) - GAP_Y;
    // Row by row, so that neighbours in order stay level even when a column splits.
    c.keys.forEach((k, i) => { const col = i % wide, row = Math.floor(i / wide); at.set(k, { x: x + col * (W + SUB), y: (tall - used) / 2 + row * (c.h + GAP_Y) + (wide > 1 && col % 2 ? 10 : 0), w: W, h: c.h }); });
    x += wide * (W + SUB) - SUB + GAP_X;
  }
  let width = Math.max(0, x - GAP_X), height = ids.length || ghosts.length ? tall : 0, strip = null;
  if (alone.length) {
    const wide = Math.max(1, Math.min(alone.length, Math.max(Math.floor((width + SUB) / (W + SUB)), Math.ceil(Math.sqrt(alone.length * 1.6))))), top = height ? height + 96 : 0;
    strip = height ? { y: top - 40 } : null;
    alone.forEach((n, i) => at.set(n.key, { x: (i % wide) * (W + SUB), y: top + Math.floor(i / wide) * (H + GAP_Y), w: W, h: H }));
    width = Math.max(width, wide * (W + SUB) - SUB); height = top + Math.ceil(alone.length / wide) * (H + GAP_Y) - GAP_Y;
  }
  return { at, w: width, h: height, alone: strip };
}
