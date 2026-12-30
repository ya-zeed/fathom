/** Who the server talks to: every outside service by name, where its address comes from, which keys it needs and what it is sent. */
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { Call, Cls, Ext, Fn, Inst, Obj, U, raw } from './run.js';
import { kindOfField } from './shapes.js';

const last = (s) => s.slice(s.lastIndexOf('.') + 1);
/** [name, what it is for, its addresses, its packages] */
const KNOWN = [
  ['Stripe', 'pay', /(^|\.)stripe\.com$/, /^stripe$/], ['PayPal', 'pay', /(^|\.)paypal\.com$/, /^@paypal\//], ['Moyasar', 'pay', /(^|\.)moyasar\.com$/, /^moyasar$/], ['Tap', 'pay', /(^|\.)tap\.company$/], ['HyperPay', 'pay', /(^|\.)(oppwa|hyperpay)\.com$/], ['PayTabs', 'pay', /(^|\.)paytabs\.(com|sa)$/], ['Checkout.com', 'pay', /(^|\.)checkout\.com$/, /^checkout-sdk-node$/], ['MyFatoorah', 'pay', /(^|\.)myfatoorah\.com$/], ['Tabby', 'pay', /(^|\.)tabby\.(ai|sa)$/], ['Tamara', 'pay', /(^|\.)tamara\.co$/], ['Geidea', 'pay', /(^|\.)geidea\.net$/], ['Razorpay', 'pay', /(^|\.)razorpay\.com$/, /^razorpay$/], ['Mollie', 'pay', /(^|\.)mollie\.com$/, /^@mollie\//],
  ['ZATCA', 'gov', /(^|\.)zatca\.gov\.sa$/], ['Nafath', 'gov', /(^|\.)(nafath|iam)\.sa$|nafath/], ['Elm', 'gov', /(^|\.)elm\.sa$/], ['Absher', 'gov', /(^|\.)absher\.sa$/], ['Wathq', 'gov', /(^|\.)wathq\.sa$/], ['Balady', 'gov', /(^|\.)balady\.gov\.sa$/],
  ['Unifonic', 'sms', /(^|\.)unifonic\.com$/], ['Taqnyat', 'sms', /(^|\.)taqnyat\.sa$/], ['Msegat', 'sms', /(^|\.)msegat\.com$/], ['4jawaly', 'sms', /(^|\.)4jawaly\.(com|net)$/], ['Twilio', 'sms', /(^|\.)twilio\.com$/, /^(twilio|nestjs-twilio)$/], ['Vonage', 'sms', /(^|\.)(vonage|nexmo)\.com$/, /^@vonage\//],
  ['Meta (Facebook, WhatsApp)', 'chat', /(^|\.)(graph\.facebook|whatsapp|instagram)\.com$/, /^(whatsapp-|@whiskeysockets\/)/], ['Telegram', 'chat', /(^|\.)telegram\.org$/, /^(telegraf|node-telegram-bot-api|grammy|nestjs-telegraf)$/], ['Slack', 'chat', /(^|\.)slack\.com$/, /^@slack\//], ['Discord', 'chat', /(^|\.)discord(app)?\.com$/, /^discord\.js$/], ['Microsoft Teams', 'chat', /(^|\.)(webhook\.office|botframework)\.com$/],
  ['OpenAI', 'ai', /(^|\.)openai\.com$/, /^(openai|@ai-sdk\/openai)$/], ['Anthropic (Claude)', 'ai', /(^|\.)anthropic\.com$/, /^@(anthropic-ai|ai-sdk\/anthropic)/], ['Google Gemini', 'ai', /generativelanguage\.googleapis\.com$/, /^@(google\/gen|ai-sdk\/google)/], ['OpenRouter', 'ai', /(^|\.)openrouter\.ai$/, /^@openrouter\//], ['Groq', 'ai', /(^|\.)groq\.com$/, /^(groq-sdk|@ai-sdk\/groq)$/], ['Hugging Face', 'ai', /(^|\.)huggingface\.co$/, /^@huggingface\//],
  ['Google Maps', 'map', /(^|\.)(maps\.googleapis|maps\.google)\.com$/, /^@googlemaps\//], ['Mapbox', 'map', /(^|\.)mapbox\.com$/, /^@mapbox\//],
  ['Firebase', 'push', /(^|\.)(fcm\.googleapis|firebaseio|firebaseapp)\.com$/, /^firebase-admin/], ['Apple Push (APNs)', 'push', /push\.apple\.com$/, /^(node-apn|@parse\/node-apn|apns2)$/], ['Expo Push', 'push', /(^|\.)exp\.host$/, /^expo-server-sdk$/], ['OneSignal', 'push', /(^|\.)onesignal\.com$/, /^(@onesignal\/|onesignal-node)/], ['Apple', 'login', /(^|\.)apple\.com$/, /^(apple-signin-auth|passport-apple)/],
  ['Google', 'cloud', /(^|\.)(googleapis|google)\.com$/, /^(googleapis|google-auth-library|@googleapis\/|passport-google)/], ['Google Cloud Storage', 'files', /(^|\.)storage\.googleapis\.com$/, /^@google-cloud\/storage$/], ['Google Cloud', 'cloud', null, /^@google-cloud\//],
  ['Amazon S3', 'files', /(^|\.)s3[.-].*amazonaws\.com$|(^|\.)s3\.amazonaws\.com$/, /^(@aws-sdk\/(client-s3|lib-storage|s3-request-presigner|s3-presigned-post))$/], ['Amazon SES', 'mail', /(^|\.)email[.-].*amazonaws\.com$/, /^@aws-sdk\/client-ses/], ['Amazon SQS', 'queue', /(^|\.)sqs\..*amazonaws\.com$/, /^@aws-sdk\/client-sqs$/], ['Amazon SNS', 'queue', null, /^@aws-sdk\/client-sns$/], ['Amazon Lambda', 'cloud', null, /^@aws-sdk\/client-lambda$/], ['AWS', 'cloud', /(^|\.)amazonaws\.com$/, /^(@aws-sdk\/|aws-sdk$)/],
  ['Microsoft Azure', 'cloud', /(^|\.)(azure|windows)\.(com|net)$/, /^@azure\//], ['Microsoft', 'cloud', /(^|\.)(graph\.microsoft|microsoftonline|microsoft|outlook\.office|office)\.com$/, /^(@microsoft\/|passport-(azure|microsoft))/], ['Cloudflare', 'cloud', /(^|\.)(cloudflare\.com|cloudflarestorage\.com)$/, /^cloudflare$/], ['Supabase', 'cloud', /(^|\.)supabase\.co$/, /^@supabase\//], ['Cloudinary', 'files', /(^|\.)cloudinary\.com$/, /^cloudinary$/],
  ['OpenID Connect', 'login', null, /^(openid-client|passport-openidconnect|jwks-rsa)$/], ['SAML', 'login', null, /saml/], ['Vercel AI SDK', 'ai', null, /^ai$/], ['Mistral', 'ai', /(^|\.)mistral\.ai$/, /^(@mistralai\/|@ai-sdk\/mistral$)/], ['xAI', 'ai', /(^|\.)x\.ai$/, /^@ai-sdk\/xai$/], ['Amazon Bedrock', 'ai', null, /bedrock/], ['Web Push', 'push', null, /^web-push$/], ['CoinGecko', 'http', /(^|\.)coingecko\.com$/],
  ['SendGrid', 'mail', /(^|\.)sendgrid\.(com|net)$/, /^@sendgrid\//], ['Resend', 'mail', /(^|\.)resend\.com$/, /^resend$/], ['Mailgun', 'mail', /(^|\.)mailgun\.(net|org)$/, /^mailgun/], ['Postmark', 'mail', /(^|\.)postmarkapp\.com$/, /^postmark$/], ['Brevo', 'mail', /(^|\.)(brevo|sendinblue)\.com$/, /^@getbrevo\//], ['Mailchimp', 'mail', /(^|\.)(mailchimp|mandrillapp)\.com$/, /^@mailchimp\//], ['Gmail SMTP', 'mail', /^smtp\.gmail\.com$/],
  ['Auth0', 'login', /(^|\.)auth0\.com$/, /^(auth0|passport-auth0)$/], ['Clerk', 'login', /(^|\.)clerk\.(com|dev|accounts\.dev)$/, /^@clerk\//], ['Keycloak', 'login', null, /keycloak/], ['Facebook', 'login', null, /^passport-facebook/], ['GitHub', 'cloud', /(^|\.)github(usercontent)?\.com$/, /^(@octokit\/|octokit$|passport-github)/], ['GitLab', 'cloud', /(^|\.)gitlab\.com$/, /^@gitbeaker\//], ['LinkedIn', 'login', /(^|\.)linkedin\.com$/, /^passport-linkedin/], ['X (Twitter)', 'chat', /(^|\.)(twitter|x)\.com$/, /^(twitter-api-v2|passport-twitter)/],
  ['Sentry', 'monitor', /(^|\.)sentry\.io$/, /^@sentry\//], ['PostHog', 'monitor', /(^|\.)posthog\.com$/, /^posthog-node$/], ['Datadog', 'monitor', /(^|\.)datadoghq\.(com|eu)$/, /^(dd-trace|@datadog\/|hot-shots$)/], ['New Relic', 'monitor', /(^|\.)newrelic\.com$/, /^newrelic$/], ['Segment', 'monitor', /(^|\.)segment\.(io|com)$/, /^(@segment\/|analytics-node$)/], ['Mixpanel', 'monitor', /(^|\.)mixpanel\.com$/, /^mixpanel$/], ['OpenTelemetry', 'monitor', null, /^@opentelemetry\/exporter/], ['LaunchDarkly', 'monitor', /(^|\.)launchdarkly\.com$/, /^@launchdarkly\//],
  ['Algolia', 'search', /(^|\.)algolia(net)?\.(com|net)$/, /^(algoliasearch|@algolia\/)/], ['Elasticsearch', 'search', null, /^@(elastic|nestjs)\/elasticsearch$/], ['OpenSearch', 'search', null, /^@opensearch-project\//], ['Meilisearch', 'search', null, /^(meilisearch|nestjs-meilisearch)$/], ['Typesense', 'search', null, /^typesense$/], ['Svix', 'cloud', /(^|\.)svix\.com$/, /^svix$/],
  ['Salla', 'shop', /(^|\.)salla\.(sa|dev)$/], ['Zid', 'shop', /(^|\.)zid\.sa$/], ['Shopify', 'shop', /(^|\.)(myshopify|shopify)\.com$/, /^@shopify\//], ['Aramex', 'ship', /(^|\.)aramex\.(net|com)$/], ['SMSA', 'ship', /(^|\.)smsaexpress\.com$/], ['HubSpot', 'crm', /(^|\.)(hubapi|hubspot)\.com$/, /^@hubspot\//], ['Salesforce', 'crm', /(^|\.)(salesforce|force)\.com$/, /^jsforce$/], ['Notion', 'crm', /(^|\.)notion\.com$/, /^@notionhq\//],
  ['MongoDB Atlas', 'db', /(^|\.)mongodb\.net$/], ['Neon', 'db', /(^|\.)neon\.tech$/, /^@neondatabase\//], ['Upstash', 'cache', /(^|\.)upstash\.io$/, /^@upstash\//],
];
const ENGINE = { postgres: 'PostgreSQL', postgresql: 'PostgreSQL', cockroachdb: 'CockroachDB', mysql: 'MySQL', mariadb: 'MariaDB', mongodb: 'MongoDB', mongo: 'MongoDB', sqlite: 'SQLite', 'better-sqlite3': 'SQLite', mssql: 'SQL Server', sqlserver: 'SQL Server', oracle: 'Oracle', amqp: 'RabbitMQ', amqps: 'RabbitMQ', redis: 'Redis', rediss: 'Redis', nats: 'NATS', mqtt: 'MQTT', kafka: 'Kafka' };
const BY_PKG = [[/^(pg|postgres|@mikro-orm\/postgresql)$/, 'PostgreSQL'], [/^(mysql2?|@mikro-orm\/mysql)$/, 'MySQL'], [/mongo/, 'MongoDB'], [/sqlite/, 'SQLite'], [/^mssql$/, 'SQL Server'], [/redis|^bull|^@nestjs\/bull/, 'Redis'], [/^(amqplib|@golevelup\/nestjs-rabbitmq)$/, 'RabbitMQ'], [/^kafkajs$/, 'Kafka'], [/^nats$/, 'NATS'], [/^mqtt$/, 'MQTT'], [/minio/, 'MinIO'], [/^ldap/, 'LDAP']];
/** The Nest module that configures a client package. */
const HOME = [[/^typeorm$/, '@nestjs/typeorm'], [/^mongoose$/, '@nestjs/mongoose'], [/^sequelize/, '@nestjs/sequelize'], [/^bull$/, '@nestjs/bull'], [/^bullmq$/, '@nestjs/bullmq'], [/^axios$/, '@nestjs/axios']];
const LOCAL = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|host\.docker\.internal|\[?::1)|^[^.]+$|\.(local|internal|svc|lan|test|cluster\.local)$/;
const FAKE = /(^|\.)(example|your-?\w*|my-?domain|changeme|domain)\.(com|org|net|io)$/i;
const MINE = new Set(['db', 'cache', 'queue']);
const KEYISH = /key|token|secret|pass(word)?$|^auth|authorization|client_?id|user(name)?$|account_?sid|dsn|credential/i;
const HARD = /key|token|secret|pass(word)?$|authorization/i;
const hostOf = (s) => /^[a-z][a-z0-9+.-]*:\/\/(?:[^/@\s]*@)?(\[[^\]]+\]|[^/:?#{}\s]+)/i.exec(s)?.[1]?.toLowerCase();

export class Services {
  constructor(tools) {
    Object.assign(this, tools);
    this.by = new Map(); this.rows = []; this.env = new Map(); this.config = new Obj(); this.confs = new Map(); this.httpAt = new Map(); this.tokens = new Map();
    this.samples();
  }
  /** Addresses in sample settings. The real .env is never opened, and only values that are an address are kept. */
  samples() {
    const keep = (k, v) => { const s = String(v ?? '').trim().replace(/^(['"])(.*)\1$/, '$2'); if (!this.env.has(k) && (hostOf(s) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/i.test(s) && !/^[\d.]+$/.test(s) && /HOST|URL|ENDPOINT|SERVER|DOMAIN/i.test(k))) this.env.set(k, s.replace(/(\w+:\/\/)[^/@\s]*@/, '$1')); };
    for (const f of this.files) {
      const env = /(^|\/)\.?env[\w.-]*\.(example|sample|template|dist)$|(^|\/)\.env\.(example|sample|template|dist)[\w.-]*$/i.test(f), compose = /(^|\/)(docker-)?compose[\w.-]*\.ya?ml$/.test(f);
      if (!env && !compose) continue;
      let text = '';
      try { text = fs.readFileSync(path.join(this.root, f), 'utf8').slice(0, 300_000); } catch { continue; }
      if (env) { for (const m of text.matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*(?:\s#.*)?$/gm)) keep(m[1], m[2]); continue; }
      try { for (const s of Object.values(YAML.parse(text)?.services || {})) { const e = s?.environment; for (const [k, v] of Array.isArray(e) ? e.map((x) => String(x).split(/=(.*)/s)) : Object.entries(e || {})) keep(k, String(v ?? '').replace(/^\$\{\w+:?-(.*)\}$/, '$1')); } } catch { /* not a file we can read */ }
    }
  }
  /** `registerAs('payments', () => ({ url: process.env.PAY_URL }))`: config.get('payments.url') leads here. */
  settings(calls) {
    const take = (v) => { if (v instanceof Call && last(v.name) === 'registerAs' && v.args[1] instanceof Fn) { const o = this.run.value(() => this.run.call(v.args[1], [])); if (o instanceof Obj) { this.config.props.set(String(raw(v.args[0])), o); this.tokens.set(v, o); } } else if (v instanceof Fn) { const o = this.run.value(() => this.run.call(v, [])); if (o instanceof Obj) o.props.forEach((x, k) => this.config.props.set(k, x)); } };
    calls.forEach(take);
  }
  /** What the modules were given when they were switched on. */
  modules(apps) {
    const { run } = this, made = (o) => { const f = o?.get('useFactory'); return f instanceof Fn ? run.value(() => run.call(f, f.node.params.map((p) => run.inject((p.left || p).typeAnnotation, f.i)))) : o; };
    for (const app of apps) for (const m of app.mods) {
      for (const v of m.outside || []) {
        if (!(v instanceof Call)) continue;
        if (/^ConfigModule\./.test(v.name)) { const l = v.args[0] instanceof Obj && v.args[0].get('load'); this.settings(Array.isArray(l) ? l : []); continue; }
        if (/^ClientsModule\./.test(v.name)) { const a = v.args[0] instanceof Obj ? v.args[0].get('clients') : v.args[0]; for (const o of Array.isArray(a) ? a : []) if (o instanceof Obj && o.get('name') !== undefined) { const x = made(o); this.tokens.set(raw(o.get('name')), new Call(new Ext('@nestjs/microservices', 'ClientProxy', { peer: String(this.show(o.get('name'))) }), [x instanceof Obj ? x : o], v.at, true)); } continue; }
        const list = v.args.map((a) => (a instanceof Obj ? made(a) : a)).filter((a) => a !== undefined);
        if (!list.length || !/(^|\.)(forRoot|register|forRootAsync|registerAsync)$/.test(v.name)) continue;
        if (v.pkg === '@nestjs/axios') { for (const p of m.providers) { const c = p instanceof Obj ? p.get('useClass') : p; if (c instanceof Cls) this.httpAt.set(c.i, list); } }
        if (!this.confs.has(v.pkg)) this.confs.set(v.pkg, list);
      }
      for (const p of m.providers) if (p instanceof Obj) { const t = p.get('provide'), f = p.get('useFactory'), v = f instanceof Fn ? made(p) : p.get('useValue'); if (t !== undefined && !(t instanceof Cls) && (v instanceof Call || v instanceof Inst || v instanceof Obj)) this.tokens.set(raw(t), v); }
    }
    // @Inject(TOKEN) hands over what the module made for it.
    run.provided = (t) => { const k = raw(t); if (this.tokens.has(k)) return this.tokens.get(k); return t instanceof Ext && last(t.name) === 'KEY' && this.tokens.has(t.of) ? this.tokens.get(t.of) : undefined; };
  }

  /** The words behind an address: `{PAY_URL}/v1` becomes what PAY_URL is known to hold. */
  settle(v, depth = 0) {
    if (v === undefined || v === null || depth > 6) return null;
    if (v instanceof Call && last(v.name) === 'URL') { const a = this.settle(v.args[0], depth + 1), b = this.settle(v.args[1], depth + 1); return a?.host || !b ? a : { ...b, text: `${b.text.replace(/\/$/, '')}/${(a?.text || '').replace(/^\//, '')}` }; }
    if (v instanceof Obj) return this.settle(v.get('url') ?? v.get('baseURL') ?? v.get('host') ?? v.get('hostname'), depth + 1);
    if (Array.isArray(v)) return this.settle(v[0], depth + 1);
    const s = raw(v);
    if (typeof s === 'string') return s ? { text: this.clean(s), host: hostOf(s) || (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/i.test(s) ? s.replace(/:\d+$/, '').toLowerCase() : undefined) } : null;
    if (!(v instanceof U)) return null;
    if (/^req\./.test(v.path) && !/^https?:\/\/[^{]/.test(v.text || '')) return { caller: true, text: v.text || v.path };
    if (v.text) {
      const h = hostOf(v.text);
      if (h) return { text: this.clean(v.text), host: h };
      if (v.inner) { const x = this.settle(v.inner, depth + 1); if (x) return { ...x, text: this.clean(v.text.replace(/^\{[^}]*\}/, () => x.text)) }; }
      const m = /^(\w+:\/\/)?\{([^}]+)\}(.*)$/s.exec(v.text), from = /^(env|config)\.(.+)$/.exec(v.lead || ''), n = m && from && this.named(from[2], depth);
      if (n) return { ...n, text: `${m[1] && !/:\/\//.test(n.text) ? m[1] : ''}${n.text}${m[3]}`, host: n.host || (m[1] && n.known ? hostOf(m[1] + n.text) : undefined) };
      return null;
    }
    const m = /^(env|config)\.(.+)$/.exec(v.path || '');
    if (m) { const n = this.named(m[2], depth); if (n && !n.host && typeof v.spare === 'string') return { ...n, ...this.settle(v.spare, depth + 1), env: n.env, from: 'spare' }; return n; }
    return null;
  }
  named(name, depth) {
    let v = this.config;
    for (const k of name.split('.')) v = v instanceof Obj ? v.get(k) : undefined;
    if (v !== undefined && !(v instanceof Obj)) { const x = this.settle(v, depth + 1); if (x) return { config: name, ...x }; }
    if (!/^[A-Za-z_][\w.]*$/.test(name)) return null;
    const known = this.env.get(name);
    return { env: name, text: known || `{${name}}`, ...(known ? { host: hostOf(known) || (/\./.test(known) ? known.replace(/:\d+$/, '') : undefined), known: true, from: 'sample' } : {}) };
  }
  /** The variables that hold its keys, by name. A value written in the code is only counted. */
  keys(args, out = { names: new Set(), hard: false }) {
    const go = (v, k, d) => {
      if (d > 6 || v === undefined || v === null) return;
      if (v instanceof U) { const m = /^(env|config)\.(.+)$/.exec(v.path || ''); if (m && (KEYISH.test(k) || KEYISH.test(m[2]))) { let c = this.config; for (const x of m[2].split('.')) c = c instanceof Obj ? c.get(x) : undefined; const e = c instanceof U && /^env\.(.+)$/.exec(c.path || ''); out.names.add(e ? e[1] : m[2]); } return; }
      if (typeof raw(v) === 'string') { if (HARD.test(k) && raw(v).length > 7 && !/^(Bearer|Basic)\s*$|\{|^\$/.test(raw(v)) && !/^(client_credentials|include|same-origin)$/.test(raw(v))) out.hard = true; return; }
      if (Array.isArray(v)) v.slice(0, 10).forEach((x) => go(x, k, d + 1)); else if (v instanceof Obj) [...v.props].slice(0, 50).forEach(([n, x]) => go(x, n, d + 1));
    };
    args.forEach((a, k) => go(a, k === 0 && !(a instanceof Obj) ? 'key' : '', 0));
    return out;
  }

  /** Name the other side of one call. */
  of(e, row) {
    const root = e.of, own = root instanceof Call ? root.args : null, home = HOME.find(([re]) => re.test(e.pkg))?.[1] || e.pkg, conf = own?.some((a) => a !== undefined) ? own : (e.pkg === '@nestjs/axios' ? this.httpAt.get(e.i) : null) || this.confs.get(home) || own || [], opt = conf.find((a) => a instanceof Obj);
    const http = row.kind === 'http', peer = root?.fn?.peer || root?.peer;
    let at = null;
    if (http) { const base = opt && this.settle(opt.get('baseURL') ?? opt.get('baseUrl') ?? opt.get('prefixUrl')), to = this.settle(e.args?.[0]); at = to?.host || to?.caller || to?.env || !base ? to : { ...base, text: `${base.text.replace(/\/$/, '')}/${(to?.text || '').replace(/^\//, '')}` }; if (at?.text && !row.to?.startsWith('http')) row.to = at.text; } else {
      const o = opt?.get('options') instanceof Obj ? opt.get('options') : opt?.get('connection') instanceof Obj ? opt.get('connection') : opt?.get('redis') instanceof Obj ? opt.get('redis') : opt?.get('transport') instanceof Obj ? opt.get('transport') : opt;
      for (const k of ['endpoint', 'endPoint', 'uri', 'url', 'urls', 'baseURL', 'host', 'hostname', 'node', 'nodes', 'servers', 'brokers', 'connectionString', 'connection', 'redis', 'transport', 'dsn']) { at = o && this.settle(o.get(k)); if (at) break; }
      if (!at && !opt && MINE.has(row.kind)) at = this.settle(conf[0]);
      if (/prisma/.test(e.pkg)) at = this.prismaAt() || at;
    }
    const pkg = e.pkg, byHost = at?.host && !FAKE.test(at.host) && KNOWN.find((k) => k[2]?.test(at.host)), byPkg = !http && KNOWN.find((k) => k[3]?.test(pkg)), local = at?.host && LOCAL.test(at.host);
    const engine = ENGINE[String(raw(opt?.get?.('type')) ?? '')] || ENGINE[/^([a-z]+)(\+srv)?:\/\//.exec(at?.text || '')?.[1]] || (/prisma/.test(pkg) && this.engine) || BY_PKG.find(([re]) => re.test(pkg))?.[1];
    let name, key, kind = row.kind, zone = 'outside';
    if (at?.caller) { key = 'caller'; name = ''; zone = 'caller'; }
    else if (peer) { key = `peer ${peer}`; name = peer; zone = 'mine'; kind = 'peer'; }
    else if (byHost && !local) { name = byHost[0]; kind = byHost[1]; key = name; if (MINE.has(kind)) zone = 'mine'; }
    else if (byPkg && !(local && byPkg[1] !== 'files')) { name = local ? 'S3' : byPkg[0]; kind = byPkg[1]; key = `${name}${local ? ` ${at.host}` : ''}`; if (local || kind === 'search') zone = 'mine'; }
    else if (MINE.has(row.kind) || row.kind === 'ldap' || /minio/.test(pkg)) { name = engine || ''; key = `${row.kind} ${name} ${at?.host || at?.env || ''}`; zone = 'mine'; }
    else if (row.kind === 'mail') { name = at?.host && !FAKE.test(at.host) ? `SMTP (${at.host})` : 'SMTP'; key = name; if (local) zone = 'mine'; }
    else if (at?.host && !FAKE.test(at.host)) { name = at.host; key = at.host; if (local) zone = 'mine'; }
    else if (at?.env) { name = at.env; key = `env ${at.env}`; zone = 'unnamed'; }
    else if (http) { key = 'unknown'; name = ''; zone = 'unknown'; } else { name = pkg.replace(/^@[^/]+\//, '').replace(/^passport-/, ''); key = pkg; }
    if (!this.by.has(key)) this.by.set(key, { key, name, kind, zone, hosts: new Set(), envs: new Set(), pkgs: new Set(), creds: new Set(), from: new Set() });
    const s = this.by.get(key);
    if (at?.host && !FAKE.test(at.host)) s.hosts.add(at.host); if (at?.env) s.envs.add(at.env); if (at?.config) s.config = at.config; if (at?.from) s.from.add(at.from); s.pkgs.add(pkg === 'global' ? 'fetch' : pkg);
    if (/^http:\/\//.test(at?.text || '') && at.host && !local && !FAKE.test(at.host)) row.plain = true;
    if (zone !== 'caller') { const k = this.keys([...conf, ...(http || kind === 'pay' || row.kind === 'login' ? (e.args || []).slice(http ? 1 : 0).filter((a) => a instanceof Obj) : [])]); k.names.forEach((n) => s.creds.add(n)); if (k.hard && (zone === 'outside' || zone === 'unnamed')) row.hard = true; }
    row.svc = key;
  }
  prismaAt() {
    if (this.pr !== undefined) return this.pr;
    this.pr = null;
    for (const f of this.files.filter((x) => x.endsWith('.prisma'))) { let t = ''; try { t = fs.readFileSync(path.join(this.root, f), 'utf8'); } catch { continue; } const d = /datasource\s+\w+\s*\{([^}]*)\}/.exec(t)?.[1]; if (!d) continue; this.engine = ENGINE[/provider\s*=\s*"([^"]+)"/.exec(d)?.[1]]; const v = /\burl\s*=\s*env\("([^"]+)"\)/.exec(d)?.[1]; this.pr = v ? this.named(v, 0) : null; break; }
    return this.pr;
  }
  /** Personal and secret fields among what is sent, by name. */
  static marks(row) { const out = {}; for (const n of [...(row.sends || []), ...(row.takes || []).map(last)]) { const k = kindOfField(n); if (k) (out[k] ||= new Set()).add(n); } return out; }
}
