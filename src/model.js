/** Everything known about one scanned project, and the questions the page and the AI can ask it. */
import { homeOf, nameOf } from './scan/modules.js';
import { baseOf, dirOf, fail, push, under } from './util.js';

const MAX_NODES = 45, MAX_CARDS = 110;
const testy = (e) => e && (e.kind === 'test' || e.kind === 'story');

export class Model {
  constructor(m) {
    Object.assign(this, m);
    this.byUnit = new Map(this.units.map((u) => [u.dir, u]));
    this.index = this.g.index;
    this.unitFile = this.code.map((f) => this.unitOf(f));
    this.real = this.units.filter((u) => this.unitFile.includes(u.dir));
    this.inn = this.code.map(() => []); this.out = this.code.map(() => []);
    this.links = this.g.links.filter((l) => l.k !== 'public');
    this.links.forEach((l) => { this.out[l.f].push(l); this.inn[l.t].push(l); });
    // Importing a file only to run it uses what it sets up, even though no name is taken.
    const run = new Set(this.links.filter((l) => !l.n.length && l.k !== 'reexport' && this.g.status[l.f] === 'live').map((l) => l.t));
    run.forEach((t) => { for (const x of this.facts[t].exports) if (x.v !== 'used' && x.u) { x.v = 'used'; x.side = 1; this.facts[t].usedCount++; } });
    // What a doubtful file asks for is as doubtful as that file, so it is not called unused either.
    for (const f of this.facts) for (const x of f.exports) if (x.v !== 'used' && x.v !== 'maybe' && x.uses.some((u) => this.sure[u.f])) { x.v = 'maybe'; if (x.k !== 'reexport' && !(x.n === 'default' && x.as && f.exports.some((y) => y.n === x.as))) f.offers--; }
    this.circle = new Set(this.tangles.cycles.flatMap((c) => c.files));
    this.levels = new Map();
    this.total = this.summary();
  }

  /* ---------- names ---------- */
  isTest(i) { return testy(this.g.entry[i]); }
  id(path) { const i = this.index.get(path); if (i === undefined) throw fail(404, 'file-not-found', path); return i; }
  filesOf(key) {
    const k = key[0], dir = key.slice(2);
    if (!key) return this.code.map((_, i) => i);
    if (k === 'f') return [this.id(dir)];
    const out = [];
    this.code.forEach((f, i) => { if (k === 'u' ? this.unitFile[i] === dir : k === 'l' ? dirOf(f) === dir : under(f, dir)) out.push(i); });
    // Loose files at the top of a project belong to the root unit only.
    if (!out.length) throw fail(404, 'module-not-found', key);
    return out;
  }
  name(key) { return key[0] === 'f' ? baseOf(key.slice(2)) : nameOf(key, this.byUnit); }
  kind(key) {
    if (key[0] === 'f') return 'file';
    if (key[0] === 'u') return this.byUnit.get(key.slice(2))?.type || 'lib';
    if (key[0] === 'l') return 'loose';
    return this.real.filter((u) => u.dir && under(u.dir, key.slice(2))).length > 1 ? 'group' : 'module';
  }

  /* ---------- numbers ---------- */
  stats(ids) {
    const s = { files: 0, lines: 0, offers: 0, used: 0, dead: 0, maybe: 0, testOnly: 0, tests: 0, circle: 0, entries: 0, configs: 0, deadLines: 0 };
    for (const i of ids) {
      const f = this.facts[i], e = this.g.entry[i], st = this.g.status[i];
      s.files++; s.lines += f.lines;
      if (testy(e)) { s.tests++; continue; }
      if (st === 'dead') { if (this.sure[i]) s.maybe++; else { s.dead++; s.deadLines += f.lines; } } else if (st === 'test') { if (this.sure[i]) s.maybe++; else s.testOnly++; }
      if (e) { s.entries++; if (e.kind === 'config') s.configs++; continue; }
      if (this.circle.has(i)) s.circle++;
      if (f.gen || f.barrel || (this.sure[i] && st !== 'live')) continue;
      s.offers += f.offers; s.used += f.usedCount;
    }
    s.pct = s.offers ? Math.round((s.used / s.offers) * 100) : null;
    const own = s.files - s.tests - s.configs; // a lint config does not make a dead library alive
    s.state = !own ? (s.tests ? 'tests' : 'ok') : s.dead + s.maybe === own ? (s.dead ? 'dead' : 'maybe') : !s.dead && s.maybe >= own / 2 ? 'maybe' : s.testOnly === own ? 'testOnly' : s.dead > 0 || (s.pct !== null && s.pct < 60) || s.circle ? 'partial' : 'ok';
    return s;
  }

  summary() {
    const all = this.code.map((_, i) => i), s = this.stats(all);
    const dead = all.filter((i) => this.g.status[i] === 'dead');
    let exports = 0, local = 0;
    for (const i of all) if (this.judged(i)) for (const x of this.facts[i].exports) if (this.unusedExport(x)) { if (x.v === 'local') local++; else exports++; }
    const dup = this.clones.filter((c) => !c.test);
    const t = this.tangles, own = (x) => !x.test;
    return {
      ...s, units: this.real.length, modules: this.modules.list.length, links: this.links.length, deadAll: dead.length,
      exports, local, members: all.reduce((n, i) => n + (this.judged(i) ? this.facts[i].members.filter((m) => m.v === 'none').length : 0), 0),
      dupes: dup.length, dupLines: dup.reduce((n, c) => n + c.extra, 0),
      cycles: t.cycles.filter(own).length, mutual: t.mutual.length, borders: t.borders.length, broken: t.broken.length, sameName: t.sameName.filter((x) => !x.types).length, twins: t.twins.length, hubs: t.hubs.length,
      ...(this.wiring ? { wired: this.wiring.kinds, spare: this.wiring.spare.length, silent: this.wiring.silent.length, repeated: this.wiring.twice.length, unimported: this.wiring.lost.length } : {}),
      packages: this.packages.packages.length, unusedPackages: this.packages.packages.filter((p) => p.state === 'unused' || p.state === 'dead').length, ghosts: this.packages.ghosts.length, samePackages: this.packages.twins.length,
      unread: this.facts.filter((f) => f.broken).length,
      languages: Object.entries(this.code.reduce((m, f) => { const e = f.endsWith('.blade.php') ? 'blade' : f.slice(f.lastIndexOf('.') + 1); m[e] = (m[e] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 6),
    };
  }
  /** Files whose exports we are willing to call unused. */
  judged(i) { return this.g.status[i] === 'live' && !this.facts[i].gen && !this.g.entry[i] && !this.facts[i].barrel; }
  unusedExport(x) { return x.v !== 'used' && x.v !== 'maybe' && x.k !== 'reexport' && x.k !== 'view' && !(x.t && x.v === 'local'); }

  /* ---------- the map ---------- */
  children(key) {
    const units = this.real;
    // Too many cards to read: fold the deepest folders into one card each until it fits.
    const group = (keys, stop) => {
      for (let guard = 0; keys.length > MAX_NODES && guard < 60; guard++) {
        const by = new Map();
        for (const k of keys) for (let d = k[0] === 'l' ? k.slice(2) : homeOf(k); d && d !== stop && (!stop || under(d, stop)); d = dirOf(d)) push(by, d, k);
        const fold = [...by].filter(([, l]) => l.length > 1).sort((a, b) => b[0].split('/').length - a[0].split('/').length || a[1].length - b[1].length)[0];
        if (!fold) break;
        const gone = new Set(fold[1]);
        keys = [...keys.filter((k) => !gone.has(k)), `d:${fold[0]}`];
      }
      return keys;
    };
    if (!key) {
      if (units.length === 1) return this.children(`u:${units[0].dir}`);
      return group(units.map((u) => `u:${u.dir}`), '');
    }
    const k = key[0], dir = key.slice(2);
    if (k === 'f') return [];
    if (k === 'd') {
      const inner = units.filter((u) => u.dir && under(u.dir, dir));
      if (inner.length > 1 || (inner.length === 1 && inner[0].dir !== dir)) return group(inner.map((u) => `u:${u.dir}`), dir);
    }
    if (k !== 'l') {
      const mods = this.modules.list.filter((m) => (k === 'u' ? m.unit === dir : under(m.key.slice(2), dir)) && m.key !== key && !(k === 'd' && m.key === `d:${dir}`)).map((m) => m.key);
      if (mods.length > 1) return group(mods, dir);
    }
    const ids = this.filesOf(key);
    if (ids.length <= 70 || k === 'l') return ids.map((i) => `f:${this.code[i]}`);
    let at = dir;
    for (;;) {
      const sub = new Map(), loose = [];
      for (const i of ids) { const rest = at ? this.code[i].slice(at.length + 1) : this.code[i], s = rest.indexOf('/'); if (s < 0) loose.push(i); else push(sub, rest.slice(0, s), i); }
      if (sub.size === 1 && !loose.length) { at = at ? `${at}/${[...sub.keys()][0]}` : [...sub.keys()][0]; continue; }
      return [...[...sub.keys()].map((s) => `d:${at ? `${at}/` : ''}${s}`), ...(loose.length > 30 ? [`l:${at}`] : loose.map((i) => `f:${this.code[i]}`))];
    }
  }

  crumbs(key) {
    const out = [{ key: '', name: this.project.name }];
    if (!key) return out;
    const dir = key.slice(2), first = this.filesOf(key)[0], unit = this.unitFile[first];
    if (this.real.length > 1 && this.kind(key) !== 'group') { const u = `u:${unit}`; out.push({ key: u, name: this.name(u) }); }
    if (key[0] !== 'u') {
      const m = this.modules.of[first];
      if (m && m !== key && m[0] === 'd' && under(dir, m.slice(2)) && !out.some((x) => x.key === m)) out.push({ key: m, name: this.name(m) });
      if (!out.some((x) => x.key === key)) out.push({ key, name: this.name(key) });
    }
    return out;
  }

  map(key = '') {
    if (this.levels.has(key)) return this.levels.get(key);
    let keys = this.children(key);
    const seat = new Array(this.code.length), groups = new Map();
    // The narrowest folder claims a file first.
    for (const k of [...keys].sort((a, b) => b.length - a.length || (a[0] === 'l' ? -1 : 1))) { const ids = this.filesOf(k).filter((i) => seat[i] === undefined); ids.forEach((i) => { seat[i] = k; }); if (ids.length) groups.set(k, ids); }
    keys = keys.filter((k) => groups.has(k));
    let more = 0;
    if (keys.length > MAX_CARDS) {
      const weight = (k) => groups.get(k).reduce((n, i) => n + this.inn[i].length + this.out[i].length, 0) + (this.stats(groups.get(k)).state === 'dead' ? 1000 : 0);
      const order = keys.map((k) => [k, weight(k)]).sort((a, b) => b[1] - a[1]);
      more = order.length - MAX_CARDS;
      for (const [k] of order.slice(MAX_CARDS)) { groups.get(k).forEach((i) => { seat[i] = undefined; }); groups.delete(k); }
      keys = keys.filter((k) => groups.has(k));
    }
    const own = key ? this.filesOf(key) : [], inside = key ? new Set(own) : null, home = this.unitFile[own[0]];
    const onlyTests = new Set([...groups].filter(([, ids]) => testOnlyLevel(ids, this)).map(([k]) => k));
    const place = (i) => seat[i] || (inside && !inside.has(i) ? (this.unitFile[i] !== home ? `u:${this.unitFile[i]}` : this.modules.of[i]) : undefined);
    const edges = new Map(), into = new Map(), from = new Map(), ghosts = new Map();
    for (const l of this.links) {
      const a = place(l.f), b = place(l.t);
      if (!a || !b || a === b) continue;
      const ga = !groups.has(a), gb = !groups.has(b);
      if (ga && gb) continue;
      if (this.g.entry[l.f]?.kind === 'config' && a !== undefined && this.g.entry[l.t]?.kind === 'config') continue; // shared settings are not how the app is built
      if (this.isTest(l.f) && !onlyTests.has(a)) continue;
      if (!gb && !l.rg) { if (!into.has(b)) into.set(b, new Set()); into.get(b).add(l.f); }
      if (!ga) { if (!from.has(a)) from.set(a, new Set()); from.get(a).add(l.t); }
      if (ga) ghosts.set(a, (ghosts.get(a) || 0) + 1);
      if (gb) ghosts.set(b, (ghosts.get(b) || 0) + 1);
      const id = `${a}\0${b}`, e = edges.get(id);
      if (e) { e.n++; if (!l.ty) e.ty = 0; } else edges.set(id, { a, b, n: 1, ty: l.ty ? 1 : 0 });
    }
    const near = new Set([...ghosts].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k]) => k));
    const list = [...edges.values()].filter((e) => (groups.has(e.a) || near.has(e.a)) && (groups.has(e.b) || near.has(e.b)));
    for (const e of list) { const back = edges.get(`${e.b}\0${e.a}`); if (back && !back.ty && !e.ty && groups.has(e.a) && groups.has(e.b)) e.both = 1; if (!e.ty) delete e.ty; }
    reduce(list);
    const nodes = keys.map((k) => { const s = this.stats(groups.get(k)); return { key: k, name: this.name(k), kind: this.kind(k), path: k.slice(2), in: into.get(k)?.size || 0, out: from.get(k)?.size || 0, open: k[0] !== 'f', ...pickStats(s), ...(k[0] === 'f' ? this.fileFlags(groups.get(k)[0]) : {}) }; });
    const outside = [...near].map((k) => ({ key: k, name: this.name(k), kind: this.kind(k), path: k.slice(2) })), same = new Map();
    for (const x of [...nodes, ...outside]) push(same, x.name, x);
    // Five cards called "utils" say nothing; add the folder each one sits in.
    for (const l of same.values()) if (l.length > 1) for (const x of l) if (x.kind !== 'app' && x.kind !== 'lib' && x.path.includes('/')) x.name = x.path.split('/').slice(-2).join('/');
    const out = { key, crumbs: this.crumbs(key), nodes, more, ghosts: outside, hidden: Math.max(0, ghosts.size - near.size), edges: list };
    if (this.levels.size > 60) this.levels.clear();
    this.levels.set(key, out);
    return out;
  }
  fileFlags(i) { const e = this.g.entry[i]; return { entry: e ? e.kind : undefined, why: e?.why, barrel: this.facts[i].barrel || undefined, gen: this.facts[i].gen, lines: this.facts[i].lines }; }

  /* ---------- one place ---------- */
  link(l, side) { const i = side === 'in' ? l.f : l.t; return { p: this.code[i], l: l.l, n: l.n, k: l.k, ...(l.ty ? { ty: 1 } : {}), ...(l.via !== undefined ? { via: this.code[l.via] } : {}), ...(l.rg ? { rg: 1 } : {}), ...(l.h ? { h: l.h } : {}), ...(side === 'in' ? { st: this.g.status[i], test: this.isTest(i) || undefined } : {}) }; }

  file(path) {
    const i = this.id(path), f = this.facts[i], e = this.g.entry[i];
    const used = this.inn[i].map((l) => this.link(l, 'in')).sort((a, b) => Number(Boolean(a.test)) - Number(Boolean(b.test)) || a.p.localeCompare(b.p));
    const packs = new Map();
    for (const x of this.g.external) if (x.f === i) { if (!packs.has(x.p)) packs.set(x.p, new Set()); x.n.forEach((n) => packs.get(x.p).add(n)); }
    return {
      key: `f:${path}`, path, name: baseOf(path), module: this.modules.of[i], moduleName: this.name(this.modules.of[i]), crumbs: this.crumbs(this.modules.of[i]), unit: this.unitFile[i],
      status: this.g.status[i], entry: e, sure: this.sure[i] ? { ...this.sure[i], of: this.sure[i].of !== undefined ? this.code[this.sure[i].of] : undefined } : undefined, broken: f.broken, gen: f.gen, barrel: f.barrel, lines: f.lines, test: this.isTest(i),
      offers: f.offers, used: f.usedCount, pct: e && !this.isTest(i) ? null : f.offers ? Math.round((f.usedCount / f.offers) * 100) : null,
      exports: f.exports.map((x) => { const u = x.uses.filter((y) => y.f !== i); return { n: x.n, as: x.as, k: x.k, l: x.l, v: x.v, t: x.t, own: x.u, count: new Set(u.map((y) => y.f)).size, uses: dedupe(u).slice(0, 60).map((y) => ({ p: this.code[y.f], l: y.l, st: this.g.status[y.f], ...(y.w ? { w: 1 } : {}) })) }; }),
      stars: f.stars?.map((s) => s.s), members: f.members.map((m) => ({ o: m.o, n: m.n, l: m.l, v: m.v, p: m.p })),
      usedBy: used.slice(0, 400), usedByCount: new Set(this.inn[i].map((l) => l.f)).size,
      uses: this.out[i].map((l) => this.link(l, 'out')).sort((a, b) => a.p.localeCompare(b.p)).slice(0, 400), packages: [...packs].map(([p, n]) => ({ p, n: [...n] })),
      chain: this.chain(i), impact: this.impact([i]),
      cycles: this.tangles.cycles.map((c, at) => ({ at, size: c.size, has: c.files.includes(i) })).filter((c) => c.has).slice(0, 5),
      dupes: this.clones.map((c, at) => ({ at, kind: c.kind, lines: c.lines, here: c.at.find((a) => a.f === i), n: c.at.length })).filter((c) => c.here).slice(0, 20).map((c) => ({ at: c.at, kind: c.kind, lines: c.lines, n: c.n, l: c.here.l, e: c.here.e, name: c.here.n })),
      missing: this.tangles.broken.filter((b) => b.f === i).map((b) => ({ s: b.s, l: b.l })),
    };
  }

  place(key) {
    if (key[0] === 'f') return this.file(key.slice(2));
    const ids = this.filesOf(key), set = new Set(ids), s = this.stats(ids);
    const own = this.unitFile[ids[0]];
    const other = (i) => (this.unitFile[i] !== own && this.real.length > 1 ? `u:${this.unitFile[i]}` : this.modules.of[i]);
    const inn = new Map(), out = new Map(), names = new Map();
    const note = (m, k, l) => { const g = m.get(k) || m.set(k, { key: k, files: new Set(), names: new Set(), n: 0 }).get(k); g.n++; g.files.add(l.f); l.n.forEach((x) => g.names.add(x)); };
    for (const i of ids) {
      for (const l of this.inn[i]) if (!set.has(l.f) && !this.isTest(l.f)) { note(inn, other(l.f), l); for (const n of l.n) if (n !== '*') { const k = `${this.code[i]}\0${n}`; (names.get(k) || names.set(k, new Set()).get(k)).add(l.f); } }
      if (!this.isTest(i)) for (const l of this.out[i]) if (!set.has(l.t)) note(out, other(l.t), l);
    }
    const list = (m) => [...m.values()].map((g) => ({ key: g.key, name: this.name(g.key), path: g.key.slice(2), files: g.files.size, n: g.n, names: [...g.names].slice(0, 12), more: Math.max(0, g.names.size - 12) })).sort((a, b) => b.n - a.n);
    const packs = new Map();
    for (const x of this.g.external) if (set.has(x.f) && !this.isTest(x.f)) push(packs, x.p, x.f);
    const inner = ids.filter((i) => !this.isTest(i));
    const u = key[0] === 'u' ? this.byUnit.get(key.slice(2)) : null;
    return {
      key, name: this.name(key), kind: this.kind(key), path: key.slice(2), crumbs: this.crumbs(key), stats: s, unit: u && { type: u.type, name: u.pkg?.name || u.name },
      usedBy: list(inn), uses: list(out), packages: [...packs].map(([p, f]) => ({ p, n: new Set(f).size })).sort((a, b) => b.n - a.n).slice(0, 60),
      top: [...names].map(([k, v]) => { const [p, n] = k.split('\0'); return { p, n, count: v.size }; }).sort((a, b) => b.count - a.count).slice(0, 25),
      private: inner.filter((i) => !this.g.entry[i] && this.g.status[i] === 'live' && this.inn[i].length && this.inn[i].every((l) => set.has(l.f))).length,
      dead: inner.filter((i) => this.g.status[i] === 'dead').map((i) => ({ p: this.code[i], lines: this.facts[i].lines, maybe: this.sure[i]?.maybe })).sort((a, b) => b.lines - a.lines).slice(0, 200),
      unused: inner.filter((i) => this.judged(i)).flatMap((i) => this.facts[i].exports.filter((x) => this.unusedExport(x)).map((x) => ({ p: this.code[i], n: x.n, as: x.as, k: x.k, l: x.l, v: x.v }))).slice(0, 200),
      files: inner.map((i) => ({ p: this.code[i], lines: this.facts[i].lines, in: new Set(this.inn[i].map((l) => l.f)).size, st: this.g.status[i], entry: this.g.entry[i]?.kind })).sort((a, b) => b.in - a.in).slice(0, 300),
      impact: this.impact(ids), mutual: this.tangles.mutual.filter((m) => m.a === key || m.b === key).map((m) => this.mutualRow(m)),
    };
  }

  /** The imports behind one line on the map. */
  edge(a, b) {
    const A = new Set(this.filesOf(a)), B = new Set(this.filesOf(b));
    const at = this.links.filter((l) => A.has(l.f) && B.has(l.t) && !(A.has(l.t) && B.has(l.f)));
    return { a: { key: a, name: this.name(a) }, b: { key: b, name: this.name(b) }, count: at.length, at: at.slice(0, 500).map((l) => ({ from: this.code[l.f], to: this.code[l.t], l: l.l, n: l.n, k: l.k, ...(l.ty ? { ty: 1 } : {}), ...(l.via !== undefined ? { via: this.code[l.via] } : {}), test: this.isTest(l.f) || undefined })) };
  }

  /** What would feel a change here: everything that depends on it, directly or not. */
  impact(ids) {
    const start = new Set(ids), seen = new Set(ids), q = [...ids];
    while (q.length) for (const l of this.inn[q.pop()]) if (!l.rg && !seen.has(l.f)) { seen.add(l.f); q.push(l.f); } // a module that only lists a class does not break with it
    let files = 0, tests = 0;
    const mods = new Map();
    for (const i of seen) { if (start.has(i)) continue; if (this.isTest(i)) { tests++; continue; } files++; const m = this.modules.of[i]; mods.set(m, (mods.get(m) || 0) + 1); }
    const own = this.total ? this.total.files - this.total.tests : this.code.length;
    return { files, tests, pct: own ? Math.round((files / own) * 1000) / 10 : 0, modules: [...mods].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([key, n]) => ({ key, name: this.name(key), n })), moduleCount: mods.size };
  }

  /** How a file is reached from where the project starts. */
  chain(i) {
    if (!this.parents) {
      this.parents = new Int32Array(this.code.length).fill(-2);
      const walkFrom = (roots) => { const q = roots.filter((r) => this.parents[r] === -2); q.forEach((r) => { this.parents[r] = -1; }); for (let k = 0; k < q.length; k++) for (const l of this.out[q[k]]) if (!l.rg && this.parents[l.t] === -2) { this.parents[l.t] = q[k]; q.push(l.t); } };
      const roots = this.g.entry.map((e, k) => [e, k]).filter(([e]) => e);
      walkFrom(roots.filter(([e]) => ['app', 'framework', 'public'].includes(e.kind)).map(([, k]) => k));
      walkFrom(roots.filter(([e]) => !testy(e)).map(([, k]) => k));
      walkFrom(roots.map(([, k]) => k));
    }
    if (this.parents[i] === -2) return [];
    const out = [i];
    while (this.parents[out[0]] >= 0) out.unshift(this.parents[out[0]]);
    return out.map((k, at) => ({ p: this.code[k], ...(at ? { n: this.out[out[at - 1]].find((l) => l.t === k)?.n.slice(0, 6) } : { entry: this.g.entry[k]?.kind, why: this.g.entry[k]?.why }) }));
  }

  /** Shortest way from one place to another, following real use. */
  trace(a, b) {
    const go = (from, to, any = false) => {
      const goal = new Set(this.filesOf(to)), prev = new Map(this.filesOf(from).filter((i) => !goal.has(i)).map((i) => [i, null])), q = [...prev.keys()];
      for (let k = 0; k < q.length; k++) for (const l of this.out[q[k]]) {
        if (prev.has(l.t) || (l.rg && !any)) continue;
        prev.set(l.t, l);
        if (goal.has(l.t)) { const p = []; for (let x = l; x; x = prev.get(x.f)) p.unshift({ from: this.code[x.f], to: this.code[x.t], n: x.n.slice(0, 8), l: x.l, k: x.k, ...(x.via !== undefined ? { via: this.code[x.via] } : {}) }); return p; }
        q.push(l.t);
      }
      return null;
    };
    return { a: { key: a, name: this.name(a) }, b: { key: b, name: this.name(b) }, there: go(a, b) || go(a, b, true), back: go(b, a) || go(b, a, true) };
  }

  search(q, limit = 40) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const hit = (s) => words.every((w) => s.includes(w)), out = [];
    const score = (name) => { const n = name.toLowerCase(), w = words.join(' '); return n === w ? 0 : n.startsWith(w) ? 1 : n.includes(w) ? 2 : 3; };
    for (const u of this.real) if (this.real.length > 1 && hit(`${u.dir} ${u.label}`.toLowerCase())) out.push({ key: `u:${u.dir}`, name: u.label, kind: u.type, path: u.dir, s: score(u.label || '') - 0.5 });
    for (const m of this.modules.list) if (m.key[0] !== 'u' && hit(m.key.slice(2).toLowerCase())) out.push({ key: m.key, name: this.name(m.key), kind: 'module', path: m.key.slice(2), s: score(this.name(m.key)) });
    this.code.forEach((f, i) => {
      if (hit(f.toLowerCase())) out.push({ key: `f:${f}`, name: baseOf(f), kind: 'file', path: f, s: score(baseOf(f)) + 0.2, st: this.g.status[i] });
      for (const x of this.facts[i].exports) if (x.n !== 'default' && x.k !== 'reexport' && hit(x.n.toLowerCase())) out.push({ key: `f:${f}`, name: x.n, kind: x.k, path: f, l: x.l, s: score(x.n) + 0.1, v: x.v });
    });
    return out.sort((a, b) => a.s - b.s || a.path.length - b.path.length).slice(0, limit).map(({ s: _, ...x }) => x);
  }

  /* ---------- lists ---------- */
  moduleRows() {
    if (this.rows) return this.rows;
    const ids = new Map();
    this.modules.of.forEach((k, i) => push(ids, k, i));
    this.rows = this.modules.list.filter((m) => ids.has(m.key)).map((m) => {
      const list = ids.get(m.key), set = new Set(list), into = new Set(), from = new Set(), mods = new Set();
      for (const i of list) { for (const l of this.inn[i]) if (!l.rg && !set.has(l.f) && !this.isTest(l.f)) { into.add(l.f); mods.add(this.modules.of[l.f]); } if (!this.isTest(i)) for (const l of this.out[i]) if (!set.has(l.t)) from.add(this.modules.of[l.t]); }
      return { key: m.key, name: this.name(m.key), path: m.key.slice(2), unit: this.name(`u:${m.unit}`), in: into.size, inModules: mods.size, out: from.size, reach: this.impact(list).pct, ...pickStats(this.stats(list)) };
    }).filter((r) => r.files > r.tests).sort((a, b) => b.in - a.in);
    return this.rows;
  }

  clean() {
    if (this.cleaned) return this.cleaned;
    const st = this.g.status, dead = st.map((s, i) => [s, i]).filter(([s, i]) => s === 'dead' || (s === 'test' && this.sure[i])).map(([, i]) => i), set = new Set(dead);
    // A dead file that nobody imports leads; what only it uses follows, and can go with it.
    const seen = new Set(), islands = [];
    const collect = (i) => { const tail = [], q = [i]; seen.add(i); while (q.length) for (const l of this.out[q.pop()]) if (set.has(l.t) && !seen.has(l.t)) { seen.add(l.t); tail.push(l.t); q.push(l.t); } return tail; };
    const roots = dead.filter((i) => !this.inn[i].some((l) => set.has(l.f)));
    for (const i of [...roots, ...dead]) if (!seen.has(i)) { const tail = collect(i); islands.push({ i, tail }); }
    const row = ({ i, tail }) => ({ p: this.code[i], lines: this.facts[i].lines, all: tail.reduce((n, t) => n + this.facts[t].lines, this.facts[i].lines), tail: tail.map((t) => this.code[t]), maybe: this.sure[i]?.maybe, family: this.sure[i]?.key, barrel: this.barrelOf(i), reg: this.registeredIn(i), tested: this.inn[i].some((l) => this.isTest(l.f)) || undefined });
    const rows = islands.map(row).sort((a, b) => b.all - a.all);
    const families = new Map();
    for (const r of rows.filter((x) => x.maybe === 'family')) push(families, r.family, r);
    const pick = (f) => this.code.flatMap((p, i) => (this.judged(i) ? f(i, p) : []));
    const exports = pick((i, p) => { const n = this.facts[i].exports.filter((x) => this.unusedExport(x)).map((x) => ({ n: x.n, as: x.as, k: x.k, l: x.l, v: x.v, lines: x.e - x.l + 1 })); return n.length ? [{ p, n }] : []; });
    const members = pick((i, p) => { const n = this.facts[i].members.filter((m) => m.v === 'none').map((m) => ({ o: m.o, n: m.n, l: m.l, p: m.p, lines: m.e - m.l + 1 })); return n.length ? [{ p, n }] : []; });
    const tests = this.code.map((p, i) => ({ p, i })).filter(({ i }) => st[i] === 'test' && !this.isTest(i) && !this.sure[i]).map(({ p, i }) => ({ p, lines: this.facts[i].lines, by: [...new Set(this.inn[i].filter((l) => this.isTest(l.f)).map((l) => this.code[l.f]))].slice(0, 3) })).sort((a, b) => b.lines - a.lines);
    this.cleaned = {
      files: rows.filter((r) => !r.maybe).slice(0, 1500), fileCount: rows.filter((r) => !r.maybe).reduce((n, r) => n + 1 + r.tail.length, 0),
      maybe: rows.filter((r) => r.maybe && r.maybe !== 'family').slice(0, 500), families: [...families].map(([key, list]) => ({ key, count: list.length, lines: list.reduce((n, r) => n + r.all, 0), list: list.slice(0, 300) })).sort((a, b) => b.count - a.count),
      exports: exports.sort((a, b) => b.n.length - a.n.length).slice(0, 1500), members: members.sort((a, b) => b.n.length - a.n.length).slice(0, 600), tests: tests.slice(0, 600), testCount: tests.length,
      spare: (this.wiring?.spare || []).slice(0, 1500), silent: (this.wiring?.silent || []).slice(0, 1500),
      packages: this.packages.packages.filter((p) => p.state === 'unused' || p.state === 'dead').map((p) => ({ name: p.name, manager: p.manager, in: p.in, state: p.state, prod: p.prod })), keep: this.keep,
    };
    return this.cleaned;
  }
  /** The modules that list it although nothing asks for it. */
  registeredIn(i) { const l = this.inn[i].filter((x) => x.rg && this.g.status[x.f] === 'live').slice(0, 8).map((x) => ({ p: this.code[x.f], l: x.l })); return l.length ? l : undefined; }
  /** The index file that still re-exports it: the reason other tools count it as used. */
  barrelOf(i) { const b = this.g.passes.find((p) => p.t === i && this.g.status[p.f] !== 'dead'); return b && this.code[b.f]; }

  dupes({ tests = false, limit = 400 } = {}) {
    const list = this.clones.map((c, at) => ({ ...c, id: at })).filter((c) => Boolean(c.test) === tests);
    return { count: list.length, tests: this.clones.filter((c) => c.test).length, list: list.slice(0, limit).map((c) => ({ id: c.id, kind: c.kind, lines: c.lines, extra: c.extra, at: c.at.slice(0, 40).map((a) => ({ p: this.code[a.f], l: a.l, e: a.e, n: a.n, st: this.g.status[a.f] })), n: c.at.length, across: new Set(c.at.map((a) => this.modules.of[a.f])).size > 1 })) };
  }

  mutualRow(m) { return { a: { key: m.a, name: this.name(m.a) }, b: { key: m.b, name: this.name(m.b) }, there: m.there, back: m.back, at: m.at.slice(0, 40).map((x) => ({ from: this.code[x.f], to: this.code[x.t], l: x.l, n: x.n, ...(x.ty ? { ty: 1 } : {}) })) }; }
  knots() {
    const t = this.tangles, P = (i) => this.code[i];
    return {
      repeated: (this.wiring?.twice || []).slice(0, 400), unimported: (this.wiring?.lost || []).slice(0, 400),
      cycles: t.cycles.slice(0, 300).map((c, at) => ({ id: at, size: c.size, cut: c.cut, test: c.test, steps: c.steps.map((s) => ({ from: P(s.f), to: P(s.t), l: s.l, n: s.n, k: s.k, onlyTypes: s.onlyTypes || undefined })), hubs: c.hubs.map((h) => ({ p: P(h.f), in: h.in, barrel: h.barrel || undefined })), files: c.files.slice(0, 100).map(P) })), cycleCount: t.cycles.length,
      mutual: t.mutual.slice(0, 200).map((m) => this.mutualRow(m)), mutualCount: t.mutual.length,
      borders: t.borders.slice(0, 200).map((b) => ({ kind: b.kind, a: { key: `u:${b.a}`, name: this.name(`u:${b.a}`) }, b: { key: `u:${b.b}`, name: this.name(`u:${b.b}`) }, count: b.count, at: b.at.map((x) => ({ from: P(x.f), to: P(x.t), l: x.l, s: x.s })) })), borderCount: t.borders.length,
      broken: t.broken.slice(0, 300).map((b) => ({ p: P(b.f), s: b.s, l: b.l })), brokenCount: t.broken.length,
      sameName: t.sameName.slice(0, 300).map((s) => ({ ...s, at: s.at.map((a) => ({ p: P(a.f), l: a.l, k: a.k, uses: a.uses })) })), sameNameCount: t.sameName.length,
      twins: t.twins.slice(0, 100).map((x) => x.files.map(P)), hubs: t.hubs.map((h) => ({ p: P(h.f), in: h.in, out: h.out, lines: h.lines })),
    };
  }
  packs() { return { ...this.packages, packages: this.packages.packages.map((p) => ({ ...p, at: p.at.slice(0, 60).map((x) => ({ p: this.code[x.f], l: x.l })) })), ghosts: this.packages.ghosts.map((g) => ({ ...g, at: g.at.map((x) => ({ p: this.code[x.f], l: x.l })) })) }; }
  report() { return { id: this.scan, project: { name: this.project.name, path: this.project.path }, at: this.at, took: this.took, total: this.total, units: this.real.map((u) => ({ key: `u:${u.dir}`, name: u.label, type: u.type })), keep: this.keep }; }
}

const dedupe = (uses) => { const seen = new Set(); return uses.filter((u) => { const k = `${u.f}:${u.l}`; if (seen.has(k)) return false; seen.add(k); return true; }); };
const pickStats = ({ files, lines, pct, offers, used, dead, maybe, testOnly, tests, circle, state, deadLines }) => ({ files, lines, pct, offers, used, dead, maybe, testOnly, tests, circle, state, deadLines });
const testOnlyLevel = (ids, m) => ids?.every((i) => m.isTest(i));

/** Mark the light lines that another route already implies, so a busy map can show its skeleton first. */
function reduce(edges) {
  const out = new Map(), inn = new Map();
  for (const e of edges) { push(out, e.a, e); push(inn, e.b, e); }
  // Line the parts up from users to used; what still points backwards is a tangle and always stays visible.
  const left = new Set([...out.keys(), ...inn.keys()]), head = [], tail = [];
  const sum = (l, side) => (l || []).reduce((n, e) => n + (left.has(e[side]) ? e.n : 0), 0);
  while (left.size) {
    for (let moved = true; moved;) { moved = false; for (const v of [...left]) if (!sum(out.get(v), 'b')) { tail.push(v); left.delete(v); moved = true; } else if (!sum(inn.get(v), 'a')) { head.push(v); left.delete(v); moved = true; } }
    let best, top = -Infinity;
    for (const v of left) { const d = sum(out.get(v), 'b') - sum(inn.get(v), 'a'); if (d > top) { top = d; best = v; } }
    if (best !== undefined) { head.push(best); left.delete(best); }
  }
  const order = [...head, ...tail.reverse()], at = new Map(order.map((k, i) => [k, i])), reach = new Map();
  for (const v of [...order].reverse()) {
    const next = (out.get(v) || []).filter((e) => at.get(e.b) > at.get(v)), all = new Set(), weight = (out.get(v) || []).reduce((n, e) => n + e.n, 0);
    for (const e of next) for (const r of reach.get(e.b)) all.add(r);
    for (const e of next) { if (all.has(e.b) && !e.both && e.n < weight * 0.25) e.x = 1; all.add(e.b); }
    reach.set(v, all);
  }
}
