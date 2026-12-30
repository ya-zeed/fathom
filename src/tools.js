/** The questions an AI can ask about a scanned project. Answers are short text, because every word costs it memory. */
import { fail } from './util.js';
import { checkText, decoratorText, errorText2, findingText, jobText, lineText, outKind, partIntro, ruleName, ruleText, sentence, serviceName, stepText, zoneName } from '../public/access-words.js';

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
  T('routes', 'NestJS only. Every route (HTTP, GraphQL, WebSocket, messages) and who can reach it: open, login needed, roles, client certificate, API key. "not sure" means the code alone does not prove it. Filter by any part of the path or handler, or by state.', { query: { type: 'string', description: 'Part of a path, a handler or a role (optional)' }, state: { type: 'string', enum: ['open', 'closed', 'unsure', 'denied'] }, limit }),
  T('who_can_reach', 'NestJS only. The full way in to one route: every middleware, guard, interceptor and pipe in the order they run, what each one checks, its decorators (custom ones opened up), roles and certificates; then every value that comes in with its rules, what goes back field by field, possible errors, cookies, and what is sent to databases and other services. Give "METHOD /path" or "Controller.method".', { route: { type: 'string' } }, ['route']),
  T('guard', 'NestJS only. One guard, middleware, interceptor, pipe or exception filter in full: how it decides line by line with the conditions, what it reads and answers, where it is switched on, and what it did on each route. Leave name empty to list them all.', { name: { type: 'string' }, limit }),
  T('data_flow', 'NestJS only. The server seen from outside. "in": every shape, header, cookie and file that comes in, who checks it, and jobs that start by themselves. "out": every shape sent back (secret fields that leave are marked) and everything sent to databases, other services, mail, queues, files.', { direction: { type: 'string', enum: ['in', 'out'] }, limit }, ['direction']),
  T('services', 'NestJS only. Everybody the server talks to: outside services by name (Stripe, Slack, your own hosts…), where the address comes from, which environment variables hold the keys, what is sent, and from which places, routes and jobs. Give a name for one in full.', { name: { type: 'string' }, limit }),
  T('access_problems', 'NestJS only. Mistakes in access control and data: rules nobody reads, guards that let everyone in, wrong order, open routes that change data, secret fields in answers, validation that never runs, certificates never asked for, secrets in code.', { limit }),
  T('decorators', 'NestJS only. Every decorator in the project, where it comes from, what it does and how often it is used. Give a name for one.', { name: { type: 'string' }, limit }),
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
      ...(t.access ? [`NestJS routes: ${t.access.routes} (${t.access.closed} protected, ${t.access.open} open, ${t.access.unsure} not sure), ${t.access.bad} serious access problems. See the routes, who_can_reach and access_problems tools.`] : []),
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
  } else if (['routes', 'who_can_reach', 'access_problems', 'decorators', 'guard', 'data_flow', 'services'].includes(name)) {
    const a = m.access, E = (_, en) => en;
    if (!a) throw fail(404, 'no-nest', 'This project has no NestJS code.');
    const line = (r) => `${r.method} ${r.path} — ${r.state === 'closed' ? 'protected' : r.state === 'unsure' ? 'not sure' : r.state === 'denied' ? 'nobody gets in' : `open${r.marked ? ` (@${r.marked.by})` : ''}`}${r.tags.length && r.state !== 'open' ? ` [${r.tags.join(', ')}]` : ''}${r.who.length ? ` ${r.who.map((w) => ruleText(w, E)).join('; ')}` : ''} — ${r.name} ${r.p}:${r.l}`;
    if (name === 'routes') {
      const q = String(args.query || '').toLowerCase(), l = a.routes.filter((r) => (!args.state || r.state === args.state) && (!q || line(r).toLowerCase().includes(q)));
      out.push(`${a.total.routes} routes: ${a.total.closed} protected, ${a.total.open} open (${a.total.marked} on purpose), ${a.total.unsure} not sure, ${a.total.denied} refuse everyone. Shown: ${l.length}.`, ...rows(l, n, line));
    } else if (name === 'who_can_reach') {
      const q = String(args.route || '').trim().toLowerCase(), all = (f) => a.routes.filter(f), same = all((r) => `${r.method} ${r.path}`.toLowerCase() === q || r.path.toLowerCase() === q || r.name.toLowerCase() === q), l = same.length ? same : all((r) => `${r.method} ${r.path} ${r.name}`.toLowerCase().includes(q));
      if (!l.length) throw fail(404, 'route-not-found', `No route matches "${args.route}". Use the routes tool to list them.`);
      for (const r of l.slice(0, 5)) {
        out.push(line(r), sentence(r, E), ...(r.summary ? [`Described as: ${r.summary}`] : []), '', 'On the way in:', ...(r.steps.length ? r.steps.map((s, k) => `${k + 1}. [${s.at} ${s.kind}] ${s.n}${s.p ? ` ${s.p}:${s.l}` : s.pkg ? ` (${s.pkg})` : ''}, set in ${s.set.p}:${s.set.l} — ${stepText(s, E).join(' ')}`) : ['Nothing: the request goes straight to the handler.']),
          '', 'Decorators:', ...r.decorators.map((d) => `- ${d.text} (${d.on}, ${d.p}:${d.l})${d.into ? ` = ${d.into.join(' + ')}` : ''}`), ...(r.params.length ? ['', `Arguments: ${r.params.map((p) => `${p.by ? `@${p.by}(${p.key || ''}) ` : ''}${p.n}${p.type ? `: ${p.type}` : ''}`).join(', ')}`] : []),
          ...a.findings.filter((f) => f.routes.includes(r.id)).map((f) => { const t = findingText(f, E); return `! ${t.title}. ${t.text}`; }), '');
        out.push(...ioText(m.route(r.id), E), '');
      }
      if (l.length > 5) out.push(`… and ${l.length - 5} more routes match.`);
    } else if (name === 'guard') {
      const q = String(args.name || '').toLowerCase(), l = a.steps.filter((g) => !q || g.n.toLowerCase().includes(q)), g = l.find((x) => x.n.toLowerCase() === q) || (l.length === 1 ? l[0] : null);
      if (!l.length) throw fail(404, 'part-not-found', `Nothing called "${args.name}". Leave name empty to list them.`);
      if (!g) out.push(...rows(l, n, (x) => `${x.n} (${x.kind}) ${x.p ? `${x.p}:${x.l}` : x.pkg || ''} — ${partIntro(x, E)} On ${x.routes.length} routes.`));
      else {
        const p = m.part(g.id);
        out.push(`${p.n} — ${p.kind} ${p.p ? `${p.p}:${p.l}` : `from ${p.pkg}`}`, partIntro(p, E), '');
        for (const s of p.story) out.push(`${s.of}() ${s.p}:${s.l}`, ...s.lines.map((x, k) => { const t = lineText(x, p.kind, E); return `${k + 1}. ${t.why ? `${t.why}: ` : ''}${t.text}${x.p ? ` (${x.p}:${x.l})` : ''}`; }), '');
        if (p.bare) out.push(`An empty request is stopped at ${p.bare.p}:${p.bare.l} with ${p.bare.status || p.bare.n}.`);
        if (p.faults.length) out.push(`Answers when it refuses: ${p.faults.map((f) => { const e = errorText2(f, E); return `${e.status} ${e.text}`; }).join('; ')}`);
        if (p.marks.length) out.push(`Reads marks written by: ${p.marks.map((d) => `@${d.n} ×${d.count}`).join(', ')}`);
        out.push('', `Switched on in: ${p.places.map((x) => `${x.p}:${x.l} (${x.at}${x.how ? `, ${x.how}` : ''}, ${x.n} routes)`).slice(0, 20).join('; ') || 'nowhere'}`, '', `On ${p.routes.length} routes:`, ...rows(p.routes, n, (r) => `${r.method} ${r.path}: ${r.act}${r.stranger ? `, a stranger ${r.stranger === 'refused' ? 'is refused' : 'passes'}` : ''}`), ...p.findings.map((f) => { const t = findingText(f, E); return `! ${t.title}. ${t.text}`; }));
      }
    } else if (name === 'services') {
      const d = m.services(), q = String(args.name || '').toLowerCase(), l = d.list.filter((s) => !q || `${serviceName(s, E)} ${s.hosts} ${s.envs} ${s.pkgs}`.toLowerCase().includes(q)), R = (ids) => `${ids.length} routes${ids.length ? `: ${ids.slice(0, 5).map((k) => `${d.routes[k].method} ${d.routes[k].path}`).join(', ')}${ids.length > 5 ? ' …' : ''}` : ''}`;
      if (!l.length) out.push('None found.');
      for (const s of l.slice(0, n)) {
        out.push(`${serviceName(s, E)} [${outKind(s.kind, E)}; ${zoneName(s.zone, E)}]${s.hosts.length ? ` ${s.hosts.join(', ')}` : ''}${s.envs.length ? ` (address in ${s.envs.join(', ')})` : ''}${s.creds.length ? ` — keys: ${s.creds.join(', ')}` : ''}${s.hard ? ' — KEY WRITTEN IN THE CODE' : ''} — through ${s.pkgs.join(', ')}; ${s.calls.length} places; ${R(s.routes)}${s.jobs.length ? `; jobs: ${s.jobs.join(', ')}` : ''}`);
        if (q && l.length <= 5) { if (s.sends.length) out.push(`  Sent: ${s.sends.join(', ')}`); if (s.takes.length) out.push(`  From the request: ${s.takes.join(', ')}`); out.push(...rows(s.calls, 40, (c) => `${c.n}${c.what ? ` (${c.what})` : ''}${c.to ? ` → ${c.to}` : ''} — ${c.from ? `${c.from.p}:${c.from.l} through ` : ''}${c.p}:${c.l}`)); }
      }
      if (l.length > n) out.push(`… and ${l.length - n} more`);
    } else if (name === 'data_flow') {
      const d = args.direction === 'out' ? m.outgoing() : m.incoming(), R = (ids) => `${ids.length} routes: ${ids.slice(0, 5).map((k) => `${d.routes[k].method} ${d.routes[k].path}`).join(', ')}${ids.length > 5 ? ' …' : ''}`, F = (ref) => (d.shapes[ref]?.fields || []).map((f) => `${f.n}${f.opt ? '?' : ''}: ${f.t.s || '?'}${f.mark ? ` [${f.mark}]` : ''}`).join(', ');
      if (args.direction === 'out') out.push('Shapes sent back:', ...rows(d.answers, n, (x) => `${d.shapes[x.ref]?.name || 'object'}${x.leaks.length ? ` — SECRET LEAVES: ${x.leaks.join(', ')}` : ''} { ${F(x.ref)} } — ${R(x.routes)}`), '', 'Sent to others:', ...rows(d.to, n, (x) => `[${outKind(x.kind, E)}] ${x.n}${x.what ? ` (${x.what})` : ''}${x.to ? ` → ${x.to}` : ''}${x.takes.length ? `, with ${x.takes.join(', ')} from the request` : ''} — ${x.p}:${x.l}; ${x.routes.length ? R(x.routes) : ''}${x.jobs.length ? ` jobs: ${x.jobs.join(', ')}` : ''}`), ...(d.cookies.length ? ['', `Cookies set: ${d.cookies.map((c) => `${c.n}${c.httpOnly === false ? ' (no httpOnly)' : ''}${c.secure === false ? ' (no secure)' : ''}`).join(', ')}`] : []));
      else out.push(`${d.checked} of ${d.body} request bodies are checked. For the whole app: ${checkText(d.check, E).text}`, '', 'Shapes that come in:', ...rows(d.inputs, n, (x) => `${d.shapes[x.ref]?.name || 'object'} (${x.how.join(', ')}${x.unchecked ? ', UNCHECKED' : ''}) { ${F(x.ref)} } — ${R(x.routes)}`), '', `Headers and cookies read: ${d.names.map((x) => `${x.k}.${x.n}`).slice(0, 40).join(', ') || 'none'}`, ...(d.files.length ? ['', `Uploads: ${d.files.map((x) => `${d.routes[x.id].path}${x.size ? ` (limit ${x.size})` : x.unknown ? '' : ' (no size limit)'}`).join(', ')}`] : []), ...(d.jobs.length ? ['', 'Starts by itself:', ...rows(d.jobs, n, (j) => `${j.name} — ${jobText(j, E)} — ${j.p}:${j.l}`)] : []));
    } else if (name === 'access_problems') {
      out.push(...rows(a.findings, n, (f) => { const t = findingText(f, E); return `[${f.tone === 'bad' ? 'serious' : f.tone === 'wait' ? 'check' : 'note'}] ${t.title}${f.p ? ` — ${f.p}:${f.l}` : ''}. ${t.text}${f.routes.length ? ` Routes (${f.routes.length}): ${f.routes.slice(0, 8).map((i) => `${a.routes[i].method} ${a.routes[i].path}`).join(', ')}` : ''}`; }));
      if (!out.length) out.push('None found.');
    } else {
      const q = String(args.name || '').replace(/^@/, '').toLowerCase(), l = a.decorators.filter((d) => !q || d.n.toLowerCase().includes(q));
      out.push(...rows(l, n, (d) => `@${d.n} ×${d.count} (${d.p ? `yours, ${d.p}:${d.l}` : d.pkg || 'unknown'}) — ${decoratorText(d, E).join(' ')}${q ? ` Used in: ${d.at.map((x) => `${x.p}:${x.l}`).join(', ')}` : ''}`));
      if (!out.length) out.push('None found.');
    }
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

/** What comes into a route and what goes out of it, as short lines. */
function ioText(r, L) {
  const S = r.shapes, i = r.in, o = r.out, out = [], shape = (ref, hide) => { const s = S[ref]; return s ? s.fields.map((f) => { const gone = hide && r.gone[ref]?.includes(f.n), rules = (f.rules || []).map((x) => ruleName(x, L)); return `  - ${f.n}${f.opt ? '?' : ''}: ${f.t.s || '?'}${f.mark ? ` [${f.mark}]` : ''}${!hide && rules.length ? ` — ${rules.join(', ')}` : ''}${gone ? ' — does not leave' : ''}`; }) : []; }, one = (k, l) => l.length && out.push(`${k}: ${l.map((x) => `${x.n}${x.opt ? '?' : ''}${x.t.s ? `: ${x.t.s}` : ''}${x.via && x.via !== 'code' ? ` (read by ${x.via})` : ''}`).join(', ')}`);
  out.push('Comes in:');
  one('Path', i.params); one('Query', i.query); for (const q of i.query) out.push(...shape(q.t.ref)); one('Headers', i.headers); one('Cookies', i.cookies); one('Files', i.files);
  if (i.body) out.push(`Body: ${i.body.t.s || 'any'}. ${checkText(i.check, L).text}`, ...shape(i.body.t.ref)); if (i.bodyParts) one('Body fields', i.bodyParts);
  const t = o.real || o.type;
  out.push('', `Goes back: ${o.status || ''} ${o.redirect ? `redirect to ${o.redirect.to || '?'}` : o.type.s || 'unknown'}${o.real ? `, but the code really returns ${S[o.real.ref]?.name || 'another object'}` : ''}${o.serial ? `, cleaned by ${o.serial}` : ''}`, ...shape(t.ref, true));
  if (o.cookies.length) out.push(`Cookies: ${o.cookies.map((c) => c.n).join(', ')}`);
  if (o.errors.length) out.push(`Errors: ${o.errors.slice(0, 15).map((e) => { const x = errorText2(e, L); return `${x.status} ${x.text}`; }).join('; ')}`);
  out.push('', o.to.length ? 'Sent to others:' : 'Sent to others: nothing we could find.', ...o.to.slice(0, 40).map((x) => `- [${outKind(x.kind, L)}] ${x.n}${x.what ? ` (${x.what})` : ''}${x.to ? ` → ${x.to}` : ''}${x.takes ? `, with ${x.takes.join(', ')} from the request` : ''} ${x.p}:${x.l}`));
  return out;
}
