/** Join the files: follow every imported name to the file that really defines it, then see what is reached. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { baseOf, dirOf, join, norm, push, stemOf } from '../util.js';
import { readTemplates, wiring } from './wiring.js';


export async function link({ root, files, code, facts, units, unitOf, resolver, entries, composer }) {
  const n = code.length, index = new Map(code.map((f, i) => [f, i]));
  const links = [];    // who really uses whom: { f, t, n: names, l: line, k, ty: type only, via }
  const imports = [];  // what the code literally says, for cycles: { f, t, l, k, ty, n }
  const passes = [];   // re-exports: { f, t }
  const external = []; // { f, p: package, l, ty, k, n }
  const broken = [];   // { f, s, l }
  const table = facts.map((f) => { const m = new Map(); for (const x of f.exports) if (!m.has(x.n)) { x.uses = []; m.set(x.n, x); } else x.uses = m.get(x.n).uses; return m; });

  const target = (i, spec) => { const r = resolver.resolve(code[i], spec); return r.file !== undefined ? index.get(r.file) : undefined; };

  /* ---- PHP and Blade indexes ---- */
  const classes = new Map(), functions = new Map(), views = new Map(), pages = new Map();
  facts.forEach((f, i) => {
    if (f.blade) {
      const m = /(?:^|\/)(?:resources\/views|views|Resources\/views)\/(.+)\.blade\.php$/.exec(code[i]);
      if (m) { const v = m[1].replaceAll('/', '.'); push(views, v, i); if (v.endsWith('.index')) push(views, v.slice(0, -6), i); const last = v.split('.'); if (last.length > 1 && last.at(-1) === last.at(-2)) push(views, last.slice(0, -1).join('.'), i); }
      return;
    }
    if (f.php) for (const x of f.exports) (x.k === 'function' ? functions : classes).set(x.fq.toLowerCase(), { i, x });
    const p = /(?:^|\/)(?:Pages|pages)\/(.+)\.(vue|tsx|jsx|svelte|ts|js)$/.exec(code[i]);
    if (p) push(pages, p[1], i);
  });
  const near = (list, i) => list && (list.length === 1 ? list[0] : list.find((j) => unitOf(code[j]) === unitOf(code[i])) ?? list[0]);

  /* ---- following names ---- */
  const memo = new Map();
  /** Where a name exported by file i is defined, and the re-exports it passes through. */
  function origin(i, name, seen = new Set()) {
    const key = `${i}\0${name}`;
    if (memo.has(key)) return memo.get(key);
    if (seen.has(key)) return null;
    seen.add(key);
    let r = null;
    const x = table[i].get(name);
    if (x) {
      if (x.k !== 'reexport') r = { i, x, through: [] };
      else {
        const t = target(i, x.from);
        if (t === undefined) r = { i, x, through: [] };
        else if (x.im === '*') r = { i: t, all: true, through: [x] };
        else { const o = origin(t, x.im, seen); r = o ? { ...o, through: [x, ...o.through] } : { i: t, x: null, through: [x] }; }
      }
    } else if (name !== 'default') for (const s of facts[i].stars || []) { const t = target(i, s.s); if (t === undefined) continue; const o = origin(t, name, seen); if (o) { r = o; break; } }
    memo.set(key, r);
    return r;
  }
  /** Everything a file offers, including what it passes on. */
  function everything(i, seen = new Set()) {
    if (seen.has(i)) return [];
    seen.add(i);
    const out = [];
    for (const name of table[i].keys()) { const o = origin(i, name); if (!o) continue; if (o.all) out.push(...everything(o.i, seen).map((y) => ({ ...y, through: [...o.through, ...y.through] }))); else out.push(o); }
    for (const s of facts[i].stars || []) { const t = target(i, s.s); if (t !== undefined) out.push(...everything(t, seen)); }
    return out;
  }
  const testy = (i) => ['test', 'story'].includes(entries.get(code[i])?.kind);
  const wires = wiring({ code, facts, origin, target, external: (i, s) => Boolean(resolver.resolve(code[i], s).pkg), loose: await readTemplates({ root, files, code, facts }), isTest: testy });
  function use(i, t, names, imp, kind) {
    const hits = new Map(), real = new Set(), lines = new Map(); // defining file -> names; files asked for more than a registration
    let only = null; // the name just being followed only registers its class: [name, the list it sits in]
    const note = (j, name) => { push(hits, j, name); if (only?.[2] && !lines.has(j)) lines.set(j, only[2]); if (!only || !wires?.judged(j, name)) real.add(j); };
    const mark = (o, whole) => { const u = { f: i, l: imp.l, ...(only && wires?.judged(o.i, o.x?.n === 'default' ? o.x.as : o.x?.n) ? { r: 1 } : {}), ...(only ? { s: 1 } : {}), ...(imp.t ? { t: 1 } : {}), ...(whole ? { w: 1 } : {}) }; o.x?.uses.push(u); for (const y of o.through) y.uses.push(u); };
    for (const name of names) {
      if (name === '*') { const all = everything(t); for (const o of all) { mark(o, true); note(o.i, '*'); } if (!all.length) note(t, '*'); continue; }
      only = imp.r?.find((r) => r[0] === name) || null;
      const o = origin(t, name);
      if (!o) { note(t, name); const d = table[t].get('default'); if (d?.k && !d.uses.some((u) => u.f === i)) d.uses.push({ f: i, l: imp.l }); continue; }
      if (o.all) { for (const y of everything(o.i)) { mark(y, true); note(y.i, '*'); } for (const y of o.through) y.uses.push({ f: i, l: imp.l }); note(o.i, '*'); continue; }
      mark(o); note(o.i, o.x && o.x.n === 'default' ? o.x.as || 'default' : o.x?.n || name);
    }
    if (!names.length) note(t, null);
    for (const [j, list] of hits) if (j !== i) links.push({ f: i, t: j, n: [...new Set(list.filter(Boolean))], l: (!real.has(j) && lines.get(j)) || imp.l, k: kind, ...(real.has(j) ? {} : { rg: 1, ...(only?.[1] ? { ls: only[1] } : {}) }), ...(imp.t ? { ty: 1 } : {}), ...(j !== t ? { via: t } : {}) });
  }

  const missing = [];
  facts.forEach((f, i) => {
    for (const imp of f.imports) {
      if (imp.k === 'glob') {
        for (const g of resolver.glob(code[i], imp.s)) { const t = index.get(g); if (t !== undefined && t !== i) { use(i, t, ['*'], imp, 'glob'); imports.push({ f: i, t, l: imp.l, k: 'glob', n: ['*'] }); } }
        continue;
      }
      const r = resolver.resolve(code[i], imp.s);
      if (r.pkg) { external.push({ f: i, p: r.pkg, l: imp.l, k: imp.k, n: imp.n, ...(imp.t ? { ty: 1 } : {}) }); continue; }
      if (r.missing !== undefined) { if (imp.k !== 'url') missing.push({ f: i, s: imp.s, l: imp.l, at: r.missing, unit: r.unit }); continue; }
      const t = r.file === undefined ? undefined : index.get(r.file);
      if (t === undefined || t === i) continue;
      imports.push({ f: i, t, l: imp.l, k: imp.k, n: imp.n, s: imp.s, ...(imp.t ? { ty: 1 } : {}), ...(r.unit !== undefined ? { pk: 1 } : {}) });
      if (imp.k === 'reexport') { passes.push({ f: i, t, l: imp.l }); continue; }
      use(i, t, imp.n, imp, imp.k);
    }
    if (!f.php) return;
    const self = new Set(f.exports.map((x) => x.fq?.toLowerCase()));
    const named = (hit, l, k, name) => { hit.x.uses.push({ f: i, l }); if (hit.i !== i) { links.push({ f: i, t: hit.i, n: [name || hit.x.n], l, k }); imports.push({ f: i, t: hit.i, l, k: 'class', n: [hit.x.n] }); } };
    for (const [fq, l, up] of f.refs) {
      const hit = classes.get(fq.toLowerCase());
      if (hit) { if (!self.has(fq.toLowerCase())) named(hit, l, up ? 'extends' : 'class'); continue; }
      const p = composer?.packageOf(fq);
      if (p) external.push({ f: i, p, l, k: 'class', n: [fq.slice(fq.lastIndexOf('\\') + 1)], php: 1 });
    }
    for (const c of f.calls) { const hit = functions.get(c.toLowerCase()); if (hit && hit.i !== i) named(hit, 1, 'call'); }
    for (const [v, l] of f.views) { const j = near(views.get(v.replace(/^[\w-]+::/, '').replaceAll('/', '.')), i); if (j !== undefined) named({ i: j, x: facts[j].exports[0] }, l, 'view', v); }
    for (const [p, l] of f.pages) { const j = near(pages.get(p), i); if (j !== undefined) { const d = table[j].get('default'); d?.uses.push({ f: i, l }); links.push({ f: i, t: j, n: [p], l, k: 'page' }); } }
    for (const [tag, l] of f.xtags || []) {
      const live = tag.startsWith('livewire:'), bare = tag.replace(/^livewire:/, '').replace(/^[\w-]+::/, '');
      const suffix = bare.split('.').map((s) => s.split('-').map((w) => w && w[0].toUpperCase() + w.slice(1)).join('')).join('\\').toLowerCase();
      const cls = (live ? ['app\\livewire\\', 'app\\http\\livewire\\'] : ['app\\view\\components\\']).map((p) => classes.get(p + suffix)).find(Boolean);
      const view = near(views.get(`${live ? 'livewire' : 'components'}.${bare}`), i);
      if (cls) named(cls, l, 'tag');
      if (view !== undefined) named({ i: view, x: facts[view].exports[0] }, l, 'tag', bare);
    }
  });

  /* ---- Angular templates ---- */
  // A list of classes that another file exports registers them only if every reader of the list does.
  for (const l of links) if (l.ls && table[l.f].get(l.ls)?.uses.some((u) => u.f !== l.f && !u.s)) { delete l.rg; for (const x of facts[l.t].exports) for (const u of x.uses) if (u.f === l.f) delete u.r; }
  for (const { from, to } of wires?.shown || []) {
    const x = facts[to.i].exports.find((e) => e.n === to.n || e.as === to.n), line = from.tpl.els.find(([t]) => to.selector?.some((s) => s.tag === t))?.[1];
    if (from.i === to.i) { if (x && !x.u) x.u = 1; continue; }
    x?.uses.push({ f: from.i, l: from.html ? from.l : line || from.l, h: 1 });
    links.push({ f: from.i, t: to.i, n: [to.n], l: from.html ? from.l : line || from.l, k: 'template', ...(from.html ? { h: `${from.html}${line ? `:${line}` : ''}` } : {}) });
  }

  /* ---- names a framework imports for you ---- */
  const autoUnits = new Map();
  for (const u of units) {
    const nuxt = u.all.nuxt || u.all.nuxt3, comps = nuxt || u.all['unplugin-vue-components'], fns = nuxt || u.all['unplugin-auto-import'];
    if (comps || fns) autoUnits.set(u.dir, { comps: comps && new Map(), fns: fns && new Map() });
  }
  if (autoUnits.size) {
    code.forEach((f, i) => {
      const a = autoUnits.get(unitOf(f));
      if (!a) return;
      const m = /(?:^|\/)components\/(.+)\.(vue|tsx|jsx)$/.exec(f);
      if (m && a.comps) {
        const parts = m[1].split('/').map((s) => s.split(/[-_.]/).map((w) => w && w[0].toUpperCase() + w.slice(1)).join(''));
        if (parts.at(-1) === 'Index') parts.pop();
        a.comps.set(parts.at(-1), i);
        // Nuxt puts the folder in front, without repeating it: base/BaseButton → BaseButton.
        let full = '';
        for (const p of parts) full = p.startsWith(full) && full ? p : full + p;
        a.comps.set(full, i); a.comps.set(`Lazy${full}`, i); a.comps.set(parts.join(''), i);
      }
      if (a.fns && /(^|\/)(composables|utils|stores?|hooks|shared)\/[^/]+(\/index)?\.(ts|js|mjs)$/.test(f)) for (const x of facts[i].exports) a.fns.set(x.n === 'default' ? stemOf(f).replace(/[-_](\w)/g, (_, c) => c.toUpperCase()) : x.n, { i, x });
    });
    facts.forEach((f, i) => {
      const a = autoUnits.get(unitOf(code[i]));
      if (!a) return;
      for (const t of f.tags || []) { const j = a.comps?.get(t); if (j !== undefined && j !== i) { table[j].get('default')?.uses.push({ f: i, l: 1 }); links.push({ f: i, t: j, n: [t], l: 1, k: 'auto' }); } }
      for (const w of f.free || []) { const h = a.fns?.get(w); if (h && h.i !== i) { h.x.uses.push({ f: i, l: 1 }); links.push({ f: i, t: h.i, n: [w], l: 1, k: 'auto' }); } }
    });
  }

  // Not in our list may just mean git ignores it (generated code). Only what is absent from the disk is broken.
  await Promise.all([...new Map(missing.map((m) => [`${m.f}\0${m.s}`, m])).values()].slice(0, 5000).map(async (m) => {
    const base = path.join(root, m.at.replace(/^[@~]\//, ''));
    const found = await Promise.any(['', '.ts', '.tsx', '.js', '.d.ts', '.json', '/index.ts', '/index.js', '.vue'].map((e) => fs.access(base + e))).then(() => true, () => false);
    if (!found && !files.ignored?.(norm(m.at.replace(/^[@~]\//, '')) || '')) broken.push({ f: m.f, s: m.s, l: m.l, ...(m.unit !== undefined ? { unit: m.unit } : {}) });
  }));

  // Folders loaded by pattern from ordinary code: entities: ['dist/**/*.entity.js']
  facts.forEach((f, i) => {
    if (entries.get(code[i])?.kind === 'config' || f.php) return;
    for (const s of f.paths) if (/[\w}]\.[\w-]*[a-z][\w-]*\.?\{?\.?[jt]s|\*[\w.-]*[A-Za-z]{3,}[\w.-]*\{?\.?[jt]s/.test(s.slice(s.lastIndexOf('*'))) && s.includes('*')) for (const p of new Set([s, s.replace(/(^|\/)dist\//, '$1src/')])) for (const g of resolver.glob(code[i], (/^[./]/.test(p) ? p : `/${p}`).replace(/\.(js|\{[^}]*\})$/, '.{ts,js}'))) if (!entries.has(g)) entries.set(g, { kind: 'script', why: 'glob' });
  });

  // Folders read at run time, and class names put together from a namespace.
  const load = (j, why, from) => { if (!entries.has(code[j])) { entries.set(code[j], { kind: 'script', why, from: code[from] }); } };
  const byDir = new Map();
  code.forEach((f, i) => push(byDir, dirOf(f), i));
  const dirs = [...byDir.keys()].sort();
  facts.forEach((f, i) => {
    for (const ns of f.dynamic || []) for (const [fq, hit] of classes) if (fq.startsWith(`${ns.toLowerCase()}\\`) && !fq.slice(ns.length + 1).includes('\\')) load(hit.i, 'dynamic-class', i);
    if (!f.scan || ['test', 'config', 'story'].includes(entries.get(code[i])?.kind)) return;
    const here = dirOf(code[i]), unit = unitOf(code[i]);
    const named = f.php ? f.paths.map((s) => (s.includes('*') ? dirOf(s) : s)) : f.scan;
    if (f.scan === 2) for (const j of byDir.get(here)) if (j !== i) load(j, 'folder-scan', i);
    for (const s of named) {
      const at = s.replace(/^\/+|\/+$/g, '');
      if (!at) continue;
      const bases = f.php ? [here, join(unit, 'app'), unit, join(unit, 'resources')] : [here];
      const hit = bases.map((b) => norm(join(b, at))).find((d) => d && d !== unit && d !== join(unit, 'src') && d !== join(unit, 'app') && dirs.some((x) => x === d || x.startsWith(`${d}/`)));
      if (hit) for (const d of dirs) if (d === hit || d.startsWith(`${hit}/`)) for (const j of byDir.get(d)) if (j !== i) load(j, 'folder-scan', i);
    }
  });

  // Loading an index only to run it also runs what it re-exports: how web components and plugins get registered.
  const onward = new Map();
  for (const p of passes) push(onward, p.f, p.t);
  for (const e of imports) if (e.k === 'side' && onward.has(e.t)) {
    const seen = new Set([e.t]);
    for (const j of seen) { for (const t of onward.get(j) || []) seen.add(t); if (j !== e.t && j !== e.f && facts[j].side) links.push({ f: e.f, t: j, n: [], l: e.l, k: 'side', via: e.t }); }
  }

  /* ---- what is reached ---- */
  const entry = code.map((f) => entries.get(f) || null);
  const isTestKind = (e) => e && (e.kind === 'test' || e.kind === 'story');
  // A starting file hands everything it exports to whoever loads it.
  entry.forEach((e, i) => {
    if (!e) return;
    for (const o of everything(i)) { const u = { f: i, l: 0, e: 1 }; o.x?.uses.push(u); for (const y of o.through) y.uses.push(u); if (o.i !== i) links.push({ f: i, t: o.i, n: [o.x?.n].filter(Boolean), l: 1, k: 'public' }); }
  });
  const strings = new Set();
  facts.forEach((f) => { for (const s of f.paths) { const t = s.replace(/\.\w+$/, '').split('/'); strings.add(f.php && !s.includes('/') ? s : t.slice(-2).join('/')); } });

  const out = Array.from({ length: n }, () => []);
  for (const l of links) if (!l.rg) out[l.f].push(l.t); // being registered does not make a class used
  const reach = (roots) => { const seen = new Uint8Array(n), q = [...roots]; q.forEach((r) => { seen[r] = 1; }); while (q.length) for (const t of out[q.pop()]) if (!seen[t]) { seen[t] = 1; q.push(t); } return seen; };
  const ids = [...entry.keys()];
  const prod = reach(ids.filter((i) => entry[i] && !isTestKind(entry[i]))), all = reach(ids.filter((i) => entry[i]));
  // A pure barrel is alive when somebody imports through it.
  const through = new Uint8Array(n);
  for (const l of links) if (l.via !== undefined && l.k !== 'public') through[l.via] = Math.max(through[l.via], prod[l.f] ? 2 : all[l.f] ? 1 : 0);
  for (let again = true; again;) { again = false; for (const p of passes) { const v = through[p.f] || (prod[p.f] ? 2 : all[p.f] ? 1 : 0); if (v > through[p.t] && !facts[p.t].exports.some((x) => x.k !== 'reexport') && [...table[p.t].values()].some((x) => x.uses.length)) { through[p.t] = v; again = true; } } }
  const status = ids.map((i) => (prod[i] || through[i] === 2 ? 'live' : all[i] || through[i] === 1 ? 'test' : 'dead'));

  // Registered by living code and touched by nothing else but its own test: the test does not make it used.
  const idle = new Set(links.filter((l) => l.rg && status[l.f] === 'live' && status[l.t] === 'test' && !entry[l.t]).map((l) => l.t));
  if (idle.size) {
    const seen = new Uint8Array(n), q = ids.filter((i) => entry[i]);
    q.forEach((i) => { seen[i] = 1; });
    while (q.length) { const i = q.pop(); if (!idle.has(i)) for (const t of out[i]) if (!seen[t]) { seen[t] = 1; q.push(t); } }
    ids.forEach((i) => { if (idle.has(i) || (status[i] === 'test' && all[i] && !seen[i])) status[i] = 'dead'; });
  }

  // Names in strings may be how something is loaded; then we say "maybe" instead of "dead".
  const hinted = (i) => {
    const f = code[i];
    if (facts[i].blade) { const m = /views\/(.+)\.blade\.php$/.exec(f); return m && strings.has(m[1].replaceAll('/', '.')); }
    return strings.has(`${baseOf(dirOf(f))}/${stemOf(f)}`) || (stemOf(f) === 'index' && strings.has(dirOf(f).split('/').slice(-2).join('/')));
  };
  return { index, links, imports, passes, external, broken, entry, status, hinted, isTestKind, wires, known: (fq) => classes.has(fq.toLowerCase()) };
}

/** Say for every export and method whether anything alive asks for it. */
export function judge({ facts, status, entry, mentions, known = () => true }) {
  const spelled = (m) => {
    if (mentions.has(m)) return true;
    // Laravel reads scopeActive as active() and getFullNameAttribute or fullName() as full_name.
    const s = /^scope([A-Z]\w*)$/.exec(m)?.[1], a = /^[gs]et([A-Z]\w*)Attribute$/.exec(m)?.[1] || m;
    const low = (x) => x[0].toLowerCase() + x.slice(1), snake = (x) => low(x).replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
    return (s && mentions.has(low(s))) || mentions.has(low(a)) || mentions.has(snake(a));
  };
  facts.forEach((f, i) => {
    for (const x of f.exports) {
      const uses = x.uses.filter((u) => (u.f !== i || u.e) && !u.r);
      const live = uses.some((u) => status[u.f] === 'live'), tests = uses.some((u) => status[u.f] === 'test');
      x.v = live ? 'used' : tests ? 'tests' : x.u > 0 ? 'local' : 'none';
      if (entry[i] && x.v !== 'used') x.v = 'used';
    }
    // "export function App" plus "export default App" is one thing under two names: a user of either uses it.
    const best = ['none', 'local', 'tests', 'used'];
    for (const d of f.exports) if (d.n === 'default' && d.as) { const twin = f.exports.find((y) => y.n === d.as && y !== d); if (twin) d.v = twin.v = best[Math.max(best.indexOf(d.v), best.indexOf(twin.v))]; }
    const owners = new Map();
    // A parent from a package may call the method itself. Models and controllers are plain enough to judge.
    const foreign = new Set(f.php ? f.exports.filter((x) => x.up?.some((u) => !known(u) && !/\\(Model|Controller|Authenticatable|User|Pivot|FormRequest|JsonResource|Factory)$/.test(u))).map((x) => x.n) : []);
    for (const m of f.members) { m.v = (f.php ? spelled(m.n) : mentions.has(m.n)) ? 'used' : foreign.has(m.o) ? 'unknown' : 'none'; if (m.v === 'used') owners.set(m.o, true); }
    // When not one method of a class is ever named, it is driven by a framework we do not know.
    for (const m of f.members) if (m.v === 'none' && !m.p && !owners.has(m.o) && !f.php) m.v = 'unknown';
    const mine = f.exports.filter((x) => x.k !== 'reexport' && !(x.n === 'default' && x.as && f.exports.some((y) => y.n === x.as)));
    const passed = f.exports.filter((x) => x.k === 'reexport');
    const list = mine.length ? [...mine, ...f.members.filter((m) => !m.p && m.v !== 'unknown')] : passed;
    f.barrel = !mine.length && (passed.length > 0 || f.stars?.length > 0);
    f.offers = list.length;
    f.usedCount = list.filter((x) => x.v === 'used').length;
  });
}
