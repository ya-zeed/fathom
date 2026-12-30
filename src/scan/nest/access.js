/** Who can reach what in a Nest app: every route, everything a request passes on the way to it, and what each part checks. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { push } from '../../util.js';
import { Names, each, keyName } from './names.js';
import { Call, Cls, Enum, Ext, Fn, Inst, Key, Obj, PROVES, Run, U, raw, truth } from './run.js';
import { findings } from './findings.js';
import { Flow } from './flow.js';
import { Services } from './services.js';
import { kindOfField } from './shapes.js';
import { needs, storyOf } from './story.js';

const HTTP = { Get: 'GET', Post: 'POST', Put: 'PUT', Patch: 'PATCH', Delete: 'DELETE', Head: 'HEAD', Options: 'OPTIONS', All: 'ALL', Sse: 'GET', Search: 'SEARCH' };
const RPC = { MessagePattern: 'MESSAGE', EventPattern: 'EVENT', GrpcMethod: 'GRPC', GrpcStreamMethod: 'GRPC', GrpcStreamCall: 'GRPC' };
const GQL = { Query: 'QUERY', Mutation: 'MUTATION', Subscription: 'SUBSCRIPTION' };
const HOSTS = { Controller: 'http', Resolver: 'graphql', WebSocketGateway: 'ws' };
const TALKS = /^(axios|@nestjs\/axios|node-fetch|cross-fetch|got|undici|superagent|ky|needle|graphql-request|soap|stripe|openai|twilio|resend|postmark|cloudinary|minio|nodemailer|svix|telegraf|algoliasearch|meilisearch|typesense|razorpay|moyasar|googleapis|google-auth-library|openid-client|jwks-rsa|posthog-node|newrelic|mixpanel|aws-sdk|firebase-admin.*|web-push|expo-server-sdk|octokit|jsforce|auth0|@(aws-sdk|google-cloud|googleapis|azure|sentry|slack|sendgrid|anthropic-ai|ai-sdk|google|googlemaps|octokit|clerk|supabase|vonage|paypal|elastic|hubspot|notionhq|shopify|segment|launchdarkly|datadog|getbrevo|mollie|onesignal|nestjs-modules|opentelemetry)\/.+)$/;
const KEEP = /\b(NestFactory|applyDecorators|SetMetadata|createDecorator|createParamDecorator|canActivate|PassportStrategy|AuthGuard|NestMiddleware|defineMetadata|APP_GUARD|[Rr]eflector)\b|@(Module|Controller|Resolver|WebSocketGateway|Injectable|Catch)\b/;
const CERT = /client-?cert|ssl-?client|client-?verify|tls-?client|x509|peer-?cert|mtls|cert-?(dn|cn|serial|fingerprint|subject)/i;
const TOKENS = /jwt|jsonwebtoken|^jose$|firebase|auth0|cognito|clerk|supabase|keycloak|openid|oauth|better-auth|supertokens|google-auth|msal|okta|workos|paseto/i;
/** Guards that come ready in packages. `skip` and `need` are the keys of the decorators that go with them. */
const READY = {
  '@nestjs/throttler ThrottlerGuard': { proof: ['limit'] }, '@nestjs/throttler ThrottlerBehindProxyGuard': { proof: ['limit'] },
  'nest-keycloak-connect AuthGuard': { proof: ['token'], skip: ['Unprotected', 'Public'] }, 'nest-keycloak-connect RoleGuard': { proof: ['user'], need: 'Roles' }, 'nest-keycloak-connect ResourceGuard': { proof: ['user'], need: 'Resource' },
  'nest-access-control ACGuard': { proof: ['user'], need: 'UseRoles' },
};
const STRATEGY = [[/anonymous/, 'anonymous'], [/client-cert|x509|mtls/, 'cert'], [/jwt|bearer|cognito|azure|firebase|token/, 'token'], [/local|http|basic|ldap/, 'password'], [/api-?key/, 'key'], [/google|facebook|github|oauth|openid|oidc|saml|twitter|apple|microsoft|linkedin|discord|auth0|steam|slack/, 'oauth'], [/custom/, 'custom']];
const strategyKind = (s) => STRATEGY.find(([re]) => re.test(s.toLowerCase()))?.[1] || null;
export const IDENTITY = new Set(['token', 'session', 'cert', 'key', 'signature', 'password', 'oauth', 'user']);

/** A value as something to show: names of roles, not their numbers. */
export function show(v, deep = 0) {
  if (v instanceof Enum) return typeof v.v === 'string' && !/^-?\d+$/.test(v.v) ? v.v : v.name; // a number says nothing to a reader
  if (v === undefined || v === null || typeof v === 'boolean' || typeof v === 'number') return v ?? null;
  if (typeof v === 'string') return v.length > 120 ? `${v.slice(0, 120)}…` : v;
  if (deep > 3) return '…';
  if (Array.isArray(v)) return [...v.slice(0, 30).map((x) => show(x, deep + 1)), ...(v.open ? ['…'] : [])];
  if (v instanceof Obj) return Object.fromEntries([...v.props].slice(0, 20).map(([k, x]) => [k, show(x, deep + 1)]));
  if (v instanceof Cls) return v.name || 'class';
  if (v instanceof Inst) return `${v.cls.name || 'class'}()`;
  if (v instanceof Call) return `${v.name}(${v.args.map((a) => text(a)).join(', ')})`;
  if (v instanceof Ext) return v.name || v.pkg;
  if (v instanceof Fn) return v.name || 'ƒ';
  if (v instanceof Key) return v.name || v.key;
  return v?.path || '…';
}
const text = (v) => { const s = show(v); return typeof s === 'string' && !(v instanceof U || v instanceof Cls || v instanceof Fn || v instanceof Call || v instanceof Inst || v instanceof Ext) ? `'${s}'` : s && typeof s === 'object' ? JSON.stringify(s).replace(/"(\w+)":/g, '$1: ').replaceAll('"', "'") : String(s ?? 'undefined'); };
/** What a decorator asks for, flat: ['admin', 'owner'], or ['permission: asset.read']. */
export function asks(v) {
  if (Array.isArray(v)) return [...v.flatMap(asks), ...(v.open ? ['…'] : [])];
  if (v instanceof Obj) return [...v.props].filter(([, x]) => truth(x) !== false).map(([k, x]) => (raw(x) === true ? k : `${k}: ${asks(x).join(', ')}`));
  return v === undefined || v === null || v === false ? [] : [String(show(v))];
}

const trim = (s) => s.replace(/^\/+|\/+$/g, '');
const lastOf = (name) => name.slice(name.lastIndexOf('.') + 1);
const strings = (v) => (Array.isArray(v) ? v.flatMap(strings) : typeof raw(v) === 'string' ? [raw(v)] : v === undefined ? [''] : v instanceof U ? [unsaid(v)] : ['']);
/** Part of an address that comes from settings: {app.prefix}. */
const unsaid = (v) => `{${(v?.path || '').replace(/^(env|config)\./, '') || '…'}}`;
/** The way Nest and the server under it read a path with wildcards. */
function pathRe(p, below) {
  const s = trim(p);
  if (/^(\*|\(\.\*\)|\{?\*\w+\}?|)$/.test(s)) return s === '' && p !== '/' && p !== '' ? /^$/ : s === '' ? /^$/ : /.*/;
  const re = s.split('/').map((x) => (/^\{\/?\*\w*\}$/.test(x) || x === '*' || /^\*\w+$/.test(x) || x === '(.*)' ? '.*' : x.startsWith(':') ? '[^/]+' : x.replace(/\(\.\*\)|\{?\*\w*\}?/g, '\0').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('\0', '.*'))).join('/');
  return new RegExp(`^${re}${below ? '(/.*)?' : ''}$`.replace('/.*$', '(/.*)?$'), 'i');
}

export async function readAccess({ root, files, code, resolver, units, unitOf, facts, status, isTest }) {
  const nestUnits = new Set(units.filter((u) => Object.keys(u.all || {}).some((d) => d.startsWith('@nestjs/'))).map((u) => u.dir));
  if (!nestUnits.size) return null;
  const names = new Names({ root, code, resolver }), run = new Run(names), P = (at) => (at && at.i !== undefined ? { p: code[at.i], l: at.l } : {});
  const found = []; // every decorator in the project: { n, i, l, on, own }
  const clues = []; // secrets and TLS switches seen on the way
  const classes = []; // { i, node }
  const starts = []; // files that create an app
  const configs = [], talkers = []; // files with settings, and files that talk to others
  const reads = []; // places outside guards that read metadata

  /* ---------- 1. read every file once, and keep only what decides something ---------- */
  const major = Math.min(...units.filter((u) => nestUnits.has(u.dir)).map((u) => Number(/(\d+)/.exec(u.all['@nestjs/core'] || u.all['@nestjs/common'] || '')?.[1]) || 99));
  const list = code.map((_, i) => i).filter((i) => /\.[cm]?[jt]sx?$/.test(code[i]) && !facts[i].min && !isTest(i) && (nestUnits.has(unitOf(code[i])) || facts[i].ng || facts[i].imports.some((x) => x.s.startsWith('@nestjs/'))));
  for (let at = 0; at < list.length; at += 200) {
    await new Promise((r) => setImmediate(r));
    const texts = await Promise.all(list.slice(at, at + 200).map((i) => fs.readFile(path.join(root, code[i]), 'utf8').catch(() => '')));
    texts.forEach((t, k) => {
      const i = list[at + k], had = names.files.has(i);
      if (/https?:\/\/[\w{$]|\bfetch\(|\baseURL\b/.test(t) || facts[i].imports.some((x) => !x.t && TALKS.test(x.s))) talkers.push(i);
      if (!/@[A-Z]|rejectUnauthorized|requestCert|secret|REJECT_UNAUTHORIZED|ignoreExpiration/i.test(t) && !KEEP.test(t)) return;
      const f = names.open(i);
      if (!f) return;
      readFile(i, f, t);
      // Opened again later it would be new objects, so nothing may still point at the old ones.
      if (!had && !KEEP.test(t)) { names.files.delete(i); while (classes.at(-1)?.i === i) classes.pop(); }
    });
  }
  function readFile(i, f, t) {
    if (/\bNestFactory\b/.test(t)) starts.push(i);
    if (/\bregisterAs\b/.test(t)) configs.push(i);
    const authy = /jwt|passport|session|secret|token/i.test(t);
    const servers = [];
    each(f.body, (n) => {
      if (n.type === 'ClassDeclaration' || n.type === 'ClassExpression') {
        const owner = n.id?.name || '';
        const note = (list, on, what) => { for (const d of list || []) { const e = d.expression, c = e.type === 'CallExpression' ? e.callee : e; let b = c; while (b.type === 'MemberExpression') b = b.object; if (b.type === 'CallExpression') b = b.callee; found.push({ n: t.slice(c.start, c.end).replace(/\s+/g, '').slice(0, 60), x: t.slice(d.start, d.end).replace(/\s+/g, ' ').slice(0, 160), base: b.name, tail: c.type === 'MemberExpression' ? c.property.name : null, i, l: f.line(d.start), on, of: what }); } };
        note(n.decorators, 'class', owner);
        for (const m of n.body.body) {
          note(m.decorators, m.type === 'MethodDefinition' ? 'method' : 'field', `${owner}.${keyName(m.key) || ''}`);
          for (const p of m.value?.params || []) { note(p.decorators, 'param', `${owner}.${keyName(m.key) || ''}`); if (p.type === 'TSParameterProperty') note(p.parameter?.decorators, 'param', `${owner}.${keyName(m.key) || ''}`); }
        }
        if (n.type === 'ClassDeclaration' && f.decls.get(owner) === n) classes.push({ i, node: n });
      } else if (n.type === 'Property' && !n.computed) {
        const k = keyName(n.key), v = n.value;
        if (k === 'rejectUnauthorized' && v.value === false) clues.push({ k: 'tls-off', i, l: f.line(n.start), at: n });
        if (k === 'requestCert') clues.push({ k: 'request-cert', i, l: f.line(n.start), on: v.value });
        if (k === 'ignoreExpiration' && v.value === true) clues.push({ k: 'no-expiry', i, l: f.line(n.start) });
        if (authy && /^(secret|secretOrKey|secretOrPrivateKey|privateKey|jwtSecret|cookieSecret|sessionSecret)$/.test(k)) {
          const lit = (x) => x?.type === 'Literal' && typeof x.value === 'string' && x.value.length > 0;
          if (lit(v)) clues.push({ k: 'secret', i, l: f.line(n.start) }); else if (v.type === 'LogicalExpression' && v.operator !== '&&' && lit(v.right)) clues.push({ k: 'secret-spare', i, l: f.line(n.start) });
        }
      } else if (n.type === 'ObjectExpression') { if (n.properties.some((p) => keyName(p.key) === 'requestCert')) servers.push(n); } else if (n.type === 'AssignmentExpression' && /NODE_TLS_REJECT_UNAUTHORIZED/.test(t.slice(n.left.start, n.left.end)) && /^['"]?0/.test(t.slice(n.right.start, n.right.end))) clues.push({ k: 'tls-off', i, l: f.line(n.start), all: 1 });
      else if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && /^get(All(AndOverride|AndMerge)?)?$/.test(n.callee.property.name) && /reflector$/i.test(t.slice(n.callee.object.start, n.callee.object.end)) && n.arguments.length > 1) reads.push({ i, l: f.line(n.start), node: n.arguments[0] });
    });
    // A server that asks for certificates but turns nobody away is a different story from a client that trusts anyone.
    for (const n of servers) for (const c of clues) if (c.i === i && c.at && n.properties.includes(c.at)) c.k = 'tls-lax';
    for (const c of clues) delete c.at;
  }

  /* ---------- 2. decorators, opened up ---------- */
  /** What a decorator comes down to: calls into packages, in the order they are applied. */
  function open(v, top, out = [], depth = 0) {
    if (depth > 8) return out;
    if (Array.isArray(v)) { v.forEach((x) => open(x, top, out, depth + 1)); if (v.open) out.push({ lost: true, top }); }
    else if (v instanceof Call && v.name === 'applyDecorators') { v.args.forEach((x) => open(x, top, out, depth + 1)); if (v.args.open) out.push({ lost: true, top }); }
    else if (v instanceof Call || v instanceof Ext) { let f = v; while (f instanceof Call && f.fn instanceof Call) f = f.fn; const made = f !== v && f instanceof Call && f.name === 'createParamDecorator'; out.push({ pkg: v.pkg, n: made ? top.n : lastOf(v.name), full: v.name, args: v instanceof Call ? v.args : [], key: v.at?.key, top, ...(made ? { factory: f.args[0] } : {}) }); }
    else if (v instanceof Fn) { const t = run.watch({ applied: [] }, () => run.call(v, [new U(''), new U('name'), new U('')], undefined)); if (t.applied.length) t.applied.forEach((x) => open(x, top, out, depth + 1)); else out.push({ own: true, n: top.n, args: [], top }); }
    else if (v instanceof U && v.alts) {
      // Chosen while the app starts. What every known choice adds counts; a choice we cannot read does not undo it.
      const ways = v.alts.filter((x) => x !== undefined && x !== null).map((x) => open(x, top, [], depth + 1)), known = ways.filter((w) => w.length && !w.some((x) => x.lost)), guarded = known.filter((w) => w.some((x) => x.n === 'UseGuards'));
      if (!known.length || (guarded.length && guarded.length < known.length)) out.push({ lost: true, top });
      if (known.length < v.alts.length) top.hidden = true;
      out.push(...(guarded[0] || known[0] || []));
    } else out.push({ lost: true, top });
    return out;
  }
  const leavesOf = (list, env, i) => [...(list || [])].reverse().flatMap((d) => {
    const e = d.expression, c = e.type === 'CallExpression' ? e.callee : e, src = names.open(i), top = { n: src.text.slice(c.start, c.end).replace(/\s+/g, ''), l: src.line(d.start), i, text: src.text.slice(d.start, d.end).replace(/\s+/g, ' ').slice(0, 200) };
    return open(run.value(() => run.ev(e, env)), top);
  });
  const cached = new Map();
  const classLeaves = (c) => { if (!cached.has(c)) { cached.set(c, []); cached.set(c, leavesOf(c.node.decorators, c.env, c.i)); } return cached.get(c); };
  const methodLeaves = (c, m) => { if (!cached.has(m)) cached.set(m, leavesOf(m.decorators, run.env(c.i, c.env), c.i)); return cached.get(m); };
  const metaIn = (leaves) => { const m = new Map(); for (const x of leaves) { if (x.n === 'SetMetadata' && typeof raw(x.args[0]) === 'string') m.set(raw(x.args[0]), { v: x.args[1], by: lastOf(x.top.n), l: x.top.l, i: x.top.i }); else if (x.pkg && !x.pkg.startsWith('@nestjs/common')) m.set(`${x.pkg} ${x.n}`, { v: x.args[0] ?? true, by: lastOf(x.top.n), l: x.top.l, i: x.top.i }); } return m; };
  const listIn = (leaves, name) => leaves.filter((x) => x.n === name && x.pkg === '@nestjs/common').flatMap((x) => x.args.flat().map((v) => ({ v, l: x.top.l, i: x.top.i, by: x.top.n })));
  const cls = (x) => { const v = run.place(x); return v instanceof Cls ? v : null; };
  const all = classes.map((x) => ({ ...x, c: cls(x) })).filter((x) => x.c);

  /* ---------- 3. the apps and their modules ---------- */
  for (const i of starts) {
    const f = names.open(i), env = run.env(i), had = run.apps.length;
    for (const n of f.body) if (n.type === 'ExpressionStatement' || n.type === 'VariableDeclaration' || n.type === 'IfStatement') run.watch({ max: 60_000 }, () => run.exec(n, env));
    if (run.apps.length === had) for (const [, n] of f.decls) if (/^(Function|Class)Declaration$|^VariableDeclarator$/.test(n.type) && /\bNestFactory\b/.test(f.text.slice(n.start, n.end))) {
      const v = run.place({ i, node: n });
      if (v instanceof Fn) run.watch({ max: 60_000 }, () => run.call(v, v.node.params.map(() => new U('')), undefined));
      else if (v instanceof Cls) for (const m of v.node.body.body) if (m.type === 'MethodDefinition' && m.kind === 'method' && /\bNestFactory\b/.test(f.text.slice(m.start, m.end))) { const o = m.static ? v : new Inst(v, null); run.watch({ max: 60_000 }, () => run.method(o, keyName(m.key), [], undefined) ?? run.call(run.get(v, keyName(m.key)), [])); }
    }
  }
  // A script may start the same app to print its docs; the one that sets the most up is the real one.
  const rootOf = (a) => (a.args[0] instanceof Obj ? a.args[0].get('module') : a.args[0]), byRoot = new Map();
  for (const a of run.apps) if (!/ApplicationContext/.test(a.name)) { const k = rootOf(a) instanceof Cls ? rootOf(a) : a, was = byRoot.get(k); if (!was || a.app.length > was.app.length) byRoot.set(k, a); }
  const boots = [...byRoot.values()];
  const moduleMeta = (c) => classLeaves(c).find((x) => x.n === 'Module' && x.pkg === '@nestjs/common')?.args[0];
  function tree(first) {
    const mods = [], seen = new Map(), outside = [];
    let lost = false;
    let inside = null; // the module whose imports are being read
    const visit = (v) => {
      if (Array.isArray(v)) { v.forEach(visit); if (v.open) lost = true; return; }
      if (v instanceof Fn) v = run.value(() => run.call(v, []));
      if (v instanceof U) { if (v.alts) v.alts.forEach(visit); else lost = true; return; }
      if (v instanceof Call || v instanceof Ext) { outside.push(v); (inside ? (inside.outside ||= []) : []).push(v); return; }
      const c = v instanceof Obj ? v.get('module') : v;
      if (!(c instanceof Cls)) { if (v instanceof Obj && c === undefined) return; if (c) outside.push(c); return; }
      const base = moduleMeta(c), extra = v instanceof Obj ? v : null, m = seen.get(c) || { c, controllers: [], providers: [] };
      const news = !seen.has(c);
      if (news) { seen.set(c, m); mods.push(m); } else if (!extra) return;
      for (const o of [news && base, extra]) if (o instanceof Obj) for (const k of ['controllers', 'providers']) { const x = o.get(k), l = flat(x); if (l.open) lost = true; m[k].push(...l); }
      for (const o of [news && base, extra]) if (o instanceof Obj) { const was = inside; inside = m; visit(o.get('imports') ?? []); inside = was; }
    };
    visit(first);
    return { mods, outside, lost };
  }
  function flat(v, out = []) {
    if (Array.isArray(v)) { v.forEach((x) => flat(x, out)); if (v.open) out.open = true; } else if (v instanceof U) { if (v.alts) v.alts.forEach((x) => flat(x, out)); else out.open = true; } else if (v) out.push(v);
    return out;
  }
  const apps = boots.map((a) => {
    const micro = /createMicroservice/.test(a.name), opt = [...a.args.slice(1)].reverse().find((x) => x instanceof Obj), calls = (m) => a.app.filter((x) => x.m === m);
    return { boot: a, micro, opt, calls, name: rootOf(a) instanceof Cls ? rootOf(a).name : 'app', at: a.at, ...tree(a.args[0]) };
  });
  if (!apps.length) apps.push({ calls: () => [], name: '', none: true, ...tree(all.filter((x) => moduleMeta(x.c)).map((x) => x.c)) });

  // Asking for an abstract class gives what the module put in its place.
  run.bound = new Map();
  for (const app of apps) for (const m of app.mods) for (const x of m.providers) if (x instanceof Obj && x.get('provide') instanceof Cls) { const v = x.get('useClass') ?? x.get('useExisting'); if (v instanceof Cls && v !== x.get('provide') && !run.bound.has(x.get('provide'))) run.bound.set(x.get('provide'), v); }

  /* ---------- 4. what a guard, a strategy or a middleware does ---------- */
  let strategies = [];
  function readStrategies() {
    const out = [];
    for (const { c } of all) {
      const base = run.line(c).at(-1);
      if (!(base instanceof Call) || base.name !== 'PassportStrategy') continue;
      const [lib, name] = base.args, o = run.build(new Inst(c, null)), sup = o.superArgs || [], opt = sup.find((x) => x instanceof Obj), own = strategyKind(lib instanceof Cls ? `${lib.name} ${raw(name) || ''}` : lib?.pkg || '');
      const s = { cls: c, n: c.name, p: code[c.i], l: names.open(c.i).line(c.node.start), name: typeof raw(name) === 'string' ? raw(name) : strategyName(lib?.pkg || ''), pkg: lib?.pkg, kind: own || 'custom' };
      s.opt = opt;
      if (opt) {
        const from = opt.get('jwtFromRequest'), key = opt.get('secretOrKey'), by = opt.get('secretOrKeyProvider');
        s.from = tokenFrom(from);
        if (key !== undefined) s.secret = typeof raw(key) === 'string' ? 'literal' : key instanceof U && key.path ? key.path : 'config';
        if (by !== undefined) s.secret = by instanceof Call ? by.name : 'provider';
        if (by instanceof Call && by.args[0] instanceof Obj) s.jwks = by.args[0].get('jwksUri');
        for (const k of ['issuer', 'audience']) if (opt.get(k) !== undefined) s[k] = asks(opt.get(k)).join(', ') || k;
        if (raw(opt.get('ignoreExpiration')) === true) s.forever = true;
      }
      const f = run.get(o, 'validate');
      if (f instanceof Fn) { const t = run.decide(f, f.node.params.map((p) => new U(own === 'custom' || raw(opt?.get('passReqToCallback')) === true ? 'req' : (p.name || ''))), o, {}); s.looks = t.events.some((e) => e.t === 'blind' || e.t === 'call'); s.refuses = t.throws.length > 0 || t.returns.some((r) => truth(r.v) !== true); Object.assign(s, own === 'custom' || !own ? { proof: proofs(t).proof } : {}); }
      if (s.kind === 'custom') s.kind = s.refuses === false ? 'anonymous' : s.proof?.find((x) => IDENTITY.has(x)) || 'code';
      out.push(s);
    }
    return out;
  }
  function strategyName(pkg) { return /passport-(jwt|local|custom|anonymous|google|github|facebook|http-bearer)/.exec(pkg)?.[1]?.replace('http-', '') || (/api-?key/i.test(pkg) ? 'headerapikey' : pkg.replace(/^.*passport-/, '').replace(/-oauth.*|-oidc$/, '')); }
  function tokenFrom(v) {
    if (v instanceof Call) {
      const how = lastOf(v.name), k = raw(v.args[0]);
      if (how === 'fromAuthHeaderAsBearerToken' || how === 'fromAuthHeaderWithScheme') return ['Authorization'];
      if (how === 'fromExtractors') return flat(v.args[0]).flatMap(tokenFrom);
      if (how === 'fromHeader') return [String(k)];
      if (how === 'fromUrlQueryParameter') return [`?${k}`];
      if (how === 'fromBodyField') return [`body.${k}`];
    }
    if (v instanceof Fn) return pathsOf(run.decide(v, [new U('req')], undefined, {}).events);
    return [];
  }
  const pathsOf = (events) => { const p = [...new Set(events.filter((e) => e.t === 'read').map((e) => e.path))]; return p.filter((x) => !p.some((y) => y !== x && y.startsWith(`${x}.`))); };

  /** Turns what a function touched into what it checks. */
  function proofs(t) {
    const out = new Set(), read = pathsOf(t.events), notes = [];
    const calls = t.events.filter((e) => e.t === 'call'), name = (e) => lastOf(e.n);
    const verified = calls.some((e) => PROVES.test(e.n) || /^(createHmac|timingSafeEqual)$/.test(name(e)));
    for (const e of calls) {
      const n = name(e);
      if (n === 'canActivate') { if (READY[`${e.of?.pkg} ${lastOf(e.of?.name || '')}`]?.proof[0] === 'limit') out.add('limit'); continue; }
      if (e.pkg === 'crypto' || e.pkg === 'node:crypto') { if (/^(createHmac|createVerify|verify)$/.test(n)) out.add('signature'); if (n === 'X509Certificate') out.add('cert'); } else if (/bcrypt|argon2/.test(e.pkg)) { if (/compare|verify/i.test(n)) out.add('password'); } else if (n === 'constructEvent' || /webhook/i.test(n)) out.add('signature');
      else if (PROVES.test(e.n)) out.add('token');
      if (TOKENS.test(e.pkg) && /^decode/i.test(n) && !verified) notes.push({ k: 'decode', p: code[e.i], l: e.l });
    }
    for (const r of read) {
      const h = /^headers\.(.+)$/.exec(r)?.[1];
      if (/^(auth|headers|query|cookies|body)\.?(authorization|access_?token|id_?token|bearer|jwt|token)$/i.test(r)) out.add('token');
      else if ((h && CERT.test(h)) || /^socket\.(getPeer|authorized)/.test(r)) out.add('cert');
      else if (h && /signature|hmac/.test(h)) out.add('signature');
      else if ((h && /key|token|secret/.test(h)) || /^(query|body)\.\w*(key|secret|token)$/i.test(r)) out.add('key');
      else if (/^session\b|^isAuthenticated\(\)|^getSession/.test(r) || (/^cookies/.test(r) && !out.has('token'))) out.add('session');
      else if (/^user\b/.test(r)) out.add('user');
      else if (/^(ip|ips|hostname|socket\.remoteAddress)$/.test(r) || h === 'x-forwarded-for' || h === 'x-real-ip') out.add('ip');
      else if (/^params\b/.test(r)) out.add('params');
    }
    if (out.has('token') && out.has('user') && t.events.some((e) => e.t === 'set' && /^(user|auth)/.test(e.path))) out.delete('user');
    // The whole request is handed to code that must judge it: headers without a name.
    if (!out.size && read.includes('headers')) out.add('token');
    return { proof: [...out], read, notes };
  }

  const meets = new Map(); // guard + what the route says -> step
  const idOf = (v) => { if (!meets.ids) meets.ids = new Map(); if (!meets.ids.has(v)) meets.ids.set(v, meets.ids.size); return meets.ids.get(v); };
  const nameOfGuard = (v) => ((v instanceof Call || v instanceof Ext) && /^(default|)$/.test(lastOf(v.name)) ? v.pkg : v instanceof Inst ? v.cls.name || v.cls.shown : v instanceof Cls ? v.name || v.shown : v instanceof Call ? (lastOf(v.name) + (v.args.length ? `(${v.args.map(text).join(', ')})` : '')) : v instanceof Ext ? lastOf(v.name) : v instanceof Fn ? v.name || 'ƒ' : v?.path || '?');
  const whereIs = (v) => { const c = v instanceof Inst ? v.cls : v; return c instanceof Cls || c instanceof Fn ? { p: code[c.i], l: names.open(c.i)?.line(c.node.start) } : v?.pkg ? { pkg: v.pkg } : {}; };

  function guardStep(v, route) {
    const metaKey = [...route.meta.handler].concat([...route.meta.class].map(([k, x]) => [`c:${k}`, x])).map(([k, x]) => `${k}=${JSON.stringify(show(x.v))}`).join('|');
    const key = `${idOf(v)} ${idOf(route.cls)} ${route.kind} ${route.method} ${metaKey}`;
    if (!meets.has(key)) meets.set(key, judge(v, route));
    // Same answer for many routes, but each has its own line where the rule is written.
    const s = { ...meets.get(key), key }, here = (a) => { const m = a?.key && (route.meta.handler.get(a.key) || route.meta.class.get(a.key)); return m ? { ...a, by: m.by, p: code[m.i], l: m.l } : a; };
    return { ...s, ...(s.asks ? { asks: s.asks.map(here) } : {}), ...(s.off ? { off: here(s.off) } : {}) };
  }
  function judge(v, route) {
    const base = { kind: 'guard', n: nameOfGuard(v), ...whereIs(v) };
    if (v instanceof Call && v.name === 'AuthGuard' && v.pkg === '@nestjs/passport') return { ...base, ...passport(v, null) };
    if (v instanceof Ext || v instanceof Call) {
      const r = READY[`${v.pkg} ${lastOf(v.name)}`], says = (n) => route.meta.handler.get(`${v.pkg} ${n}`) || route.meta.class.get(`${v.pkg} ${n}`);
      if (!r) return { ...base, act: 'unknown', proof: [], read: [] };
      const off = r.skip?.map(says).find(Boolean), on = r.need && says(r.need);
      const asked = on && [{ by: on.by, vals: asks(on.v), p: code[on.i], l: on.l }];
      return { ...base, act: off ? 'skipped' : r.need && !on ? 'idle' : 'checks', faults: [r.proof[0] === 'limit' ? { n: 'ThrottlerException', status: 429, msg: 'Too Many Requests' } : r.need ? { n: 'ForbiddenException', status: 403 } : REFUSED[0]], proof: r.proof, read: [], ...(off ? { off: { by: off.by, p: code[off.i], l: off.l } } : {}), ...(asked ? { asks: asked } : {}), ...(r.need ? { waits: r.need } : {}) };
    }
    if (!(v instanceof Cls || v instanceof Inst)) return { ...base, act: 'unknown', proof: [], read: [] };
    let o = v;
    if (v instanceof Cls) { if (!run.made.has(v)) run.made.set(v, new Inst(v, null)); o = run.made.get(v); }
    const f = run.get(o, 'canActivate');
    if (!(f instanceof Fn)) { const b = f instanceof Ext && f.of; if (b instanceof Call && b.name === 'AuthGuard') return { ...base, ...passport(b, o) }; if (b && READY[`${b.pkg} ${lastOf(b.name || '')}`]) return { ...judge(b, route), ...base }; return { ...base, act: 'unknown', proof: [], read: [] }; }
    const t = run.decide(f, [new U('ctx')], o, { kind: route.kind, verb: route.kind === 'http' && route.method !== 'ALL' ? route.method : undefined, cls: route.cls, meta: (k, on) => (on === 'class' ? route.meta.class : route.meta.handler).get(k) });
    return { ...base, ...verdict(t, o) };
  }
  /** What the caller is told when it is refused. `return false` is a 403 that Nest writes itself. */
  function faultsOf(t, no) {
    const out = [];
    for (const x of t.throws) { const f = { n: x.n, status: x.status, msg: x.msg, p: code[x.i], l: x.l }; if (!out.some((y) => y.n === f.n && y.msg === f.msg && y.l === f.l)) out.push(f); }
    if (no) out.push({ n: 'ForbiddenException', status: 403, msg: 'Forbidden resource', auto: 'false' });
    return out.slice(0, 12);
  }
  const REFUSED = [{ n: 'UnauthorizedException', status: 401, msg: 'Unauthorized', auto: 'passport' }];
  function verdict(t, o) {
    const p = proofs(t), metas = t.events.filter((e) => e.t === 'meta'), passes = t.events.find((e) => e.t === 'call' && /(^|\.)canActivate$/.test(e.n) && e.of instanceof Call && e.of.name === 'AuthGuard');
    const inner = passes && passport(passes.of, o), other = t.events.some((e) => e.t === 'call' && /(^|\.)canActivate$/.test(e.n) && !(e.of instanceof Call && e.of.name === 'AuthGuard'));
    const hard = t.throws.length > 0 || t.returns.some((r) => truth(r.v) !== true) || t.events.some((e) => e.t === 'call' && !e.soft && PROVES.test(e.n)) || (t.stopped && !t.cut);
    const blind = t.events.some((e) => e.t === 'blind' && !e.soft), sureYes = t.returns.length === 1 && truth(t.returns[0].v) === true && t.returns[0].sure && !hard;
    const asked = [], seen = new Set();
    for (const e of metas) if (e.found && truth(e.v) !== false && !seen.has(e.key)) { seen.add(e.key); asked.push({ key: e.key, by: e.found.by, vals: asks(e.v), p: code[e.found.i], l: e.found.l }); }
    const known = new Set(asked.flatMap((a) => a.vals)), fixed = [];
    for (const e of t.events) if (e.t === 'compare' && /^user\b/.test(e.path)) { const vals = e.values.flatMap(asks).filter((x) => x && !known.has(x)); if (vals.length && !fixed.some((f) => f.path === e.path && f.vals.join() === vals.join())) fixed.push({ path: e.path, vals }); }
    // `return req.user.isAdmin`: the field itself is the rule.
    for (const r of p.read) if (/^user\.(is|has|can)[A-Z]\w*$/.test(r) && !fixed.some((f) => f.path === r)) fixed.push({ path: r, vals: [] });
    const out = { proof: p.proof, read: p.read, notes: p.notes, keys: metas.map((e) => ({ key: e.key, on: e.on, l: e.l, p: code[e.i] })).filter((x, n, a) => a.findIndex((y) => y.key === x.key) === n), throws: [...new Set(t.throws.map((x) => x.n))], faults: faultsOf(t, t.returns.some((x) => truth(x.v) !== true)), sets: t.events.some((e) => e.t === 'set' && /^(user|auth)/.test(e.path)) || undefined, env: [...new Set(t.events.filter((e) => e.t === 'env' && e.i === o?.cls?.i).map((e) => e.n))] };
    if (t.cut || (!t.returns && !t.stopped)) return { ...out, act: 'unknown' };
    // Lets people by on a condition we cannot see, before it has looked at the request at all.
    if (!sureYes && t.returns.some((r) => r.bare && !r.sure && truth(r.v) === true)) return { ...out, act: 'unknown', why: 'condition' };
    if (inner) {
      if (sureYes) return { ...out, act: asked.some((a) => a.vals.length) ? 'skipped' : 'idle', ...(asked.some((a) => a.vals.length) ? { off: asked.find((a) => a.vals.length) } : {}) };
      return { ...out, ...inner, proof: [...new Set([...inner.proof, ...p.proof.filter((x) => x !== 'user')])], read: [...new Set([...inner.read, ...p.read])], act: inner.act === 'soft' && t.throws.length ? 'checks' : inner.act, faults: [...inner.faults, ...out.faults.filter((x) => !(x.auto === 'false' && t.returns.every((y) => truth(y.v) !== false)))], asks: asked, fixed };
    }
    if (sureYes) { if (metas.length) { const off = asked.find((a) => a.vals.length); return { ...out, act: off ? 'skipped' : 'idle', ...(off ? { off } : {}) }; } return { ...out, act: p.read.length || t.events.some((e) => e.t === 'call') ? 'soft' : 'always' }; }
    if (!hard) return { ...out, act: blind || other ? 'unknown' : 'soft', asks: asked };
    if (t.returns.every((r) => truth(r.v) === false) && !t.stopped) return { ...out, act: 'denies', asks: asked };
    if ((t.stopped && !t.returns?.length && t.throws.every((x) => !x.maybe) && !t.events.some((e) => e.maybe))) { if (!p.proof.length) return { ...out, act: 'denies', asks: asked }; }
    // It looks at a setting or a feature, not at the request: whoever is calling gets the same answer.
    const asksCaller = p.read.length || t.events.some((e) => e.t === 'blind' || e.t === 'set' || (e.t === 'call' && (/cls|async_hooks/.test(e.pkg) || e.args?.some((a) => a instanceof U && /^(req|ctx)/.test(a.path)))));
    return { ...out, act: 'checks', asks: asked, fixed, ...(p.proof.length ? {} : { proof: [asksCaller ? 'code' : 'setting'] }) };
  }
  let usual = null; // PassportModule.register({ defaultStrategy })
  function passport(call, o) {
    const which = flat(call.args[0] ?? usual ?? []).map(raw).filter((x) => typeof x === 'string'), via = which.map((n) => strategies.find((s) => s.name === n) || { name: n, kind: strategyKind(n) || 'code', missing: true });
    const free = via.find((s) => s.kind === 'anonymous');
    const out = { proof: [...new Set(via.map((s) => s.kind).filter((k) => k !== 'anonymous'))], read: [...new Set(via.flatMap((s) => s.from || []))], sets: true, faults: REFUSED, via: via.map(({ n, name, p, l, kind, missing }) => ({ n, name, p, l, kind, missing })) };
    if (!which.length || call.args[0] instanceof U) out.proof = ['code'];
    const h = o && run.get(o, 'handleRequest');
    // The one place where people make a login optional without noticing.
    if (h instanceof Fn) { const t = run.decide(h, [new U('err'), new U('user'), new U('info'), new U('ctx')], o, {}); if (!t.throws.length && !t.stopped && !t.events.some((e) => e.t === 'call' && /handleRequest$/.test(e.n))) return { ...out, act: 'soft', soft: 'handleRequest' }; }
    return free ? { ...out, act: 'soft', soft: free.name } : { ...out, act: 'checks', ...(out.proof.length ? {} : { proof: ['code'] }) };
  }

  /** Would somebody without a token, a cookie or a certificate get past this? 'passes', 'refused', or null when we cannot say. */
  function outcome(t) {
    if (t.cut) return null;
    const r = t.returns.map((x) => truth(x.v)), blind = t.events.some((e) => e.t === 'blind' || (e.t === 'call' && !/Exception$|Error$|(^|\.)canActivate$/.test(e.n) && e.args?.some((a) => a instanceof U && /^(req|ctx)/.test(a.path))));
    if (r.every((x) => x === false)) return r.length || t.stopped ? 'refused' : null;
    return !t.stopped && !blind && !t.throws.length && r.every((x) => x === true) ? 'passes' : null;
  }
  const asStranger = (route, hold) => ({ anon: true, hold, kind: route.kind, verb: route.kind === 'http' && route.method !== 'ALL' ? route.method : undefined, cls: route.cls, meta: (k, on) => (on === 'class' ? route.meta.class : route.meta.handler).get(k) });
  run.gate = (of, self, anon) => {
    if (!anon) return of && READY[`${of.pkg} ${lastOf(of.name || '')}`]?.proof[0] === 'limit' ? 'passes' : null;
    if (of instanceof Call && of.name === 'AuthGuard' && of.pkg === '@nestjs/passport') return passportGate(of, self);
    const ready = of && READY[`${of.pkg} ${lastOf(of.name || '')}`];
    return ready ? (ready.proof[0] === 'limit' ? 'passes' : 'refused') : null;
  };
  function passportGate(call, o) {
    const p = passport(call, o);
    if (p.act === 'soft' && p.soft !== 'handleRequest') return 'passes';
    const h = o && run.get(o, 'handleRequest');
    if (h instanceof Fn) { const t = run.decide(h, [null, false, new U('info'), new U('ctx')], o, { anon: true }); return !t.stopped && !t.throws.length && !t.events.some((e) => e.t === 'call' && /handleRequest$/.test(e.n)) ? 'passes' : 'refused'; }
    return p.proof.includes('code') && p.via?.some((v) => !v.missing) ? null : 'refused';
  }
  function strangerAt(v, s, route, hold) {
    if (s.act === 'denies') return 'refused';
    if (s.act === 'always' || s.act === 'skipped' || s.act === 'idle') return 'passes';
    if (v instanceof Call && v.name === 'AuthGuard' && v.pkg === '@nestjs/passport') return passportGate(v, null);
    if (!(v instanceof Cls || v instanceof Inst)) return s.act === 'checks' ? (s.proof.includes('limit') ? 'passes' : 'refused') : null;
    const o = v instanceof Inst ? v : run.made.get(v), f = run.get(o, 'canActivate');
    if (s.proof.includes('setting')) return 'passes';
    return f instanceof Fn ? outcome(run.decide(f, [new U('ctx')], o, asStranger(route, hold))) : run.gate(f?.of, o, true);
  }
  const met = new Map();
  /** The same walk for the whole way in; what one step puts on the request, the next one finds there. */
  function walk(r) {
    const hold = new Map();
    for (const s of r.steps) {
      if (s.kind !== 'guard' && s.kind !== 'middleware') continue;
      const key = `${idOf(s.v)} ${s.key || r.method} ${r.method} ${[...hold].map(([k, x]) => `${k}=${JSON.stringify(show(x))}`).join()}`;
      if (!met.has(key)) { const mine = new Map(hold), a = s.kind === 'guard' ? strangerAt(s.v, s, r, mine) : wareStranger(s.v, r, mine); met.set(key, { a, mine }); }
      const { a, mine } = met.get(key);
      s.stranger = a;
      mine.forEach((x, k) => hold.set(k, x));
      if (a === 'refused') break;
    }
  }
  function wareFn(v) { if (!(v instanceof Cls || v instanceof Inst)) return [v]; const o = v instanceof Inst ? v : new Inst(v, null); return [run.get(o, 'use'), o]; }
  function wareStranger(v, route, hold) {
    const [f, o] = wareFn(v);
    if (!(f instanceof Fn)) return wareStep(v).act === 'unknown' ? null : 'passes';
    const nexts = [], next = run.native((a, at) => { if (a.length && truth(a[0]) !== false) run.refuse('next(error)', at); else nexts.push(run.t.guess === 0); return undefined; });
    const t = run.decide(f, [new U('req'), new U('res'), next], o, asStranger(route, hold));
    if (t.cut) return null;
    if (!t.throws.length && !t.stopped) return 'passes'; // it may answer by itself, but it turns nobody away
    if (!nexts.length) return 'refused';
    return !t.stopped && !t.throws.length ? 'passes' : null;
  }

  const wares = new Map();
  function wareStep(v) {
    if (wares.has(v)) return wares.get(v);
    const base = { kind: 'middleware', n: v instanceof Call && !/^(default|)$/.test(v.name) ? lastOf(v.name) : nameOfGuard(v), ...whereIs(v) };
    let f = v, o;
    if (v instanceof Cls || v instanceof Inst) { o = v instanceof Inst ? v : new Inst(v, null); f = run.get(o, 'use'); }
    let s;
    if (f instanceof Fn) {
      const next = run.native((a, at) => { if (a.length && truth(a[0]) !== false) run.refuse('next(error)', at); return undefined; });
      const t = run.decide(f, [new U('req'), new U('res'), next], o, {}), p = proofs(t), sets = t.events.some((e) => e.t === 'set' && /^(user|auth)/.test(e.path)), hard = t.throws.length > 0 || t.events.some((e) => e.t === 'call' && !e.soft && PROVES.test(e.n));
      const fixed = t.events.filter((e) => e.t === 'compare' && /^user\b/.test(e.path)).map((e) => ({ path: e.path, vals: e.values.flatMap(asks) })).filter((x) => x.vals.length);
      s = { ...base, act: t.cut ? 'unknown' : hard ? (p.proof.length || sets ? 'checks' : 'runs') : 'runs', proof: hard ? (p.proof.length ? p.proof : sets ? ['code'] : []) : [], read: p.read, notes: p.notes, sets: sets || undefined, throws: [...new Set(t.throws.map((x) => x.n))], faults: faultsOf(t, false), fixed };
    } else s = { ...base, act: TOKENS.test(v?.pkg || '') || /authenticate|auth/i.test(v?.name || '') ? 'unknown' : 'runs', proof: [], read: [], sets: /passport|session/.test(v?.pkg || '') || undefined };
    wares.set(v, s);
    return s;
  }

  /* ---------- 5. each app: what is on for everyone, then its routes ---------- */
  const services = new Services({ run, names, code, root, files, show, clean: (s) => s.replace(/(\w+:\/\/)[^/@\s]*@/, '$1').slice(0, 200) });
  services.settings(configs.flatMap((i) => { const f = names.open(i); return f ? [...f.exports.keys()].map((k) => run.place(names.exported(i, k))) : []; }));
  services.modules(apps);
  run.made.clear(); // built before the modules' own values were known
  strategies = readStrategies();
  const routes = [], used = new Map(), setup = [], registered = new Set(), wsGlobal = major >= 12;
  for (const app of apps) {
    for (const m of app.outside) if (m instanceof Call && /^PassportModule\.register/.test(m.name)) usual ??= m.args[0] instanceof Obj ? m.args[0].get('defaultStrategy') : undefined;
    const globals = [], extra = { APP_INTERCEPTOR: [], APP_PIPE: [], APP_FILTER: [] };
    for (const m of app.mods) for (const x of m.providers) {
      if (!(x instanceof Obj)) continue;
      const token = x.get('provide'), name = token instanceof Ext && token.pkg === '@nestjs/core' ? token.name : null;
      if (!/^APP_(GUARD|INTERCEPTOR|PIPE|FILTER)$/.test(name || '')) continue;
      let v = x.get('useClass') ?? x.get('useExisting') ?? x.get('useValue');
      const make = x.get('useFactory');
      if (v === undefined && make instanceof Fn) v = run.value(() => run.call(make, make.node.params.map((p) => run.inject(p.typeAnnotation, make.i))));
      const at = names.open(m.c.i).line(m.c.node.start);
      for (const y of v instanceof U && v.alts ? v.alts : [v ?? new U('')]) (name === 'APP_GUARD' ? globals : extra[name]).push({ v: y, at: 'global', p: code[m.c.i], l: at, how: name });
    }
    const late = [];
    for (const [m, to, how] of [['useGlobalGuards', late, 'useGlobalGuards'], ['useGlobalInterceptors', extra.APP_INTERCEPTOR], ['useGlobalPipes', extra.APP_PIPE], ['useGlobalFilters', extra.APP_FILTER]]) for (const c of app.calls(m)) for (const v of c.args.flat()) to.push({ v, at: 'global', p: code[c.at.i], l: c.at.l, how: how || m });
    const hybrid = app.calls('connectMicroservice'), inherits = hybrid.some((c) => c.args[1] instanceof Obj && raw(c.args[1].get('inheritAppConfig')) === true);
    const forKind = (kind) => (kind === 'rpc' && !app.micro && !inherits && hybrid.length ? [] : kind === 'ws' && !wsGlobal ? [] : [...globals, ...late]);

    const pre = app.calls('setGlobalPrefix').at(-1), prefix = pre && typeof raw(pre.args[0]) === 'string' ? trim(raw(pre.args[0])) : pre ? unsaid(pre.args[0]) : '', skip = pre?.args[1] instanceof Obj ? flat(pre.args[1].get('exclude')).map((x) => (x instanceof Obj ? { re: pathRe(strings(x.get('path'))[0]), m: x.get('method') } : { re: pathRe(strings(x)[0]) })) : [];
    const ver = app.calls('enableVersioning').at(-1), vo = ver?.args[0] instanceof Obj ? ver.args[0] : null, uri = ver && (!vo?.get('type') || /URI/.test(vo.get('type')?.name || '') || raw(vo.get('type')) === 0), vp = vo?.get('prefix') === false ? '' : typeof raw(vo?.get('prefix')) === 'string' ? raw(vo.get('prefix')) : 'v', usualV = vo?.get('defaultVersion');
    const versions = (v) => (v === undefined ? [''] : flat(v).map((x) => (x instanceof Ext || typeof x === 'symbol' ? '' : x instanceof U ? '' : `${vp}${raw(x)}`)));
    const under = new Map(); // RouterModule
    const mount = (list, base) => { for (const r of flat(list)) { if (r instanceof Obj) { const at = [base, trim(strings(r.get('path'))[0] || '')].filter(Boolean).join('/'); if (r.get('module') instanceof Cls) under.set(r.get('module'), at); mount(r.get('children') ?? [], at); } else if (r instanceof Cls) under.set(r, base); } };
    for (const m of app.outside) if (m instanceof Call && /^RouterModule\.(register|forRoutes)$/.test(m.name)) mount(m.args[0], '');

    /* middleware: configure(consumer) { consumer.apply(A).forRoutes(B) } */
    const ware = app.calls('use').flatMap((c) => { const p = typeof raw(c.args[0]) === 'string' ? raw(c.args[0]) : null; return c.args.slice(p === null ? 0 : 1).flat().map((v) => ({ v, fits: (r) => p === null || `/${trim(r.path)}/`.startsWith(`/${trim(p)}/`), p: code[c.at.i], l: c.at.l, everywhere: p === null })); });
    for (const m of app.mods) {
      const f = run.get(new Inst(m.c, null), 'configure');
      if (!(f instanceof Fn)) continue;
      const done = [], maker = () => { const o = new Obj(), st = { v: [], not: [] }; const self = { apply: (a) => { const n = maker(); n.st.v = a.flat(); return n.o; }, exclude: (a) => { st.not.push(...a.flat()); return o; }, forRoutes: (a, at) => { done.push({ ...st, to: a.flat(), at }); return o; } }; for (const k in self) o.props.set(k, run.native(self[k])); return { o, st }; };
      run.watch({}, () => run.call(f, [maker().o], new Inst(m.c, null)));
      // A bare path covers what is under it; one with a method, or one that is left out, means itself only.
      const rule = (not) => (x) => { if (x instanceof Cls) return (r) => r.cls === x || r.line?.includes(x); if (x instanceof Obj) { const w = x.get('method'), mm = w instanceof Ext ? lastOf(w.name) : null, re = pathRe(strings(x.get('path'))[0], !not && (!mm || mm === 'ALL')); return (r) => (re.test(trim(r.bare)) || re.test(trim(r.path))) && (!mm || mm === 'ALL' || r.method === 'ALL' || r.method === mm); } if (typeof raw(x) === 'string') { const re = pathRe(raw(x), !not); return (r) => re.test(trim(r.bare)) || re.test(trim(r.path)); } return () => false; };
      for (const d of done) { const yes = d.to.map(rule(false)), no = d.not.map(rule(true)); for (const v of d.v) ware.push({ v, fits: (r) => yes.some((g) => g(r)) && !no.some((g) => g(r)), p: code[d.at.i], l: d.at.l, not: d.not.length ? d.not.map(show) : undefined }); }
    }

    const hosts = [];
    for (const m of app.mods) for (const x of [...m.controllers, ...m.providers]) { const c = x instanceof Obj ? x.get('useClass') : x; if (c instanceof Cls && !hosts.some((h) => h.c === c)) hosts.push({ c, m }); }
    for (const { c, m } of hosts) {
      const line = run.line(c).filter((x) => x instanceof Cls), chain = line.map(classLeaves), host = chain.flat().find((x) => HOSTS[x.n] && x.pkg?.startsWith('@nestjs/'));
      if (!host) continue;
      registered.add(c);
      const kind = HOSTS[host.n], opt = host.args[0], obj = opt instanceof Obj ? opt : null;
      const classMeta = new Map([...chain].reverse().flatMap((l) => [...metaIn(l)])), classGuards = [...chain].reverse().flatMap((l) => listIn(l, 'UseGuards')), took = new Set();
      for (const owner of line) for (const fn of owner.node.body.body) {
        const name = keyName(fn.key);
        if (fn.type !== 'MethodDefinition' || fn.kind !== 'method' || !name || took.has(name)) continue;
        took.add(name);
        const leaves = methodLeaves(owner, fn), hit = leaves.find((x) => x.pkg && (kind === 'graphql' ? GQL[x.n] && /graphql|mercurius/.test(x.pkg) : (HTTP[x.n] && /nest/.test(x.pkg)) || (RPC[x.n] && x.pkg === '@nestjs/microservices') || (x.n === 'SubscribeMessage' && kind === 'ws')));
        if (!hit) continue;
        const k = kind === 'http' ? (RPC[hit.n] ? 'rpc' : 'http') : kind, meta = { handler: metaIn(leaves), class: classMeta };
        const verb = k === 'graphql' ? GQL[hit.n] : k === 'ws' ? 'WS' : RPC[hit.n] || HTTP[hit.n];
        const version = leaves.find((x) => x.n === 'Version' && x.pkg === '@nestjs/common')?.args[0] ?? (obj ? obj.get('version') : undefined) ?? usualV;
        const paths = [];
        if (k === 'http') {
          for (const v of uri ? versions(version) : ['']) for (const a of strings(obj ? obj.get('path') : opt)) for (const b of strings(hit.args[0] instanceof Obj ? hit.args[0].get('path') : hit.args[0])) {
            const bare = [under.get(m.c), trim(a), trim(b)].filter(Boolean).join('/'), out = skip.some((s) => s.re.test(bare) && (!s.m || !(s.m instanceof Ext) || /ALL/.test(s.m.name) || lastOf(s.m.name) === verb));
            paths.push({ path: `/${[out ? '' : prefix, v, bare].filter(Boolean).join('/')}`, bare: `/${bare}` });
          }
        } else { const a = hit.args[0], label = k === 'graphql' ? (hit.args.map((x) => (x instanceof Obj ? raw(x.get('name')) : typeof raw(x) === 'string' ? raw(x) : null)).find((x) => typeof x === 'string') || name) : hit.n.startsWith('Grpc') ? `${asks(a)[0] || c.name}/${asks(hit.args[1])[0] || name}` : asks(a).join(', ') || name; const ns = k === 'ws' ? [...host.args].reverse().find((x) => x instanceof Obj)?.get('namespace') : null; paths.push({ path: (typeof raw(ns) === 'string' ? `/${trim(raw(ns))} ` : '') + label, bare: label }); }
        const open = names.open(owner.i);
        for (const { path: full, bare } of paths) {
          const r = { app: app.name, kind: k, method: verb, path: full, bare, cls: c, line, name: `${c.name}.${name}`, p: code[owner.i], l: open.line(fn.key.start), from: open.line(fn.start), e: open.line(fn.end), meta, module: m.c.name, owner, fn };
          r.steps = [];
          const door = k === 'graphql' ? { ...r, path: '/graphql', bare: '/graphql', method: 'POST' } : r; // every GraphQL call comes in through one address
          if (k === 'http' || k === 'graphql') for (const w of ware) if (w.fits(door)) r.steps.push({ ...wareStep(w.v), v: w.v, at: 'middleware', set: { p: w.p, l: w.l } });
          const mine = [...forKind(k), ...classGuards.map((g) => ({ ...g, at: 'class', p: code[g.i] })), ...listIn(leaves, 'UseGuards').map((g) => ({ ...g, at: 'route', p: code[g.i] }))];
          for (const g of mine) { r.steps.push({ ...guardStep(g.v, r), v: g.v, at: g.at, set: { p: g.p, l: g.l, ...(g.how ? { how: g.how } : {}), ...(g.by && g.by !== 'UseGuards' ? { by: g.by } : {}) } }); push(used, g.v instanceof Inst ? g.v.cls : g.v, r); }
          for (const [kindOf, name2, glob] of [['interceptor', 'UseInterceptors', extra.APP_INTERCEPTOR], ['pipe', 'UsePipes', extra.APP_PIPE], ['filter', 'UseFilters', extra.APP_FILTER]]) for (const g of [...(k === 'http' || k === 'graphql' ? glob : []), ...[...chain].reverse().flatMap((l) => listIn(l, name2)).map((x) => ({ ...x, at: 'class', p: code[x.i] })), ...listIn(leaves, name2).map((x) => ({ ...x, at: 'route', p: code[x.i] }))]) r.steps.push({ kind: kindOf, v: g.v, n: g.v instanceof Call && !/^(default|)$/.test(g.v.name) ? lastOf(g.v.name) : nameOfGuard(g.v), ...whereIs(g.v), at: g.at, act: 'runs', proof: [], read: [], set: { p: g.p, l: g.l } });
          r.lost = [...leaves, ...chain.flat()].filter((x) => x.lost).map((x) => x.top.n);
          r.unseen = r.lost.length > 0 || [...leaves, ...chain.flat()].some((x) => x.top?.hidden);
          r.leaves = [...chain.flat().map((x) => ({ ...x, on: 'class' })), ...leaves.map((x) => ({ ...x, on: 'route' }))];
          r.hidden = forKind(k).length ? undefined : globals.length + late.length || undefined;
          walk(r);
          Object.assign(r, params(owner, fn, open), settle(r));
          r.summary = leaves.find((x) => x.n === 'ApiOperation')?.args[0] instanceof Obj ? show(leaves.find((x) => x.n === 'ApiOperation').args[0].get('summary')) : undefined;
          routes.push(r);
        }
      }
    }
    const o = app.opt, https = o?.get('httpsOptions'), cors = app.calls('enableCors').at(-1), corsOpt = cors ? cors.args[0] ?? true : o?.get('cors');
    setup.push({
      name: app.name, ...P(app.at), none: app.none, micro: app.micro || undefined, lost: app.lost || undefined, modules: app.mods.length, prefix: prefix || undefined, versioning: ver ? (uri ? 'uri' : 'other') : undefined,
      globals: [...globals, ...late].map((g) => ({ n: nameOfGuard(g.v), ...whereIs(g.v), how: g.how, set: { p: g.p, l: g.l } })), pipes: extra.APP_PIPE.map((g) => nameOfGuard(g.v)), ware: ware.map((w) => ({ n: nameOfGuard(w.v), ...whereIs(w.v), set: { p: w.p, l: w.l }, everywhere: w.everywhere || undefined, not: w.not })),
      filters: extra.APP_FILTER.map((g) => nameOfGuard(g.v)), tls: https === undefined ? null : https instanceof Obj ? { cert: https.props.has('cert') || https.props.has('pfx'), ca: https.props.has('ca'), ask: raw(https.get('requestCert')) === true, refuse: https.get('rejectUnauthorized') === undefined ? true : truth(https.get('rejectUnauthorized')) } : { unknown: true },
      cors: corsOpt === undefined ? null : corsOpt instanceof Obj ? { origin: corsOpt.get('origin') === undefined ? '*' : show(corsOpt.get('origin')), credentials: raw(corsOpt.get('credentials')) === true, ...P(cors?.at || app.at) } : { origin: corsOpt === true ? '*' : show(corsOpt), credentials: false, ...P(cors?.at || app.at) },
      hybrid: hybrid.length || undefined, wsGlobal,
    });
  }

  function params(c, fn, open) {
    const env = run.env(c.i, c.env), out = [];
    let sees = false;
    for (const p of fn.value.params) {
      const q = p.type === 'AssignmentPattern' ? p.left : p, ds = p.decorators?.length ? p.decorators : q.decorators || [], leaf = leavesOf(ds, env, c.i)[0], type = q.typeAnnotation ? open.text.slice(q.typeAnnotation.typeAnnotation.start, q.typeAnnotation.typeAnnotation.end).replace(/\s+/g, ' ').slice(0, 60) : undefined;
      if (!leaf) { out.push({ n: q.name || '…', type }); continue; }
      const t = leaf.factory instanceof Fn ? run.decide(leaf.factory, [leaf.args[0], new U('ctx')], undefined, {}) : null, read = t ? pathsOf(t.events) : [];
      if (read.some((x) => !/^(headers|query|params|body|ip|ips|method|url|originalUrl|path|host|hostname|protocol)\b/.test(x)) || (t && !read.length) || /^(Req|Request|Session|Context|Ctx|Payload|ConnectedSocket)$/.test(leaf.n) || (!leaf.pkg?.startsWith('@nestjs/common') && !leaf.factory) || leaf.lost) sees = true;
      out.push({ n: q.name || '…', type, by: leaf.top?.n || leaf.n, key: typeof raw(leaf.args?.[0]) === 'string' ? raw(leaf.args[0]) : undefined, ...(read.length ? { read } : {}), own: leaf.factory ? true : undefined });
    }
    // The class may get hold of the caller some other way: a request-scoped service, or a store that follows the call.
    const inside = (o, depth) => { for (const m of o.node.body.body) if (m.kind === 'constructor') for (const p of m.value.params) { const s = open === names.open(o.i) || o.i !== undefined ? names.open(o.i).text.slice(p.start, p.end) : ''; if (/\bREQUEST\b|ClsService|AsyncLocalStorage|CONTEXT\b/.test(s)) return true; if (depth) { const v = run.inject((p.parameter || p).typeAnnotation, o.i); if (v instanceof Inst && inside(v.cls, depth - 1)) return true; } } return false; };
    if (!sees && c.near === undefined) c.near = inside(c, 2);
    return { params: out, sees: sees || Boolean(c.near) };
  }
  /** The one answer for a route. */
  function settle(r) {
    const gate = r.steps.filter((s) => s.kind === 'guard' || s.kind === 'middleware'), on = gate.filter((s) => s.act === 'checks');
    let user = false; // has anybody said who is calling by now?
    for (const s of gate) { if (s.act === 'checks' && s.proof.includes('user') && !user && !s.sets) s.early = true; if (s.sets || s.act === 'unknown') user = true; }
    const strong = (s) => !s.notes?.some((n) => n.k === 'decode'), stop = gate.find((s) => s.stranger === 'refused'), felt = on.filter((s) => s.stranger !== 'passes');
    const state = gate.some((s) => s.act === 'denies') || (stop && stop.kind === 'middleware' && !stop.proof.length) ? 'denied' : stop && strong(stop) && stop.proof.length && !stop.proof.includes('setting') ? 'closed' : gate.every((s) => s.stranger === 'passes') && !r.lost.length ? 'open' : 'unsure'; // never "closed" on a guess: that is the one mistake that would hurt
    // A guard that only looks when there is something to look at does not make an open route closed.
    const real = state === 'open' ? on.filter((s) => s.proof.some((x) => x === 'limit' || x === 'ip' || x === 'setting')) : felt, tags = [...new Set(real.flatMap((s) => s.proof))].filter((x, _, a) => x !== 'code' || a.length === 1);
    const who = real.flatMap((s) => [...(s.asks || []).filter((a) => a.vals.length).map((a) => ({ by: a.by, vals: a.vals })), ...(s.fixed || []).map((f) => ({ by: s.n, path: f.path, vals: f.vals }))]);
    const uniq = who.filter((w, n) => who.findIndex((x) => x.by === w.by && x.vals.join() === w.vals.join() && x.path === w.path) === n);
    return { state, tags, who: state === 'open' ? [] : uniq, marked: gate.find((s) => s.act === 'skipped')?.off };
  }

  /* ---------- 6. every decorator, and what it is for ---------- */
  const readers = new Map(); // metadata key -> who reads it
  for (const r of reads) { const f = names.open(r.i); if (!f) continue; const owner = f.body.map((n) => n.declaration || n).find((n) => n.type === 'ClassDeclaration' && n.start <= r.node.start && n.end >= r.node.end), v = run.value(() => run.ev(r.node, owner ? run.env(r.i, undefined, { cls: cls({ i: r.i, node: owner }), self: new Inst(cls({ i: r.i, node: owner }), null) }) : run.env(r.i))), key = v instanceof Key ? v.key : raw(v); push(readers, typeof key === 'string' ? key : '?', { p: code[r.i], l: r.l, n: owner?.id?.name || '' }); }
  const book = new Map(), byUse = new Map();
  for (const d of found) {
    const at = d.base && names.find(d.i, d.base), own = at?.node ? { p: code[at.i], l: names.open(at.i)?.line(at.node.start) } : at?.all !== undefined && d.tail ? (() => { const x = names.exported(at.all, d.tail); return x?.node ? { p: code[x.i], l: names.open(x.i)?.line(x.node.start) } : { pkg: x?.pkg }; })() : { pkg: at?.pkg };
    const real = at?.pkg && at.name !== '*' && at.name !== 'default' && !d.tail ? at.name : d.tail && at?.name === '*' ? d.tail : d.n, key = `${own.p || own.pkg || ''} ${real}`;
    if (!book.has(key)) book.set(key, { n: real, ...own, count: 0, on: {}, at: [], sample: d });
    const b = book.get(key); b.count++; b.on[d.on] = (b.on[d.on] || 0) + 1; if (b.at.length < 600) b.at.push({ p: code[d.i], l: d.l, of: d.of, on: d.on, x: d.x }); byUse.set(`${d.i}:${d.l}:${d.n}`, b);
  }
  const uses = new Map(); // decorator name + home -> leaves, from where it was used
  for (const x of all) { classLeaves(x.c).forEach((l) => l.top && push(uses, `${l.top.i}:${l.top.l}:${l.top.n}`, l)); for (const m of x.node.body.body) if (m.decorators?.length) methodLeaves(x.c, m).forEach((l) => l.top && push(uses, `${l.top.i}:${l.top.l}:${l.top.n}`, l)); }
  const decorators = [...book.values()].sort((a, b) => b.count - a.count).map((b0, id) => {
    b0.id = id;
    const { sample, ...b } = b0;
    if (!b.p) return b;
    const leaves = uses.get(`${sample.i}:${sample.l}:${sample.n}`) || [], does = {};
    for (const l of leaves) { if (l.n === 'SetMetadata' && typeof raw(l.args[0]) === 'string') (does.meta ||= []).push({ key: l.key?.name || raw(l.args[0]), readers: (readers.get(raw(l.args[0])) || []).slice(0, 6) }); else if (l.n === 'UseGuards') (does.guards ||= []).push(...l.args.flat().map(nameOfGuard)); else if (l.pkg) (does.also ||= []).push(l.n); }
    if (!leaves.length && b.on.param) { const v = run.place(names.find(sample.i, sample.base)), f = v instanceof Call && v.name === 'createParamDecorator' ? v.args[0] : null; if (f instanceof Fn) does.gives = pathsOf(run.decide(f, [new U(''), new U('ctx')], undefined, {}).events); }
    if (does.also) does.also = [...new Set(does.also)].slice(0, 12);
    if (leaves.length) does.into = leaves.filter((l) => l.n && l.n !== lastOf(b.n)).map((l) => ({ n: l.n === 'SetMetadata' && l.key ? l.key.name : l.n, pkg: l.pkg, x: `${l.n}(${l.args.slice(0, 4).map(text).join(', ')})`.slice(0, 160) })).slice(0, 40);
    return { ...b, does };
  });

  /* ---------- 7. the answer ---------- */
  const guardClasses = all.filter((x) => { const l = run.line(x.c), e = l.at(-1); if (x.c.node.body.body.some((m) => keyName(m.key) === 'intercept')) return false; return l.some((c) => c instanceof Cls && c.node.body.body.some((m) => keyName(m.key) === 'canActivate' && !m.static)) || (!(e instanceof Cls) && lastOf(e?.name || '') === 'AuthGuard'); }).map((x) => x.c);
  const listed = new Set(all.flatMap((x) => { const m = moduleMeta(x.c); return m instanceof Obj ? ['controllers', 'providers'].flatMap((k) => flat(m.get(k)).map((v) => (v instanceof Obj ? v.get('useClass') : v))) : []; }));
  const ctx = { listed, run, names, code, routes, setup, strategies, clues, readers, used, guardClasses, registered, all, classLeaves, HOSTS, decorators, P, status, apps, metaIn, methodLeaves, major };
  /* what comes in and what goes out */
  const flow = new Flow({ services, run, names, code, root, files, leavesOf, classLeaves, methodLeaves, show, nameOf: nameOfGuard, at: whereIs, mark: (n) => { const k = kindOfField(n || ''); return k ? { mark: k } : {}; } });
  // One route we cannot make sense of must not cost the others their answer.
  for (const r of routes) try { r.flow = flow.describe(r); } catch (e) { run.errors.push(e); r.flow = { in: { params: [], query: [], headers: [], cookies: [], files: [], other: [], check: null }, out: { type: { s: '', how: 'none' }, headers: [], cookies: [], to: [], errors: [] } }; }
  const jobs = flow.jobs(all);
  try { services.rows = flow.sweep(talkers); } catch (e) { run.errors.push(e); }
  for (const s of strategies) if (s.kind === 'oauth' || s.jwks) { const e = { pkg: s.pkg || '', n: s.n, args: s.jwks ? [s.jwks] : s.opt ? [s.opt] : [], i: s.cls.i, l: s.l }, row = { kind: s.jwks ? 'http' : 'login', pkg: e.pkg, n: `${s.n} (${s.name})`, verb: 'read', p: s.p, l: s.l }; services.of(e, row); services.rows.push(row); }
  const problems = findings({ ...ctx, flow, jobs, services });

  /* every guard, middleware, interceptor, pipe and filter, once */
  const parts = new Map(), partOf = (kind, v, n) => { const w = whereIs(v), k = `${kind} ${w.p || w.pkg || ''} ${n}`; if (!parts.has(k)) parts.set(k, { id: parts.size, kind, v, n, ...w, routes: [], places: new Map(), proof: new Set(), read: new Set(), keys: new Map(), faults: [], acts: {} }); return parts.get(k); };
  routes.forEach((r, id) => { for (const s of r.steps) {
    const g = partOf(s.kind, s.v, s.n), at = `${s.set?.p}:${s.set?.l}`;
    s.part = g.id;
    g.routes.push([id, s.act, s.stranger]); g.acts[s.act] = (g.acts[s.act] || 0) + 1;
    s.proof.forEach((x) => g.proof.add(x)); s.read.forEach((x) => g.read.add(x)); (s.keys || []).forEach((x) => g.keys.set(x.key, x));
    for (const f of s.faults || []) if (!g.faults.some((y) => y.n === f.n && y.msg === f.msg && y.l === f.l)) g.faults.push(f);
    if (s.via) g.via = s.via; if (s.pkg) g.pkg = s.pkg; if (s.sets) g.sets = true;
    if (s.set?.p) { if (!g.places.has(at)) g.places.set(at, { p: s.set.p, l: s.set.l, at: s.at, how: s.set.how, by: s.set.by, n: 0 }); g.places.get(at).n++; }
  } });
  for (const c of guardClasses) partOf('guard', c, nameOfGuard(c));
  const tools = { run, names, code, strategies, nameOf: nameOfGuard, asks };
  const steps = [...parts.values()].map(({ v, places, proof, read, keys, ...g }) => {
    const bare = g.kind === 'guard' && (v instanceof Cls || v instanceof Inst) ? (() => { const o = v instanceof Inst ? v : run.made.get(v) || new Inst(v, null), f = run.get(o, 'canActivate'); if (!(f instanceof Fn)) return undefined; const t = run.decide(f, [new U('ctx')], o, { anon: true, hold: new Map() }), x = t.throws[0]; return x && outcome(t) === 'refused' ? { n: x.n, status: x.status, p: code[x.i], l: x.l } : undefined; })() : undefined;
    return { ...g, places: [...places.values()].sort((a, b) => b.n - a.n).slice(0, 200), proof: [...proof], read: [...read].slice(0, 40), keys: [...keys.values()], story: storyOf(tools, g.kind, v), needs: needs(names, v), opts: v instanceof Call && v.args.length ? v.args.map((x) => show(x)).filter((x) => x && typeof x === 'object')[0] : undefined, bare };
  });
  const guards = steps.filter((x) => x.kind === 'guard').map(({ story, needs: _, places, routes: rs, ...g }) => ({ ...g, throws: [...new Set(g.faults.map((f) => f.n))], routes: rs.length })).sort((a, b) => b.routes - a.routes);
  const clean = routes.map((r, id) => ({ id, app: r.app, kind: r.kind, method: r.method, path: r.path, name: r.name, module: r.module, p: r.p, l: r.l, from: r.from, e: r.e, summary: r.summary, state: r.state, tags: r.tags, who: r.who, marked: r.marked, hidden: r.hidden, steps: r.steps.map((s) => slim(s)), params: r.params, notes: r.notes, decorators: tops(r.leaves), lost: r.lost.length ? [...new Set(r.lost)] : undefined, in: r.flow.in, out: r.flow.out }));
  const n = (f) => clean.filter(f).length;
  return { routes: clean, guards, steps, decorators, jobs, shapes: flow.shapes, flow, services, strategies: strategies.map(({ cls: _, jwks: __, opt: ___, looks, refuses, ...s }) => ({ ...s, looks: looks || undefined })), setup, findings: problems, major: major === 99 ? null : major, errors: run.errors.length ? run.errors.map((e) => e.stack) : undefined, total: { routes: clean.length, open: n((r) => r.state === 'open'), closed: n((r) => r.state === 'closed'), unsure: n((r) => r.state === 'unsure'), denied: n((r) => r.state === 'denied'), marked: n((r) => r.state === 'open' && r.marked), guards: guards.length, steps: steps.length, decorators: decorators.length, findings: problems.filter((f) => f.tone !== 'off').length, bad: problems.filter((f) => f.tone === 'bad').length } };

  function tops(leaves) { const m = new Map(); for (const x of leaves) { if (!x.top) continue; const k = `${x.top.i}:${x.top.l}:${x.top.n}`; if (!m.has(k)) m.set(k, { n: x.top.n, id: byUse.get(k)?.id, text: x.top.text, on: x.on, l: x.top.l, p: code[x.top.i], into: [] }); if (x.n && x.n !== lastOf(x.top.n)) m.get(k).into.push(x.n === 'SetMetadata' ? `metadata ${x.key?.name || show(x.args[0])}` : x.n === 'UseGuards' ? `UseGuards(${x.args.flat().map(nameOfGuard).join(', ')})` : x.n); } return [...m.values()].map((d) => ({ ...d, into: d.into.length ? [...new Set(d.into)].slice(0, 12) : undefined })); }
}
const slim = (s) => { const o = {}; for (const [k, v] of Object.entries(s)) if (k !== 'v' && k !== 'key' && v !== undefined && !(Array.isArray(v) && !v.length)) o[k] = v; o.proof ||= []; o.read ||= []; return o; };
