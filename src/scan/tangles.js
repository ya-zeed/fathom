/** What makes the project hard to follow: circles, broken borders, look-alikes and files everything hangs on. */
import { components, dirOf, push, stemOf, under } from '../util.js';

const COMMON = new Set(['default', 'Props', 'State', 'loader', 'action', 'meta', 'config', 'metadata', 'handler', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'generateMetadata', 'getServerSideProps', 'getStaticProps', 'getStaticPaths', 'generateStaticParams', 'middleware', 'revalidate', 'dynamic', 'Route', 'routes', 'links', 'headers', 'main', 'setup', 'up', 'down', 'viewport', 'runtime', 'story', 'Default', 'Primary', 'Options', 'Config', 'Context', 'Type', 'Item', 'Data', 'Params', 'Args', 'Result', 'Response', 'Request', 'index', 'options', 'schema', 'view', 'ErrorBoundary', 'clientLoader', 'clientAction', 'HydrateFallback', 'load', 'actions', 'prerender', 'ssr', 'csr']);

/** Shortest circle through any file of a component. */
export function shortestCycle(ids, next) {
  const inside = new Set(ids);
  let best = null;
  for (const start of ids.slice(0, 60)) {
    const from = new Map([[start, -1]]), q = [start];
    for (let k = 0; k < q.length; k++) {
      const v = q[k];
      let done = false;
      for (const w of next(v)) {
        if (w === start) { const p = [v]; while (from.get(p[0]) !== -1) p.unshift(from.get(p[0])); if (!best || p.length < best.length) best = p; done = true; break; }
        if (inside.has(w) && !from.has(w)) { from.set(w, v); q.push(w); }
      }
      if (done || (best && k > 4000)) break;
    }
    if (best?.length === 2) break;
  }
  return best;
}

export function findTangles({ code, facts, units, unitOf, imports, links, broken, entry, modules, status }) {
  const n = code.length, unit = new Map(units.map((u) => [u.dir, u]));
  const test = (i) => entry[i]?.kind === 'test' || entry[i]?.kind === 'story';

  /* ---- files that need each other in order to load ---- */
  const out = Array.from({ length: n }, () => []), byEdge = new Map();
  for (const e of imports) {
    // PHP loads classes on demand, and a lazy or type-only import does not run at load time: neither can deadlock.
    if (e.ty || facts[e.f].php || !['static', 'side', 'reexport', 'require'].includes(e.k)) continue;
    const key = e.f * n + e.t, old = byEdge.get(key);
    if (old) { old.n.push(...(e.n || [])); continue; }
    byEdge.set(key, { ...e, n: [...(e.n || [])] });
    out[e.f].push(e.t);
  }
  const typesOf = facts.map((f) => new Set(f.exports.filter((x) => x.t).map((x) => x.n)));
  const cycles = [];
  for (const c of components(n, (i) => out[i])) {
    if (c.length < 2) continue;
    const path = shortestCycle(c, (i) => out[i]);
    if (!path) continue;
    const steps = path.map((f, i) => { const t = path[(i + 1) % path.length], e = byEdge.get(f * n + t); const names = [...new Set(e.n)]; return { f, t, l: e.l, n: names, k: e.k, onlyTypes: names.length > 0 && names.every((x) => typesOf[t].has(x)) }; });
    const cut = steps.find((s) => s.onlyTypes) || steps.filter((s) => s.k !== 'reexport').sort((a, b) => a.n.length - b.n.length)[0] || steps[0];
    // In a large knot the barrels are usually what ties it.
    const inside = new Set(c);
    const hubs = c.length > 6 ? c.map((f) => ({ f, in: 0, barrel: facts[f].barrel })) : [];
    if (hubs.length) { const at = new Map(hubs.map((x) => [x.f, x])); for (const f of c) for (const t of out[f]) if (inside.has(t)) at.get(t).in++; hubs.sort((a, b) => Number(b.barrel) - Number(a.barrel) || b.in - a.in); }
    cycles.push({ size: c.length, files: c.sort((a, b) => a - b).slice(0, 400), steps, cut: steps.indexOf(cut), hubs: hubs.slice(0, 5), ...(c.every(test) ? { test: 1 } : {}) });
  }
  cycles.sort((a, b) => (a.test || 0) - (b.test || 0) || b.size - a.size);

  /* ---- modules that need each other ---- */
  const between = new Map();
  for (const l of links) {
    if (l.k === 'public' || test(l.f) || test(l.t)) continue;
    const a = modules.of[l.f], b = modules.of[l.t];
    if (!a || !b || a === b || nested(a, b)) continue;
    const key = `${a}\0${b}`, m = between.get(key);
    if (m) { m.count++; if (m.at.length < 60) m.at.push({ f: l.f, t: l.t, l: l.l, n: l.n, ...(l.ty ? { ty: 1 } : {}) }); } else between.set(key, { a, b, count: 1, at: [{ f: l.f, t: l.t, l: l.l, n: l.n, ...(l.ty ? { ty: 1 } : {}) }] });
  }
  const mutual = [];
  for (const [key, m] of between) {
    const back = between.get(`${m.b}\0${m.a}`);
    if (!back || key > `${m.b}\0${m.a}`) continue;
    const [weak, strong] = m.count <= back.count ? [m, back] : [back, m];
    mutual.push({ a: strong.a, b: strong.b, there: strong.count, back: weak.count, at: weak.at });
  }
  // One stray import against many is a mistake; an even split is a design question. Mistakes first.
  mutual.sort((x, y) => (y.there / y.back) * Math.log2(1 + y.there) - (x.there / x.back) * Math.log2(1 + x.there));

  /* ---- borders ---- */
  const borders = [];
  const multi = units.filter((u) => u.count).length > 1;
  if (multi) {
    const seen = new Map();
    for (const e of imports) {
      const a = unitOf(code[e.f]), b = unitOf(code[e.t]);
      if (a === b || test(e.f) || !e.s) continue;
      const ua = unit.get(a), ub = unit.get(b);
      const surface = new Set(ub.surface || []);
      const kind = ub.type === 'app' && b !== '' ? (ua.type === 'app' ? 'app-app' : 'lib-app') : /^\.{1,2}\//.test(e.s) && b !== '' && a !== '' ? 'reach-in' : e.pk && surface.size && !surface.has(code[e.t]) && !ub.pkg?.exports ? 'deep' : null;
      if (!kind) continue;
      const key = `${kind}\0${a}\0${b}`;
      const g = seen.get(key) || seen.set(key, { kind, a, b, count: 0, at: [] }).get(key);
      g.count++;
      if (g.at.length < 60) g.at.push({ f: e.f, t: e.t, l: e.l, s: e.s });
    }
    borders.push(...[...seen.values()].sort((x, y) => ['lib-app', 'app-app', 'reach-in', 'deep'].indexOf(x.kind) - ['lib-app', 'app-app', 'reach-in', 'deep'].indexOf(y.kind) || y.count - x.count));
  }

  /* ---- one name, several meanings ---- */
  const names = new Map();
  facts.forEach((f, i) => {
    if (f.gen || test(i) || status[i] === 'dead' || f.blade || code[i].endsWith('.d.ts')) return;
    for (const x of f.exports) {
      const name = x.n === 'default' ? x.as : x.n;
      if (!name || x.k === 'reexport' || COMMON.has(name) || name.length < 4 || (entry[i]?.kind === 'framework' && !f.php) || entry[i]?.kind === 'config') continue;
      if (f.php ? x.k === 'function' : false) continue;
      push(names, name, { f: i, l: x.l, e: x.e, k: x.k, uses: new Set(x.uses.map((u) => u.f)).size, h: f.fns.find((y) => y.n === name && Math.abs(y.l - x.l) < 3)?.h });
    }
  });
  const sameName = [];
  for (const [name, list] of names) {
    const at = list.filter((a, i) => list.findIndex((b) => b.f === a.f) === i);
    if (at.length < 2) continue;
    const php = at.filter((a) => facts[a.f].php).length;
    if (php && php !== at.length) continue; // a PHP model and its TypeScript type are meant to match
    if (php) { // a namespace is there to tell classes apart; only same-kind neighbours confuse
      const kinds = new Set(at.map((a) => code[a.f].split('/').slice(0, 3).join('/')));
      if (kinds.size === at.length) continue;
    }
    const same = at.every((a) => a.h && a.h === at[0].h);
    const types = at.every((a) => ['type', 'interface'].includes(a.k));
    sameName.push({ name, at: at.sort((a, b) => b.uses - a.uses).slice(0, 40).map(({ h: _, ...a }) => a), count: at.length, same, types });
  }
  sameName.sort((a, b) => Number(a.types) - Number(b.types) || b.count - a.count || b.at[0].uses - a.at[0].uses);

  /* ---- two files where an import could mean either ---- */
  const stems = new Map(), twins = [];
  code.forEach((f, i) => { if (/\.(tsx?|jsx?|mjs|cjs|vue)$/.test(f) && !/\.(d|config|test|spec|stories|ios|android|native|web|server|client)\.\w+$/.test(f)) push(stems, stemOf(f) === 'index' ? dirOf(f) : `${dirOf(f)}/${stemOf(f)}`, i); });
  for (const list of stems.values()) if (list.length > 1 && !list.every((i) => status[i] === 'test')) {
    const ext = list.map((i) => code[i].split('.').pop());
    if (ext.includes('vue') && !list.some((i) => stemOf(code[i]) === 'index') && ext.every((e, i) => ext.indexOf(e) === i)) continue; // Button.vue next to Button.ts is a habit, and the import says which
    twins.push({ files: list });
  }

  /* ---- files everything passes through ---- */
  const into = new Map(), from = new Map();
  for (const l of links) { if (test(l.f) || l.k === 'public') continue; if (!into.has(l.t)) into.set(l.t, new Set()); into.get(l.t).add(l.f); if (!from.has(l.f)) from.set(l.f, new Set()); from.get(l.f).add(l.t); }
  const hubs = [];
  for (const [i, users] of into) { const uses = from.get(i)?.size || 0; if (users.size >= 15 && uses >= 12 && !facts[i].gen) hubs.push({ f: i, in: users.size, out: uses, lines: facts[i].lines }); }
  hubs.sort((a, b) => b.in * b.out - a.in * a.out);

  return { cycles, mutual, borders, broken, sameName, twins, hubs: hubs.slice(0, 60) };
}
/** src/auth and src/auth/login are one inside the other, not two neighbours. */
const nested = (a, b) => (a[0] !== 'u' && b[0] !== 'u') && (under(a.slice(2), b.slice(2)) || under(b.slice(2), a.slice(2))) && a.slice(2) !== '' && b.slice(2) !== '';
