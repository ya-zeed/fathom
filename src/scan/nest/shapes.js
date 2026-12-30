/** What a type is made of: every field, its rules, and whether it may leave. Reads classes, interfaces, Prisma models and zod schemas. */
import fs from 'node:fs';
import path from 'node:path';
import { each, keyName } from './names.js';
import { Call, Cls, Enum, Ext, Fn, Obj, U, raw, truth } from './run.js';

const KEYWORD = { TSStringKeyword: 'string', TSNumberKeyword: 'number', TSBooleanKeyword: 'boolean', TSAnyKeyword: 'any', TSUnknownKeyword: 'unknown', TSVoidKeyword: 'void', TSNullKeyword: 'null', TSUndefinedKeyword: 'undefined', TSBigIntKeyword: 'bigint', TSObjectKeyword: 'object', TSNeverKeyword: 'never', TSSymbolKeyword: 'symbol' };
const WRAP = new Set(['Promise', 'Observable', 'Readonly', 'Required', 'NonNullable', 'Awaited', 'WithId', 'HydratedDocument', 'Relation', 'Loaded', 'Ref', 'Reference', 'InferSelectModel', 'Serialize', 'Jsonify']);
const LISTS = new Set(['Array', 'ReadonlyArray', 'Set', 'Iterable', 'Collection', 'AsyncIterable']);
// Only words that are hardly ever anything else: a wrong alarm here costs trust.
const SECRET = /^(password|passwd|pwd|passcode|salt|otp|pin|cvv|cvc)$|^(hashed|encrypted|current|new|old|temp|temporary)_?-?(password|pin|secret)$|^password_?(hash|digest|salt)$|(^|_)(secret|private_?key|client_?secret|totp_?secret|two_?factor_?secret|mfa_?secret)$|(Secret|PrivateKey|PasswordHash)$|^(secretKey|privateKey|passwordResetToken|resetToken|resetPasswordToken|refreshTokenHash|hashedRefreshToken|currentHashedRefreshToken)$/i;
const PERSONAL = /^(e_?mail|email_?address|phone|phone_?number|mobile|mobile_?number|national_?id|identity_?number|iqama|passport_?number|iban|birth_?date|date_?of_?birth|dob|address|ip|ip_?address|latitude|longitude|gender|salary)$/i;
export const kindOfField = (n) => (SECRET.test(n) ? 'secret' : PERSONAL.test(n) ? 'personal' : undefined);
const last = (s) => s.slice(s.lastIndexOf('.') + 1);

export class Shapes {
  constructor(tools) { Object.assign(this, tools); this.list = []; this.by = new Map(); this.memo = new Map(); this.prisma = null; }
  text(n, i) { return this.names.open(i).text.slice(n.start, n.end).replace(/\s+/g, ' ').slice(0, 80); }
  add(key, make) {
    if (this.by.has(key)) return this.by.get(key);
    const id = this.list.length, s = { id, fields: [] };
    this.list.push(s); this.by.set(key, id);
    Object.assign(s, make(s));
    s.fields = s.fields.slice(0, 120);
    return id;
  }
  get(ref) { return this.list[ref]; }

  /* ---------- types ---------- */
  /** @returns {{ s: string, ref?: number, list?: true, vals?: string[], opt?: true }} what to show, and the shape behind it */
  type(t, i, gen = new Map(), depth = 0) {
    if (!t) return { s: '' };
    if (t.type === 'TSTypeAnnotation') return this.type(t.typeAnnotation, i, gen, depth);
    if (KEYWORD[t.type]) return { s: KEYWORD[t.type] };
    if (depth > 9) return { s: this.text(t, i) };
    const go = (x) => this.type(x, i, gen, depth + 1);
    switch (t.type) {
      case 'TSParenthesizedType': return go(t.typeAnnotation);
      case 'TSArrayType': { const x = go(t.elementType); return { ...x, s: `${x.s}[]`, list: true }; }
      case 'TSTypeOperator': return go(t.typeAnnotation);
      case 'TSLiteralType': return { s: this.text(t, i), vals: [String(t.literal.value ?? this.text(t, i))] };
      case 'TSTemplateLiteralType': return { s: 'string' };
      case 'TSTupleType': return { s: this.text(t, i) };
      case 'TSUnionType': {
        const all = t.types.map(go), solid = all.filter((x) => x.s !== 'null' && x.s !== 'undefined'), opt = solid.length < all.length ? { opt: true } : {};
        if (solid.length && solid.every((x) => x.vals)) return { s: solid.map((x) => x.s).join(' | ').slice(0, 80), vals: solid.flatMap((x) => x.vals), ...opt };
        const one = solid.find((x) => x.ref !== undefined) || solid[0] || all[0];
        return { ...one, s: solid.map((x) => x.s).join(' | ').slice(0, 80), ...opt };
      }
      case 'TSIntersectionType': { const parts = t.types.map(go).filter((x) => x.ref !== undefined); return parts.length ? { s: this.text(t, i), ref: this.add(`${i}:${t.start}:&${[...gen].map(([k, v]) => k + v.s)}`, () => ({ name: this.text(t, i), how: 'type', fields: parts.flatMap((x) => this.get(x.ref).fields) })) } : { s: this.text(t, i) }; }
      case 'TSTypeLiteral': return { s: '{ … }', ref: this.add(`${i}:${t.start}:${[...gen].map(([k, v]) => k + v.s)}`, () => ({ how: 'literal', p: this.code[i], l: this.names.open(i).line(t.start), fields: this.members(t.members, i, gen, depth) })) };
      case 'TSTypeReference': return this.named(t, i, gen, depth);
      case 'TSTypeQuery': return { s: this.text(t, i) };
      default: return { s: this.text(t, i) };
    }
  }
  named(t, i, gen, depth) {
    const args = t.typeArguments?.params || [], go = (x) => this.type(x, i, gen, depth + 1);
    if (t.typeName.type !== 'Identifier') { const right = (t.typeName.right || t.typeName.property)?.name, model = /^(Prisma|\$)$/.test((t.typeName.left || t.typeName.object)?.name) ? this.model(right) : undefined; return { s: this.text(t, i), ...(right === 'infer' && args[0] ? this.zodType(args[0], i) : model !== undefined ? { ref: model } : {}) }; }
    const name = t.typeName.name;
    if (gen.has(name)) return gen.get(name);
    const r = this.names.find(i, name);
    if (!r || r.pkg) {
      if (WRAP.has(name)) return args[0] ? go(args[0]) : { s: name };
      if (LISTS.has(name)) { const x = args[0] ? go(args[0]) : { s: '' }; return { ...x, s: `${x.s}[]`, list: true }; }
      if (name === 'Partial' && args[0]) return { ...this.derive(go(args[0]), 'Partial', (f) => f.map((x) => ({ ...x, opt: true }))), s: this.text(t, i) };
      if ((name === 'Pick' || name === 'Omit') && args[1]) { const keys = new Set(go(args[1]).vals || []); return keys.size ? { ...this.derive(go(args[0]), `${name}<${[...keys].join(', ')}>`, (f) => f.filter((x) => keys.has(x.n) === (name === 'Pick'))), s: this.text(t, i) } : go(args[0]); }
      if (name === 'Record' || name === 'Map') return { s: this.text(t, i), free: true };
      if (r?.pkg && /prisma/.test(r.pkg)) { const ref = this.model(r.name); if (ref !== undefined) return { s: name, ref }; }
      return { s: this.text(t, i), ...(r?.pkg ? { pkg: r.pkg } : {}) };
    }
    if (r.all !== undefined) return { s: name };
    const n = r.node;
    if (n.type === 'TSEnumDeclaration') { const e = this.run.place(r); return { s: name, vals: e instanceof Obj ? [...e.props.values()].map((v) => (v instanceof Enum && typeof v.v === 'string' ? v.v : v?.name || String(raw(v)))).slice(0, 40) : [] }; }
    const own = (n.typeParameters?.params || []).map((p, k) => [p.name?.name || p.name, args[k] ? go(args[k]) : p.default ? this.type(p.default, r.i, gen, depth + 1) : { s: p.name?.name || p.name }]), g = new Map(own), tail = own.length ? `<${own.map(([, v]) => v.s).join(', ')}>` : '';
    if (n.type === 'TSTypeAliasDeclaration') { const x = this.type(n.typeAnnotation, r.i, g, depth + 1); if (x.ref !== undefined && !this.get(x.ref).name) this.get(x.ref).name = name; return { ...x, s: name + tail }; }
    if (n.type === 'TSInterfaceDeclaration') return { s: name + tail, ref: this.add(`${r.i}:${n.start}:${tail}`, () => ({ name: name + tail, how: 'interface', p: this.code[r.i], l: this.names.open(r.i).line(n.start), fields: [...(n.extends || []).flatMap((e) => { const x = this.type({ type: 'TSTypeReference', typeName: e.expression, typeArguments: e.typeArguments, start: e.start, end: e.end }, r.i, g, depth + 1); return x.ref === undefined ? [] : this.get(x.ref).fields; }), ...this.members(n.body.body, r.i, g, depth)] })) };
    if (n.type === 'ClassDeclaration') { const c = this.run.place(r); return c instanceof Cls ? { s: name + tail, ref: this.cls(c, g, tail) } : { s: name }; }
    return { s: name + tail };
  }
  derive(x, label, change) {
    if (x.ref === undefined) return x;
    const from = this.get(x.ref);
    return { ...x, ref: this.add(`${x.ref}:${label}`, () => ({ ...from, id: undefined, name: `${label}(${from.name || '…'})`, fields: change(from.fields) })) };
  }
  members(list, i, gen, depth) { return list.filter((m) => m.type === 'TSPropertySignature' && keyName(m.key)).map((m) => { const t = this.type(m.typeAnnotation, i, gen, depth + 1); return { n: keyName(m.key), t, ...(m.optional || t.opt ? { opt: true } : {}), ...mark(keyName(m.key)) }; }); }

  /* ---------- classes ---------- */
  cls(c, gen = new Map(), tail = '') {
    return this.add(`${c.i}:${c.node.start}:${tail}`, (s) => {
      s.cls = c;
      const f = this.names.open(c.i), out = new Map(), up = this.run.up(c), top = this.classLeaves(c);
      for (const x of this.parent(up, c, gen)) out.set(x.n, x);
      for (const m of c.node.body.body) {
        const ctor = m.kind === 'constructor' ? m.value.params.filter((p) => p.type === 'TSParameterProperty').map((p) => ({ key: p.parameter.type === 'AssignmentPattern' ? p.parameter.left : p.parameter, typeAnnotation: (p.parameter.left || p.parameter).typeAnnotation, start: p.start, decorators: p.decorators, accessibility: p.accessibility })) : [];
        for (const p of m.type === 'PropertyDefinition' && !m.static ? [m] : m.kind === 'get' ? [{ ...m, typeAnnotation: m.value.returnType, getter: true }] : ctor) {
          const n = keyName(p.key);
          if (!n || p.accessibility === 'private' && !p.decorators?.length || /^(Arrow)?Function/.test(p.value?.type || '')) continue;
          const t = p.typeAnnotation ? this.type(p.typeAnnotation, c.i, gen) : p.value ? this.literal(p.value) : { s: '' }, x = { n, t, l: f.line(p.start), ...(p.optional || t.opt || p.value ? { opt: true } : {}), ...mark(n), ...this.rules(this.leavesOf(p.decorators, this.run.env(c.i, c.env), c.i), t) };
          if (p.getter && !x.expose) continue; // a getter is not copied into JSON unless it is exposed
          out.set(n, x);
        }
      }
      const all = top.some((x) => x.n === 'Exclude' && x.pkg === 'class-transformer');
      const fields = [...out.values()].map((x) => (all && !x.expose ? { ...x, hide: 'exclude' } : x)), entity = top.some((x) => /^(Entity|Schema|Table|ObjectType|ViewEntity)$/.test(x.n || ''));
      return { name: (c.name || '') + tail, how: 'class', p: this.code[c.i], l: f.line(c.node.start), entity: entity && !top.some((x) => x.n === 'ObjectType') || undefined, fields };
    });
  }
  parent(up, c, gen) {
    if (up instanceof Cls) { const g = new Map((up.node.typeParameters?.params || []).map((p, k) => [p.name?.name || p.name, c.node.superTypeArguments?.params?.[k] ? this.type(c.node.superTypeArguments.params[k], c.i, gen) : { s: '' }])); return this.get(this.cls(up, g, g.size ? `<${[...g.values()].map((x) => x.s).join(', ')}>` : '')).fields; }
    if (!(up instanceof Call)) return [];
    const base = up.args.flatMap((a) => (a instanceof Cls ? this.get(this.cls(a)).fields : a instanceof Call ? this.parent(a, c, gen) : [])), how = last(up.name), keys = new Set((Array.isArray(up.args[1]) ? up.args[1] : []).map((x) => String(raw(x))));
    if (how === 'PartialType') return base.map((x) => ({ ...x, opt: true }));
    if (how === 'PickType') return base.filter((x) => keys.has(x.n));
    if (how === 'OmitType') return base.filter((x) => !keys.has(x.n));
    if (how === 'createZodDto') { const z = this.zod(up.args[0]); return z.ref === undefined ? [] : this.get(z.ref).fields; }
    return base;
  }
  literal(v) { return { s: v.type === 'Literal' ? typeof v.value : v.type === 'ArrayExpression' ? '[]' : v.type === 'NewExpression' ? v.callee.name || '' : '' }; }
  /** Decorators on a field, sorted into what they do to it. */
  rules(leaves, t) {
    const out = { rules: [], conv: [] };
    for (const x of leaves) {
      const a = x.args || [], opt = a.find((v) => v instanceof Obj);
      if (x.own || (/valid/i.test(x.pkg || '') && x.pkg !== 'class-validator')) { out.rules.push({ n: x.n, a: [], own: true }); out.checked = true; } // a rule of their own
      else if (x.pkg === 'class-validator') { if (x.n === 'IsOptional') out.opt = true; else if (x.n === 'IsNotEmpty' || x.n === 'IsDefined') out.opt = false; if (x.n !== 'IsOptional') out.rules.push({ n: x.n, a: a.filter((v) => !(v instanceof Obj && (v.get('message') !== undefined || v.get('each') !== undefined)) && !(v instanceof Fn)).slice(0, 2).map((v) => this.show(v)) }); out.checked = true; }
      else if (x.pkg === 'class-transformer') { if (x.n === 'Exclude') out.hide = opt && truth(opt.get('toPlainOnly')) !== true && truth(opt.get('toClassOnly')) === true ? undefined : 'exclude'; else if (x.n === 'Expose') out.expose = true; else out.conv.push(x.n === 'Type' && a[0] instanceof Fn ? `→ ${this.show(this.run.value(() => this.run.call(a[0], [])))}` : x.n); }
      else if (/^(ApiProperty|ApiPropertyOptional|Field|Prop|Column|\w*Column)$/.test(x.n || '')) {
        if (x.n === 'ApiPropertyOptional' || (opt && (raw(opt.get('required')) === false || raw(opt.get('nullable')) === true))) out.opt ??= true;
        const d = opt && raw(opt.get('description')); if (typeof d === 'string') out.doc = d.slice(0, 160);
        if (opt && raw(opt.get('select')) === false) out.hide = 'select';
        if (/Column$|^Prop$/.test(x.n)) out.col = true;
        if (x.n === 'Field') out.gql = true;
      } else if (x.n === 'HideField') out.hide = 'graphql';
      else if (/^(OneToMany|ManyToOne|ManyToMany|OneToOne)$/.test(x.n || '')) out.rel = true;
    }
    if (out.opt === undefined) delete out.opt;
    if (!out.rules.length) delete out.rules;
    if (!out.conv.length) delete out.conv;
    if (out.hide === undefined) delete out.hide;
    return out;
  }

  /* ---------- zod ---------- */
  zodType(q, i) { const name = q.type === 'TSTypeQuery' && q.exprName?.name; return name ? this.zod(this.run.global(i, name)) : {}; }
  zod(v) {
    if (v instanceof Obj) return this.zod(new Call(new Ext('zod', 'z.object'), [v], {}));
    const parts = [];
    for (let c = v; c instanceof Call; c = c.fn?.of) parts.unshift(c);
    if (!parts.length || !/zod/.test(v.pkg || '')) return { s: '' };
    const out = { s: '', rules: [] };
    for (const c of parts) {
      const n = last(c.name), a = c.args[0];
      if (/^(object|strictObject|looseObject)$/.test(n) && a instanceof Obj) Object.assign(out, { s: '{ … }', ref: this.add(a, () => ({ how: 'zod', ...this.placeOf(c), fields: [...a.props].map(([k, x]) => { const t = this.zod(x), { opt, rules, doc } = t; return { n: k, t: { s: t.s, ref: t.ref, list: t.list, vals: t.vals }, checked: true, ...(opt ? { opt } : {}), ...(rules?.length ? { rules } : {}), ...(doc ? { doc } : {}), ...mark(k) }; }) })) });
      else if (n === 'array') { const x = a ? this.zod(a) : out; Object.assign(out, { s: `${x.s}[]`, ref: x.ref, list: true, vals: x.vals }); }
      else if (n === 'enum' || n === 'nativeEnum') { const l = Array.isArray(a) ? a : a instanceof Obj ? [...a.props.values()] : []; Object.assign(out, { s: 'enum', vals: l.map((x) => String(x instanceof Enum && typeof x.v !== 'string' ? x.name : raw(x))).slice(0, 40) }); }
      else if (n === 'literal') Object.assign(out, { s: String(raw(a)), vals: [String(raw(a))] });
      else if (/^(optional|nullish|default|catch|prefault)$/.test(n)) out.opt = true;
      else if (n === 'describe' && typeof raw(a) === 'string') out.doc = raw(a).slice(0, 160);
      else if ((n === 'extend' || n === 'merge' || n === 'and' || n === 'safeExtend') && out.ref !== undefined) { const more = a instanceof Obj ? this.get(this.zod(new Call(new Ext('zod', 'z.object'), [a], c.at)).ref).fields : this.get(this.zod(a).ref)?.fields || [], base = this.get(out.ref); out.ref = this.add(c, () => ({ ...base, id: undefined, fields: [...base.fields.filter((f) => !more.some((x) => x.n === f.n)), ...more] })); }
      else if ((n === 'pick' || n === 'omit') && out.ref !== undefined && a instanceof Obj) { const base = this.get(out.ref); out.ref = this.add(c, () => ({ ...base, id: undefined, fields: base.fields.filter((f) => a.props.has(f.n) === (n === 'pick')) })); }
      else if (n === 'partial' && out.ref !== undefined) { const base = this.get(out.ref); out.ref = this.add(c, () => ({ ...base, id: undefined, fields: base.fields.map((f) => ({ ...f, opt: true })) })); }
      else if (n === 'union' || n === 'discriminatedUnion') { const x = (Array.isArray(a) ? a : Array.isArray(c.args[1]) ? c.args[1] : []).map((y) => this.zod(y)); Object.assign(out, x.find((y) => y.ref !== undefined) || x[0] || {}, { s: x.map((y) => y.s).join(' | ').slice(0, 80) }); }
      else if (/^(string|number|boolean|date|bigint|any|unknown|record|null|void|file|iso|coerce|instanceof|preprocess|lazy)$/.test(n) && !out.s) out.s = n;
      else if (/^(email|uuid|uuidv\d|url|cuid2?|nanoid|ulid|datetime|jwt|ipv\d|base64|int)$/.test(n)) { out.s ||= n === 'int' ? 'number' : 'string'; out.rules.push({ n, a: [] }); }
      else if (/^(min|max|length|regex|gte?|lte?|positive|nonnegative|negative|multipleOf|startsWith|endsWith|includes|nonempty|strict|refine|superRefine)$/.test(n)) out.rules.push({ n, a: a === undefined || a instanceof Fn ? [] : [this.show(a)] });
    }
    return out;
  }
  placeOf(c) { return c.at?.i === undefined ? {} : { p: this.code[c.at.i], l: c.at.l }; }

  /* ---------- Prisma ---------- */
  model(name) {
    if (!this.prisma) {
      this.prisma = new Map();
      for (const f of this.files.filter((x) => x.endsWith('.prisma')).slice(0, 200)) {
        let text = '';
        try { text = fs.readFileSync(path.join(this.root, f), 'utf8'); } catch { continue; }
        const at = (k) => text.slice(0, k).split('\n').length;
        for (const m of text.matchAll(/^(model|enum|type)\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) this.prisma.set(m[2].toLowerCase(), { name: m[2], kind: m[1], p: f, l: at(m.index), body: m[3], from: at(m.index) });
      }
    }
    const m = this.prisma.get(String(name).toLowerCase());
    if (!m || m.kind === 'enum') return undefined;
    return this.add(`prisma:${m.name}`, () => ({ name: m.name, how: 'prisma', p: m.p, l: m.l, entity: true, fields: m.body.split('\n').flatMap((row, k) => {
      const x = /^\s*(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/.exec(row);
      if (!x || /^\s*(@@|\/\/)/.test(row)) return [];
      const other = this.prisma.get(x[2].toLowerCase()), base = { String: 'string', Int: 'number', Float: 'number', Decimal: 'number', Boolean: 'boolean', DateTime: 'Date', Json: 'any', BigInt: 'bigint', Bytes: 'Buffer' }[x[2]] || x[2];
      return [{ n: x[1], l: m.from + k, t: { s: base + (x[3] ? '[]' : ''), ...(x[3] ? { list: true } : {}), ...(other?.kind === 'enum' ? { vals: [...other.body.matchAll(/^\s*(\w+)/gm)].map((y) => y[1]) } : {}) }, col: true, ...(x[4] ? { opt: true } : {}), ...(other && other.kind !== 'enum' ? { rel: true } : {}), ...mark(x[1]) }];
    }) }));
  }

  /* ---------- what a function gives back ---------- */
  /** @param c {{ i, cls }} the file and the class it is written in */
  returns(fn, c, depth = 0) {
    if (this.memo.has(fn)) return this.memo.get(fn);
    this.memo.set(fn, { s: '' });
    const vars = new Map(), list = [], inner = (n, top) => { // every return that belongs to this function
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach((x) => inner(x)); return; }
      if (!top && /Function|^Class/.test(n.type || '')) return;
      if (n.type === 'VariableDeclarator') this.names2(n.id, n.init, vars);
      if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && !vars.get(n.left.name)?.init) vars.set(n.left.name, { init: n.right });
      if (n.type === 'ReturnStatement' && n.argument) list.push(n.argument);
      for (const k in n) if (k !== 'typeAnnotation' && k !== 'returnType' && n[k] && typeof n[k] === 'object') inner(n[k]);
    };
    for (const p of fn.params) { const q = p.type === 'AssignmentPattern' ? p.left : p.type === 'TSParameterProperty' ? p.parameter : p; if (q.type === 'Identifier') vars.set(q.name, { type: q.typeAnnotation }); }
    if (fn.body?.type && fn.body.type !== 'BlockStatement') list.push(fn.body); else inner(fn.body, true);
    const all = list.map((e) => this.of(e, { ...c, vars }, depth + 1)), best = all.find((x) => x.ref !== undefined) || all.find((x) => x.s && !/^(null|undefined|void)$/.test(x.s)) || all[0] || { s: 'void' };
    const r = { ...best, ...(all.some((x) => /^(null|undefined)$/.test(x.s)) && best.s !== 'null' ? { opt: true } : {}) };
    this.memo.set(fn, r);
    return r;
  }
  names2(id, init, vars) {
    if (id.type === 'Identifier') vars.set(id.name, { type: id.typeAnnotation, init });
    else if (id.type === 'ObjectPattern' && init) { const taken = id.properties.filter((p) => p.type !== 'RestElement').map((p) => keyName(p.key)); for (const p of id.properties) { if (p.type === 'RestElement') vars.set(p.argument.name, { init, less: taken }); else if (p.value.type === 'Identifier') vars.set(p.value.name, { init, field: keyName(p.key) }); } } else if (id.type === 'ArrayPattern' && init) id.elements.forEach((e, k) => { if (e?.type === 'Identifier') vars.set(e.name, { init, at: k }); });
  }
  /** The type written for `this.x`: on a property or on the constructor. */
  declared(c, name) {
    for (const k of this.run.line(c)) {
      if (!(k instanceof Cls)) return null;
      for (const m of k.node.body.body) {
        if (m.type === 'PropertyDefinition' && keyName(m.key) === name) return { t: m.typeAnnotation?.typeAnnotation, i: k.i, init: m.value };
        if (m.kind === 'constructor') for (const p of m.value.params) { const q = p.parameter?.left || p.parameter; if (p.type === 'TSParameterProperty' && q?.name === name) return { t: q.typeAnnotation?.typeAnnotation, i: k.i }; }
      }
    }
    return null;
  }
  field(x, name) { const f = x?.ref !== undefined && this.get(x.ref).fields.find((y) => y.n === name); return f ? { ...f.t, ...(f.opt ? { opt: true } : {}) } : { s: '' }; }
  method(c, name, depth) {
    for (const k of this.run.line(c)) {
      if (!(k instanceof Cls)) return this.stored(k, c.node.superTypeArguments?.params?.[0], c.i, name);
      const m = k.node.body.body.find((x) => keyName(x.key) === name && (x.type === 'MethodDefinition' || x.value?.type === 'ArrowFunctionExpression' || x.type === 'TSAbstractMethodDefinition'));
      if (m?.value) return this.result(m.value, { i: k.i, cls: c }, depth);
    }
    return { s: '' };
  }
  /** What a function says it returns; when that says nothing, what it does return. */
  result(fn, c, depth) {
    const said = fn.returnType ? this.type(fn.returnType, c.i) : { s: '' };
    if (said.ref !== undefined || (said.s && !/^(any|unknown|object|void)$/.test(said.s)) || depth > 7 || !fn.body) return said;
    const did = this.returns(fn, c, depth);
    return did.s || did.ref !== undefined ? did : said;
  }
  /** A repository or model of a database library: what comes out of `find` is what it keeps. */
  stored(k, t, i, name) {
    if (!/typeorm|mongoose|mikro-orm|sequelize|objection/.test(k?.pkg || '') || !t) return { s: '' };
    const e = this.type(t, i);
    return /^(find|findBy|findAll|findMany|findAndCount|findAndCountBy|save\w*Many|insertMany|aggregate|query)$/.test(name) && name !== 'findOne' ? { ...e, s: `${e.s}[]`, list: true, live: true } : /^(count\w*|sum|average)$/.test(name) ? { s: 'number' } : /^exist/.test(name) ? { s: 'boolean' } : /^(delete|update|insert|softDelete|restore|upsert|remove(One|Many)|delete(One|Many)|update(One|Many))$/.test(name) ? { s: `${name}Result` } : { ...e, live: true };
  }
  of(e, c, depth = 0) {
    if (!e || depth > 12) return { s: '' };
    const go = (x) => this.of(x, c, depth + 1);
    switch (e.type) {
      case 'AwaitExpression': case 'ChainExpression': case 'TSNonNullExpression': return go(e.argument || e.expression);
      case 'TSAsExpression': case 'TSSatisfiesExpression': case 'TSTypeAssertion': { const t = this.type(e.typeAnnotation, c.i); return t.ref !== undefined || (t.s && !/^(any|unknown|const)$/.test(t.s)) ? t : go(e.expression); }
      case 'Literal': return e.value === null ? { s: 'null' } : { s: typeof e.value };
      case 'TemplateLiteral': return { s: 'string' };
      case 'UnaryExpression': return { s: e.operator === '!' ? 'boolean' : 'number' };
      case 'BinaryExpression': return { s: /^([=!<>]|in)/.test(e.operator) ? 'boolean' : [e.left, e.right].map(go).some((x) => x.s === 'string') ? 'string' : 'number' };
      case 'LogicalExpression': { const a = go(e.left); return a.ref !== undefined || (a.s && a.s !== 'null') ? a : go(e.right); }
      case 'ConditionalExpression': { const a = go(e.consequent), b = go(e.alternate); return a.ref !== undefined || !b.s || (a.s && b.ref === undefined && a.s !== 'null') ? a : b; }
      case 'ArrayExpression': { const x = e.elements[0] ? go(e.elements[0]) : { s: '' }; return { ...x, s: `${x.s}[]`, list: true }; }
      case 'ObjectExpression': return { s: '{ … }', ref: this.add(e, (s) => { s.how = 'literal'; return { how: 'literal', p: this.code[c.i], l: this.names.open(c.i).line(e.start), fields: e.properties.flatMap((p) => { if (p.type === 'SpreadElement') { const x = go(p.argument); return x.ref === undefined ? [] : this.get(x.ref).fields; } const n = keyName(p.key); return n && !p.computed ? [{ n, t: go(p.value), l: this.names.open(c.i).line(p.start), ...mark(n) }] : []; }) }; }) };
      case 'Identifier': {
        if (e.name === 'undefined') return { s: 'undefined' };
        const v = c.vars?.get(e.name);
        if (!v) { const g = this.run.global(c.i, e.name); return g instanceof Obj || Array.isArray(g) ? { s: Array.isArray(g) ? 'list' : 'object' } : typeof raw(g) === 'string' || typeof raw(g) === 'number' ? { s: typeof raw(g) } : { s: '' }; }
        if (v.known) return v.known;
        if (v.type) { const t = this.type(v.type, c.i); if (t.ref !== undefined || (t.s && !/^(any|unknown)$/.test(t.s))) return t; }
        if (!v.init || v.busy) return { s: '' };
        v.busy = true;
        try {
          if (v.at !== undefined) { const src = v.init.type === 'AwaitExpression' ? v.init.argument : v.init; if (src.type === 'CallExpression' && src.callee.property?.name === 'all' && src.arguments[0]?.type === 'ArrayExpression') return go(src.arguments[0].elements[v.at]); const x = go(v.init); return /AndCount/.test(src.callee?.property?.name || '') ? (v.at ? { s: 'number' } : x) : { ...x, s: x.s.replace(/\[\]$/, ''), list: undefined }; }
          const x = go(v.init);
          return v.field ? this.field(x, v.field) : v.less ? { ...this.derive(x, `Omit<${v.less.join(', ')}>`, (f) => f.filter((y) => !v.less.includes(y.n))) } : x;
        } finally { v.busy = false; }
      }
      case 'NewExpression': { const k = this.run.value(() => this.run.ev(e.callee, this.run.env(c.i))); return k instanceof Cls ? { s: k.name || '', ref: this.cls(k), live: true } : { s: e.callee.name || '' }; }
      case 'MemberExpression': {
        const n = e.computed ? null : e.property.name;
        if (e.object.type === 'ThisExpression' && c.cls && n) { const d = this.declared(c.cls, n); return d?.t ? this.type(d.t, d.i) : d?.init ? this.of(d.init, { i: d.i, cls: c.cls }, depth + 1) : { s: '' }; }
        const x = go(e.object);
        return n === 'length' ? { s: 'number' } : n ? this.field(x, n) : x.list ? { ...x, list: undefined, s: x.s.replace(/\[\]$/, '') } : { s: '' };
      }
      case 'CallExpression': return this.callOf(e, c, depth);
      default: return { s: '' };
    }
  }
  callOf(e, c, depth) {
    const f = e.callee, go = (x) => this.of(x, c, depth + 1), a = e.arguments;
    if (f.type === 'Identifier') {
      const r = this.names.find(c.i, f.name);
      if (/^(plainToInstance|plainToClass)$/.test(r?.name || '') && a[0]) { const k = this.run.value(() => this.run.ev(a[0], this.run.env(c.i))), many = a[1] && go(a[1]).list; return k instanceof Cls ? { s: k.name + (many ? '[]' : ''), ref: this.cls(k), live: true, ...(many ? { list: true } : {}) } : { s: '' }; }
      if (/^(instanceToPlain|classToPlain)$/.test(r?.name || '') && a[0]) return { ...go(a[0]), plain: true };
      if (r?.node) { const fn = r.node.type === 'VariableDeclarator' ? r.node.init : r.node; if (/Function/.test(fn?.type || '')) return this.result(fn, { i: r.i }, depth + 1); }
      return { s: /^String$/.test(f.name) ? 'string' : /^(Number|parseInt|parseFloat)$/.test(f.name) ? 'number' : f.name === 'Boolean' ? 'boolean' : '' };
    }
    if (f.type !== 'MemberExpression' || f.computed) return { s: '' };
    const name = f.property.name, o = f.object;
    if (o.type === 'ThisExpression' && c.cls) return this.method(c.cls, name, depth + 1);
    if (o.type === 'Super' && c.cls) { const up = this.run.up(c.cls); return up instanceof Cls ? this.method(up, name, depth + 1) : this.stored(up, c.cls.node.superTypeArguments?.params?.[0], c.cls.i, name); }
    if (o.name === 'Object' && name === 'assign' && a[0]) { const x = a.map(go).find((y) => y.ref !== undefined); return x || { s: 'object' }; }
    if (o.name === 'Promise' && name === 'all') return { s: 'list' };
    // this.prisma.user.findMany(...)
    if (o.type === 'MemberExpression' && !o.computed) {
      const k = o.object.type === 'MemberExpression' && o.object.object.type === 'ThisExpression' && c.cls ? this.run.value(() => this.run.get(this.run.inject(this.declared(c.cls, o.object.property.name)?.t, c.i) ?? new U(''), '$on')) : null, viaTx = !k && o.object.type === 'Identifier' && /^(tx|prisma|trx)$/.test(o.object.name);
      if ((k instanceof Ext && /prisma/.test(k.pkg)) || viaTx || (o.object.type === 'ThisExpression' && c.cls && this.run.line(c.cls).at(-1)?.name === 'PrismaClient')) { const ref = this.model(o.property.name); if (ref !== undefined) return this.fromPrisma(ref, name, a[0]); }
    }
    if (o.type === 'MemberExpression' && o.object.type === 'ThisExpression' && c.cls) {
      const d = this.declared(c.cls, o.property.name), t = d?.t;
      if (t?.type === 'TSTypeReference' && t.typeName.type === 'Identifier') {
        const r = this.names.find(d.i, t.typeName.name);
        if (r?.pkg) return this.stored(r, t.typeArguments?.params?.[0], d.i, name);
        const k = r?.node?.type === 'ClassDeclaration' ? this.run.place(r) : null;
        if (k instanceof Cls) return this.method(k, name, depth + 1);
        if (r?.node?.type === 'TSInterfaceDeclaration') { const m = r.node.body.body.find((x) => x.type === 'TSMethodSignature' && keyName(x.key) === name); if (m?.returnType) return this.type(m.returnType, r.i); }
      }
    }
    const x = go(o);
    if (name === 'then' && a[0]?.body) return this.inside(a[0], x, c, depth);
    if (x.list) {
      const one = { ...x, list: undefined, s: x.s.replace(/\[\]$/, '') };
      if (name === 'map' && /Function/.test(a[0]?.type || '')) { const y = this.inside(a[0], one, c, depth); return { ...y, s: `${y.s}[]`, list: true }; }
      if (/^(filter|slice|sort|reverse|concat|toSorted|exec|lean)$/.test(name)) return x;
      if (/^(find|at|pop|shift)$/.test(name)) return one;
      return { s: name === 'join' ? 'string' : name === 'some' || name === 'every' || name === 'includes' ? 'boolean' : '' };
    }
    const k = x.ref !== undefined && this.get(x.ref).cls;
    if (k) { const y = this.method(k, name, depth + 1); if (y.s || y.ref !== undefined) return y; }
    if (/^(exec|lean|populate|select|sort|limit|skip|orFail|pipe|toJSON|toObject|save)$/.test(name) && x.ref !== undefined) return x;
    return { s: /^(toString|toISOString|toUpperCase|toLowerCase|trim|join|toFixed|sign|signAsync)$/.test(name) ? 'string' : '' };
  }
  inside(fn, arg, c, depth) {
    const vars = new Map(c.vars), p = fn.params[0], q = p?.type === 'AssignmentPattern' ? p.left : p;
    if (q?.type === 'Identifier') vars.set(q.name, { known: arg });
    else if (q?.type === 'ObjectPattern') { const taken = q.properties.filter((x) => x.type !== 'RestElement').map((x) => keyName(x.key)); for (const x of q.properties) { if (x.type === 'RestElement') vars.set(x.argument.name, { known: this.derive(arg, `Omit<${taken.join(', ')}>`, (f) => f.filter((y) => !taken.includes(y.n))) }); else if (x.value.type === 'Identifier') vars.set(x.value.name, { known: this.field(arg, keyName(x.key)) }); } }
    if (fn.body.type !== 'BlockStatement') return this.of(fn.body, { ...c, vars }, depth + 1);
    let out = { s: '' };
    each(fn.body, (n) => { if (n.type === 'VariableDeclarator') this.names2(n.id, n.init, vars); });
    each(fn.body, (n) => { if (n.type === 'ReturnStatement' && n.argument && out.ref === undefined) { const y = this.of(n.argument, { ...c, vars }, depth + 1); if (y.ref !== undefined || !out.s) out = y; } });
    return out;
  }
  /** `select`, `omit` and `include` change what comes back, and Prisma obeys them exactly. */
  fromPrisma(ref, name, arg) {
    const base = this.get(ref), opt = (k) => arg?.type === 'ObjectExpression' && arg.properties.find((p) => keyName(p.key) === k)?.value, many = /Many$|^groupBy$/.test(name) && !/^(update|delete|create)Many$/.test(name);
    if (/^(count|aggregate)$/.test(name)) return { s: 'number' };
    if (/^(update|delete|create)Many$/.test(name)) return { s: '{ count }' };
    const on = (o) => (o?.type === 'ObjectExpression' ? new Set(o.properties.filter((p) => p.type === 'Property' && p.value.value !== false).map((p) => keyName(p.key))) : null), sel = on(opt('select')), less = on(opt('omit')), inc = on(opt('include')) || new Set();
    const label = sel ? `select ${[...sel]}` : less ? `omit ${[...less]}` : inc.size ? `include ${[...inc]}` : 'row';
    // A select kept in a variable cannot be read here, so nothing is claimed about its fields.
    if ((opt('select') && !sel) || (opt('omit') && !less)) return { s: base.name + (many ? '[]' : ''), ...(many ? { list: true } : {}) };
    const out = this.add(`${ref}:${label}`, () => ({ ...base, id: undefined, fields: base.fields.filter((f) => (sel ? sel.has(f.n) : less?.has(f.n) ? false : !f.rel || inc.has(f.n))) }));
    return { s: base.name + (many ? '[]' : ''), ref: out, plain: true, ...(many ? { list: true } : {}) };
  }

  /** The shapes a page needs, without what only we use. */
  pack(refs, depth = 3, most = 60) {
    let size = 0;
    const out = {}, go = (id, d) => { if (id === undefined || out[id] || size >= most) return; size++; const { cls, ...s } = this.get(id); out[id] = { ...s, id }; if (d > 0) for (const f of s.fields) go(f.t?.ref, d - 1); };
    refs.forEach((r) => go(r, depth));
    return out;
  }
}
const mark = (n) => { const k = kindOfField(n); return k ? { mark: k } : {}; };
