/** What comes into the server with each request, what goes back, and what the server sends to others on the way. */
import { each, keyName } from './names.js';
import { Call, Cls, Ext, Fn, Inst, Obj, U, raw, statusOf, truth } from './run.js';
import { Shapes } from './shapes.js';

const last = (s) => s.slice(s.lastIndexOf('.') + 1);
/** Packages that carry data out of the process, and where to. */
const OUT = [
  ['db', /^(typeorm|@nestjs\/typeorm|@prisma\/.*|\.prisma\/.*|mongoose|@nestjs\/mongoose|sequelize.*|@mikro-orm\/.*|drizzle-orm|kysely|knex|objection|pg|postgres|mysql2?|mongodb|better-sqlite3|mssql|oracledb)$/],
  ['login', /^(auth0|@clerk\/.*|openid-client|google-auth-library|apple-signin-auth|jwks-rsa|nest-keycloak-connect|keycloak.*)$/],
  ['monitor', /^(@sentry\/.*|posthog-node|newrelic|dd-trace|@datadog\/.*|hot-shots|mixpanel|@segment\/.*|analytics-node|@launchdarkly\/.*|@opentelemetry\/exporter.*)$/],
  ['search', /^(@elastic\/.*|@nestjs\/elasticsearch|@opensearch-project\/.*|algoliasearch|@algolia\/.*|meilisearch|nestjs-meilisearch|typesense)$/],
  ['chat', /^(@slack\/.*|telegraf|nestjs-telegraf|node-telegram-bot-api|grammy|discord\.js|twitter-api-v2|whatsapp-.*|@whiskeysockets\/.*)$/],
  ['crm', /^(@hubspot\/.*|jsforce|@notionhq\/.*|@shopify\/.*|svix)$/],
  ['http', /^(axios|cross-fetch|@nestjs\/axios|node-fetch|got|undici|superagent|ky|request|needle|https?|http2|graphql-request|soap|@grpc\/.*)$/],
  ['cache', /^(ioredis|redis|@nestjs\/cache-manager|cache-manager|@keyv\/.*|keyv|memcached|@liaoliaots\/nestjs-redis|@nestjs-modules\/ioredis)$/],
  ['queue', /^(bull|bullmq|@nestjs\/bull(mq)?|amqplib|kafkajs|@nestjs\/microservices|nats|mqtt|@golevelup\/nestjs-rabbitmq|@aws-sdk\/client-(sqs|sns)|pg-boss|agenda)$/],
  ['mail', /^(nodemailer|@nestjs-modules\/mailer|resend|@sendgrid\/.*|postmark|mailgun.*|@aws-sdk\/client-ses.*|@getbrevo\/.*)$/],
  ['files', /^(@aws-sdk\/(client-s3|lib-storage|s3-request-presigner)|minio|nestjs-minio.*|@google-cloud\/storage|@azure\/storage-blob|cloudinary|@supabase\/storage-js)$/],
  ['push', /^(firebase-admin.*|node-apn|@parse\/node-apn|apns2|expo-server-sdk|web-push|onesignal-node|@onesignal\/.*)$/],
  ['sms', /^(twilio|@vonage\/.*|messagebird|@nestjs-twilio|nestjs-twilio)$/],
  ['pay', /^(stripe|@paypal\/.*|square|razorpay|moyasar|@mollie\/.*|braintree)$/],
  ['ai', /^(openai|@anthropic-ai\/.*|@google\/gen.*|ai|@ai-sdk\/.*|langchain|@langchain\/.*|cohere-ai|replicate)$/],
  ['ldap', /^(ldapjs|ldapts|activedirectory2?)$/],
  ['cloud', /^(@aws-sdk\/.*|aws-sdk|@google-cloud\/.*|@azure\/.*|@supabase\/.*|@octokit\/.*|googleapis|@googleapis\/.*|cloudflare|octokit|@gitbeaker\/.*)$/],
  ['disk', /^(fs|fs\/promises|fs-extra)$/], ['shell', /^(child_process|execa|shelljs|cross-spawn)$/], ['event', /^(@nestjs\/event-emitter|eventemitter2|@nestjs\/cqrs)$/],
];
const where = (pkg, n) => (pkg === 'global' ? (n === 'fetch' ? 'http' : null) : OUT.find(([, re]) => re.test(pkg.replace(/^node:/, '')))?.[0] || null);
const IDLE = /^(create|merge|createQueryBuilder|getRepository|getMetadata|escape|on|once|off|connect|disconnect|quit|\$?on|join|resolve|createClient|createTransport|defaults|getId|hasId|isValid|Types|sync|existsSync|createHash|setex?Options|model|schema)$/;
// Done with the result, or before anything is sent.
const LOCALLY = /^(toLowerCase|toUpperCase|toString|toHexString|trim|slice|split|map|filter|forEach|includes|replace|startsWith|endsWith|then|catch|finally|getQueueToken|getModelToken|getRepositoryToken|serverMetadata|jsonSchema|tool|object|close|destroy|fromNodeProviderChain|addRelativeTo|captureConsoleIntegration)$/;
const HELPER = /^@ai-sdk\/provider(-utils)?$|^@aws-sdk\/(credential-provider|util-|types|middleware)/;
const VERB = [['delete', /(delete|remove|destroy|unlink|rm|del|flush|purge|soft\w*)/i], ['write', /(save|insert|create|update|upsert|write|put|upload|set|add|push|publish|emit|send|post|patch|increment|decrement|restore|execute|append|mkdir|copy|rename)/i], ['read', /./]];
const verbOf = (n) => VERB.find(([, re]) => re.test(last(n)))[0];
/** Values that came with the request, wherever they are inside what is sent. */
const taken = (v, out = new Set(), d = 0) => { if (d > 5) return out; if (v instanceof U) { if (v.path?.startsWith('req.')) out.add(v.path.slice(4)); v.alts?.forEach((x) => taken(x, out, d + 1)); } else if (Array.isArray(v)) v.slice(0, 40).forEach((x) => taken(x, out, d + 1)); else if (v instanceof Obj) [...v.props.values()].slice(0, 60).forEach((x) => taken(x, out, d + 1)); else if (v instanceof Call) v.args.forEach((x) => taken(x, out, d + 1)); return out; };
const clean = (s) => s.replace(/(\w+:\/\/)[^/@\s]*:[^/@\s]*@/, '$1…@').slice(0, 200);
const addressOf = (v) => { const r = raw(v); return typeof r === 'string' ? clean(r) : v instanceof U ? clean(v.text || (v.path ? `{${v.path.replace(/^((req|env|config)\.|~\.?)/, '')}}` : '')) || undefined : v instanceof Obj ? [v.get('baseURL'), v.get('url')].map(addressOf).filter(Boolean).join('') || undefined : undefined; };

const bare = (n) => (n || '').replace(/<.*>$/, '');

export class Flow {
  constructor(tools) { Object.assign(this, tools); this.shapes = new Shapes(tools); this.walked = new Map(); this.wraps = new Map(); }

  /** Everything a function (and what it calls) sends out, throws and sets on the answer. */
  walk(owner, fn, args, key = fn) {
    if (this.walked.has(key)) return this.walked.get(key);
    const { run } = this, o = run.made.get(owner) || new Inst(owner, null), f = run.get(o, keyName(fn.key));
    const t = f instanceof Fn ? run.decide(f, args, o, { max: 9000 }) : { events: [], throws: [], returns: [] };
    const out = this.rowsOf(t.events);
    const res = t.events.filter((e) => e.t === 'res'), cookies = [], headers = [];
    let status, redirect;
    for (const e of res) {
      const at = { p: this.code[e.i], l: e.l }, name = addressOf(e.args[0]) || '…';
      if (/^(cookie|setCookie|clearCookie)$/.test(e.k)) { const o2 = e.args.find((x) => x instanceof Obj), flag = (k) => (o2 ? (o2.props.has(k) ? truth(o2.get(k)) : o2.open ? null : false) : e.args.length > 2 && !(e.args[2] === undefined) ? null : false); cookies.push({ n: name, clear: e.k === 'clearCookie' || undefined, httpOnly: flag('httpOnly'), secure: flag('secure'), sameSite: o2 && o2.get('sameSite') !== undefined ? this.show(o2.get('sameSite')) : undefined, ...at }); } else if (/^(set|header|setHeader|append|type|contentType)$/.test(e.k)) { for (const [k, v] of e.args[0] instanceof Obj ? e.args[0].props : [[/type/i.test(e.k) && e.k !== 'set' ? 'Content-Type' : name, /type/i.test(e.k) ? e.args[0] : e.args[1]]]) headers.push({ n: String(k), v: addressOf(v), ...at }); } else if (/^(status|code|sendStatus)$/.test(e.k)) { const s = statusOf(e.args[0]); if (s && s < 400) status ??= s; } else if (e.k === 'redirect') { const to = e.args.at(-1); redirect = { to: addressOf(to), ...at, ...(to instanceof U && /^req\.(query|body|params)/.test(to.path) && !/^(\/[^/{]|https?:\/\/[^{])/.test(to.text || '') ? { risk: true } : {}) }; } else if (/^(sendFile|download)$/.test(e.k)) headers.push({ n: 'file', v: addressOf(e.args[0]), ...at });
    }
    const errors = [];
    for (const x of t.throws) if (x.n !== 'redirect' && !(x.status && x.status < 400)) { const row = { n: x.n, status: x.status, msg: x.msg, p: this.code[x.i], l: x.l }; if (!errors.some((y) => y.n === row.n && y.msg === row.msg && y.l === row.l && y.p === row.p)) errors.push(row); }
    const read = t.events.filter((e) => e.t === 'read').map((e) => e.path), w = { out, cookies, headers, status, redirect, errors, read: [...new Set(read)], cut: t.cut || undefined };
    this.walked.set(key, w);
    return w;
  }

  /** What left the process, one row for each place and address. */
  rowsOf(events) {
    const out = [], seen = new Set();
    for (const e of events) { const row = e.t === 'call' ? this.row(e) : null, id = row && `${row.n} ${row.to || ''} ${row.p}:${row.l}`; if (row && !seen.has(id)) { seen.add(id); out.push(row); } }
    return out;
  }
  row(e) {
    const kind = where(e.pkg, e.n), n = last(e.n);
    if (!kind || (IDLE.test(n) && !(n === 'create' && !/^(db|http|cache)$/.test(kind))) || (kind === 'http' && /^(cancel|json|text|abort|blob|arrayBuffer|createServer|setGlobalDispatcher|use|isAxiosError|addHeader)$/.test(n)) || LOCALLY.test(n) || HELPER.test(e.pkg) || /^[A-Z]/.test(n) || (kind === 'queue' && /Pattern$/.test(n))) return null;
    const row = { kind, pkg: e.pkg, n: e.n.replace(/^default\./, '').replace(/^(default|)$/, e.pkg), verb: kind === 'http' && /^(get|head)$/i.test(n) ? 'read' : verbOf(e.n), p: this.code[e.i], l: e.l, ...(e.from ? { from: { p: this.code[e.from.i], l: e.from.l } } : {}), ...(e.maybe ? { maybe: 1 } : {}) };
    const model = /(?:^|\.)PrismaClient\.(\w+)\.\w+$/.exec(e.n)?.[1], keeps = model || e.of?.keeps?.name;
    if (keeps) row.what = (model && this.shapes.get(this.shapes.model(model) ?? -1)?.name) || keeps;
    const a0 = e.args?.[0];
    if (/^send$/.test(n) && a0 instanceof Call && /Command$/.test(a0.name)) { row.what = last(a0.name).replace(/Command$/, ''); row.verb = verbOf(row.what); if (a0.args[0] instanceof Obj) row.sends = [...a0.args[0].props.keys()].slice(0, 20); }
    if (kind === 'db' && typeof raw(a0) === 'string') { if (/(from|table|into|using)$/i.test(n)) row.what = raw(a0).slice(0, 60); else if (/^(query|execute|raw|\$\w+Unsafe)$/.test(n)) row.to = raw(a0).replace(/\s+/g, ' ').slice(0, 120); }
    if (/(^|\.)fetch$/.test(e.n) || (/^(node-fetch|cross-fetch|undici)$/.test(e.pkg) && /^(default)?$/.test(e.n))) { // its second argument is how to send, and only `body` is what is sent
      const o2 = e.args?.[1], how = o2 instanceof Obj ? raw(o2.get('method')) : 'GET', b = o2 instanceof Obj ? o2.get('body') : undefined;
      row.to = addressOf(a0); row.verb = typeof how === 'string' && !/^(get|head)$/i.test(how) ? (/^delete$/i.test(how) ? 'delete' : 'write') : 'read';
      if (b instanceof Obj) row.sends = [...b.props.keys()].slice(0, 20);
    } else if (kind === 'http') { row.to = addressOf(a0); const body = e.args?.find((x, k) => k > 0 && x instanceof Obj); if (body) row.sends = [...body.props.keys()].slice(0, 20); if (a0 instanceof Obj && a0.get('data') instanceof Obj) row.sends = [...a0.get('data').props.keys()].slice(0, 20); } else if (kind !== 'db' && typeof raw(a0) === 'string') row.to = clean(raw(a0)); else if (a0 instanceof Obj && kind !== 'db') row.sends = [...a0.props.keys()].slice(0, 20);
    const from = [...new Set((e.args || []).flatMap((x) => [...taken(x)]))];
    if (from.length) row.takes = from.slice(0, 20);
    // Where the request decides the address, the command or the query itself, and not only a value in it.
    const lead = a0 instanceof U ? a0 : a0 instanceof Obj ? a0.get('url') : null, own = lead instanceof U && lead.path?.startsWith('req.');
    if (own && kind === 'http' && !/^(https?:\/\/[^{]|\{(?!(query|body|params|headers)\b)[^}]*\}\/)/.test(lead.text || '')) row.risk = 'ssrf';
    else if (own && kind === 'shell') row.risk = 'command';
    else if (own && kind === 'db' && lead.text && /^(query|\$queryRawUnsafe|\$executeRawUnsafe|raw|execute)$/.test(n)) row.risk = 'sql';
    else if (own && kind === 'disk') row.risk = 'path';
    if (!/^(disk|shell|event)$/.test(kind)) this.services?.of(e, row);
    return row;
  }

  /** An interceptor that puts the answer in an envelope: `map((data) => ({ data, ok: true }))`. */
  wrap(v) {
    const c = v instanceof Inst ? v.cls : v;
    if (!(c instanceof Cls)) return null;
    if (this.wraps.has(c)) return this.wraps.get(c);
    let out = null;
    const f = this.run.get(this.run.made.get(c) || new Inst(c, null), 'intercept');
    if (f instanceof Fn) each(f.node.body, (n) => {
      if (n.type !== 'CallExpression' || n.callee.name !== 'map' || !/Function/.test(n.arguments[0]?.type || '')) return;
      const g = n.arguments[0], arg = g.params[0]?.name;
      let body = g.body;
      if (body.type === 'BlockStatement') { let last2 = null; each(body, (x) => { if (x.type === 'ReturnStatement') last2 = x.argument; }); body = last2; }
      while (body?.type === 'TSAsExpression' || body?.type === 'TSSatisfiesExpression') body = body.expression;
      if (body?.type === 'ObjectExpression') out = { by: this.nameOf(v), ...this.at(v), fields: body.properties.map((p) => (p.type === 'SpreadElement' ? { n: '…', data: p.argument.name === arg } : { n: keyName(p.key), data: this.uses(p.value, arg) })).filter((x) => x.n) };
      else if (body && body.name !== arg) out = { by: this.nameOf(v), ...this.at(v), changes: true };
    });
    this.wraps.set(c, out);
    return out;
  }
  uses(n, name) { let yes = false; each(n, (x) => { if (x.type === 'Identifier' && x.name === name) yes = true; }); return yes; }

  /** Options of the pipe that checks the body, when there is one on the way. */
  checker(r) {
    for (const s of r.steps) {
      if (s.kind !== 'pipe') continue;
      const c = this.checks(s.v);
      if (c) return { by: s.n, at: s.at, set: s.set, ...c };
    }
    return null;
  }
  checks(v) {
    let args = v instanceof Call || v instanceof Inst ? v.args || [] : [], name = v instanceof Call || v instanceof Ext ? last(v.name) : '', pkg = v?.pkg;
    if (v instanceof Cls || v instanceof Inst) { const c = v instanceof Inst ? v.cls : v, b = this.run.line(c).at(-1); if (b instanceof Cls) return this.run.get(new Inst(c, null), 'transform') instanceof Fn && /valid|zod|joi|schema/i.test(c.name || '') ? { own: true } : null; name = last(b?.name || ''); pkg = b?.pkg; args = this.run.build(new Inst(c, v.args || null)).superArgs || []; }
    if (/^(Zod|StandardSchema)\w*Pipe$/.test(name)) return { zod: true, whitelist: true, schema: args[0] };
    if (name !== 'ValidationPipe') return null;
    const o = args[0] instanceof Obj ? args[0] : null, on = (k) => o ? truth(o.get(k)) === true : false;
    return { whitelist: on('whitelist'), forbid: on('forbidNonWhitelisted'), transform: on('transform'), skipMissing: on('skipMissingProperties') || undefined, status: o && statusOf(o.get('errorHttpStatusCode')), open: o?.open || (args[0] instanceof U) || undefined };
  }

  describe(r) {
    const { owner, fn, leaves } = r, env = this.run.env(owner.i, owner.env), find = (n, pkg = /^@nestjs\/common$/) => leaves.find((x) => x.n === n && pkg.test(x.pkg || '')), inn = { params: [], query: [], headers: [], cookies: [], files: [], other: [] }, args = [];
    const check = this.checker(r), checked = [];
    let manual = false;
    for (const p of fn.value.params) {
      const q = p.type === 'AssignmentPattern' ? p.left : p, leaf = this.leavesOf(p.decorators?.length ? p.decorators : q.decorators || [], env, owner.i)[0], t = this.shapes.type(q.typeAnnotation, owner.i);
      const a = leaf?.args || [], key = typeof raw(a[0]) === 'string' ? raw(a[0]) : a[0] instanceof Obj && typeof raw(a[0].get('name')) === 'string' ? raw(a[0].get('name')) : undefined, pipes = a.slice(key === undefined && !(a[0] instanceof Obj && leaf.n === 'Res') ? 0 : 1).filter((x) => x instanceof Cls || x instanceof Inst || x instanceof Ext || x instanceof Call);
      const own = pipes.map((x) => this.checks(x)).find(Boolean), item = { n: key ?? q.name ?? '…', as: q.name, t, ...(p.type === 'AssignmentPattern' || q.optional || pipes.some((x) => /DefaultValue|Optional/.test(x.name || '')) ? { opt: true } : {}), ...(pipes.length ? { pipes: pipes.map((x) => this.nameOf(x).replace(/\(\)$/, '')) } : {}), l: this.names.open(owner.i).line(p.start), ...this.mark(key ?? q.name) };
      if (own) checked.push(own);
      const base = leaf?.factory ? null : leaf?.n, common = /^@nestjs\/(common|graphql|microservices|websockets)$/.test(leaf?.pkg || '');
      if (common && base === 'Param') { inn.params.push(key ? item : { ...item, all: true }); args.push(new U(key ? `req.params.${key}` : 'req.params')); }
      else if (common && base === 'Query') { inn.query.push(key ? item : { ...item, all: true }); args.push(new U(key ? `req.query.${key}` : 'req.query')); }
      else if (common && base === 'Headers') { inn.headers.push(key ? { ...item, n: key.toLowerCase() } : { ...item, all: true }); args.push(new U(key ? `req.headers.${key.toLowerCase()}` : 'req.headers')); }
      else if (common && /^(Body|MessageBody|Payload|Args|RawBody)$/.test(base)) { if (key) (inn.bodyParts ||= []).push(item); else inn.body = { ...item, check: own || undefined }; args.push(new U(key ? `req.body.${key}` : 'req.body')); }
      else if (common && /^UploadedFiles?$/.test(base)) { inn.files.push({ ...item, many: base === 'UploadedFiles' || undefined }); args.push(new U('req.file')); }
      else if (common && /^(Req|Request)$/.test(base)) { inn.whole = true; args.push(new U('req')); }
      else if (common && /^(Res|Response|Next)$/.test(base)) { if (base !== 'Next' && !(a[0] instanceof Obj && truth(a[0].get('passthrough')) === true)) manual = true; args.push(new U(base === 'Next' ? '' : 'res')); }
      else if (leaf) { const s = r.params?.find((x) => x.n === q.name)?.read || []; inn.other.push({ ...item, by: leaf.top?.n || leaf.n, read: s.length ? s : undefined }); args.push(new U(s[0] ? `req.${s[0]}` : 'req.user')); }
      else args.push(new U(''));
    }
    const named = new Set(inn.params.map((x) => x.n)), whole = inn.params.some((x) => x.all) || inn.whole;
    for (const m of r.kind === 'http' ? r.path.matchAll(/:(\w+)/g) : []) if (!named.has(m[1])) inn.params.push({ n: m[1], t: { s: 'string' }, ...(whole ? {} : { idle: true }) });
    for (const x of leaves) if (/^(FileInterceptor|FilesInterceptor|FileFieldsInterceptor|AnyFilesInterceptor)$/.test(x.n || '')) inn.upload = this.upload(x); else if (x.n === 'UseInterceptors') for (const v of x.args.flat()) if (v instanceof Call && /File(s|Fields)?Interceptor$/.test(v.name)) inn.upload = this.upload(v);
    inn.check = inn.body?.check || checked[0] || (check && { ...check }) || null;
    if (inn.check?.schema) { const z = this.shapes.zod(inn.check.schema); if (z.ref !== undefined && inn.body && (inn.body.t.ref === undefined || !this.shapes.get(inn.body.t.ref).fields.some((f) => f.checked))) inn.body.t = { ...z, s: inn.body.t.s || z.s }; }
    if (inn.check) delete inn.check.schema;
    if (inn.body) delete inn.body.check;

    /* what the function does with it */
    const w = this.walk(owner, fn, args, fn);
    for (const x of w.read) { const m = /^(headers|cookies|query|body)\.([\w-]+)/.exec(x); if (!m) continue; const list = m[1] === 'body' ? null : inn[m[1]]; if (list && !list.some((y) => y.n === m[2] || y.all)) list.push({ n: m[2], t: { s: 'string' }, via: 'code' }); }
    for (const s of r.steps) if ((s.kind === 'guard' || s.kind === 'middleware') && s.act !== 'skipped' && s.act !== 'idle') for (const x of s.read || []) { const h = x === 'Authorization' ? ['headers', 'authorization'] : /^(headers|cookies|query)\.([^.]+)/.exec(x)?.slice(1); if (h && !inn[h[0]].some((y) => y.n === h[1])) inn[h[0]].push({ n: h[1], t: { s: 'string' }, via: s.n }); }

    /* what goes back */
    const c = { i: owner.i, cls: r.cls }, said = this.shapes.type(fn.value.returnType, owner.i), did = this.shapes.returns(fn.value, c), docs = leaves.filter((x) => /^Api(\w*)Response$/.test(x.n || '') && x.pkg === '@nestjs/swagger').map((x) => { const o = x.args.find((v) => v instanceof Obj), ty = o?.get('type'), one = Array.isArray(ty) ? ty[0] : ty instanceof Fn ? this.run.value(() => this.run.call(ty, [])) : ty; return { status: statusOf(o?.get('status')) ?? DOC[x.n], d: typeof raw(o?.get('description')) === 'string' ? raw(o.get('description')).slice(0, 160) : undefined, ref: one instanceof Cls ? this.shapes.cls(one) : undefined, list: Array.isArray(ty) || raw(o?.get('isArray')) === true || undefined, name: one instanceof Cls ? one.name : undefined }; });
    const good = docs.find((d) => d.ref !== undefined && (!d.status || d.status < 400)), solid = (x) => x.ref !== undefined || (x.s && !/^(any|unknown|object|void)$/.test(x.s));
    const type = solid(said) ? { ...said, how: 'said' } : solid(did) ? { ...did, how: 'did' } : good ? { s: good.name + (good.list ? '[]' : ''), ref: good.ref, list: good.list, how: 'docs' } : { s: said.s || did.s || '', how: 'none' };
    const pass = r.steps.filter((s) => s.kind === 'interceptor'), plain = pass.find((s) => /ClassSerializer|ZodSerializer/.test(s.n) || (s.v instanceof Cls && this.run.line(s.v).some((x) => /ClassSerializerInterceptor$/.test(x?.name || '')))), wraps = pass.map((s) => this.wrap(s.v)).filter(Boolean), ser = leaves.find((x) => x.n === 'SerializeOptions')?.args[0], strict = ser instanceof Obj && (raw(ser.get('excludeExtraneousValues')) === true || raw(ser.get('strategy')) === 'excludeAll');
    // In GraphQL the schema decides, and the schema is what the decorator names.
    if (r.kind === 'graphql') { const f = leaves.find((x) => /^(Query|Mutation|Subscription)$/.test(x.n || ''))?.args[0], v = f instanceof Fn ? this.run.value(() => this.run.call(f, [])) : undefined, one = Array.isArray(v) ? v[0] : v; if (one instanceof Cls) Object.assign(type, { s: one.name + (Array.isArray(v) ? '[]' : ''), ref: this.shapes.cls(one), list: Array.isArray(v) || undefined, how: 'said' }); }
    // A type is only a promise. What is really handed back can hold more than it names.
    const [a, b] = [did, type].map((x) => x.ref !== undefined && this.shapes.get(x.ref)), real = r.kind !== 'graphql' && a && a !== b && !(b && a.p === b.p && a.l === b.l && bare(a.name) === bare(b.name)) ? { ...did } : undefined;
    const http = find('HttpCode'), redirect = find('Redirect');
    const outn = { graphql: r.kind === 'graphql' || undefined, status: r.kind !== 'http' ? undefined : w.redirect && manual ? 302 : w.status ?? (http ? statusOf(http.args[0]) : redirect ? statusOf(redirect.args[1]) ?? 302 : r.method === 'POST' ? 201 : 200), type, real, live: did.live || undefined, plain: did.plain || undefined, manual: manual || undefined, serial: plain ? plain.n : undefined, strict: strict || undefined, wraps: wraps.length ? wraps : undefined, stream: find('Sse') ? true : undefined, view: find('Render') ? String(raw(find('Render').args[0])) : undefined,
      headers: [...leaves.filter((x) => x.n === 'Header' && x.pkg === '@nestjs/common').map((x) => ({ n: String(raw(x.args[0])), v: addressOf(x.args[1]), p: this.code[x.top.i], l: x.top.l })), ...w.headers], cookies: w.cookies, redirect: w.redirect || (redirect ? { to: addressOf(redirect.args[0]) } : undefined), to: w.out, docs: docs.length ? docs.map(({ ref, ...d }) => d) : undefined, cut: w.cut };
    const errors = [];
    for (const s of r.steps) if ((s.kind === 'guard' || s.kind === 'middleware') && ['checks', 'denies'].includes(s.act)) for (const f of s.faults || []) errors.push({ ...f, from: s.n });
    if ((inn.body || inn.query.some((x) => x.t.ref !== undefined)) && inn.check) errors.push({ n: 'BadRequestException', status: inn.check.status || 400, from: inn.check.by || 'ValidationPipe', auto: 'fields' });
    for (const x of [...inn.params, ...inn.query]) for (const p of x.pipes || []) if (/^Parse/.test(p)) errors.push({ n: 'BadRequestException', status: 400, from: p, auto: x.n });
    errors.push(...w.errors.map((x) => ({ ...x, from: r.name })));
    outn.errors = errors.filter((x, k) => errors.findIndex((y) => y.n === x.n && y.msg === x.msg && y.from === x.from && y.l === x.l) === k).sort((a, b) => (a.status || 599) - (b.status || 599)).slice(0, 40);
    return { in: inn, out: outn };
  }
  upload(v) {
    const n = last(v.name || v.full || ''), a = v.args, o = a.find((x) => x instanceof Obj), lim = o?.get('limits');
    return { by: n, field: typeof raw(a[0]) === 'string' ? raw(a[0]) : undefined, max: typeof raw(a[1]) === 'number' ? raw(a[1]) : undefined, size: lim instanceof Obj && lim.props.has('fileSize') ? addressOf(lim.get('fileSize')) || String(raw(lim.get('fileSize')) ?? '…') : undefined, filter: o?.props.has('fileFilter') || undefined, unknown: a.some((x) => x instanceof U) || o?.open || undefined };
  }
  /** Is this field in the JSON that leaves? */
  leaves(f, out) {
    if (out.graphql) return Boolean(f.gql);
    if (f.hide === 'select' && !out.plain) return false;
    if (f.hide === 'exclude') return !(out.serial && !(out.plain && !out.live));
    return !(out.strict && out.serial && !f.expose);
  }
  /** Code that talks to others but is not reached from a route: helpers, start-up, libraries of the project. */
  sweep(list) {
    const { run, names } = this, seen = [];
    for (const i of list) {
      const f = names.open(i);
      if (!f) continue;
      const top = run.watch({ max: 6000 }, () => { const env = run.env(i); for (const n of f.body) if (n.type === 'ExpressionStatement') run.branch(() => run.exec(n, env)); });
      seen.push(...this.rowsOf(top.events));
      for (const d of new Set(f.decls.values())) {
        if (d.type === 'ClassDeclaration') { const c = run.place({ i, node: d }); if (c instanceof Cls) for (const m of d.body.body) if (m.type === 'MethodDefinition' && m.kind === 'method' && keyName(m.key) && !m.static) seen.push(...this.walk(c, m, m.value.params.map((p) => new U(`~${(p.left || p).name || ''}`)), m).out); } else if (/^(FunctionDeclaration|VariableDeclarator)$/.test(d.type)) { const v = run.place({ i, node: d }); if (v instanceof Fn && d.type === 'FunctionDeclaration' || (v instanceof Fn && /Function/.test(d.init?.type || ''))) seen.push(...this.rowsOf(run.decide(v, v.node.params.map((p) => new U(`~${(p.left || p).name || ''}`)), undefined, { max: 6000 }).events)); }
      }
    }
    return seen;
  }
  /** Work that starts by itself: a clock, a queue, an event. */
  jobs(all) {
    const list = [];
    for (const { c } of all) {
      const top = this.classLeaves(c), queue = top.find((x) => x.n === 'Processor' && /bull/.test(x.pkg || ''));
      for (const m of c.node.body.body) {
        if (m.type !== 'MethodDefinition' || m.kind !== 'method') continue;
        const n = keyName(m.key), hit = m.decorators?.length ? this.methodLeaves(c, m).find((x) => /^(Cron|Interval|Timeout|OnEvent|Process|RabbitSubscribe|RabbitRPC|SqsMessageHandler|OnQueueFailed)$/.test(x.n || '')) : null;
        if (!hit && !(queue && n === 'process')) continue;
        const w = this.walk(c, m, m.value.params.map(() => new U('')), m);
        list.push({ name: `${c.name}.${n}`, on: hit ? hit.n : 'Process', when: hit ? hit.args.map((x) => addressOf(x) || this.show(x)).filter((x) => typeof x !== 'object').slice(0, 2).join(', ') || undefined : addressOf(queue.args[0]), p: this.code[c.i], l: this.names.open(c.i).line(m.key.start), out: w.out });
      }
    }
    return list;
  }
}
const DOC = { ApiOkResponse: 200, ApiCreatedResponse: 201, ApiAcceptedResponse: 202, ApiNoContentResponse: 204, ApiBadRequestResponse: 400, ApiUnauthorizedResponse: 401, ApiForbiddenResponse: 403, ApiNotFoundResponse: 404, ApiConflictResponse: 409, ApiUnprocessableEntityResponse: 422, ApiTooManyRequestsResponse: 429, ApiInternalServerErrorResponse: 500 };
