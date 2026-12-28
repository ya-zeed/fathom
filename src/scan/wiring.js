/**
 * Angular and Nest know a class twice: once where it is registered (a module, an `imports` list) and once where it is
 * really used (a template, a constructor, a route). Imports only show the first. This tells them apart.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { dirOf, join, norm, push } from '../util.js';
import { matches, readSelector, readTemplate } from './template.js';

const SHOWN = new Set(['Component', 'Directive', 'Pipe']);
const GROUP = new Set(['NgModule', 'Module']);

/** Read the templates kept in files of their own. What no component claims (index.html, a cms page) is kept apart. */
export async function readTemplates({ root, files, code, facts }) {
  const html = files.filter((f) => /\.(html|svg)$/.test(f)), known = new Set(html), taken = new Set();
  if (!facts.some((f) => f.ng?.some((c) => SHOWN.has(c.d)))) return [];
  const read = async (p) => { const t = await fs.readFile(path.join(root, p), 'utf8').catch(() => null); return t === null || t.length > 1_000_000 ? null : readTemplate(t); };
  const jobs = [];
  facts.forEach((f, i) => { for (const c of f.ng || []) if (c.url) jobs.push(async () => { const p = norm(join(dirOf(code[i]), c.url)); taken.add(p); c.html = p; c.tpl = known.has(p) ? await read(p) : null; if (!c.tpl) c.lost = 1; }); });
  const run = async (list) => { let at = 0; await Promise.all(Array.from({ length: 16 }, async () => { while (at < list.length) await list[at++](); })); };
  await run(jobs);
  const loose = [];
  await run(html.filter((p) => !taken.has(p) && p.endsWith('.html') && !/(^|\/)(dist|coverage)\//.test(p)).slice(0, 5000).map((p) => async () => { const t = await read(p); if (t) loose.push(t); }));
  return loose;
}

/** Index the classes, and answer whether being registered is all that happens to one. */
export function wiring({ code, facts, origin, target, external, loose, isTest }) {
  const at = new Map(), all = []; // "file\0Class" -> class
  facts.forEach((f, i) => { for (const c of f.ng || []) { c.i = i; all.push(c); at.set(`${i}\0${c.n}`, c); } });
  if (!all.length) return null;
  for (const c of all) if (c.tpl) Object.assign(c.tpl, { tagSet: new Set(c.tpl.tags), attrSet: new Set(c.tpl.attrs), pipeSet: new Set(c.tpl.pipes), classSet: new Set(c.tpl.classes) });
  for (const t of loose) Object.assign(t, { tagSet: new Set(t.tags), attrSet: new Set(t.attrs), pipeSet: new Set(t.pipes), classSet: new Set(t.classes) });

  /** The class a name in file i stands for; { out: 1 } when it comes from a package. */
  function resolve(i, name) {
    const own = at.get(`${i}\0${name}`);
    if (own) return own;
    const b = facts[i].binds?.[name];
    if (!b) return null;
    const t = target(i, b[0]);
    if (t === undefined) return external(i, b[0]) ? { out: 1 } : null;
    const o = origin(t, b[1]);
    return o ? at.get(`${o.i}\0${o.x?.n === 'default' ? o.x.as : o.x?.n}`) || { list: facts[o.i].lists?.[o.x?.n], i: o.i } : null;
  }
  /** Names in a list as classes, with `...LIST` opened up. */
  function classes(c, key, i = c.i, items = c[key], depth = 0) {
    const out = [];
    for (const [name, l] of items || []) {
      const k = name.replace('...', ''), here = facts[i].lists?.[k];
      if (here) { if (depth < 4) out.push(...classes(c, key, i, here, depth + 1).map((x) => ({ ...x, l }))); continue; }
      const r = resolve(i, k);
      if (r?.list) { if (depth < 4) out.push(...classes(c, key, r.i, r.list, depth + 1).map((x) => ({ ...x, l, far: 1 }))); } else out.push({ c: r?.n ? r : null, f: r?.i, name: k, l, lost: !r, out: r?.out });
    }
    return out;
  }
  for (const c of all) {
    if (c.up) { const p = c.up === '*' ? null : resolve(c.i, c.up); if (p?.n) p.parent = 1; else if (c.d === 'Injectable' && c.up !== '*' && facts[c.i].binds?.[c.up] && !p?.out) { /* a plain class of ours */ } else if (c.d === 'Injectable') c.self = 1; }
    if (c.sel) c.selector = readSelector(c.sel);
  }
  // A template we could not read may show anything.
  const blind = all.some((c) => c.lost && !isTest(c.i));
  const judged = (c) => (c.d === 'Injectable' ? !c.self : SHOWN.has(c.d) && !blind);

  /* ---- what a template can see ---- */
  const memo = new Map();
  /** { list: classes a module gives away, open: it may give more than we know } */
  function gives(m, seen = new Set()) {
    if (memo.has(m)) return memo.get(m);
    if (seen.has(m)) return { list: [], open: false, lost: false };
    seen.add(m);
    // open: it may give more than we know. lost: some of that may be ours, because a name in it leads nowhere.
    const list = []; let open = m.more?.includes('exports') || false, lost = open;
    for (const x of classes(m, 'exports')) { if (!x.c) { open = true; lost ||= x.lost; } else if (GROUP.has(x.c.d)) { const g = gives(x.c, seen); list.push(...g.list); open ||= g.open; lost ||= g.lost; } else list.push(x.c); }
    const r = { list: [...new Set(list)], open, lost };
    memo.set(m, r);
    return r;
  }
  const home = new Map(); // component -> modules that declare it
  for (const m of all) if (m.d === 'NgModule') for (const x of classes(m, 'declarations')) if (x.c) push(home, x.c, m);
  const sight = new Map();
  function sees(c) {
    if (sight.has(c)) return sight.get(c);
    const s = new Set([c]);
    // Known in full only when every name in the lists leads somewhere.
    s.whole = c.alone !== false && Boolean(c.imports || c.alone) ? true : home.has(c);
    const take = (m, key) => { for (const x of classes(m, key)) { if (x.lost || (x.c && GROUP.has(x.c.d) && gives(x.c).lost)) s.whole = false; if (x.c) { if (GROUP.has(x.c.d)) gives(x.c).list.forEach((y) => s.add(y)); else s.add(x.c); } } };
    take(c, 'imports');
    for (const m of home.get(c) || []) { take(m, 'declarations'); take(m, 'imports'); }
    sight.set(c, s);
    return s;
  }
  const fits = (x, tpl) => (x.d === 'Pipe' ? Boolean(x.pipe) && tpl.pipeSet.has(x.pipe) : Boolean(x.selector) && matches(x.selector, tpl));

  /* ---- who shows whom ---- */
  const byTag = new Map(), rest = [], byPipe = new Map();
  for (const x of all) if (SHOWN.has(x.d) && !isTest(x.i)) { if (x.d === 'Pipe') { if (x.pipe) push(byPipe, x.pipe, x); } else if (x.selector?.every((s) => s.tag?.includes('-'))) for (const s of x.selector) push(byTag, s.tag, x); else if (x.selector) rest.push(x); }
  const shown = [], unseen = []; // { from, to }
  const found = (tpl) => new Set([...tpl.tags.flatMap((t) => byTag.get(t) || []), ...tpl.pipes.flatMap((p) => byPipe.get(p) || []), ...rest].filter((x) => fits(x, tpl)));
  for (const c of all) if (c.tpl) {
    const near = sees(c), by = [...found(c.tpl)];
    for (const x of by) {
      if (x === c) continue;
      // Two components may share a selector; the one in sight is meant.
      if (!near.has(x) && by.some((y) => near.has(y) && y !== x && (y.pipe ? y.pipe === x.pipe : y.sel === x.sel))) continue;
      if (!near.has(x) && near.whole) {
        // An unknown element or pipe stops the build, so there it is we who missed an import. What does pass in silence:
        // a plain attribute, and any element where the schema says not to check. Those do nothing on the page.
        const lax = c.lax || (home.get(c) || []).some((m) => m.lax), bareAttr = x.selector?.some((s) => !s.tag && s.attrs.length && s.attrs.every((a) => c.tpl.quiet.includes(a) && /[A-Z]/.test(a)));
        if (x.d === 'Directive') { if (bareAttr) unseen.push({ from: c, to: x }); continue; }
        if (x.d === 'Component' && lax) { unseen.push({ from: c, to: x }); continue; }
        c.gap = 1;
      }
      shown.push({ from: c, to: x });
    }
  }
  for (const t of loose) for (const x of found(t)) x.root = 1;

  return { all, at, judged: (i, name) => { const c = at.get(`${i}\0${name}`); return Boolean(c && judged(c) && !c.root); }, shown, unseen, classes, gives, sees, fits, home, resolve, blind };
}

/** What is registered for nothing, twice, or never given a value. Runs after we know what is alive. */
export function wiringFindings(w, { code, facts, links, status, isTest }) {
  if (!w) return null;
  const { all, classes, gives, fits, home, shown, unseen } = w, spare = [], twice = [], silent = [];
  const out = new Map(), opener = new Set(); // what the code itself asks for
  for (const l of links) if (!l.rg && !isTest(l.f)) { push(out, l.f, l.t); if (l.k !== 'template' && !l.ty) opener.add(l.t); }
  const live = all.filter((c) => status[c.i] === 'live' && !isTest(c.i));
  const note = (c, x, kind) => spare.push({ p: code[c.i], l: x.l, at: c.n, n: x.name, kind, to: x.c && code[x.c.i] });
  const used = (x, tpl) => (GROUP.has(x.c.d) ? gives(x.c).open || !gives(x.c).list.length || gives(x.c).list.some((y) => fits(y, tpl)) : !SHOWN.has(x.c.d) || !x.c.selector && x.c.d !== 'Pipe' || fits(x.c, tpl));

  /** Opened from code, as dialogs are, rather than written in a template. */
  const opened = (c, x) => { const o = out.get(c.i) || []; return (GROUP.has(x.c.d) ? gives(x.c).list : [x.c]).some((y) => o.includes(y.i)); };

  /* ---- Angular: in `imports`, but nothing of it in the template ---- */
  for (const c of live) {
    if (c.d === 'Component' && c.tpl && c.imports && !c.gap) { for (const x of classes(c, 'imports')) if (x.c && !x.far && !used(x, c.tpl) && !opened(c, x)) note(c, x, 'template'); }
    if (c.d === 'NgModule' && c.declarations && c.imports) {
      const tpls = classes(c, 'declarations').map((x) => x.c?.tpl).filter(Boolean), out = new Set(classes(c, 'exports').map((x) => x.name));
      if (!tpls.length || classes(c, 'declarations').some((x) => !x.c || x.c.gap || (x.c.d === 'Component' && !x.c.tpl))) continue;
      for (const x of classes(c, 'imports')) {
        if (!x.c || x.far || out.has(x.name) || (GROUP.has(x.c.d) && (x.c.providers || x.c.more?.length))) continue;
        if (!tpls.some((t) => used(x, t)) && ![c, ...classes(c, 'declarations').map((y) => y.c)].some((y) => opened(y, x))) note(c, x, 'declarations');
      }
    }
  }

  /* ---- Nest: a module brought in, and nothing it offers is asked for ---- */
  const nest = live.filter((c) => c.d === 'Module'), owner = new Map(), importers = new Map();
  for (const m of nest) { for (const k of ['providers', 'controllers']) for (const x of classes(m, k)) if (x.f !== undefined) push(owner, x.f, m); for (const x of classes(m, 'imports')) if (x.c) push(importers, x.c, m); }
  const groups = new Set(all.filter((c) => GROUP.has(c.d)).map((c) => c.i));
  for (const m of nest) {
    const mine = [...classes(m, 'providers'), ...classes(m, 'controllers')], exported = new Set(classes(m, 'exports').map((x) => x.name));
    // The root module brings things in to switch them on; that is its job.
    if (!importers.has(m) || !mine.length || mine.some((x) => x.lost) || m.more?.includes('providers')) continue;
    // Walk what its classes ask for, but stop at services another module makes: what those need is not our business.
    const asked = new Set(), q = mine.filter((x) => x.f !== undefined).map((x) => x.f), seen = new Set(q);
    while (q.length) for (const t of out.get(q.pop()) || []) { if (seen.has(t) || groups.has(t)) continue; seen.add(t); asked.add(t); const o = owner.get(t); if (!o || o.includes(m)) q.push(t); }
    for (const x of classes(m, 'imports')) {
      if (!x.c || x.far || x.c.global || x.c.d !== 'Module' || exported.has(x.name)) continue;
      const g = gives(x.c);
      // With no other importer this line is also what switches the module on.
      if (g.open || !g.list.length || (importers.get(x.c) || []).length < 2) continue;
      if (!g.list.some((y) => asked.has(y.i))) note(m, x, 'inject');
    }
  }
  /* ---- one service made by several modules is several services ---- */
  const makers = new Map();
  for (const m of nest) for (const c of new Set(classes(m, 'providers').map((x) => x.c).filter(Boolean))) push(makers, c, m);
  for (const [c, ms] of makers) if (ms.length > 1 && c.d === 'Injectable') twice.push({ n: c.n, p: code[c.i], l: c.l, at: ms.map((m) => ({ p: code[m.i], n: m.n, l: classes(m, 'providers').find((x) => x.c === c).l })), exported: ms.filter((m) => gives(m).list.includes(c)).map((m) => m.n) });

  /* ---- inputs nobody fills, outputs nobody hears ---- */
  const users = new Map();
  for (const s of shown) if (!isTest(s.from.i)) push(users, s.to, s.from);
  for (const c of live) {
    const by = users.get(c);
    // Something else holds on to the class: it may fill the inputs from code, as tables and dialogs do.
    if (!c.io || !by || c.parent || c.root || opener.has(c.i)) continue;
    const tags = new Set(c.selector.map((s) => s.tag).filter((t) => t?.includes('-'))), got = new Set();
    for (const u of by) if (tags.size && c.selector.every((s) => s.tag)) { for (const [t, , names] of u.tpl.els) if (tags.has(t)) names.forEach((n) => got.add(n)); } else u.tpl.attrs.forEach((n) => got.add(n));
    for (const [k, n, l, as] of c.io) if (!got.has(as) && !(k === 'both' && got.has(`${as}Change`))) silent.push({ p: code[c.i], c: c.n, n, l, k: k === 'out' ? 'out' : 'in', by: by.length });
  }
  const lost = unseen.filter((u) => status[u.from.i] === 'live').map(({ from, to }) => ({ p: code[from.i], l: from.l, c: from.n, n: to.n, sel: to.sel || to.pipe, to: code[to.i], h: from.html }));
  const count = (d) => all.filter((c) => c.d === d && !isTest(c.i)).length;
  return { spare: spare.sort((a, b) => a.p.localeCompare(b.p) || a.l - b.l), twice: twice.sort((a, b) => b.at.length - a.at.length), silent, lost, blind: w.blind, kinds: { components: count('Component'), directives: count('Directive'), pipes: count('Pipe'), services: count('Injectable'), ngModules: count('NgModule'), nestModules: count('Module') }, homes: home.size };
}
