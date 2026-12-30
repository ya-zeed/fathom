/**
 * Walks through a guard, a decorator or a module the way Node would, without running anything: we read the syntax tree
 * and keep a value for every name. What is written in the code is known; what only a request brings stays unknown, and
 * then both ways of an `if` are walked. So one guard can be asked: with the metadata of this route, does it let people by?
 */
import { each, keyName } from './names.js';

/** Something only known at run time. `path` says where it came from: "req.user.role". */
export class U { constructor(path = '', alts) { this.path = path; if (alts) this.alts = alts; } }
/** A name from a package, or something hanging off one. */
export class Ext { constructor(pkg, name, more) { this.pkg = pkg; this.name = name; Object.assign(this, more); } }
/** A call into a package, kept as it was written: `UseGuards(A, B)`. */
export class Call {
  constructor(fn, args, at, made) { this.fn = fn; this.args = args; this.at = at; if (made) this.made = true; }
  get pkg() { return this.fn.pkg; }
  get name() { return this.fn.name; }
}
export class Fn { constructor(node, env, self, name) { Object.assign(this, { node, env, self, name }); } get i() { return this.env.i; } }
export class Cls { constructor(node, env, name) { Object.assign(this, { node, env, name }); } get i() { return this.env.i; } }
export class Inst { constructor(cls, args) { this.cls = cls; this.args = args; this.fields = new Map(); } }
export class Obj { constructor(props = new Map(), open = false) { this.props = props; this.open = open; } get(k) { return this.props.get(k); } }
export class Enum { constructor(v, name) { this.v = v; this.name = name; } }
/** `Reflector.createDecorator()`: a decorator that is its own key. */
export class Key { constructor(key, at) { this.key = key; this.at = at; } }
// What a request has whoever sends it. Anything else on it was put there by somebody who checked first.
const PLAIN = new Set(['url', 'originalUrl', 'path', 'method', 'baseUrl', 'query', 'params', 'body', 'rawBody', 'ip', 'ips', 'protocol', 'hostname', 'host', 'headers', 'socket', 'route', 'app', 'res', 'log', 'id', 'secure', 'httpVersion', 'file', 'files', 'cookies', 'session', 'auth', 'get', 'header', 'rawHeaders', 'subdomains', 'xhr']);
const COMMON = /^(host|user-agent|accept.*|content-.*|connection|x-forwarded-.*|x-real-ip|forwarded|refer+er|origin|sec-.*|cache-control|date|upgrade|(x-)?(request|correlation|trace)-?id|traceparent)$/;
const TOKENS = /jwt|jsonwebtoken|^jose$|firebase|auth0|cognito|clerk|supabase|keycloak|openid|oauth|better-auth|supertokens|google-auth|msal|okta|workos|paseto/i;
// lodash and its many cousins agree on what these say about nothing.
const EMPTY = { isNil: 1, isEmpty: 1, isNullOrUndefined: 1, isDefined: 2, isNotNil: 2, isPresent: 2, isNotEmpty: 2, isNonEmptyString: 2, isNonEmptyArray: 2, isString: 2, isObject: 2, isNumber: 2 };
/** Known to be missing, because a stranger's request does not carry it. Unlike a plain undefined we know why. */
const gone = (path) => Object.assign(new U(path, [undefined]), { gone: true });
const real = (v) => (v?.gone ? undefined : v);
const STATUS = { OK: 200, CREATED: 201, ACCEPTED: 202, NO_CONTENT: 204, MOVED_PERMANENTLY: 301, FOUND: 302, SEE_OTHER: 303, TEMPORARY_REDIRECT: 307, PERMANENT_REDIRECT: 308, BAD_REQUEST: 400, UNAUTHORIZED: 401, PAYMENT_REQUIRED: 402, FORBIDDEN: 403, NOT_FOUND: 404, METHOD_NOT_ALLOWED: 405, NOT_ACCEPTABLE: 406, REQUEST_TIMEOUT: 408, CONFLICT: 409, GONE: 410, PRECONDITION_FAILED: 412, PAYLOAD_TOO_LARGE: 413, UNSUPPORTED_MEDIA_TYPE: 415, I_AM_A_TEAPOT: 418, UNPROCESSABLE_ENTITY: 422, TOO_MANY_REQUESTS: 429, INTERNAL_SERVER_ERROR: 500, NOT_IMPLEMENTED: 501, BAD_GATEWAY: 502, SERVICE_UNAVAILABLE: 503, GATEWAY_TIMEOUT: 504 };
const FAULT = { BadRequestException: 400, UnauthorizedException: 401, ForbiddenException: 403, NotFoundException: 404, MethodNotAllowedException: 405, NotAcceptableException: 406, RequestTimeoutException: 408, ConflictException: 409, GoneException: 410, PreconditionFailedException: 412, PayloadTooLargeException: 413, UnsupportedMediaTypeException: 415, ImATeapotException: 418, UnprocessableEntityException: 422, InternalServerErrorException: 500, NotImplementedException: 501, BadGatewayException: 502, ServiceUnavailableException: 503, GatewayTimeoutException: 504, ThrottlerException: 429 };
export const statusOf = (v) => (typeof raw(v) === 'number' ? raw(v) : v instanceof Ext ? STATUS[v.name.replace(/^.*\./, '')] : undefined);
class Native { constructor(run) { this.run = run; } }
/** A pattern from the code. It is only ever tried on short text that the code itself holds. */
class Re {
  constructor(re) { this.re = re; }
  on(s) { return s.length <= 60 ? new RegExp(this.re.source, this.re.flags) : null; }
}
class Mark { constructor(on) { this.on = on; } }
class Space { constructor(i) { this.i = i; } }
class Stop {} // not an Error: collecting a stack each time would be most of the work

export const raw = (v) => (v instanceof Enum ? v.v : v);
const plain = (v) => v === null || ['string', 'number', 'boolean', 'undefined'].includes(typeof raw(v));
const big = (name) => /^[A-Z]/.test(name.slice(name.lastIndexOf('.') + 1));
/** true, false, or null when nobody can say. */
export function truth(v) {
  if (v instanceof U) { if (/^(req|res|ctx)$/.test(v.path)) return true; const t = v.alts?.map(truth); return t?.every((x) => x === true) ? true : t?.every((x) => x === false) ? false : null; }
  if (v instanceof Call) return v.made || big(v.name) ? true : null;
  if (v instanceof Ext) return v.of ? null : true;
  return Boolean(raw(v));
}
const merge = (list) => {
  const all = list.flatMap((v) => v?.alts || [v]), first = all[0];
  if (all.every((v) => v === first || (plain(v) && plain(first) && raw(v) === raw(first)))) return first;
  const said = all.find((v) => v instanceof U && v.text);
  return Object.assign(new U(all.find((v) => v instanceof U && v.path)?.path || '', all), said ? { text: said.text, lead: said.lead } : {});
};
const SAFE = new Set(['toLowerCase', 'toUpperCase', 'trim', 'startsWith', 'endsWith', 'includes', 'replace', 'replaceAll', 'split', 'slice', 'substring', 'concat', 'toString', 'charAt', 'indexOf', 'at', 'padStart', 'normalize']);
// These throw by themselves when the proof is bad.
export const PROVES = /(^|\.)(verify(Async|IdToken|AccessToken|Token|JWT|SessionCookie|Session|Request|Webhook|Signature)?|jwtVerify|introspect(ion)?|constructEvent|authenticate(Request)?|validate(Token|Request|Session|AccessToken)|getTokenInfo)$/i;

export class Run {
  constructor(names) { this.names = names; this.memo = new Map(); this.made = new Map(); this.apps = []; this.errors = []; this.t = this.trace(); }
  trace(more) { return { events: [], throws: [], steps: 0, max: 25_000, guess: 0, depth: 0, stack: [], sites: [], why: [], hold: new Map(), kind: 'http', ...more }; }
  /** Walk with a clean sheet; what happened is on the returned trace. */
  watch(more, job) {
    const before = this.t, frame = this.frame, t = (this.t = this.trace(more));
    this.frame = { returns: [], guess: 0 };
    try { t.value = job(t); } catch (e) { if (!(e instanceof Stop)) { t.cut = true; this.errors.push(e); } else t.stopped = true; } finally { this.t = before; this.frame = frame; }
    return t;
  }
  /** The value alone, for things that are only declarations. */
  value(job) { return this.watch({}, job).value; }
  env(i, up, more) { return { vars: new Map(), up, i, self: up?.self, cls: up?.cls, ...more }; }
  at(n, env) { return { i: env.i, l: this.names.open(env.i)?.line(n.start) || 1 }; }
  /** Where the walk is now, for things that have no node of their own. */
  here() { const n = this.t.now; return n ? { i: this.t.file, l: this.names.open(this.t.file)?.line(n.start) || 1 } : {}; }
  event(e) {
    if (this.t.events.length >= 600) return;
    const x = { ...e, ...(e.i === undefined ? this.here() : {}), ...(this.t.guess ? { maybe: 1 } : {}) };
    // A shared helper does the talking; whoever asked it to is the more useful place.
    if (x.t === 'call') { const from = this.t.sites.findLast((s) => s?.i !== undefined && s.i !== x.i); if (from) x.from = from; }
    this.t.events.push(x);
    this.tell(x);
  }
  /** The same things in the order they happen, with the condition they depend on. */
  tell(x) { if (this.t.tale && this.t.tale.length < 250) this.t.tale.push({ x, why: this.t.why.at(-1), deep: this.t.stack.length }); }
  refuse(name, at, more) { const x = { n: name, ...(at?.i === undefined ? this.here() : at), ...more, ...(this.t.guess ? { maybe: 1 } : {}) }; this.t.throws.push(x); this.tell({ t: 'throw', ...x }); }
  /** What an exception turns into for the caller: its number and its message. */
  fault(e) {
    let base = e?.name, args = e?.args || [];
    const n = e?.cls?.name || String(base || 'Error').replace(/^.*\./, '');
    if (e instanceof Inst) { this.build(e); const l = this.line(e.cls).at(-1); base = l instanceof Cls ? '' : l?.name; if (e.superArgs) args = e.superArgs; }
    const kind = String(base || '').replace(/^.*\./, ''), code = (v) => (typeof raw(v) === 'number' ? raw(v) : v instanceof Ext ? STATUS[v.name.replace(/^.*\./, '')] : undefined);
    const said = args.find((a) => typeof raw(a) === 'string') ?? (args[0] instanceof Obj ? [args[0].get('message'), args[0].get('error')].find((a) => typeof raw(a) === 'string') : undefined) ?? args.find((a) => a instanceof U && a.text)?.text;
    return { n, ...(kind === 'HttpException' ? { status: code(args[1]) } : FAULT[kind] ? { status: FAULT[kind] } : {}), ...(typeof raw(said) === 'string' ? { msg: String(raw(said)).slice(0, 160) } : {}) };
  }

  /* ---------- names ---------- */
  lookup(name, env) {
    for (let e = env; e; e = e.up) if (e.vars.has(name)) return e.vars.get(name);
    return this.global(env.i, name);
  }
  global(i, name) {
    if (name === 'undefined') return undefined;
    const r = this.names.find(i, name);
    if (!r) return this.names.open(i)?.imports.has(name) ? new U('') : new Ext('global', name);
    return this.place(r);
  }
  place(r) {
    if (!r) return new U('');
    if (r.pkg) return new Ext(r.pkg, r.name === '*' ? '' : r.name === 'default' ? 'default' : r.name);
    if (r.all !== undefined) return new Space(r.all);
    if (this.memo.has(r.node)) return this.memo.get(r.node);
    this.memo.set(r.node, new U('')); // a name that needs itself
    const n = r.node, env = this.env(r.i);
    let v = this.value(() => {
      if (n.type === 'VariableDeclarator') return n.init ? this.ev(n.init, env) : new U(n.id.name);
      if (n.type === 'Picked') { this.bind(n.from.id, n.from.init ? this.ev(n.from.init, env) : new U(''), env); return env.vars.get(n.name); }
      if (n.type === 'TSEnumDeclaration') return this.enumOf(n, env);
      if (/^TS/.test(n.type)) return new U('');
      return this.ev(n, env);
    });
    if (v instanceof Key && !v.key) { v.key = `${this.names.code[r.i]}#${n.id?.name}`; v.name = n.id?.name; }
    if (v instanceof Fn || v instanceof Cls) v.name ||= n.id?.name;
    if (v instanceof Key || v instanceof Call) v.called ||= n.id?.name;
    this.memo.set(n, v);
    return v;
  }
  enumOf(n, env) {
    const out = new Obj();
    let next = 0;
    for (const m of n.body?.members || n.members || []) {
      const name = keyName(m.id), v = m.initializer ? raw(this.ev(m.initializer, env)) : next;
      if (typeof v === 'number') next = v + 1;
      out.props.set(name, plain(v) ? new Enum(v, name) : v);
    }
    return out;
  }

  /* ---------- calling ---------- */
  bind(p, v, env) {
    if (!p) return;
    if (p.type === 'TSParameterProperty') p = p.parameter;
    if (p.type === 'Identifier') env.vars.set(p.name, v);
    else if (p.type === 'AssignmentPattern') this.bind(p.left, real(v) === undefined ? this.ev(p.right, env) : v, env);
    else if (p.type === 'ObjectPattern') {
      const taken = new Set();
      for (const x of p.properties) {
        if (x.type === 'RestElement') this.bind(x.argument, v instanceof Obj ? new Obj(new Map([...v.props].filter(([k]) => !taken.has(k))), v.open) : v instanceof U ? v : new U(''), env);
        else { const k = x.computed ? raw(this.ev(x.key, env)) : keyName(x.key); taken.add(k); this.bind(x.value, typeof k === 'string' ? this.get(v, k) : new U(''), env); }
      }
    } else if (p.type === 'ArrayPattern') p.elements.forEach((x, k) => { if (x?.type === 'RestElement') this.bind(x.argument, Array.isArray(v) ? v.slice(k) : v, env); else if (x) this.bind(x, Array.isArray(v) ? v[k] : v instanceof U ? v : new U(''), env); });
  }
  call(f, args, self, at = {}) {
    if (f instanceof Native) return f.run(this.t.anon ? args.map(real) : args, at);
    if (f instanceof Key) return new Call(new Ext('@nestjs/common', 'SetMetadata'), [f.key, args[0]], { ...at, key: f });
    if (f instanceof Ext) return this.external(f, args, at);
    if (f instanceof Call) {
      if (f.name === 'createParamDecorator') return new Call(f, args, at);
      if (/^ExtractJwt\./.test(f.name)) { // passport's own readers, called by hand
        const how = f.name.slice(11), k = String(raw(f.args[0]) ?? '');
        if (how === 'fromExtractors' && Array.isArray(f.args[0])) return f.args[0].reduce((v, x) => (truth(v) ? v : this.call(x, args, undefined, at)), null);
        const v = this.ofUnknown(new U(how === 'fromBodyField' ? 'req.body' : how === 'fromUrlQueryParameter' ? 'req.query' : 'req.headers'), /^from(Header|BodyField|UrlQueryParameter)$/.test(how) ? k : 'authorization');
        return v === undefined ? null : v;
      }
      if (this.t.applied) this.t.applied.push(f); // SetMetadata(…)(target, key, descriptor), written by hand
      return new U('');
    }
    if (!(f instanceof Fn)) { if (args.some((a) => a instanceof U && /^(req|ctx)/.test(a.path))) this.event({ t: 'blind', n: f?.path || '', ...at }); return new U(f?.path && /^(req|ctx)/.test(f.path) ? f.path : ''); }
    if (this.t.stack.length > 14 || this.t.stack.includes(f.node)) return new U('');
    const env = this.env(f.env.i, f.env, f.node.type === 'ArrowFunctionExpression' ? {} : { self: self ?? f.self, cls: f.home || f.env.cls }), before = this.frame;
    this.frame = { returns: [], guess: this.t.guess };
    f.last = this.frame.returns;
    this.t.stack.push(f.node); this.t.sites.push(at);
    try {
      f.node.params.forEach((p, k) => { const q = p.type === 'TSParameterProperty' ? p.parameter : p; if (q.type === 'RestElement') this.bind(q.argument, args.slice(k).flat(0), env); else this.bind(q, args[k], env); });
      if (!f.node.body) return new U('');
      if (f.node.body.type !== 'BlockStatement') return this.ev(f.node.body, env);
      const end = this.block(f.node.body.body, env), r = this.frame.returns.map((x) => x.v);
      if (end !== 'end') r.push(undefined);
      const v = r.length === 1 ? r[0] : merge(r);
      // A guard made by a function is known by the call that made it: NeedRole('admin').
      if (v instanceof Cls && v.env.up && f.name) v.made = { by: f.name, args };
      return v;
    } catch (e) {
      // It throws at the end, but had already returned on another path.
      if (!(e instanceof Stop) || this.t.cut || !this.frame.returns.length) throw e;
      this.t.forked = true;
      return merge(this.frame.returns.map((x) => x.v));
    } finally { this.t.stack.pop(); this.t.sites.pop(); this.frame = before; }
  }
  method(self, name, args, at) { const f = this.get(self, name); return f instanceof Fn ? this.call(f, args, self, at) : undefined; }
  up(c) { return c.node.superClass ? (c.parent ??= this.value(() => this.ev(c.node.superClass, c.env)) ?? new U('')) : null; }
  /** Every class it is built on, itself first; the last one may come from a package. */
  line(c) { const out = [c]; for (let p = this.up(c); p && out.length < 12; p = p instanceof Cls ? this.up(p) : null) out.push(p); return out; }

  /** What Nest would hand to a constructor for this type. */
  inject(type, i, name) {
    let t = type?.typeAnnotation || type;
    if (t?.type === 'TSUnionType') t = t.types.find((x) => x.type === 'TSTypeReference');
    if (t?.type !== 'TSTypeReference') return new U('');
    if (t.typeName.type !== 'Identifier') { const o = this.names.find(i, t.typeName.left.name); return o?.pkg ? new Ext(o.pkg, t.typeName.right.name, { inst: true }) : new U(''); }
    const r = this.names.find(i, t.typeName.name);
    // Repository<User>, Model<User>: which thing it keeps is in the type.
    if (r?.pkg) { const g = t.typeArguments?.params?.[0]; return new Ext(r.pkg, r.name, { inst: true, ...(g?.type === 'TSTypeReference' ? { keeps: { i, name: g.typeName.name || g.typeName.right?.name } } : {}) }); }
    if (r?.node?.type !== 'ClassDeclaration') return new U('');
    let c = this.place(r);
    if (!(c instanceof Cls)) return new U('');
    c = this.bound?.get(c) || c; // { provide: Store, useClass: SqlStore }
    if (!this.made.has(c)) this.made.set(c, new Inst(c, null));
    return Object.assign(this.made.get(c), { by: name });
  }
  build(o) {
    if (o.built) return o;
    o.built = true;
    const ctor = o.cls.node.body.body.find((m) => m.kind === 'constructor')?.value, env = this.env(o.cls.i, o.cls.env, { self: o, cls: o.cls });
    if (!ctor) { if (this.up(o.cls) instanceof Cls) this.adopt(o, this.up(o.cls), o.args); return o; }
    this.watch({ max: 3000, building: o }, () => {
      ctor.params.forEach((p, k) => {
        const q = p.type === 'TSParameterProperty' ? p.parameter : p, id = q.type === 'AssignmentPattern' ? q.left : q;
        const v = o.args ? o.args[k] : this.asked(p, q, env) ?? this.inject(id.typeAnnotation, o.cls.i, id.name);
        this.bind(q, v, env);
        if (p.type === 'TSParameterProperty' && id.name) o.fields.set(id.name, env.vars.get(id.name));
      });
      if (ctor.body) this.block(ctor.body.body, env);
    });
    return o;
  }
  /** `@Inject(TOKEN)`: what a module put under that name, when we know it. */
  asked(p, q, env) {
    const d = this.provided && [...(p.decorators || []), ...(q.decorators || [])].map((x) => x.expression).find((x) => x.type === 'CallExpression' && x.callee.name === 'Inject');
    return d ? this.provided(this.ev(d.arguments[0], env)) : undefined;
  }
  adopt(o, parent, args) { const p = this.build(new Inst(parent, args)); for (const [k, v] of p.fields) if (!o.fields.has(k)) o.fields.set(k, v); if (p.superArgs) o.superArgs ||= p.superArgs; }

  /* ---------- reading a property ---------- */
  get(o, k) {
    if (o instanceof U) return this.ofUnknown(o, String(k));
    if (o === undefined || o === null) return undefined;
    if (o instanceof Obj) return o.props.has(k) ? o.props.get(k) : o.open ? new U('') : undefined;
    if (o instanceof Space) return this.place(this.names.exported(o.i, k));
    if (o instanceof Inst) {
      this.build(o);
      const now = this.t.own?.get(o);
      if (now?.has(k)) return now.get(k);
      if (o.fields.has(k)) return o.fields.get(k);
      return this.find(o, o.cls, k);
    }
    if (o instanceof Cls) {
      if (k === 'name') return o.name;
      for (const c of this.line(o)) {
        if (!(c instanceof Cls)) return new Ext(c.pkg || '', `${c.name || ''}.${k}`, { of: c });
        const m = c.node.body.body.find((x) => x.static && keyName(x.key) === k);
        if (m) return m.type === 'MethodDefinition' ? Object.assign(new Fn(m.value, this.env(c.i, c.env, { self: o, cls: c }), o, k), { home: c }) : m.value ? this.ev(m.value, this.env(c.i, c.env, { self: o, cls: c })) : undefined;
      }
      return undefined;
    }
    if (o instanceof Ext) return new Ext(o.pkg, o.name && o.name !== 'default' ? `${o.name}.${k}` : k, o.name || o.inst ? { of: o.of || o, inst: o.inst } : {});
    if (o instanceof Call) return new Ext(o.pkg || '', `${o.name}.${k}`, { of: o, inst: true });
    if (Array.isArray(o)) return k === 'length' ? (o.open ? new U('') : o.length) : /^\d+$/.test(k) ? o[k] : new Native((args, at) => this.list(o, k, args, at));
    if (plain(o)) { const v = raw(o); return k === 'length' && typeof v === 'string' ? v.length : new Native((args) => (typeof v === 'string' && args[0] instanceof Re && args.slice(1).every(plain) && /^(match|replace|split|search|replaceAll)$/.test(k) && args[0].on(v) ? v[k](args[0].on(v), ...args.slice(1).map(raw)) : args.every(plain) && SAFE.has(k) && typeof v[k] === 'function' ? v[k](...args.map(raw)) : (args.some((a) => a instanceof U) && this.compare(args.find((a) => a instanceof U), [o]), new U('')))); }
    if (o instanceof Re) return new Native(([a]) => { const s = plain(a) || a?.gone ? String(raw(real(a))) : null, re = s === null ? null : o.on(s); return !re || !/^(test|exec)$/.test(k) ? new U(a?.path) : k === 'test' ? re.test(s) : re.exec(s); });
    if (o instanceof Fn && (k === 'call' || k === 'apply' || k === 'bind')) return new Native((args, at) => (k === 'bind' ? o : this.call(o, k === 'apply' ? args[1] || [] : args.slice(1), args[0], at)));
    return new U('');
  }
  /** A method or a field with a value, looked for from class `from` upwards. */
  find(o, from, k) {
    for (const c of this.line(from)) {
      if (!(c instanceof Cls)) return new Ext(c.pkg || '', `${c.name || ''}.${k}`, { of: c, inst: true, self: o });
      const m = c.node.body.body.find((x) => !x.static && keyName(x.key) === k && x.type !== 'TSAbstractMethodDefinition');
      if (!m) continue;
      const env = this.env(c.i, c.env, { self: o, cls: c });
      if (m.type === 'MethodDefinition') { const f = Object.assign(new Fn(m.value, env, o, k), { home: c }); return m.kind === 'get' ? this.call(f, [], o) : f; }
      if (m.value) { const v = this.ev(m.value, env); o.fields.set(k, v); return v; }
      return this.later(o, c, k) ?? this.inject(m.typeAnnotation, c.i, k);
    }
    return new U('');
  }
  /** `this.url = 'https://…'` in a method that runs at start: only an address is taken from there. */
  later(o, c, k) {
    if (!/ur[li]|host|endpoint|address|base/i.test(k)) return undefined;
    let v;
    each(c.node.body, (n) => { if (v === undefined && n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && n.left.object.type === 'ThisExpression' && n.left.property.name === k && /^(Literal|TemplateLiteral|MemberExpression|CallExpression|LogicalExpression)$/.test(n.right.type)) { const x = this.value(() => this.ev(n.right, this.env(c.i, c.env, { self: o, cls: c }))); if (typeof raw(x) === 'string' && /^https?:\/\//.test(raw(x))) v = Object.assign(new U(''), { text: raw(x) }); else if (x instanceof U && (x.text || /^(env|config)\./.test(x.path))) v = x; } });
    return v;
  }
  ofUnknown(o, k) {
    if (o.href && k === 'href') return o;
    if (o.gone) return undefined;
    const p = o.path;
    if (p === 'ctx') return /^connection(Params)?$/.test(k) ? undefined : new U(/^(req|request)$/.test(k) ? 'req' : /^(res|response|reply)$/.test(k) ? 'res' : `ctx.${k}`); // a connection is only there for subscriptions
    if (p !== 'req' && !p.startsWith('req.')) { if (o.alts) return merge(o.alts.map((a) => (a instanceof U && !a.path ? a : this.get(a, k)))); return new U(p && `${p}.${k}`); }
    if (p === 'req' && /^(raw|req|request|handshake|extra)$/.test(k)) return o;
    const next = p === 'req' && /^(client|connection|socket)$/.test(k) ? 'req.socket' : p === 'req.headers' ? `${p}.${k.toLowerCase()}` : p === 'req.signedCookies' ? `req.cookies.${k}` : `${p}.${k}`;
    if (this.t.hold.has(next)) return this.t.hold.get(next);
    this.event({ t: 'read', path: next.slice(4) });
    if (next === 'req.method' && this.t.verb) return this.t.verb;
    if (this.t.anon) {
      const [, top, name, more] = next.split('.');
      if (!PLAIN.has(top)) return gone(next);
      if (name && !more && ((top === 'headers' && !COMMON.test(name)) || top === 'cookies' || top === 'session' || top === 'auth' || top === 'query' || (top === 'socket' && /^authoriz/.test(name)))) return gone(next);
    }
    return new U(next);
  }
  compare(u, values, at) { if (u?.path?.startsWith('req.')) this.event({ t: 'compare', path: u.path.slice(4), values: values.filter((v) => v !== undefined && v !== null && raw(v) !== ''), ...at }); }

  /* ---------- lists ---------- */
  list(a, k, args, at) {
    const f = args[0], each = (v, n) => this.call(f, [v, n, a], undefined, at), U0 = () => new U('');
    const run = (stop) => { const out = []; for (let n = 0; n < Math.min(a.length, 40); n++) { const t = truth(each(a[n], n)); out.push(t); if (t === stop) break; } return out; };
    switch (k) {
      case 'includes': case 'has': case 'indexOf': {
        if (f instanceof U) { this.compare(f, a, at); return U0(); }
        const g = f instanceof Mark && f.on === 'class' ? this.t.cls : f, hit = a.findIndex((x) => raw(x) === raw(g));
        return hit < 0 && (a.open || a.some((x) => x instanceof U)) ? U0() : k === 'indexOf' ? hit : hit >= 0;
      }
      case 'some': { const r = run(true); return r.includes(true) ? true : r.includes(null) || a.open ? U0() : false; }
      case 'every': { const r = run(false); return r.includes(false) ? false : r.includes(null) || a.open ? U0() : true; }
      case 'find': { for (let n = 0; n < Math.min(a.length, 40); n++) { const t = truth(each(a[n], n)); if (t === true) return a[n]; if (t === null) return U0(); } return a.open ? U0() : undefined; }
      case 'filter': { const out = a.filter((v, n) => n < 200 && truth(each(v, n)) !== false); out.open = a.open; return out; }
      case 'map': case 'flatMap': { const out = a.slice(0, 200).map(each), r = k === 'map' ? out : out.flat(); r.open = a.open; return r; }
      case 'forEach': a.slice(0, 40).forEach(each); return undefined;
      case 'push': case 'unshift': case 'add': a[k === 'unshift' ? 'unshift' : 'push'](...args); return a.length;
      case 'concat': { const out = a.concat(...args.map((x) => (x instanceof U ? [] : [x]))); out.open = a.open || args.some((x) => x instanceof U); return out; }
      case 'slice': case 'at': case 'join': case 'flat': case 'reverse': return args.every(plain) && !a.open && (k !== 'join' || a.every(plain)) ? a.map((x) => (k === 'join' ? raw(x) : x))[k](...args.map(raw)) : k === 'slice' || k === 'flat' || k === 'reverse' ? a : U0();
      case 'values': case 'toArray': return a;
      default: return U0();
    }
  }

  /* ---------- packages ---------- */
  external(f, args, at) {
    if (this.t.anon) args = args.map(real);
    const { pkg, name } = f, last = name.slice(name.lastIndexOf('.') + 1), root = f.of;
    if (pkg === 'global') return this.builtin(name, args, at);
    if (root instanceof Call && root.app && /^(get|resolve)$/.test(last)) {
      const c = args[0];
      if (c instanceof Cls) { if (!this.made.has(c)) this.made.set(c, new Inst(c, null)); return this.made.get(c); }
      return c instanceof Ext ? new Ext(c.pkg, c.name, { inst: true }) : new U('');
    }
    if (root instanceof Call && root.app) { root.app.push({ m: name.slice(root.name.length + 1), args, at }); return new Ext(pkg, name, { of: root, inst: true }); }
    if (name === 'forwardRef' || name === 'mixin') return args[0] instanceof Fn ? this.call(args[0], [], undefined, at) : args[0];
    if (pkg === '@nestjs/core' && last === 'createDecorator') { const o = args[0]; return new Key(o instanceof Obj && plain(o.get('key')) ? raw(o.get('key')) : undefined, at); }
    if (/^Reflector\./.test(name) && /^get/.test(last)) return this.reflect(last, args, at);
    if (/ExecutionContext(Host)?\.create$/.test(name) || (last === 'getRequest' && args[0] instanceof U)) return new U(last === 'getRequest' ? 'req' : 'ctx');
    if (pkg === '@nestjs/core' && /^NestFactory\.create/.test(name)) { const c = new Call(f, args, at); c.app = []; this.apps.push(c); return c; }
    if (last === 'fromMiddlewareConsumer') return new U('');
    if (pkg === 'cookie' && /^parse/.test(last) && !raw(args[0]) && !(args[0] instanceof U)) return new Obj();
    if (EMPTY[last] && args.length === 1 && (args[0] === undefined || args[0] === null)) return EMPTY[last] === 1;
    this.event({ t: 'call', pkg, n: name, of: root, args, ...at });
    if (last === 'canActivate') {
      const gate = this.gate?.(root, f.self, this.t.anon);
      if (gate === 'refused') { this.refuse('UnauthorizedException', at); throw new Stop(); }
      if (gate === 'passes') { this.t.events.at(-1).passed = true; return true; }
      if (this.t.anon) this.event({ t: 'blind', n: name, ...at });
      return new U('');
    }
    // Without a token there is nothing to verify, so this throws.
    if (this.t.anon && TOKENS.test(pkg) && PROVES.test(name)) { this.refuse(last, at); throw new Stop(); }
    if (pkg === 'zod' && root instanceof Call) return new Call(f, args, at);
    if (/^ConfigService\.get/.test(name) && typeof raw(args[0]) === 'string') return new U(`config.${raw(args[0])}`);
    if (f.inst) return new U(`${pkg}:${name}`);
    return new Call(f, args, at);
  }
  /** `reflector.get(KEY, context.getHandler())`, answered from the decorators of the route being walked. */
  reflect(how, args, at) {
    const key = args[0] instanceof Key ? args[0].key : args[0] instanceof Call && args[0].fn instanceof Ext ? undefined : raw(args[0]), list = Array.isArray(args[1]) ? args[1] : [args[1]];
    const on = list.map((x) => (x instanceof Mark ? x.on : '?'));
    if (typeof key !== 'string' || !this.t.meta) { this.event({ t: 'meta', key: typeof key === 'string' ? key : null, on, ...at }); return new U(''); }
    const got = (on.includes('?') ? ['handler', 'class'] : on).map((x) => this.t.meta(key, x)), some = got.filter(Boolean);
    const v = how === 'getAll' ? got.map((x) => x?.v) : how === 'getAllAndMerge' && some.length ? (some.some((x) => x.v instanceof Obj) ? new Obj(new Map(some.flatMap((x) => (x.v instanceof Obj ? [...x.v.props] : [])))) : some.flatMap((x) => x.v)) : some[0]?.v;
    this.event({ t: 'meta', key, on, found: some[0], v, ...at });
    return v;
  }
  builtin(name, args, at) {
    const [a, b] = args, o = a instanceof Obj ? a : null;
    switch (name) {
      case 'Object.values': return o && !o.open ? [...o.props.values()] : new U(a?.path);
      case 'Object.keys': return o && !o.open ? [...o.props.keys()] : new U(a?.path);
      case 'Object.entries': return o && !o.open ? [...o.props] : new U(a?.path);
      case 'Object.assign': { if (o) for (const x of args.slice(1)) { if (x instanceof Obj) x.props.forEach((v, k) => o.props.set(k, v)); else if (x instanceof U) o.open = true; } else if (a instanceof U && a.path === 'req' && b instanceof Obj) b.props.forEach((v, k) => this.set(a, k, v)); return a; }
      case 'Object.freeze': case 'JSON.stringify': return a;
      case 'Boolean': { const t = truth(a); return t === null ? new U(a?.path) : t; }
      case 'String': case 'Number': return a instanceof Enum ? new Enum(name === 'String' ? String(a.v) : Number(a.v), a.name) : plain(a) ? (name === 'String' ? String(raw(a)) : Number(raw(a))) : new U(a?.path);
      case 'Array.isArray': return a instanceof U ? new U('') : Array.isArray(a);
      case 'Array.from': return Array.isArray(a) ? [...a] : new U(a?.path);
      case 'Promise.resolve': return a;
      case 'Promise.all': return a;
      case 'Reflect.getMetadata': return b instanceof Mark ? this.reflect('get', args, at) : new U('');
      case 'Reflect.defineMetadata': case 'Reflect.metadata': if (this.t.applied) this.t.applied.push(new Call(new Ext('@nestjs/common', 'SetMetadata'), [a, b], at)); return new U('');
      case 'fetch': case 'globalThis.fetch': case 'global.fetch': this.event({ t: 'call', pkg: 'global', n: 'fetch', args, ...at }); return new U('');
      default: return /^console\./.test(name) ? undefined : new U('');
    }
  }
  callUnknown(o, k, args, at) {
    if (o.text && /^(toString|trim|valueOf)$/.test(k)) return o;
    const p = o.path, known = args.filter((x) => !(x instanceof U)), flat = known.flatMap((x) => (Array.isArray(x) ? x : [x])).filter(plain);
    if (p === 'ctx') {
      if (k === 'getHandler') return new Mark('handler');
      if (k === 'getClass') return new Mark('class');
      if (k === 'getType') return this.t.kind;
      return new U(k === 'getRequest' || k === 'getClient' ? 'req' : k === 'getData' ? 'req.body' : k === 'getResponse' ? 'res' : k === 'getArgByIndex' ? ['req', 'res'][raw(args[0])] || '' : 'ctx');
    }
    if (p === 'req' && /^(header|get)$/.test(k) && typeof raw(args[0]) === 'string') return this.ofUnknown(new U('req.headers'), raw(args[0]));
    if (p === 'res' || p.startsWith('res.')) {
      const s = statusOf(args[0]) ?? raw(args[0]);
      if (!/^(json|send|end)$/.test(k)) this.event({ t: 'res', k, args, ...at });
      if (/^(status|sendStatus|code|writeHead)$/.test(k) && s >= 400) this.refuse(`HTTP ${s}`, at, { status: s });
      if (k === 'redirect') this.refuse('redirect', at);
      return new U('res');
    }
    if (p.startsWith('req') && /^(isAuthenticated|getPeer(X509)?Certificate|getSession|logIn|login)$/.test(k)) { this.event({ t: 'read', path: `${p}.${k}()`.slice(4) }); return !this.t.anon || /log/i.test(k) ? new U(`${p}.${k}()`) : k === 'isAuthenticated' ? false : k === 'getSession' ? undefined : new Obj(); }
    if (args[0] instanceof Fn && /^(some|every|find|filter|map|forEach|then|flatMap|reduce|findIndex)$/.test(k)) {
      let v;
      this.branch(() => { v = this.call(args[0], k === 'reduce' ? [new U(''), o] : [o], undefined, at); });
      const kinds = v instanceof U && v.alts ? v.alts : [v];
      return k === 'map' && kinds.every((x) => x instanceof Call || x instanceof Cls || x instanceof Obj) ? kinds : new U(p); // however many there are, they are all of this kind
    }
    if (p.startsWith('req.') && flat.length && !/^(split|replace|replaceAll|slice|substring|trim|startsWith|join|match)$/.test(k)) this.compare(o, flat, at);
    if (args.some((x) => x instanceof U && x.path === 'ctx') && /create|context/i.test(k)) return new U('ctx');
    if (!p.startsWith('req') && args.some((x) => x instanceof U && /^(req|ctx)/.test(x.path))) this.event({ t: 'blind', n: `${p}${p && '.'}${k}`, ...at });
    if (o.alts) for (const a of o.alts) if (a instanceof Obj || a instanceof Inst) return this.call(this.get(a, k), args, a, at);
    return new U(p);
  }

  /* ---------- expressions ---------- */
  branch(job) {
    this.t.guess++;
    try { return job(); } catch (e) { if (!(e instanceof Stop)) throw e; return 'end'; } finally { this.t.guess--; }
  }
  maybe(n, env) { let v; const r = this.branch(() => { v = this.ev(n, env); }); if (r === 'end') this.frame.forked = true; return r === 'end' ? undefined : v; }
  set(o, k, v) {
    if (o instanceof Inst) {
      // Only its constructor writes for good. What one request leaves on a service must not colour the next one we walk.
      if (this.t.building === o) { o.fields.set(k, v); return; }
      this.t.own ||= new Map();
      if (!this.t.own.has(o)) this.t.own.set(o, new Map());
      this.t.own.get(o).set(k, this.t.guess ? merge([this.get(o, k), v]) : v);
    }
    else if (o instanceof Obj) o.props.set(k, v);
    else if (Array.isArray(o)) o[k] = v;
    else if (o instanceof U && (o.path === 'req' || o.path.startsWith('req.'))) { const p = `${o.path}.${k}`; this.t.hold.set(p, v instanceof U && !v.path ? new U(p) : v); this.event({ t: 'set', path: p.slice(4) }); }
  }
  args(list, env) {
    const out = [];
    for (const a of list) { if (a.type !== 'SpreadElement') { out.push(this.ev(a, env)); continue; } const v = this.ev(a.argument, env); if (Array.isArray(v)) { out.push(...v); if (v.open) out.open = true; } else out.open = true; }
    return out;
  }
  ev(n, env) {
    if (!n) return undefined;
    if (++this.t.steps > this.t.max) { this.t.cut = true; throw new Stop(); }
    switch (n.type) {
      case 'Literal': return n.regex ? (n.value instanceof RegExp ? new Re(n.value) : new U('')) : n.bigint ? new U('') : n.value;
      case 'Identifier': return this.lookup(n.name, env);
      case 'ThisExpression': return env.self ?? new U('');
      case 'TSAsExpression': case 'TSSatisfiesExpression': case 'TSNonNullExpression': case 'TSTypeAssertion': case 'ChainExpression': case 'TSInstantiationExpression': case 'ParenthesizedExpression': return this.ev(n.expression, env);
      case 'AwaitExpression': case 'YieldExpression': return this.ev(n.argument, env);
      case 'SequenceExpression': return n.expressions.map((x) => this.ev(x, env)).at(-1);
      case 'ArrowFunctionExpression': case 'FunctionExpression': case 'FunctionDeclaration': return new Fn(n, env, env.self, n.id?.name);
      case 'ClassDeclaration': case 'ClassExpression': { const c = new Cls(n, env, n.id?.name); return c; }
      case 'TemplateLiteral': {
        const v = n.expressions.map((x) => this.ev(x, env));
        return v.every(plain) ? n.quasis.map((q, k) => q.value.cooked + (k < v.length ? String(raw(v[k])) : '')).join('') : Object.assign(new U((v.find((x) => x instanceof U && x.path.startsWith('req')) || v.find((x) => x instanceof U))?.path), { text: n.quasis.map((q, k) => q.value.cooked + (k < v.length ? (plain(v[k]) ? String(raw(v[k])) : `{${(v[k]?.path || v[k]?.name || '…').replace(/^((req|env|config)\.|~\.?)/, '')}}`) : '')).join('').slice(0, 300), ...(/^(\w+:\/\/)?$/.test(n.quasis[0].value.cooked) ? { lead: v[0]?.path, ...(v[0]?.text ? { inner: v[0] } : {}) } : {}) });
      }
      case 'ArrayExpression': return this.args(n.elements.filter(Boolean), env);
      case 'ObjectExpression': {
        const o = new Obj();
        for (const p of n.properties) {
          if (p.type === 'SpreadElement') { const v = this.ev(p.argument, env); if (v instanceof Obj) { v.props.forEach((x, k) => o.props.set(k, x)); o.open ||= v.open; } else if (truth(v) !== false) o.open = true; continue; }
          const k = p.computed ? raw(this.ev(p.key, env)) : keyName(p.key);
          if (typeof k === 'string' || typeof k === 'number') o.props.set(String(k), this.ev(p.value, env)); else o.open = true;
        }
        return o;
      }
      case 'MemberExpression': {
        this.t.now = n; this.t.file = env.i;
        const k = n.computed ? raw(this.ev(n.property, env)) : n.property.name;
        if (n.object.type === 'Super') {
          const up = env.self instanceof Inst && env.cls ? this.up(env.cls) : null;
          return up instanceof Cls ? this.find(env.self, up, k) : up?.name ? new Ext(up.pkg, `${up.name}.${k}`, { of: up, inst: true, self: env.self }) : new U('');
        }
        if (n.object.type === 'MemberExpression' && n.object.object.name === 'process' && n.object.property.name === 'env') { this.event({ t: 'env', n: String(k), ...this.at(n, env) }); return new U(`env.${k}`); }
        const o = this.ev(n.object, env);
        if (o?.gone) { if (n.optional) return undefined; this.refuse('TypeError', this.at(n, env)); throw new Stop(); } // undefined.x
        return typeof k === 'string' || typeof k === 'number' ? this.get(o, String(k)) : new U(o?.path);
      }
      case 'UnaryExpression': {
        const v = this.ev(n.argument, env);
        if (n.operator === '!') { const t = truth(v); return t === null ? new U(v?.path) : !t; }
        if (n.operator === 'void') return undefined;
        if (n.operator === 'typeof') return v?.gone ? 'undefined' : v instanceof U || v instanceof Ext || v instanceof Call ? new U('') : v instanceof Fn || v instanceof Cls ? 'function' : plain(v) ? typeof raw(v) : 'object';
        return n.operator === '-' && typeof raw(v) === 'number' ? -raw(v) : new U('');
      }
      case 'LogicalExpression': {
        const l = this.ev(n.left, env), t = l?.gone ? false : n.operator === '??' ? (l instanceof U || l instanceof Call || (l instanceof Ext && l.of) ? null : l !== undefined && l !== null) : truth(l);
        if (n.operator === '&&') { if (t === false) return l; if (t === true) return this.ev(n.right, env); const r = this.maybe(n.right, env); return truth(r) === false ? new U(l?.path, [false]) : new U((r instanceof U && r.path) || l?.path); }
        if (t === true) return l;
        if (t === false) return this.ev(n.right, env);
        const r = this.maybe(n.right, env);
        return truth(r) === true && n.operator === '||' && plain(r) && raw(r) === true ? true : l instanceof U && l.path ? Object.assign(new U(l.path), plain(r) && typeof raw(r) === 'string' ? { spare: raw(r) } : {}) : merge([l, r]);
      }
      case 'ConditionalExpression': { const t = truth(this.ev(n.test, env)); return t === true ? this.ev(n.consequent, env) : t === false ? this.ev(n.alternate, env) : merge([this.maybe(n.consequent, env), this.maybe(n.alternate, env)]); }
      case 'BinaryExpression': return this.binary(n, this.ev(n.left, env), this.ev(n.right, env), env);
      case 'AssignmentExpression': {
        let v = this.ev(n.right, env);
        if (n.operator !== '=') v = n.operator === '||=' || n.operator === '??=' ? merge([n.left.type === 'Identifier' ? this.lookup(n.left.name, env) : new U(''), v]) : new U('');
        if (n.left.type === 'MemberExpression') { const o = n.left.object.type === 'Super' ? env.self : this.ev(n.left.object, env), k = n.left.computed ? raw(this.ev(n.left.property, env)) : n.left.property.name; if (typeof k === 'string') this.set(o, k, v); } else if (n.left.type === 'Identifier') {
          for (let e = env; e; e = e.up) if (e.vars.has(n.left.name)) { e.vars.set(n.left.name, this.t.guess > (this.frame?.guess ?? 0) ? merge([e.vars.get(n.left.name), v]) : v); return v; }
        } else this.bind(n.left, v, env);
        return v;
      }
      case 'NewExpression': {
        const c = this.ev(n.callee, env), args = this.args(n.arguments, env);
        if (c instanceof Cls) return new Inst(c, args);
        if (!(c instanceof Ext)) return new U('');
        if (c.name === 'Reflector') return new Ext(c.pkg, 'Reflector', { inst: true });
        // An address stays readable: new URL('/me', base).toString()
        if (c.pkg === 'global' && c.name === 'URL') { const [a, b] = args.map((x) => (typeof raw(x) === 'string' ? { text: raw(x) } : x)); if (!a?.text && !b?.text) return new U(a?.path || ''); const full = /^\w+:\/\/|^\{/.test(a?.text || '') || !b?.text ? a : { ...b, text: `${b.text.replace(/\/$/, '')}/${(a?.text || '').replace(/^\//, '')}` }; return Object.assign(new U(full.path || a?.path || ''), { text: full.text || a?.text, lead: full.lead, inner: full.inner, href: true }); }
        if (c.pkg === 'global' && c.name === 'Set') return Array.isArray(args[0]) ? [...args[0]] : args[0] instanceof U ? args[0] : [];
        if (c.pkg === 'global' && c.name === 'Promise') { if (args[0] instanceof Fn) this.branch(() => this.call(args[0], [new Native(() => undefined), new Native(() => { this.refuse('reject', this.at(n, env)); })])); return new U(''); }
        if (c.pkg !== 'global') this.event({ t: 'call', pkg: c.pkg, n: c.name, args, ...this.at(n, env) });
        return new Call(c, args, this.at(n, env), true);
      }
      case 'CallExpression': return this.invoke(n, env);
      case 'TaggedTemplateExpression': case 'UpdateExpression': case 'MetaProperty': case 'ImportExpression': return new U('');
      default: return new U('');
    }
  }
  binary(n, a, b, env) {
    const op = n.operator;
    if (/^[!=]==?$/.test(op)) {
      if (a?.gone || b?.gone) {
        const x = a?.gone ? b : a;
        this.event({ t: 'compare', path: (a?.gone ? a : b).path.slice(4), values: plain(x) && x ? [x] : [], ...this.at(n, env) });
        // Missing is not equal to a secret, a signature or a name.
        return (x?.gone || raw(x) === undefined || (op.length === 2 && raw(x) === null)) === (op[0] === '=');
      }
      if (a instanceof U || b instanceof U || a instanceof Call || b instanceof Call || a?.of || b?.of) {
        const [u, k] = a instanceof U ? [a, b] : [b, a];
        if (plain(k)) this.compare(u, [k], this.at(n, env)); else if (k instanceof U) { this.compare(u, [], this.at(n, env)); this.compare(k, [], this.at(n, env)); }
        // Something from outside the request may still be absent, but a value we merged from known ones may not.
        if (u?.alts?.every(plain) && plain(k)) { const same = u.alts.map((x) => (op.length === 2 && raw(k) === null ? raw(x) === null || raw(x) === undefined : raw(x) === raw(k))); if (same.every((x) => x === same[0])) return same[0] === (op[0] === '='); }
        return new U(u instanceof U ? u.path : '');
      }
      const loose = op.length === 2 && (raw(a) === null || raw(a) === undefined) && (raw(b) === null || raw(b) === undefined);
      return (loose || raw(a) === raw(b)) === (op[0] === '=');
    }
    if (op === '+' && (a instanceof U || b instanceof U) && [a, b].every((x) => x instanceof U || typeof raw(x) === 'string')) { // process.env.HOST + '/path'
      const say = (x) => (x instanceof U ? x.text || (x.path ? `{${x.path.replace(/^((req|env|config)\.|~\.?)/, '')}}` : '{…}') : raw(x)), first = a instanceof U ? a : b;
      return Object.assign(new U([a, b].find((x) => x instanceof U && x.path.startsWith('req'))?.path || first.path), { text: `${say(a)}${say(b)}`.slice(0, 300), ...(a instanceof U ? { lead: a.text ? a.lead : a.path, ...(a.inner ? { inner: a.inner } : {}) } : /^\w+:\/\/$/.test(raw(a)) ? { lead: b.path } : {}) });
    }
    if (!plain(a) || !plain(b)) { if (a instanceof U && plain(b)) return new U(a.path); return new U(''); }
    const [x, y] = [raw(a), raw(b)];
    return op === '+' ? x + y : op === '>' ? x > y : op === '<' ? x < y : op === '>=' ? x >= y : op === '<=' ? x <= y : new U('');
  }
  invoke(n, env) {
    const c = n.callee, at = this.at(n, env);
    if (c.type === 'Super') {
      const args = this.args(n.arguments, env), up = env.cls && this.up(env.cls);
      if (env.self instanceof Inst) { env.self.superArgs = args; if (up instanceof Cls) this.adopt(env.self, up, args); }
      return undefined;
    }
    if (c.type === 'MemberExpression' && c.object.type !== 'Super') {
      const o = this.ev(c.object, env), k = c.computed ? raw(this.ev(c.property, env)) : c.property.name;
      if (o?.gone && !c.optional) { this.refuse('TypeError', at); throw new Stop(); }
      if ((o === undefined || o === null || o?.gone) && (n.optional || c.optional)) return undefined;
      const args = this.args(n.arguments, env);
      if (o instanceof U && typeof k === 'string') return this.callUnknown(o, k, args, at);
      if (o instanceof Call && !o.made && !o.app && !big(o.name) && args[0] instanceof Fn && /^(map|filter|forEach|some|every|then)$/.test(k)) return this.callUnknown(new U(''), k, args, at);
      return this.call(typeof k === 'string' ? this.get(o, k) : new U(''), args, o, at);
    }
    const f = this.ev(c, env);
    return this.call(f, this.args(n.arguments, env), c.type === 'MemberExpression' ? env.self : undefined, at);
  }

  /* ---------- statements: 'end' means nothing after it is reached ---------- */
  block(list, env) {
    for (const n of list) if (n.type === 'FunctionDeclaration' && n.id) env.vars.set(n.id.name, new Fn(n, env, undefined, n.id.name));
    for (const n of list) { const r = this.exec(n, env); if (r) return r; }
    return undefined;
  }
  exec(n, env) {
    if (++this.t.steps > this.t.max) { this.t.cut = true; throw new Stop(); }
    this.t.now = n; this.t.file = env.i;
    const inner = () => this.env(env.i, env);
    switch (n.type) {
      case 'ExpressionStatement': this.ev(n.expression, env); return undefined;
      case 'VariableDeclaration': for (const d of n.declarations) this.bind(d.id, d.init ? this.ev(d.init, env) : undefined, env); return undefined;
      case 'ReturnStatement': { const v = this.ev(n.argument, env); if (this.t.stack.length === 1) this.tell({ t: 'return', v: truth(v), ...(this.t.tale && n.argument ? { src: this.names.open(env.i).text.slice(n.argument.start, n.argument.end).replace(/\s+/g, ' ').slice(0, 140) } : {}), ...this.at(n, env) }); this.frame.returns.push({ v, sure: this.t.guess === this.frame.guess && !this.frame.forked && !this.t.forked, ...(this.t.events.every((e) => e.t === 'meta') ? { bare: true } : {}) }); return 'end'; }
      case 'ThrowStatement': { const e = this.ev(n.argument, env); const { n: name, ...more } = this.fault(e); this.refuse(name, this.at(n, env), more); throw new Stop(); }
      case 'BlockStatement': return this.block(n.body, inner());
      case 'ClassDeclaration': env.vars.set(n.id.name, new Cls(n, env, n.id.name)); return undefined;
      case 'IfStatement': {
        const t = truth(this.ev(n.test, env));
        if (t !== null) return t ? this.exec(n.consequent, inner()) : n.alternate ? this.exec(n.alternate, inner()) : undefined;
        const src = this.t.tale && this.names.open(env.i), test = src && src.text.slice(n.test.start, n.test.end).replace(/\s+/g, ' ').slice(0, 140);
        const under = (no, job) => { this.t.why.push({ c: test, no, ...(src ? this.at(n, env) : {}) }); try { return this.branch(job); } finally { this.t.why.pop(); } };
        const a = under(false, () => this.exec(n.consequent, inner())), b = n.alternate ? under(true, () => this.exec(n.alternate, inner())) : undefined;
        if (a === 'end' || b === 'end') { this.frame.forked = true; if (this.frame.guess || this.t.stack.length > 1) this.t.forked ||= this.t.throws.length > 0; }
        return a === 'end' && b === 'end' ? 'end' : undefined;
      }
      case 'TryStatement': {
        const ev = this.t.events.length, threw = this.t.throws.length;
        let r, fell = false;
        try { r = this.exec(n.block, inner()); } catch (e) { if (!(e instanceof Stop) || this.t.cut) throw e; if (!n.handler) { if (n.finalizer) this.exec(n.finalizer, inner()); throw e; } fell = true; }
        if (fell) { // it always throws, so the catch is simply what comes next
          this.t.throws.length = threw;
          const h = inner();
          if (n.handler.param) this.bind(n.handler.param, new U(''), h);
          try { r = this.exec(n.handler.body, h); } finally { if (n.finalizer) this.exec(n.finalizer, inner()); }
          return r;
        }
        const tried = this.t.events.slice(ev);
        if (n.handler && !(this.t.anon && tried.length && tried.every((e) => e.passed) && this.t.throws.length === threw)) {
          const inTry = tried, before = this.t.throws.length, rets = this.frame.returns.length, h = inner();
          if (n.handler.param) this.bind(n.handler.param, new U(''), h);
          const c = this.branch(() => this.exec(n.handler.body, h));
          // A catch that lets the request go on swallows whatever was thrown above it.
          const refused = this.t.throws.length > before || this.frame.returns.slice(rets).some((x) => truth(x.v) !== true);
          if (!refused) { inTry.forEach((e) => { e.soft = 1; }); this.t.throws.splice(threw, before - threw); }
          this.frame.forked = true;
          if (r === 'end' && c !== 'end') r = undefined;
        }
        if (n.finalizer) this.exec(n.finalizer, inner());
        return r;
      }
      case 'ForOfStatement': {
        const list = this.ev(n.right, env), items = Array.isArray(list) && !list.open ? list.slice(0, 40) : [list instanceof U ? list : new U('')];
        for (const v of items) { const e = inner(), id = n.left.type === 'VariableDeclaration' ? n.left.declarations[0].id : n.left; this.bind(id, v, e); const r = Array.isArray(list) && !list.open ? this.exec(n.body, e) : (this.branch(() => this.exec(n.body, e)) === 'end' && (this.frame.forked = true), undefined); if (r === 'end') return 'end'; if (r === 'break') break; }
        return undefined;
      }
      case 'ForStatement': case 'WhileStatement': case 'DoWhileStatement': case 'ForInStatement': { const e = inner(); if (n.init) { if (n.init.type === 'VariableDeclaration') this.exec(n.init, e); } if (n.left?.type === 'VariableDeclaration') this.bind(n.left.declarations[0].id, new U(''), e); for (const d of n.init?.declarations || []) this.bind(d.id, new U(''), e); if (this.branch(() => this.exec(n.body, e)) === 'end') this.frame.forked = true; return undefined; }
      case 'SwitchStatement': {
        const v = real(this.ev(n.discriminant, env)), known = plain(v), e = inner();
        const vals = n.cases.map((c) => (c.test ? this.ev(c.test, env) : undefined));
        if (known && vals.every(plain)) { let k = n.cases.findIndex((c, j) => c.test && raw(vals[j]) === raw(v)); if (k < 0) k = n.cases.findIndex((c) => !c.test); for (; k >= 0 && k < n.cases.length; k++) for (const s of n.cases[k].consequent) { const r = this.exec(s, e); if (r === 'break') return undefined; if (r) return r; } return undefined; }
        if (v instanceof U) this.compare(v, vals.filter(plain), this.at(n, env));
        for (const c of n.cases) if (this.branch(() => this.block(c.consequent, inner())) === 'end') this.frame.forked = true;
        return undefined;
      }
      case 'BreakStatement': case 'ContinueStatement': return n.type === 'BreakStatement' ? 'break' : 'next';
      case 'LabeledStatement': return this.exec(n.body, env);
      default: return undefined;
    }
  }

  /** How a function that decides ended: see `verdict` in access.js. */
  decide(fn, args, self, more) {
    return this.watch({ returns: [], ...more }, (t) => {
      let v;
      fn.last = [];
      try { v = this.call(fn, args, self); } finally { t.returns = fn.last; }
      if (!t.returns.length) t.returns = [{ v, sure: true }];
      return v;
    });
  }
  native(run) { return new Native(run); }
}
