/** What Angular and Nest classes say about themselves in their decorators. */
import { readTemplate } from './template.js';

const LISTS = new Set(['imports', 'declarations', 'exports', 'providers', 'controllers', 'entryComponents', 'viewProviders']);
export const KINDS = new Set(['Component', 'Directive', 'Pipe', 'NgModule', 'Module', 'Injectable']);
// Methods the framework calls by itself: a service that has one works without anybody asking for it.
const STARTS = new Set(['onModuleInit', 'onApplicationBootstrap', 'onModuleDestroy', 'beforeApplicationShutdown', 'onApplicationShutdown', 'configure']);

const nameOf = (n) => (n?.type === 'Identifier' ? n.name : n?.type === 'Literal' ? String(n.value) : null);
const str = (n) => (n?.type === 'Literal' && typeof n.value === 'string' ? n.value : n?.type === 'TemplateLiteral' && !n.expressions.length ? n.quasis[0].value.cooked : null);
const bare = (n) => (['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression'].includes(n?.type) ? bare(n.expression) : n);

/**
 * The classes named in a list, as [name, node]. Only names that merely register a class count; a class handed to a
 * function or tied to a token of its own is really used. `...LIST` comes back as ['...LIST', node].
 */
export function listed(node, out = []) {
  const n = bare(node);
  if (!n) return out;
  if (n.type === 'Identifier') out.push([n.name, n]);
  else if (n.type === 'ArrayExpression') n.elements.forEach((x) => listed(x, out));
  else if (n.type === 'SpreadElement') { const a = bare(n.argument); if (a.type === 'Identifier') out.push([`...${a.name}`, a]); else listed(a, out); } else if (n.type === 'ConditionalExpression') { listed(n.consequent, out); listed(n.alternate, out); } else if (n.type === 'LogicalExpression') listed(n.right, out);
  else if (n.type === 'CallExpression' && n.callee.name === 'forwardRef' && n.arguments[0]?.type === 'ArrowFunctionExpression') listed(n.arguments[0].body, out);
  else if (n.type === 'ObjectExpression') {
    const get = (k) => bare(n.properties.find((p) => p.type === 'Property' && nameOf(p.key) === k)?.value);
    const token = get('provide'), made = get('useClass');
    if (token?.type === 'Identifier') { out.push([token.name, token]); if (made?.type === 'Identifier' && made.name === token.name) out.push([made.name, made]); }
  }
  return out;
}

const decor = (d) => { const e = d.expression; return e.type === 'CallExpression' ? [nameOf(e.callee), e.arguments[0]] : [nameOf(e), null]; };

/** @returns facts about one class, or null when no decorator of ours is on it */
export function readClass(n, line, text) {
  const all = (n.decorators || []).map(decor), mine = all.find(([k]) => KINDS.has(k)) || all.find(([k]) => k && /^[A-Z]/.test(k)); // controllers, resolvers, gateways…
  if (!mine || !n.id?.name) return null;
  const [kind, meta] = mine, out = { n: n.id.name, d: kind, l: line(n.start) };
  const props = new Map((meta?.type === 'ObjectExpression' ? meta.properties : []).filter((p) => p.type === 'Property').map((p) => [nameOf(p.key), p.value]));
  const list = (k) => (props.has(k) ? listed(props.get(k)).map(([name, at]) => [name, line(at.start)]) : undefined);
  for (const k of LISTS) { const v = list(k); if (v?.length) out[k] = v; }
  // Something in the list we cannot follow (RouterModule.forChild(…), a function): then nobody can say it gives nothing.
  if (kind === 'NgModule' || kind === 'Module') out.more = ['imports', 'exports', 'providers'].filter((k) => { const v = bare(props.get(k)); return v && (v.type !== 'ArrayExpression' || v.elements.some((x) => !listed(x).length)); });
  if (all.some(([k]) => k === 'Global')) out.global = 1;
  if (/SCHEMA/.test(JSON.stringify(props.get('schemas')?.elements?.map(nameOf) || ''))) out.lax = 1;
  if (n.superClass) out.up = n.superClass.type === 'Identifier' ? n.superClass.name : '*';
  const other = all.some(([k]) => k && !KINDS.has(k) && k !== 'Global');
  const methods = n.body.body.filter((m) => m.type === 'MethodDefinition');
  if (kind === 'Injectable') {
    const born = methods.find((m) => m.kind === 'constructor');
    const acts = born?.value.body?.body.some((s) => s.type === 'ExpressionStatement' && s.expression.type === 'CallExpression' && s.expression.callee.type !== 'Super');
    if (other || acts || methods.some((m) => STARTS.has(nameOf(m.key)) || m.decorators?.length)) out.self = 1;
  }
  if (kind === 'Pipe') out.pipe = str(props.get('name'));
  if (kind === 'Component' || kind === 'Directive') {
    out.sel = str(props.get('selector'));
    const alone = props.get('standalone');
    if (alone) out.alone = alone.value;
    if (kind === 'Component') {
      const inline = props.get('template'), url = str(props.get('templateUrl'));
      if (inline) { const t = str(inline); if (t !== null) out.tpl = readTemplate(t, line(inline.start)); else if (inline.type === 'TemplateLiteral') out.tpl = readTemplate(text.slice(inline.start + 1, inline.end - 1), line(inline.start)); else out.lost = 1; if (out.tpl) out.words = text.slice(inline.start, inline.end); } else if (url) out.url = url; else out.lost = 1;
    }
    const io = [];
    for (const m of n.body.body) {
      const name = nameOf(m.key), call = bare(m.value);
      if (!name || m.static) continue;
      for (const [k, arg] of (m.decorators || []).map(decor)) if (k === 'Input' || k === 'Output') { const a = str(arg) ?? (arg?.type === 'ObjectExpression' ? str(arg.properties.find((p) => nameOf(p.key) === 'alias')?.value) : null); io.push([k === 'Input' ? 'in' : 'out', name, line(m.start), a || name]); }
      if (m.type === 'PropertyDefinition' && call?.type === 'CallExpression') {
        const c = call.callee, f = c.type === 'MemberExpression' ? nameOf(c.object) : nameOf(c);
        if (['input', 'output', 'model', 'outputFromObservable'].includes(f)) {
          const opt = call.arguments.at(-1), a = opt?.type === 'ObjectExpression' ? str(opt.properties.find((p) => nameOf(p.key) === 'alias')?.value) : null;
          io.push([f === 'input' ? 'in' : f === 'model' ? 'both' : 'out', name, line(m.start), a || name]);
        }
      }
    }
    if (io.length) out.io = io;
  }
  return out;
}
export const isList = (key) => LISTS.has(key);
