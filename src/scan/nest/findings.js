/** What is worth a look in how a Nest app decides who gets in. Each finding is one mistake, with the routes it touches. */
import { Cls, raw, truth } from './run.js';

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE', 'MUTATION']);
// Meant to be open in nearly every app; still listed as open, only not shouted about.
const DOOR = /(^|[/._-])(log-?in|sign-?in|sign-?up|register|registration|refresh|forgot|reset|verify|confirm|otp|callback|webhooks?|health|healthz|ready|live|metrics|csrf|oauth\d?|token|password|2fa|mfa|logout)([/._:-]|$)/i;

export function findings({ names, code, routes, setup, strategies, clues, readers, used, guardClasses, registered, all, listed, classLeaves, HOSTS, status, apps, major, flow, services, jobs }) {
  const out = [], by = new Map();
  /** One row for each mistake; the routes gather under it. */
  const add = (k, tone, at, more, route) => {
    const id = more?.id ? `${k} ${more.id}` : `${k} ${at?.p || ''}:${at?.l || ''}`;
    if (!by.has(id)) { const { id: _, ...rest } = more || {}; by.set(id, { k, tone, ...(at?.p ? { p: at.p, l: at.l } : {}), ...rest, routes: [] }); out.push(by.get(id)); }
    const f = by.get(id);
    if (route !== undefined && !f.routes.includes(route)) { f.routes.push(route); (routes[route].notes ||= []).push(k); }
    return f;
  };
  const guardOf = (s) => ({ p: s.p || s.set.p, l: s.p ? s.l : s.set.l });

  routes.forEach((r, id) => {
    const gate = r.steps.filter((s) => s.kind === 'guard' || s.kind === 'middleware'), keys = new Set(gate.flatMap((s) => (s.keys || []).map((k) => k.key))), foreign = gate.some((s) => s.pkg && s.act === 'unknown');
    const here = { p: r.p, l: r.l };
    if (r.state === 'open' && !r.marked && WRITES.has(r.method) && !DOOR.test(`${r.path} ${r.name}`)) add('open-write', 'bad', here, {}, id);
    if (r.state === 'open' && r.hidden && (r.kind === 'ws' || r.kind === 'rpc')) add('global-misses', 'bad', here, { kind: r.kind, major }, id);

    // A rule is written on the route, and nothing on its way reads it.
    for (const [on, meta] of [['route', r.meta.handler], ['class', r.meta.class]]) for (const [key, m] of meta) {
      if (key.includes(' ') || truth(m.v) === false || (Array.isArray(m.v) && !m.v.length)) continue;
      const rule = /role|perm|scope|polic|abilit|access|auth|admin|grant|privilege|feature|tenant|cert/i.test(key.replace(/^.*#/, '')) && !/public|skip|anonymous|unprotected|no-?auth/i.test(key.replace(/^.*#/, ''));
      const at = { p: code[m.i], l: m.l }, reader = gate.find((s) => (s.keys || []).some((k) => k.key === key));
      if (!rule) continue;
      if (!keys.has(key)) { if (!foreign && !r.unseen && !(readers.get('?')?.length && !readers.has(key)) && !readers.get(key)?.some((x) => r.steps.some((s) => s.n === x.n))) add(readers.has(key) ? 'rule-no-guard' : 'rule-unread', 'bad', at, { by: m.by, id: m.by, readers: (readers.get(key) || []).slice(0, 3) }, id); continue; }
      const how = reader.keys.find((k) => k.key === key);
      if (on === 'class' && !r.meta.handler.has(key) && how.on.length && how.on.every((x) => x === 'handler')) add('class-ignored', 'bad', at, { by: m.by, guard: reader.n, id: m.by, read: { p: how.p, l: how.l } }, id);
    }
    for (const s of gate) {
      if (s.act === 'always' && !/public|open|no[A-Z]|noop|anonymous|allow/.test(s.n.replace(/^[A-Z]/, (c) => c.toLowerCase()))) add('always', 'bad', guardOf(s), { guard: s.n, id: s.n }, id);
      if (s.act === 'soft' && s.kind === 'guard' && s.proof.some((x) => x !== 'limit' && x !== 'ip')) add('optional', r.state === 'open' && WRITES.has(r.method) ? 'bad' : 'wait', guardOf(s), { guard: s.n, id: s.n, why: s.soft }, id);
      if (s.act === 'denies') add('denies', 'wait', guardOf(s), { guard: s.n, id: s.n }, id);
      if (s.early && r.kind !== 'ws' && !r.unseen) { const later = gate.slice(gate.indexOf(s) + 1).find((x) => x.sets); add(later ? 'order' : 'no-login', 'bad', later ? guardOf(s) : { p: s.set.p, l: s.set.l }, { guard: s.n, later: later?.n, id: `${s.n} ${later?.n || ''}` }, id); }
      for (const n of s.notes || []) add(n.k, 'bad', n, { guard: s.n }, id);
      if (s.env?.some((e) => /^(NODE_ENV|.*(DISABLE|SKIP|BYPASS|MOCK).*)$/i.test(e)) && s.kind === 'guard') add('env-switch', 'wait', guardOf(s), { guard: s.n, env: s.env.filter((e) => /NODE_ENV|DISABLE|SKIP|BYPASS|MOCK/i.test(e)), id: s.n }, id);
      if (s.act === 'checks' && s.proof.includes('cert')) {
        const head = s.read.filter((x) => x.startsWith('headers.')), tls = s.read.some((x) => x.startsWith('socket.')), app = setup.find((a) => a.name === r.app);
        if (tls && app && !app.tls?.ask && !app.tls?.unknown && !clues.some((c) => c.k === 'request-cert' && c.on !== false)) add('cert-not-asked', 'bad', guardOf(s), { guard: s.n, id: s.n }, id);
        if (!tls && head.length) add('cert-header', 'wait', guardOf(s), { guard: s.n, head: head.map((x) => x.slice(8)), id: s.n }, id);
        if (tls && app?.tls?.ask && app.tls.refuse === false && !s.read.some((x) => /authorized/.test(x))) add('cert-any', 'bad', guardOf(s), { guard: s.n, id: s.n }, id);
      }
      for (const v of s.via || []) if (v.missing) add('no-strategy', 'wait', guardOf(s), { guard: s.n, name: v.name, id: v.name }, id);
    }
    // The documentation shows a lock that is not there.
    const lock = r.leaves.find((x) => /^Api(BearerAuth|CookieAuth|BasicAuth|OAuth2|Security)$/.test(x.n || ''));
    if (lock && r.state === 'open' && !r.marked) add('docs-only', 'wait', { p: code[lock.top.i], l: lock.top.l }, { by: lock.top.n }, id);
    // Asks for one thing by its id, and never looks at who is asking.
    const one = r.params?.find((p) => /^(Param|Args)$/.test(p.by || '') && /(^|_)(id|uuid)$|Id$/.test(p.key || p.n));
    if (one && r.state === 'closed' && !r.who.length && !r.sees && !gate.some((s) => s.act === 'checks' && s.read.some((x) => x.startsWith('params')))) add('any-id', 'wait', here, { param: one.key || one.n }, id);
  });

  data({ routes, flow, add });
  outside({ routes, services, jobs, add });
  for (const c of guardClasses) if (!used.has(c) && status[c.i] === 'live' && !guardClasses.some((x) => x !== c && x.node.superClass?.name === c.name)) add('guard-idle', 'wait', { p: code[c.i], l: names.open(c.i)?.line(c.node.start) }, { guard: c.name });
  for (const { c } of all) { const h = classLeaves(c).find((x) => HOSTS[x.n] && x.pkg?.startsWith('@nestjs/')); if (h && !registered.has(c) && !listed.has(c) && status[c.i] === 'live' && !all.some((x) => x.c !== c && x.node.superClass?.name === c.name)) add('not-registered', 'off', { p: code[c.i], l: names.open(c.i).line(c.node.start) }, { name: c.name }); }
  for (const c of clues) if (status[c.i] === 'live' && c.k !== 'request-cert') add(c.k, c.k === 'tls-lax' ? 'wait' : 'bad', { p: code[c.i], l: c.l }, c.all ? { all: true } : {});
  for (const s of strategies) if (s.from?.some((x) => x.startsWith('?'))) add('token-url', 'wait', s, { name: s.n });
  for (const a of setup) if (a.cors?.credentials && (a.cors.origin === true || a.cors.origin === '*')) add('cors-any', 'bad', a.cors, {});
  const rank = { bad: 0, wait: 1, off: 2 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone] || b.routes.length - a.routes.length);
}

/** What is wrong with the data that comes in and goes out. */
function data({ routes, flow, add }) {
  const S = flow.shapes, at = (s) => (s?.p ? { p: s.p, l: s.l } : null);
  routes.forEach((r, id) => {
    const { in: i, out: o } = r.flow, here = { p: r.p, l: r.l }, body = i.body && S.get(i.body.t.ref);
    if (body) {
      const ruled = body.fields.filter((f) => f.checked), name = body.name || i.body.t.s;
      if (ruled.length && !i.check) add('rules-idle', 'bad', at(body) || here, { name, id: `${name} ${body.p}` }, id);
      // A pipe with a whitelist quietly drops every field that has no rule.
      if (ruled.length && i.check?.whitelist && !i.check.zod && body.how === 'class') { const loose = body.fields.filter((f) => !f.checked && !f.rel).map((f) => f.n); if (loose.length) add('field-dropped', i.check.forbid && body.fields.some((f) => !f.checked && !f.rel && !f.opt) ? 'wait' : 'off', at(body) || here, { name, fields: loose.slice(0, 8), forbid: i.check.forbid, id: `${name} ${body.p}` }, id); }
      if (i.check && !i.check.whitelist && !i.check.zod && !i.check.own && !i.check.open && ruled.length) add('extra-fields', 'wait', i.check.set?.p ? i.check.set : here, {}, id);
    }
    if (i.body && r.kind === 'http' && !i.check?.zod && !i.check?.own && !(i.body.pipes || []).length && (!body || (body.how !== 'class' && body.how !== 'zod')) && !/^(Buffer|string|number|boolean|Readable)$/.test(i.body.t.s)) add('body-free', 'wait', here, { type: i.body.t.s || 'any' }, id);
    if (i.upload && !i.upload.size && !i.upload.unknown) add('upload-free', 'wait', here, {}, id);

    const real = o.real || o.type, shape = S.get(real.ref);
    if (shape && !o.manual && real.how !== 'docs' && !o.wraps?.some((w) => w.changes) && r.kind !== 'ws') for (const f of shape.fields) {
      if (!flow.leaves(f, o)) continue;
      const solid = !f.t.s || /string|any|unknown/.test(f.t.s), where = f.l && shape.p ? { p: shape.p, l: f.l } : at(shape) || here;
      if (f.mark === 'secret' && solid && !f.rel) add('leak', shape.entity || (o.real && o.type.how === 'said') || f.hide ? 'bad' : 'wait', where, { name: shape.name || r.name, field: f.n, typed: o.real && o.type.how === 'said' ? o.type.s : undefined, idle: f.hide === 'exclude' || undefined, graphql: r.kind === 'graphql' || undefined, id: `${shape.name || r.name} ${f.n} ${shape.p}` }, id);
      else if (f.hide === 'exclude') add('exclude-idle', 'wait', where, { name: shape.name, field: f.n, plain: o.serial ? true : undefined, id: `${shape.name} ${f.n} ${shape.p}` }, id);
    }
    for (const x of o.to) if (x.risk) add(x.risk, x.risk === 'ssrf' || x.risk === 'path' ? 'wait' : 'bad', x, { call: x.n, takes: (x.takes || []).slice(0, 4), id: `${x.p}:${x.l}` }, id);
    if (o.redirect?.risk) add('open-redirect', 'bad', o.redirect, {}, id);
    for (const c of o.cookies) if (!c.clear && (c.httpOnly === false || c.secure === false)) add('cookie-open', 'wait', c, { name: c.n, no: [c.httpOnly === false && 'httpOnly', c.secure === false && 'secure'].filter(Boolean) }, id);
  });
}

/** What is wrong with how others are talked to. */
function outside({ routes, services, jobs, add }) {
  const one = (x, id) => { const s = services.by.get(x.svc); if (!s) return; if (x.plain) add('plain-http', 'wait', x, { name: s.name, to: x.to, id: `${s.key}` }, id); if (x.hard) add('service-key', 'bad', x, { name: s.name, id: s.key }, id); };
  routes.forEach((r, id) => r.flow.out.to.forEach((x) => one(x, id)));
  for (const x of [...jobs.flatMap((j) => j.out), ...services.rows]) one(x);
}
