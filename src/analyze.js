/** Run the whole reading of a project and keep the result ready for questions. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { CODE, walk } from './scan/walk.js';
import { readAll } from './scan/read.js';
import { readUnits } from './scan/units.js';
import { Resolver } from './scan/resolve.js';
import { findEntries, isTest } from './scan/entries.js';
import { readComposer } from './scan/composer.js';
import { judge, link } from './scan/graph.js';
import { findModules } from './scan/modules.js';
import { findClones } from './scan/clones.js';
import { readPackages } from './scan/packages.js';
import { findTangles } from './scan/tangles.js';
import { wiringFindings } from './scan/wiring.js';
import { readAccess } from './scan/nest/access.js';
import { Model } from './model.js';
import { baseOf, dirOf, globRe, push, under } from './util.js';

/** @param keep folders, files or globs the user said are used in some way we cannot see */
export async function analyze(project, progress = () => {}, keep = []) {
  const started = Date.now(), root = project.dir;
  progress({ step: 'files' });
  const files = await walk(root), code = files.filter((f) => CODE.test(f));
  if (!code.length) throw Object.assign(new Error('no-code-here'), { code: 'no-code-here', status: 422 });
  const { units, unitOf } = await readUnits(root, files);
  const byUnit = new Map(units.map((u) => [u.dir, u]));
  const resolver = new Resolver(root, files, units);
  await resolver.prepare();

  const auto = (f) => { const u = byUnit.get(unitOf(f)); return Boolean(u.all.nuxt || u.all.nuxt3 || u.all['unplugin-auto-import']); };
  const { facts, mentions } = await readAll(root, code.map((p) => ({ path: p, opts: { wantAlias: /(config|\.babelrc)[\w.-]*\.\w+$/.test(p), wantFree: auto(p) } })), (done, total) => progress({ step: 'read', done, total }));

  progress({ step: 'link' });
  await new Promise((r) => setImmediate(r));
  code.forEach((f, i) => { if (facts[i].alias) resolver.setAliases(unitOf(f), facts[i].alias); });
  for (const u of units) if (u.pkg?.['_moduleAliases']) resolver.setAliases(u.dir, Object.entries(u.pkg['_moduleAliases']));
  // Angular templates name methods that the class never calls itself.
  await Promise.all(files.filter((f) => f.endsWith('.html')).slice(0, 20_000).map(async (f) => { const t = await fs.readFile(path.join(root, f), 'utf8').catch(() => ''); if (t.length < 400_000) for (const m of t.matchAll(/[A-Za-z_$][\w$]*/g)) mentions.add(m[0]); }));
  const entries = await findEntries({ root, files, code, facts, units, unitOf, resolver });
  if (keep.length) { const res = keep.map((k) => (/[*?{]/.test(k) ? globRe(k) : null)); code.forEach((f) => { if (!entries.has(f) && keep.some((k, i) => (res[i] ? res[i].test(f) : under(f, k)))) entries.set(f, { kind: 'script', why: 'kept' }); }); }
  const composer = await readComposer(root, files);
  const g = await link({ root, files, code, facts, units, unitOf, resolver, entries, composer });
  judge({ facts, status: g.status, entry: g.entry, mentions, known: g.known });
  const modules = findModules(code, units, unitOf);

  progress({ step: 'access' });
  const started2 = Date.now(), access = await readAccess({ root, files, code, resolver, units, unitOf, facts, status: g.status, isTest: (i) => Boolean(g.isTestKind(g.entry[i])) });
  if (access) access.took = Date.now() - started2;

  progress({ step: 'compare' });
  await new Promise((r) => setImmediate(r));
  const clones = findClones({ code, facts, entry: g.entry });
  for (const f of facts) { delete f.fp; delete f.free; delete f.tags; delete f.calls; delete f.refs; }
  const tangles = findTangles({ code, facts, units, unitOf, imports: g.imports, links: g.links, broken: g.broken, entry: g.entry, modules, status: g.status });
  const packages = await readPackages({ root, files, code, units, unitOf, external: g.external, status: g.status, isTest: (i) => isTest(code[i]), composer });

  const wiring = wiringFindings(g.wires, { code, facts, links: g.links, status: g.status, isTest: (i) => Boolean(g.isTestKind(g.entry[i])) });
  delete g.wires;
  for (const f of facts) { delete f.ng; delete f.lists; delete f.binds; }

  return new Model({ scan: project.id, project: { name: project.name, path: project.path, root }, at: new Date().toISOString(), took: Date.now() - started, code, facts, units, unitOf, g, modules, clones, tangles, packages, wiring, access, sure: families(code, g, facts), keep, allFiles: files });
}

/**
 * How sure we are that nothing uses a file. Many files of one kind that nobody imports are more likely
 * loaded by a tool we do not know than all forgotten, even when each has a test of its own.
 */
function families(code, g, facts) {
  const isTest = (i) => Boolean(g.isTestKind(g.entry[i])), needed = new Set(), groups = new Map(), sure = new Array(code.length);
  for (const l of g.links) if (!isTest(l.f)) needed.add(l.t);
  const passed = new Set(g.passes.filter((p) => g.status[p.f] === 'live').map((p) => p.t));
  const root = (i) => g.status[i] !== 'live' && !isTest(i) && !needed.has(i);
  const keysOf = (f) => { const m = /\.([a-z][\w-]*)\.\w+$/i.exec(baseOf(f)); return [m && `*.${m[1]}`, dirOf(f) && `${baseOf(dirOf(f))}/`].filter(Boolean); };
  code.forEach((f, i) => { if (!isTest(i)) for (const k of keysOf(f)) push(groups, k, i); });
  code.forEach((f, i) => {
    if (g.status[i] === 'dead' && g.hinted(i)) { sure[i] = { maybe: 'string' }; return; }
    if (g.status[i] === 'dead' && facts[i].side && passed.has(i)) { sure[i] = { maybe: 'runs' }; return; }
    if (!root(i)) return;
    for (const k of keysOf(f)) { const all = groups.get(k), alone = all.filter(root); if (alone.length >= 6 && alone.length >= all.length * 0.6 && alone.some((j) => g.status[j] === 'dead')) { sure[i] = { maybe: 'family', key: k, count: alone.length }; return; } }
    if (g.status[i] === 'dead' && facts[i].side && !facts[i].exports.length) sure[i] = { maybe: 'side' };
  });
  // What only a doubtful file uses is as doubtful as that file.
  const out = new Map();
  for (const l of g.links) if (g.status[l.f] !== 'live' && g.status[l.t] !== 'live' && !isTest(l.f) && !isTest(l.t)) push(out, l.f, l.t);
  const q = [...sure.keys()].filter((i) => sure[i]);
  while (q.length) { const i = q.pop(); for (const t of out.get(i) || []) if (!sure[t]) { sure[t] = { maybe: 'behind', of: i }; q.push(t); } }
  return sure;
}
