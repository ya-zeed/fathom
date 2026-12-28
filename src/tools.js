/** The questions an AI can ask about a scanned project. Answers are short text, because every word costs it memory. */
import { fail } from './util.js';

const path = { type: 'string', description: 'A file, folder, module or workspace package: "src/auth/login.ts", "src/auth", "@acme/ui". Relative to the project root.' };
const limit = { type: 'integer', description: 'How many rows to return (default 40, max 200)' };
const T = (name, description, properties = {}, required = []) => ({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations: { readOnlyHint: true } });

export const TOOLS = [
  T('overview', 'Start here. Size of the project, its parts, and how much is unused, duplicated or tangled.'),
  T('search', 'Find files, modules and exported names by any part of the name.', { query: { type: 'string' }, limit }, ['query']),
  T('map', 'The parts inside a place and the arrows between them. Leave path empty for the whole project.', { path }),
  T('inspect', 'Everything about one file or module: what it exports and how often each export is used, who uses it, what it uses, how the app reaches it, what a change here would affect.', { path }, ['path']),
  T('who_uses', 'Exactly where a file, a module or one exported name is used, with line numbers. Follows imports through index files to the real source.', { path, name: { type: 'string', description: 'One exported name (optional)' }, limit }, ['path']),
  T('trace', 'The shortest chain of real use from one place to another, in both directions.', { from: path, to: path }, ['from', 'to']),
  T('unused', 'Things nothing uses. "files" are safe bets, "maybe" may be loaded by a tool we do not know, "exports" are names nobody imports, "members" are methods never called, "tests-only" is code only tests touch, "packages" are dependencies never imported. In Angular and Nest also "registrations" (a module or component listed in imports although nothing of it is used there) and "inputs" (inputs nobody binds, outputs nobody listens to).', { kind: { type: 'string', enum: ['files', 'maybe', 'exports', 'members', 'tests-only', 'packages', 'registrations', 'inputs'] }, under: path, limit }, ['kind']),
  T('duplicates', 'Code that exists more than once, largest first.', { under: path, limit }),
  T('tangles', 'What makes the project hard to follow: "cycles" of imports, modules that need each other ("mutual"), imports across borders ("borders"), one name with several meanings ("names"), files everything hangs on ("hubs"), imports that lead nowhere ("broken"). In Nest and Angular also: one service created separately by several modules ("instances"), and things written in a template that the component never imports, so they do nothing ("unimported").', { kind: { type: 'string', enum: ['cycles', 'mutual', 'borders', 'names', 'hubs', 'broken', 'instances', 'unimported'] }, limit }, ['kind']),
  T('packages', 'Installed packages and where each is used. Give a name for one package.', { name: { type: 'string' }, limit }),
  T('grep', 'Search the text of every file in the project, not only code. Case does not matter. Files that hold secrets are left out.', { pattern: { type: 'string', description: 'A regular expression or plain text' }, under: { type: 'string', description: 'Only in this folder or file (optional)' }, limit }, ['pattern']),
  T('read_source', 'Read lines of a source file.', { path, from: { type: 'integer' }, to: { type: 'integer' } }, ['path']),
];

/** People and models write a plain path; the map has keys. */
export function keyOf(m, text) {
  const s = String(text ?? '').trim().replace(/^\.?\/+|\/+$/g, '').replace(/\\/g, '/');
  if (!s || s === '.') return '';
  if (/^[udlf]:/.test(s)) return s;
  if (m.index.has(s)) return `f:${s}`;
  const u = m.real.find((x) => x.pkg?.name === s || x.dir === s) || m.real.find((x) => x.name === s || x.label === s);
  if (u) return `u:${u.dir}`;
  if (m.code.some((f) => f.startsWith(`${s}/`))) return `d:${s}`;
  const near = m.search(s, 8), named = new Set(near.filter((x) => x.name === s || x.name.replace(/\.[^.]+$/, '') === s).map((x) => (x.kind === 'module' || x.path.includes('.') ? x.path : x.key)));
  if (named.size === 1) { const p = [...named][0]; return m.index.has(p) ? `f:${p}` : near.find((x) => x.path === p || x.key === p).key; }
  const only = near.filter((x) => x.path.endsWith(s));
  if (only.length === 1) return only[0].key;
  throw fail(404, 'place-not-found', near.length ? `Nothing at "${s}". Did you mean: ${near.map((x) => x.path).join(', ')}` : `Nothing at "${s}".`);
}

const pct = (v) => (v === null || v === undefined ? 'entry' : `${v}% used`);
const rows = (list, n, f) => [...list.slice(0, n).map((x) => `- ${f(x)}`), ...(list.length > n ? [`… and ${list.length - n} more`] : [])];
const names = (n) => (n?.length ? n.join(', ') : 'runs it');
const statusOf = { live: 'used', test: 'used only by tests', dead: 'NOT USED' };

export async function callTool(m, name, args = {}, source, grep) {
  const n = Math.min(200, Math.max(1, Number(args.limit) || 40)), out = [];
  const inside = args.under && name !== 'grep' ? new Set(m.filesOf(keyOf(m, args.under)).map((i) => m.code[i])) : null, near = (p) => !inside || inside.has(p);
  if (name === 'overview') {
    const t = m.total;
    out.push(`Project ${m.project.name}: ${t.files} code files, ${t.lines} lines (${t.languages.map(([l, c]) => `${l} ${c}`).join(', ')}).`,
      `${t.units} package(s), ${t.modules} modules, ${t.links} links. ${t.pct ?? '–'}% of what files export is used.`,
      `Unused: ${t.dead} files (${t.deadLines} lines), ${t.maybe} more are doubtful, ${t.testOnly} used only by tests, ${t.exports} exports, ${t.members} methods, ${t.unusedPackages} packages.`,
      ...(t.wired ? [`Angular/Nest: ${t.wired.components} components, ${t.wired.services} services, ${t.wired.ngModules} NgModules, ${t.wired.nestModules} Nest modules. ${t.spare} needless registrations, ${t.silent} inputs/outputs nobody uses, ${t.repeated} services created by several modules, ${t.unimported} template parts never imported.`] : []),
      `Duplicated: ${t.dupes} groups, ${t.dupLines} extra lines.`,
      `Tangled: ${t.cycles} import cycles, ${t.mutual} module pairs that need each other, ${t.borders} border crossings, ${t.sameName} confusing names, ${t.broken} broken imports.`,
      '', 'Parts:', ...rows(m.map('').nodes.sort((a, b) => b.files - a.files), 60, (x) => `${x.path || '/'} — ${x.files} files, ${pct(x.pct)}, used by ${x.in}, uses ${x.out}${x.dead ? `, ${x.dead} unused files` : ''}`));
  } else if (name === 'search') {
    const list = m.search(String(args.query || ''), n);
    out.push(list.length ? `${list.length} found:` : 'Nothing found.', ...rows(list, n, (x) => `${x.name} (${x.kind}) ${x.path}${x.l ? `:${x.l}` : ''}`));
  } else if (name === 'map') {
    const v = m.map(keyOf(m, args.path)), nm = new Map([...v.nodes, ...v.ghosts].map((x) => [x.key, x.path || x.name]));
    out.push(`${v.crumbs.map((c) => c.name).join(' › ')}: ${v.nodes.length} parts`, ...rows(v.nodes.sort((a, b) => b.in - a.in), 110, (x) => `${x.path || x.name}: ${x.files} files, ${pct(x.pct)}, used by ${x.in}, uses ${x.out} [${x.state}]`), '', 'Arrows (count of imports):', ...rows(v.edges.sort((a, b) => b.n - a.n), 120, (e) => `${nm.get(e.a)} → ${nm.get(e.b)} ×${e.n}${e.both ? ' (both ways)' : ''}`));
  } else if (name === 'inspect') {
    const key = keyOf(m, args.path), p = m.place(key || `u:${m.real[0].dir}`);
    if (p.key[0] === 'f') {
      out.push(`${p.path} — ${p.lines} lines, ${p.test ? 'a test file' : statusOf[p.status]}${p.sure ? ` (doubtful: ${p.sure.maybe})` : ''}, module ${p.moduleName}, ${p.pct === null ? (p.entry ? `entry point: ${p.entry.why}` : 'exports nothing') : `${p.used}/${p.offers} exports used`}`,
        '', 'Exports:', ...rows(p.exports, 80, (x) => `${x.n}${x.as ? ` (${x.as})` : ''} ${x.k} line ${x.l}: ${x.v === 'used' ? `used in ${x.count} files` : x.v === 'local' ? 'used only inside this file' : x.v === 'tests' ? 'used only by tests' : x.v === 'maybe' ? 'used by a file we are not sure about' : 'never used'}`),
        ...(p.members.some((x) => x.v === 'none') ? ['', `Methods never called: ${p.members.filter((x) => x.v === 'none').map((x) => `${x.o}.${x.n}:${x.l}`).join(', ')}`] : []),
        '', `Used by ${p.usedByCount} files:`, ...rows(p.usedBy, 40, (x) => `${x.p}:${x.l} — ${names(x.n)}${x.via ? ` (through ${x.via})` : ''}${x.test ? ' [test]' : ''}`),
        '', 'Uses:', ...rows(p.uses, 60, (x) => `${x.p} — ${names(x.n)}`), ...(p.packages.length ? [`Packages: ${p.packages.map((x) => x.p).join(', ')}`] : []),
        '', p.chain.length ? `Reached by: ${p.chain.map((c) => c.p).join(' → ')}` : 'Nothing reaches it.');
    } else {
      out.push(`${p.path || p.name} (${p.kind}) — ${p.stats.files} files, ${p.stats.lines} lines, ${pct(p.stats.pct)} [${p.stats.state}]`,
        '', 'Used by:', ...rows(p.usedBy, 30, (x) => `${x.path || x.name} ×${x.n}: ${x.names.join(', ')}`), '', 'Uses:', ...rows(p.uses, 30, (x) => `${x.path || x.name} ×${x.n}: ${x.names.join(', ')}`),
        '', 'Most used from here:', ...rows(p.top, 20, (x) => `${x.n} in ${x.p} — ${x.count} files`), '', 'Unused files:', ...rows(p.dead, 30, (x) => `${x.p} (${x.lines} lines)${x.maybe ? ' doubtful' : ''}`), '', 'Unused exports:', ...rows(p.unused, 40, (x) => `${x.n} in ${x.p}:${x.l}`));
    }
    out.push('', `A change here can affect ${p.impact.files} files (${p.impact.pct}% of the project) in ${p.impact.moduleCount} modules${p.impact.modules.length ? `: ${p.impact.modules.map((x) => `${x.key.slice(2) || x.name} (${x.n})`).join(', ')}` : ''}. ${p.impact.tests} tests cover it.`);
  } else if (name === 'who_uses') {
    const key = keyOf(m, args.path);
    if (args.name && key[0] === 'f') {
      const x = m.file(key.slice(2)).exports.find((e) => e.n === args.name || e.as === args.name);
      if (!x) throw fail(404, 'name-not-found', `${key.slice(2)} does not export "${args.name}". It exports: ${m.file(key.slice(2)).exports.map((e) => e.n).join(', ')}`);
      out.push(`${x.n} is ${x.count ? `used in ${x.count} files` : x.own ? 'used only inside its own file' : 'never used'}:`, ...rows(x.uses, n, (u) => `${u.p}:${u.l}${u.st === 'dead' ? ' (itself unused)' : ''}`));
    } else {
      const ids = new Set(m.filesOf(key)), list = m.links.filter((l) => ids.has(l.t) && !ids.has(l.f) && (!args.name || l.n.includes(args.name)));
      out.push(`${list.length} uses from ${new Set(list.map((l) => l.f)).size} files:`, ...rows(list, n, (l) => `${m.code[l.f]}:${l.l} — ${names(l.n)} from ${m.code[l.t]}`));
    }
  } else if (name === 'trace') {
    const a = keyOf(m, args.from), b = keyOf(m, args.to), t = m.trace(a, b);
    const say = (list, x, y) => (list ? [`${x} → ${y} in ${list.length} steps:`, ...list.map((s) => `- ${s.from}:${s.l} uses ${names(s.n)} from ${s.to}`)] : [`${x} never reaches ${y}.`]);
    out.push(...say(t.there, args.from, args.to), '', ...say(t.back, args.to, args.from));
  } else if (name === 'unused') {
    const c = m.clean();
    if (args.kind === 'files') out.push(...rows(c.files.filter((x) => near(x.p)), n, (x) => `${x.p} (${x.lines} lines)${x.tail.length ? ` and ${x.tail.length} files only it uses: ${x.tail.slice(0, 5).join(', ')}` : ''}${x.barrel ? ` — still re-exported by ${x.barrel}` : ''}${x.reg ? ` — only registered in ${x.reg.map((r) => `${r.p}:${r.l}`).join(', ')}, never injected or shown` : ''}`));
    else if (args.kind === 'registrations') out.push(...rows(c.spare.filter((x) => near(x.p)), n, (x) => `${x.p}:${x.l} ${x.at} imports ${x.n} for nothing`));
    else if (args.kind === 'inputs') out.push(...rows(c.silent.filter((x) => near(x.p)), n, (x) => `${x.p}:${x.l} ${x.c}.${x.n} (${x.k === 'in' ? 'input nobody binds' : 'output nobody listens to'}), shown in ${x.by} templates`));
    else if (args.kind === 'maybe') { out.push('Same kind of file, none imported; probably loaded by a tool:', ...rows(c.families, 30, (f) => `${f.key} — ${f.count} files, e.g. ${f.list[0].p}`), '', 'Others:', ...rows(c.maybe.filter((x) => near(x.p)), n, (x) => `${x.p} (${x.maybe})`)); } else if (args.kind === 'exports' || args.kind === 'members') out.push(...rows(c[args.kind].filter((x) => near(x.p)), n, (x) => `${x.p}: ${x.n.map((e) => `${e.o ? `${e.o}.` : ''}${e.n}:${e.l}${e.v === 'local' ? ' (used inside only)' : ''}`).join(', ')}`));
    else if (args.kind === 'tests-only') out.push(...rows(c.tests.filter((x) => near(x.p)), n, (x) => `${x.p} ← ${x.by.join(', ')}`));
    else out.push(...rows(c.packages, n, (x) => `${x.name} (${x.manager}) in ${x.in.map((i) => i.unit || '/').join(', ')}`));
    if (!out.length) out.push('None.');
  } else if (name === 'duplicates') {
    out.push(...rows(m.dupes({ limit: 2000 }).list.filter((c) => c.at.some((a) => near(a.p))), n, (c) => `${c.kind}, ${c.lines} lines × ${c.n}: ${c.at.slice(0, 8).map((a) => `${a.p}:${a.l}-${a.e}`).join(' | ')}`));
    if (!out.length) out.push('None.');
  } else if (name === 'tangles') {
    const k = m.knots();
    if (args.kind === 'cycles') out.push(...rows(k.cycles, n, (c) => `${c.size} files${c.test ? ' (tests)' : ''}: ${c.steps.map((s) => s.from).join(' → ')} → back. Easiest cut: ${c.steps[c.cut].from}:${c.steps[c.cut].l} importing ${names(c.steps[c.cut].n)}`));
    else if (args.kind === 'mutual') out.push(...rows(k.mutual, n, (x) => `${x.a.key.slice(2)} uses ${x.b.key.slice(2)} ×${x.there}, and back ×${x.back}: ${x.at.slice(0, 4).map((a) => `${a.from}:${a.l}`).join(', ')}`));
    else if (args.kind === 'borders') out.push(...rows(k.borders, n, (b) => `${b.kind}: ${b.a.name} → ${b.b.name} ×${b.count}, e.g. ${b.at[0].from}:${b.at[0].l} imports ${b.at[0].s}`));
    else if (args.kind === 'names') out.push(...rows(k.sameName, n, (s) => `${s.name} ×${s.count}${s.same ? ' (identical code)' : ''}: ${s.at.slice(0, 6).map((a) => `${a.p}:${a.l}`).join(', ')}`));
    else if (args.kind === 'hubs') out.push(...rows(k.hubs, n, (x) => `${x.p}: ${x.in} files use it, it uses ${x.out}, ${x.lines} lines`));
    else if (args.kind === 'instances') out.push(...rows(k.repeated, n, (x) => `${x.n} (${x.p}) is in the providers of ${x.at.map((a) => `${a.n} ${a.p}:${a.l}`).join(', ')}${x.exported.length ? `; exported by ${x.exported.join(', ')}` : ''}`));
    else if (args.kind === 'unimported') out.push(...rows(k.unimported, n, (x) => `${x.c} (${x.p}) writes ${x.sel} in ${x.h || 'its template'} but does not import ${x.n} (${x.to})`));
    else out.push(...rows(k.broken, n, (b) => `${b.p}:${b.l} imports "${b.s}", which is not there`));
    if (!out.length) out.push('None.');
  } else if (name === 'packages') {
    const k = m.packs();
    if (args.name) {
      const list = k.packages.filter((p) => p.name === args.name || p.name.includes(args.name)).slice(0, 5);
      if (!list.length) throw fail(404, 'package-not-found', `No package called "${args.name}".`);
      for (const p of list) out.push(`${p.name} (${p.manager}) ${p.versions.join(', ')} — ${p.state}, in ${p.in.map((i) => i.unit || '/').join(', ')}, ${p.files} files${p.names.length ? `; takes ${p.names.slice(0, 20).map(([x, c]) => `${x} ×${c}`).join(', ')}` : ''}`, ...rows(p.at, n, (a) => `${a.p}:${a.l}`));
    } else out.push(...rows(k.packages, n, (p) => `${p.name}: ${p.state}, ${p.files} files`), '', 'Imported but not declared:', ...rows(k.ghosts, 20, (g) => `${g.name} — ${g.count} files, e.g. ${g.at[0].p}`), '', 'Doing the same job:', ...rows(k.twins, 20, (t) => `${t.job}: ${t.list.map((x) => `${x.name} (${x.files})`).join(', ')}`));
  } else if (name === 'read_source') {
    const key = keyOf(m, args.path);
    if (key[0] !== 'f') throw fail(400, 'not-a-file', `"${args.path}" is a folder.`);
    const s = await source(key.slice(2), args.from || 1, args.to || (args.from || 1) + 199);
    out.push(`${s.p} lines ${s.from}-${s.to} of ${s.total}`, ...s.text.map((l, i) => `${s.from + i}\t${l}`));
  } else if (name === 'grep') {
    const pattern = String(args.pattern || '').slice(0, 500);
    if (!pattern) throw fail(400, 'no-pattern', 'Give a pattern to look for.');
    const r = await grep({ pattern, folder: String(args.under || '').replace(/^\.?\/+|\/+$/g, ''), limit: n });
    out.push(r.hits.length ? `${r.hits.length} lines${r.more ? ', and there are more' : ''}:` : r.more ? 'Stopped before the end without a match. Use a simpler pattern or a smaller folder.' : 'Nothing found.', ...r.hits.map((h) => `${h.p}:${h.l}: ${h.text}`));
  } else throw fail(404, 'no-such-tool', name);
  const text = out.join('\n');
  return text.length > 40_000 ? `${text.slice(0, 40_000)}\n… cut. Ask for a smaller part.` : text;
}
