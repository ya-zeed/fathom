/** One guard, middleware, interceptor, pipe or filter told from start to end: what it does, in which order, under which condition. */
import { Call, Cls, Fn, Inst, PROVES, U } from './run.js';

const MAIN = { guard: 'canActivate', middleware: 'use', interceptor: 'intercept', pipe: 'transform', filter: 'catch' };
const NOISE = /(^|\.)(log|debug|warn|error|verbose|info|trace|setContext|assign|fatal)$|^Logger|Exception$|Error$|^(pipe|tap|map|catchError|of|from|switchMap|lastValueFrom|firstValueFrom|throwError|finalize)(\.|$)/;
const last = (s) => s.slice(s.lastIndexOf('.') + 1);

/** A secret written in the code is pointed at elsewhere; here it is not spelled out again. */
const hush = (s) => (s && /verify|secret|sign|password|key/i.test(s) ? s.replace(/(['"`])(?:(?!\1).){1,}\1(?=\s*[),}\]])/g, '$1…$1') : s);

export function storyOf({ run, names, code, strategies, nameOf, asks }, kind, v) {
  const o = v instanceof Cls ? run.made.get(v) || new Inst(v, null) : v instanceof Inst ? v : null, out = [];
  const args = { guard: () => [new U('ctx')], middleware: () => [new U('req'), new U('res'), run.native((a) => { if (a.length) run.refuse('next(error)'); else run.tell({ t: 'next', ...run.here() }); return undefined; })], interceptor: () => [new U('ctx'), new U('next')], pipe: () => [new U('value'), new U('metadata')], filter: () => [new U('exception'), new U('ctx')] }[kind];
  const one = (title, f, a, more = {}) => {
    const t = run.decide(f, a, o, { tale: [], ...more }), lines = [];
    for (const { x, why } of t.tale) {
      const l = line(x);
      if (!l) continue;
      const row = { ...l, ...(x.i !== undefined ? { p: code[x.i], l: x.l } : {}), ...(why?.c ? { if: hush(why.c), ...(why.no ? { no: 1 } : {}) } : {}) }, was = lines.at(-1);
      if (lines.some((y) => y.t === row.t && y.l === row.l && y.p === row.p && (y.path || y.n || y.key || '') === (row.path || row.n || row.key || ''))) continue;
      // `req.headers` and then `.authorization` is one thing being read, not two.
      if (was?.t === 'read' && row.t === 'read' && row.path.startsWith(`${was.path}.`) && was.l === row.l) lines.pop();
      lines.push(row);
    }
    if (lines.length) out.push({ of: title, p: code[f.i], l: names.open(f.i)?.line(f.node.start), lines: lines.slice(0, 70), ...(t.cut ? { cut: 1 } : {}) });
  };
  const f = o ? run.get(o, MAIN[kind]) : v instanceof Fn ? v : null;
  if (f instanceof Fn) one(MAIN[kind], f, args());
  if (kind === 'guard' && o) {
    const h = run.get(o, 'handleRequest');
    if (h instanceof Fn) one('handleRequest', h, [new U('error'), new U('user'), new U('info'), new U('ctx')]);
  }
  // A passport guard hands the question on to its strategy.
  const base = v instanceof Call ? v : o && run.line(o.cls).at(-1);
  if (kind === 'guard' && base instanceof Call && base.name === 'AuthGuard') for (const n of [base.args[0]].flat().map((x) => x?.v ?? x)) {
    const s = strategies.find((x) => x.name === n);
    if (!s?.cls) continue;
    const i = new Inst(s.cls, null), g = run.get(i, 'validate');
    if (g instanceof Fn) one(`${s.n}.validate`, g, g.node.params.map((p) => new U(p.name || '')));
  }
  return out;

  function line(x) {
    switch (x.t) {
      case 'read': return { t: 'read', path: x.path };
      case 'set': return { t: 'set', path: x.path };
      case 'env': return { t: 'env', n: x.n };
      case 'next': return { t: 'next' };
      case 'meta': return { t: 'meta', key: x.key, on: x.on };
      case 'compare': { const vals = x.values.flatMap(asks).filter(Boolean).slice(0, 8); return vals.length ? { t: 'compare', path: x.path, vals } : null; }
      case 'throw': return { t: 'throw', n: x.n, status: x.status, msg: x.msg };
      case 'return': return { t: 'return', v: x.v, src: hush(x.src) };
      case 'blind': return /canActivate$/.test(x.n) || !x.n || NOISE.test(x.n) ? null : { t: 'ask', n: x.n };
      case 'res': return { t: 'res', n: x.k };
      case 'call': if (/canActivate$/.test(x.n)) return { t: 'super', n: nameOf(x.of) }; return NOISE.test(x.n) || /^(isNil|isDefined|isEmpty|isString)/.test(last(x.n)) || x.pkg === 'rxjs' ? null : { t: 'call', n: x.n.replace(/^default\.?/, '') || x.pkg, pkg: x.pkg, ...(PROVES.test(x.n) ? { proves: 1 } : {}) };
      default: return null;
    }
  }
}
/** What Nest has to hand to its constructor. */
export function needs(names, v) {
  const c = v instanceof Inst ? v.cls : v;
  if (!(c instanceof Cls)) return [];
  const m = c.node.body.body.find((x) => x.kind === 'constructor');
  return (m?.value.params || []).map((p) => { const q = p.parameter || p, id = q.left || q, t = id.typeAnnotation?.typeAnnotation; return { n: id.name, t: t ? names.open(c.i).text.slice(t.start, t.end).slice(0, 80) : '' }; });
}
export { MAIN };
