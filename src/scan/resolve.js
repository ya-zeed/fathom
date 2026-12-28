/** Turn what an import says into the file it means, from the file list alone: nothing has to be installed. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { builtinModules } from 'node:module';
import { readJsonc } from './js.js';
import { baseOf, dirOf, globRe, join, norm, under } from '../util.js';

const EXT = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro', '.d.ts', '.json', '.php'];
const NATIVE = ['.ios.tsx', '.android.tsx', '.native.tsx', '.web.tsx', '.ios.ts', '.android.ts', '.native.ts', '.web.ts', '.ios.js', '.android.js', '.native.js', '.web.js'];
const TO_TS = { '.js': ['.ts', '.tsx', '.d.ts'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
const BUILTIN = new Set(builtinModules);
const BUILD_DIRS = /^(\.\/)?(dist|build|lib|out|es|esm|cjs|umd|types|typings)(\/(esm|cjs|es|umd|types|src|node|browser|import|require))?\//;
const VIRTUAL = /^(virtual:|~icons\/|#imports|#app|#components|#build|#internal|\$app\/|\$env\/|astro:|bun:|node:|https?:|data:|\0|@theme|vitepress|cloudflare:)/;

export class Resolver {
  constructor(root, files, units) {
    this.root = root;
    this.files = files;
    this.set = new Set(files);
    this.units = units;
    this.byName = new Map();
    for (const u of units) { if (u.pkg?.name) this.byName.set(u.pkg.name, u); }
    this.unitByDir = new Map(units.map((u) => [u.dir, u]));
    this.aliases = new Map(); // unit dir -> [[prefix, target]]
    this.configs = new Map(); // dir -> paths of the nearest tsconfig
    this.cache = new Map();
    this.missing = new Map(); // dir\0spec
  }

  /** Read every tsconfig up front, so resolving never waits on the disk. */
  async prepare() {
    const raw = new Map();
    await Promise.all(this.files.filter((f) => /(^|\/)(ts|js)config[\w.-]*\.json$/.test(f)).map(async (f) => {
      try { raw.set(f, readJsonc(await fs.readFile(path.join(this.root, f), 'utf8')) || {}); } catch { /* unreadable */ }
    }));
    const load = (f, seen = new Set()) => {
      const c = raw.get(f);
      if (!c || seen.has(f)) return null;
      seen.add(f);
      let r = null;
      for (const e of [c.extends].flat().filter(Boolean)) {
        if (/^\.{0,2}\//.test(e) || e.startsWith('.')) { const p = norm(join(dirOf(f), e)); r = load(p, seen) || load(`${p}.json`, seen) || load(`${p}/tsconfig.json`, seen) || r; }
      }
      const o = c.compilerOptions || {}, base = o.baseUrl !== undefined ? norm(join(dirOf(f), o.baseUrl)) : undefined;
      if (o.paths) r = { ...r, paths: Object.entries(o.paths).map(([k, v]) => [k, [v].flat().map((x) => norm(join(base ?? r?.base ?? dirOf(f), x))).filter((x) => x !== null)]) };
      if (base !== undefined && base !== null) r = { ...r, base };
      for (const ref of c.references || []) {
        if (!ref?.path) continue;
        const p = norm(join(dirOf(f), ref.path));
        const sub = p !== null && dirOf(p) === dirOf(f) ? load(p, seen) : null; // tsconfig.app.json next to a solution file
        if (sub?.paths && !r?.paths) r = { ...r, ...sub };
      }
      return r;
    };
    const byDir = new Map();
    for (const f of raw.keys()) { const d = dirOf(f); if (!byDir.has(d)) byDir.set(d, []); byDir.get(d).push(baseOf(f)); }
    for (const [d, names] of byDir) {
      const order = ['tsconfig.json', 'jsconfig.json', 'tsconfig.app.json', 'tsconfig.base.json', 'tsconfig.lib.json', ...names];
      let best = null;
      for (const n of order) if (names.includes(n)) { const c = load(join(d, n)); if (c?.paths) { best = c; break; } best ||= c; }
      if (best) this.configs.set(d, best);
    }
  }

  setAliases(dir, list) {
    const out = this.aliases.get(dir) || [];
    for (const [k, v] of list) {
      if (!k || !v) continue;
      const target = norm(join(dir, v.replace(/^\/+/, '').replace(/\/\*+$/, '')));
      if (target !== null && target !== '') out.push([k.replace(/\/\*?$/, ''), target]);
    }
    this.aliases.set(dir, out);
  }

  /** A path without an extension, or with the one it will have after compiling. */
  file(p) {
    if (p === null || p === undefined) return null;
    if (this.set.has(p)) return p;
    const ext = /\.\w+$/.exec(p)?.[0];
    for (const e of TO_TS[ext] || []) { const t = p.slice(0, -ext.length) + e; if (this.set.has(t)) return t; }
    for (const e of EXT) if (this.set.has(p + e)) return p + e;
    for (const e of EXT) { const t = join(p, `index${e}`); if (this.set.has(t)) return t; }
    for (const e of NATIVE) if (this.set.has(p + e)) return p + e;
    return null;
  }

  /** What a package points at is usually build output; find the source it was built from. */
  source(dir, target) {
    if (typeof target !== 'string') return null;
    const t = target.replace(/^\.\//, '');
    const direct = this.file(norm(join(dir, t)));
    if (direct && !direct.endsWith('.d.ts')) return direct;
    const bare = t.replace(/(\.d)?\.(ts|js|mjs|cjs|mts|cts|css)$/, '');
    if (!BUILD_DIRS.test(t)) return direct || this.file(norm(join(dir, bare)));
    const rest = bare.replace(BUILD_DIRS, ''), short = bare.replace(/^[^/]+\//, '');
    for (const r of new Set([short, rest, short.replace(/^src\//, '')])) for (const s of ['src', '', 'lib', 'source']) {
      const f = this.file(norm(join(join(dir, s), r)));
      if (f) return f;
    }
    return direct;
  }

  static targets(v) {
    if (typeof v === 'string') return [v];
    if (Array.isArray(v)) return v.flatMap(Resolver.targets);
    if (v && typeof v === 'object') return ['source', 'development', 'import', 'module', 'default', 'require', 'node', 'browser', 'types', ...Object.keys(v)].filter((k, i, a) => k in v && a.indexOf(k) === i).flatMap((k) => Resolver.targets(v[k]));
    return [];
  }

  exportsOf(unit, sub, field = 'exports') {
    const x = unit.pkg?.[field];
    if (!x) return null;
    const map = typeof x === 'string' || Array.isArray(x) || !Object.keys(x).some((k) => k.startsWith('.') || k.startsWith('#')) ? { '.': x } : x;
    if (map[sub]) for (const t of Resolver.targets(map[sub])) { const f = this.source(unit.dir, t); if (f) return f; }
    for (const [k, v] of Object.entries(map)) {
      const star = k.indexOf('*');
      if (star < 0) continue;
      const [a, b] = [k.slice(0, star), k.slice(star + 1)];
      if (sub.startsWith(a) && sub.endsWith(b) && sub.length >= a.length + b.length) for (const t of Resolver.targets(v)) { const f = this.source(unit.dir, t.replaceAll('*', sub.slice(a.length, sub.length - b.length))); if (f) return f; }
    }
    return null;
  }

  mainOf(unit) {
    const p = unit.pkg || {};
    return this.exportsOf(unit, '.') || [p.source, p.module, p.main, p.types, p.typings].map((t) => t && this.source(unit.dir, t)).find(Boolean)
      || ['src/index', 'index', 'src/main', 'src/public-api', 'src/public_api', 'lib/index'].map((t) => this.file(join(unit.dir, t))).find(Boolean) || null;
  }

  /** A subpath whose build output cannot be traced back by name: the file in the package that ends the same way. */
  guess(unit, sub) {
    const rest = new Set([sub]);
    const x = unit.pkg?.exports?.[sub ? `./${sub}` : '.'];
    for (const t of Resolver.targets(x)) rest.add(t.replace(/^\.\//, '').replace(/(\.d)?\.\w+$/, '').replace(BUILD_DIRS, '').replace(/\/index$/, ''));
    const hits = [];
    for (const r of rest) if (r) for (const f of this.files) if (under(f, unit.dir) && !/(^|\/)(__tests__|tests?|node_modules)\//.test(f)) { const s = f.replace(/(\/index)?(\.d)?\.(tsx?|jsx?|mts|mjs|vue)$/, ''); if (s !== f && s.endsWith(`/${r}`)) hits.push(f); }
    return hits.sort((a, b) => a.length - b.length)[0] || null;
  }

  /** @returns {{ file?, pkg?, builtin?, virtual?, missing? }} */
  resolve(from, spec) {
    const dir = dirOf(from), key = `${dir}\0${spec}`;
    let r = this.cache.get(key);
    if (!r) this.cache.set(key, (r = this.find(from, dir, spec)));
    return r;
  }

  find(from, dir, spec) {
    let s = spec.replace(/^.*!/, '').replace(/[?#](?!\/).*$/, (m) => (spec.startsWith('#') ? m : ''));
    if (VIRTUAL.test(s)) return BUILTIN.has(s.replace(/^node:/, '')) ? { builtin: 1 } : { virtual: 1 };
    if (!s) return { virtual: 1 };
    const unit = this.unitFor(dir);
    if (/^\.{1,2}(\/|$)/.test(s)) {
      const p = norm(join(dir, s)), f = this.file(p);
      return f ? { file: f } : p === null ? { virtual: 1 } : { missing: p };
    }
    if (s.startsWith('/')) {
      const f = this.file(join(unit.dir, norm(s) || '')) || this.file(norm(s)) || this.file(join(join(unit.dir, 'public'), norm(s) || ''));
      return f ? { file: f } : { virtual: 1 };
    }
    if (s.startsWith('#')) { const f = this.exportsOf(unit, s, 'imports'); if (f) return { file: f }; }
    if (BUILTIN.has(s) && !unit.deps?.[s]) return { builtin: 1 };
    let hinted = false; // a path that should have led somewhere, and where
    for (let d = dir; ; d = dirOf(d)) {
      const c = this.configs.get(d);
      if (c?.paths) {
        const hits = c.paths.map(([k, v]) => { const i = k.indexOf('*'); if (i < 0) return k === s ? [k.length + 1000, v, ''] : null; const a = k.slice(0, i), b = k.slice(i + 1); return s.startsWith(a) && s.endsWith(b) && s.length >= a.length + b.length ? [a.length, v, s.slice(a.length, s.length - b.length), k] : null; }).filter(Boolean).sort((x, y) => y[0] - x[0]);
        for (const [, v, rest, k] of hits) {
          for (const t of v) { const p = t.replaceAll('*', rest), f = this.file(p) || this.file(p.replace(BUILD_DIRS, 'src/')); if (f) return { file: f }; }
          if (k !== '*' && !v.every((t) => t.includes('node_modules'))) hinted ||= v[0].replaceAll('*', rest);
        }
      }
      if (c?.base !== undefined) { const f = this.file(join(c.base, s)); if (f) return { file: f }; }
      if (c?.paths || d === '') break;
    }
    for (let d = unit.dir; ; d = dirOf(d)) {
      for (const [k, target] of this.aliases.get(d) || []) if (s === k || s.startsWith(`${k}/`)) { const f = this.file(norm(join(target, s.slice(k.length + 1)))); if (f) return { file: f }; hinted = true; }
      if (d === '') break;
    }
    const name = s.startsWith('@') ? s.split('/').slice(0, 2).join('/') : s.split('/')[0];
    const own = this.byName.get(name);
    if (own) {
      const sub = s.slice(name.length + 1);
      const f = !sub ? this.mainOf(own) : this.exportsOf(own, `./${sub}`) || this.source(own.dir, sub) || this.file(join(join(own.dir, 'src'), sub));
      if (f) return { file: f, unit: own.dir };
      const guess = this.guess(own, sub);
      return guess ? { file: guess, unit: own.dir } : { builtin: 1, unit: own.dir };
    }
    // Conventions that live in a framework's defaults rather than in a file.
    const home = /^(@|~|~~|@@|\$lib|src|app)\/(.*)$/.exec(s);
    if (home && !unit.all?.[name]) {
      const roots = { '$lib': ['src/lib'], src: ['src'], app: ['app', 'src/app'], '~~': [''], '@@': [''] }[home[1]] || ['src', 'resources/js', 'app', '', 'assets', 'client', 'frontend/src'];
      for (const r of roots) { const f = this.file(norm(join(join(unit.dir, r), home[2]))); if (f) return { file: f }; }
      if (['@', '~', '$lib', '~~', '@@'].includes(home[1])) return { missing: s };
    }
    if (hinted && !unit.all?.[name]) return { missing: typeof hinted === 'string' ? hinted : s };
    if (BUILTIN.has(name) && !unit.all?.[name]) return { builtin: 1 };
    if (!/^(@[\w.~-]+\/)?[\w.~-]+$/.test(name)) return { virtual: 1 };
    return { pkg: name };
  }

  unitFor(dir) {
    for (let d = dir; ; d = dirOf(d)) { const u = this.unitByDir.get(d); if (u) return u; if (d === '') return { dir: '', all: {} }; }
  }

  glob(from, pattern) {
    const dir = dirOf(from), unit = this.unitFor(dir);
    let p = pattern;
    let bases;
    if (/^\.{1,2}\//.test(p)) bases = [norm(join(dir, p))];
    else if (p.startsWith('/')) bases = [join(unit.dir, p.slice(1)), p.slice(1)];
    else {
      const i = p.search(/[*{[]/), fixed = p.slice(0, i < 0 ? p.length : p.lastIndexOf('/', i));
      const hit = fixed && (this.aliases.get(unit.dir) || []).find(([k]) => fixed === k || fixed.startsWith(`${k}/`));
      const cfg = this.configs.get(unit.dir)?.paths?.find(([k]) => k.endsWith('/*') && fixed.startsWith(k.slice(0, -2)));
      bases = hit ? [join(hit[1], p.slice(hit[0].length + 1))] : cfg ? cfg[1].map((t) => join(t.replace(/\/\*$/, ''), p.slice(cfg[0].length - 1))) : /^[@~]\//.test(p) ? ['src', 'resources/js', 'app', ''].map((r) => join(join(unit.dir, r), p.slice(2))) : [];
    }
    for (const b of bases) {
      if (!b) continue;
      const i = b.search(/[*{[?]/), fixed = i < 0 ? b : dirOf(b.slice(0, i) + 'x'), re = globRe(b);
      const out = this.files.filter((f) => f !== from && under(f, fixed) && re.test(f));
      if (out.length) return out;
    }
    return [];
  }
}
