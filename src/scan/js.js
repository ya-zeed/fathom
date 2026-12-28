/** What one JavaScript or TypeScript file offers and asks for, down to each name. */
import { parseSync } from 'oxc-parser';
import { KINDS, isList, listed, readClass } from './decor.js';
import { hashText, lex, fingerprints, shapeHash } from './lex.js';

const LANG = { ts: 'ts', mts: 'ts', cts: 'ts', tsx: 'tsx', js: 'jsx', mjs: 'jsx', cjs: 'jsx', jsx: 'jsx', vue: 'ts', svelte: 'ts', astro: 'tsx' };
// Called by a framework or the language, never by name in the project.
const HOOKS = new Set(('constructor render componentDidMount componentDidUpdate componentWillUnmount componentDidCatch getSnapshotBeforeUpdate shouldComponentUpdate getDerivedStateFromProps getDerivedStateFromError '
  + 'ngOnInit ngOnDestroy ngOnChanges ngDoCheck ngAfterViewInit ngAfterViewChecked ngAfterContentInit ngAfterContentChecked onModuleInit onModuleDestroy onApplicationBootstrap onApplicationShutdown beforeApplicationShutdown configure '
  + 'connectedCallback disconnectedCallback attributeChangedCallback adoptedCallback up down toString toJSON valueOf then catch finally next return throw setup install transform canActivate intercept use validate').split(' '));
const PATHISH = /^[\w@~.$[\]()+*{},-]*[/.][\w@~./$[\]()+*{},-]*$/;
const WORD = /^[A-Za-z_$][\w$]*$/;
export const FN_TOKENS = 60;

const DECL = new Set(['FunctionDeclaration', 'ClassDeclaration', 'TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSEnumDeclaration', 'TSModuleDeclaration', 'TSDeclareFunction']);
const TYPE_KINDS = new Set(['type', 'interface']);

export function lineIndex(text) {
  const at = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) at.push(i + 1);
  return (pos) => { let lo = 0, hi = at.length; while (lo < hi) { const m = (lo + hi) >> 1; if (at[m] <= pos) lo = m + 1; else hi = m; } return lo; };
}

const nameOf = (n) => (n?.type === 'Identifier' ? n.name : n?.type === 'Literal' ? String(n.value) : null);
const str = (n) => (n?.type === 'Literal' && typeof n.value === 'string' ? n.value : n?.type === 'TemplateLiteral' && !n.expressions.length ? n.quasis[0].value.cooked : null);
/** `./pages/${name}.vue` → ./pages/**\/*.vue, the way bundlers read it. */
const globOf = (n) => {
  if (n?.type === 'TemplateLiteral' && n.expressions.length) {
    const q = n.quasis.map((x) => x.value.cooked);
    if (!/^(\.{1,2}|@|~)?\//.test(q[0]) || !q[0].includes('/')) return null;
    const tail = q[q.length - 1];
    return `${q[0].slice(0, q[0].lastIndexOf('/') + 1)}**/*${/^[^/]*\.\w+$/.test(tail) ? tail : ''}`;
  }
  return null;
};
const kindOf = (name, node, tsx) => {
  const t = node?.type;
  if (t === 'TSInterfaceDeclaration') return 'interface';
  if (t === 'TSTypeAliasDeclaration') return 'type';
  if (t === 'TSEnumDeclaration') return 'enum';
  if (t === 'TSModuleDeclaration') return 'namespace';
  if (t === 'ClassDeclaration' || t === 'ClassExpression') return 'class';
  const fn = t === 'FunctionDeclaration' || t === 'TSDeclareFunction' || t === 'ArrowFunctionExpression' || t === 'FunctionExpression';
  const wrapped = t === 'CallExpression' && /^(memo|forwardRef|observer|styled|lazy|dynamic|defineComponent|component\$)$/.test(node.callee.type === 'MemberExpression' ? (node.callee.property.name === 'memo' || node.callee.property.name === 'forwardRef' || node.callee.property.name === 'lazy' ? node.callee.property.name : node.callee.object?.name) : node.callee.name);
  if ((fn || wrapped) && tsx && /^[A-Z][a-z0-9]|^[A-Z]$/.test(name)) return 'component';
  if (fn && /^use[A-Z]/.test(name)) return 'hook';
  return fn ? 'function' : 'const';
};
/** Every name a pattern binds. */
function bound(p, out = []) {
  if (!p) return out;
  if (p.type === 'Identifier') out.push(p);
  else if (p.type === 'ObjectPattern') p.properties.forEach((x) => bound(x.type === 'RestElement' ? x.argument : x.value, out));
  else if (p.type === 'ArrayPattern') p.elements.forEach((x) => bound(x, out));
  else if (p.type === 'AssignmentPattern') bound(p.left, out);
  else if (p.type === 'RestElement') bound(p.argument, out);
  else if (p.type === 'TSParameterProperty') bound(p.parameter, out);
  return out;
}

/** Names picked from a module by a destructuring pattern; ['*'] when it cannot be told. */
const picked = (p) => (p?.type === 'ObjectPattern' && p.properties.every((x) => x.type === 'Property' && !x.computed) ? p.properties.map((x) => nameOf(x.key)) : ['*']);

/**
 * @param {string} code what to parse; same length and lines as `text`, with non-script parts blanked
 * @param {object} extra words and tags found outside the script (templates)
 */
export function readJs(file, text, { code = text, extra, wantAlias, wantFree, fp = true } = {}) {
  const ext = file.slice(file.lastIndexOf('.') + 1);
  const line = lineIndex(text);
  const out = { lines: line(text.length), imports: [], exports: [], stars: [], members: [], fns: [], mentions: new Set(), paths: new Set(), side: false };
  let ast = parseSync(file, code, { lang: LANG[ext] || 'jsx', sourceType: 'module' });
  if (ast.errors.length && !ast.program.body.length) ast = parseSync(file, code, { lang: LANG[ext] === 'ts' ? 'tsx' : 'ts', sourceType: 'module' });
  const broken = ast.errors.length > 0 && !ast.program.body.length;
  if (broken) {
    out.broken = ast.errors[0].message;
    // Better a rough list of imports than a hole in the map.
    for (const m of code.matchAll(/(?:from\s*|import\s*\(?\s*|require\s*\(\s*)(['"])([^'"\n]+)\1/g)) out.imports.push({ s: m[2], k: 'static', l: line(m.index), n: ['*'] });
  }
  const tok = fp ? lex(text) : null;
  const refs = new Map(), nsRefs = new Map(), nsNames = new Map(), assigned = new Map(), importedAs = new Map();
  const ref = (n) => refs.set(n, (refs.get(n) || 0) + 1);
  const nsRef = (obj, name) => { nsRefs.set(obj, (nsRefs.get(obj) || 0) + 1); let s = nsNames.get(obj); if (!s) nsNames.set(obj, (s = new Set())); s.add(name); };
  const importLines = new Set();
  const addImport = (imp, node) => { imp.l = line(node.start); out.imports.push(imp); return imp; };
  const bindImport = (local, imp, name) => importedAs.set(local, { imp, name });
  // Angular and Nest: classes with their decorators, and names that appear only to be registered somewhere.
  const wired = /@[A-Z]\w*\s*\(|\bproviders\s*:/.test(code), ng = [], reg = new Map(), regAt = new Map(), lists = new Map();
  let inMeta = false;
  const register = (node) => { for (const [name, at] of listed(node)) { const k = name.replace('...', ''); reg.set(k, (reg.get(k) || 0) + 1); if (!regAt.has(k)) regAt.set(k, line(at.start)); } };
  const fnStack = [];
  const bind = (nodes) => { for (const f of fnStack) for (const n of nodes) f.locals.add(n.name); };

  const body = ast.program.body;
  const tsx = ['tsx', 'jsx', 'js', 'vue', 'svelte'].includes(ext);
  const addExport = (n, node, k, local = n, more) => out.exports.push({ n, k, l: line(node.start), e: line(node.end), ...(TYPE_KINDS.has(k) ? { t: 1 } : {}), local, ...more });

  /* ---- top level: imports and exports ---- */
  const locals = new Map(); // top-level declarations: name -> node
  for (const n of body) {
    if (DECL.has(n.type) && n.id?.name) locals.set(n.id.name, n);
    if (n.type === 'VariableDeclaration') for (const d of n.declarations) for (const b of bound(d.id)) locals.set(b.name, d.id === b ? { ...d.init, start: d.start, end: d.end, type: d.init?.type } : d);
    if (n.type === 'ImportDeclaration') {
      for (let l = line(n.start); l <= line(n.end); l++) importLines.add(l);
      const names = [], allType = n.importKind === 'type' || (n.specifiers.length > 0 && n.specifiers.every((s) => s.importKind === 'type'));
      const imp = addImport({ s: n.source.value, k: n.specifiers.length ? 'static' : 'side', n: names, ...(allType ? { t: 1 } : {}) }, n);
      for (const s of n.specifiers) {
        const name = s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportNamespaceSpecifier' ? '*' : nameOf(s.imported);
        names.push(name);
        bindImport(s.local.name, imp, name);
      }
    }
    if (n.type === 'TSImportEqualsDeclaration' && n.moduleReference.type === 'TSExternalModuleReference') bindImport(n.id.name, addImport({ s: n.moduleReference.expression.value, k: 'require', n: ['*'] }, n), '*');
  }
  for (const n of body) {
    if (n.type === 'ExportAllDeclaration') {
      for (let l = line(n.start); l <= line(n.end); l++) importLines.add(l);
      if (n.exported) out.exports.push({ n: nameOf(n.exported), k: 'reexport', l: line(n.start), e: line(n.end), from: n.source.value, im: '*' });
      else out.stars.push({ s: n.source.value, l: line(n.start), ...(n.exportKind === 'type' ? { t: 1 } : {}) });
      addImport({ s: n.source.value, k: 'reexport', n: [], ...(n.exportKind === 'type' ? { t: 1 } : {}) }, n);
    } else if (n.type === 'ExportNamedDeclaration') {
      const typed = n.exportKind === 'type';
      if (n.source) {
        for (let l = line(n.start); l <= line(n.end); l++) importLines.add(l);
        addImport({ s: n.source.value, k: 'reexport', n: [], ...(typed ? { t: 1 } : {}) }, n);
        for (const s of n.specifiers) out.exports.push({ n: nameOf(s.exported), k: 'reexport', l: line(s.start), e: line(s.end), from: n.source.value, im: nameOf(s.local) });
      } else if (n.declaration) {
        const d = n.declaration;
        if (d.type === 'VariableDeclaration') for (const v of d.declarations) for (const b of bound(v.id)) addExport(b.name, d.declarations.length > 1 ? v : n, kindOf(b.name, v.id === b ? v.init : null, tsx));
        else if (d.id?.name && !out.exports.some((x) => x.n === d.id.name && x.k === kindOf(d.id.name, d, tsx))) addExport(d.id.name, n, kindOf(d.id.name, d, tsx));
      } else {
        for (const s of n.specifiers) {
          const local = nameOf(s.local), name = nameOf(s.exported), via = importedAs.get(local);
          if (via) out.exports.push({ n: name, k: 'reexport', l: line(s.start), e: line(s.end), from: via.imp.s, im: via.name, local });
          else addExport(name, locals.get(local) || s, kindOf(local, locals.get(local), tsx), local);
        }
      }
    } else if (n.type === 'ExportDefaultDeclaration') {
      const d = n.declaration, id = d.type === 'Identifier' ? d.name : d.id?.name;
      const via = d.type === 'Identifier' && importedAs.get(id);
      if (via) out.exports.push({ n: 'default', k: 'reexport', l: line(n.start), e: line(n.end), from: via.imp.s, im: via.name, local: id });
      else {
        const target = d.type === 'Identifier' ? locals.get(id) : d;
        addExport('default', target?.start !== undefined ? target : n, kindOf(id || file.replace(/^.*\/|\..*$/g, ''), target, tsx), id || null, id ? { as: id } : undefined);
      }
    } else if (n.type === 'TSExportAssignment') addExport('default', n, 'const', nameOf(n.expression));
    else if (n.type === 'ExpressionStatement' && !n.directive) out.side = true;
  }

  /* ---- everything else ---- */
  const mention = (n) => { if (n) out.mentions.add(n); };
  const isImportCall = (n) => n?.type === 'ImportExpression' || (n?.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'require' && str(n.arguments[0]) !== null);
  const importOf = (n) => (n?.type === 'AwaitExpression' ? importOf(n.argument) : isImportCall(n) ? n : null);
  const handled = new Set();
  function dynamic(n, names) {
    handled.add(n);
    const src = n.type === 'ImportExpression' ? n.source : n.arguments[0], s = str(src);
    if (s !== null) return addImport({ s, k: n.type === 'ImportExpression' ? 'dynamic' : 'require', n: names }, n);
    const g = globOf(src);
    if (g) return addImport({ s: g, k: 'glob', n: ['*'] }, n);
    return null;
  }
  function func(n, name, owner) {
    if (!n.body) return;
    const f = { name, locals: new Set() };
    fnStack.push(f);
    bind(n.params.flatMap((p) => bound(p)));
    n.params.forEach((p) => visit(p, n, 'params'));
    visit(n.returnType, n); visit(n.typeParameters, n); visit(n.body, n);
    fnStack.pop();
    if (name && tok) {
      const { hash, count } = shapeHash(text, tok, n.start, n.end, f.locals, name);
      if (count >= FN_TOKENS) out.fns.push({ n: owner ? `${owner}.${name}` : name, l: line(n.start), e: line(n.end), h: hash, c: count });
    }
  }
  function member(owner, m, info) {
    const name = nameOf(m.key);
    if (!name || m.computed || HOOKS.has(name) || m.kind === 'constructor' || m.kind === 'get' || m.kind === 'set') return;
    const v = m.value;
    if (!v || !(v.type === 'FunctionExpression' || v.type === 'ArrowFunctionExpression')) return;
    if (m.decorators?.length || m.override || info) return;
    out.members.push({ o: owner, n: name, l: line(m.start), e: line(m.end), ...(m.accessibility === 'private' ? { p: 1 } : {}) });
  }
  function klass(n) {
    const name = n.id?.name;
    if (n.superClass) visit(n.superClass, n);
    visit(n.superTypeArguments, n); visit(n.typeParameters, n);
    const info = wired && readClass(n, line, text);
    if (info) { if (info.words) { for (const w of info.words.matchAll(/[A-Za-z_$][\w$]*/g)) mention(w[0]); delete info.words; } ng.push(info); }
    inMeta = Boolean(info && KINDS.has(info.d));
    n.decorators?.forEach((d) => visit(d, n));
    inMeta = false;
    n.implements?.forEach((i) => visit(i, n));
    // A subclass or an implementation can be called through its parent, so its methods cannot be judged by name.
    const contract = Boolean(n.superClass || n.implements?.length);
    for (const m of n.body.body) {
      m.decorators?.forEach((d) => visit(d, m));
      if (m.computed) visit(m.key, m);
      if (name) member(name, m, contract);
      visit(m.typeAnnotation, m);
      const v = m.value;
      if (v?.type === 'FunctionExpression' || v?.type === 'ArrowFunctionExpression') func(v, nameOf(m.key), name);
      else if (m.type === 'StaticBlock') m.body.forEach((x) => visit(x, m));
      else visit(v, m);
    }
  }
  function visit(n, parent, slot) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { for (const x of n) visit(x, parent, slot); return; }
    switch (n.type) {
      case 'ImportDeclaration': case 'ExportAllDeclaration': case 'TSImportEqualsDeclaration': return;
      case 'ExportNamedDeclaration': if (n.declaration) visit(n.declaration, n); return;
      case 'ExportDefaultDeclaration': if (n.declaration.type !== 'Identifier') visit(n.declaration, n); return;
      case 'Identifier': ref(n.name); if (n.typeAnnotation) visit(n.typeAnnotation, n); return;
      case 'JSXIdentifier': if (/^[A-Z_$]/.test(n.name)) ref(n.name); return;
      case 'JSXAttribute': visit(n.value, n); return;
      case 'JSXMemberExpression': { let o = n; while (o.object?.type === 'JSXMemberExpression') o = o.object; ref(o.object.name); nsRef(o.object.name, o.property.name); mention(n.property.name); return; }
      case 'TSQualifiedName': { if (n.left.type === 'Identifier') { ref(n.left.name); nsRef(n.left.name, n.right.name); } else visit(n.left, n); return; }
      case 'Literal': {
        if (typeof n.value !== 'string') return;
        const v = n.value;
        if (v.length < 80 && WORD.test(v)) mention(v);
        else if (v.length < 200 && PATHISH.test(v) && out.paths.size < 300) out.paths.add(v);
        return;
      }
      case 'MemberExpression': {
        const imp = importOf(n.object);
        if (imp && !n.computed) { dynamic(imp, [n.property.name]); return; }
        visit(n.object, n);
        if (n.computed) { visit(n.property, n); if (n.object.type === 'Identifier' && str(n.property)) nsRef(n.object.name, str(n.property)); } else { mention(n.property.name); if (n.object.type === 'Identifier') nsRef(n.object.name, n.property.name); }
        return;
      }
      case 'ImportExpression': if (!handled.has(n)) { dynamic(n, ['*']); visit(n.source, n); } return;
      case 'TSImportType': {
        const s = str(n.source) ?? str(n.argument) ?? str(n.argument?.literal);
        let q = n.qualifier; while (q?.type === 'TSQualifiedName') q = q.left;
        if (s) addImport({ s, k: 'static', t: 1, n: [q?.name || '*'] }, n);
        visit(n.typeArguments, n);
        return;
      }
      case 'CallExpression': {
        const c = n.callee, a0 = n.arguments[0];
        if (isImportCall(n)) { if (!handled.has(n)) dynamic(n, ['*']); return; }
        if (c.type === 'MemberExpression' && c.property.name === 'then' && c.object.type === 'ImportExpression' && /Function/.test(a0?.type || '')) {
          const p = a0.params[0];
          if (p?.type === 'Identifier') {
            const imp = dynamic(c.object, []);
            const before = new Set(nsNames.get(p.name)); const had = [refs.get(p.name) || 0, nsRefs.get(p.name) || 0];
            nsNames.set(p.name, new Set());
            func(a0, null);
            const names = [...nsNames.get(p.name)];
            // The parameter itself counts once as a binding.
            const whole = (refs.get(p.name) || 0) - had[0] - 1 > (nsRefs.get(p.name) || 0) - had[1];
            before.forEach((x) => nsNames.get(p.name).add(x));
            if (imp) imp.n = whole || !names.length ? ['*'] : names;
          } else { dynamic(c.object, picked(p)); func(a0, null); }
          n.arguments.slice(1).forEach((x) => visit(x, n));
          return;
        }
        // Test doubles name a module without using it.
        if (c.type === 'MemberExpression' && /^(jest|vi)$/.test(c.object.name) && /^(mock|unmock|doMock|dontMock|requireActual|importActual|requireMock|importMock|setMock)$/.test(c.property.name) && (str(a0) !== null || isImportCall(a0))) { handled.add(a0); n.arguments.slice(1).forEach((x) => visit(x, n)); return; }
        if (c.type === 'MemberExpression' && /^glob(Eager)?$/.test(c.property.name) && c.object.type === 'MetaProperty') {
          const globs = a0?.type === 'ArrayExpression' ? a0.elements.map(str) : [str(a0)];
          for (const g of globs) if (g && !g.startsWith('!')) addImport({ s: g, k: 'glob', n: ['*'] }, n);
          n.arguments.slice(1).forEach((x) => visit(x, n));
          return;
        }
        if (c.type === 'MemberExpression' && c.object.name === 'require' && c.property.name === 'context' && str(a0)) { addImport({ s: `${str(a0).replace(/\/$/, '')}/**`, k: 'glob', n: ['*'] }, n); return; }
        if (c.type === 'MemberExpression' && c.object.name === 'require' && c.property.name === 'resolve' && str(a0)) { addImport({ s: str(a0), k: 'url', n: ['*'] }, n); return; }
        break;
      }
      case 'NewExpression': {
        const [a, b] = n.arguments;
        if (n.callee.name === 'URL' && str(a) && b?.type === 'MemberExpression' && b.object.type === 'MetaProperty') { addImport({ s: /^[./]/.test(str(a)) ? str(a) : `./${str(a)}`, k: 'url', n: ['*'] }, n); return; }
        break;
      }
      case 'VariableDeclarator': {
        const names = bound(n.id); bind(names);
        visit(n.id.typeAnnotation, n);
        if (n.id.type !== 'Identifier') visit(n.id, n, 'pattern');
        const imp = importOf(n.init);
        if (imp) {
          if (n.id.type === 'Identifier') { const r = dynamic(imp, ['*']); if (r) bindImport(n.id.name, r, '*'); } else dynamic(imp, picked(n.id));
          return;
        }
        const v = n.init;
        if (n.id.type === 'Identifier' && /^(ArrowFunction|Function)Expression$/.test(v?.type || '')) { func(v, n.id.name); return; }
        if (n.id.type === 'Identifier') {
          const obj = v?.type === 'TSAsExpression' || v?.type === 'TSSatisfiesExpression' ? v.expression : v;
          if (obj?.type === 'ObjectExpression' && !fnStack.length) for (const p of obj.properties) if (p.type === 'Property') member(n.id.name, p);
          if (v?.type === 'CallExpression') { // memo(() => …), forwardRef(function …)
            const f = v.arguments.find((x) => /^(ArrowFunction|Function)Expression$/.test(x.type));
            if (f && !fnStack.length) { visit(v.callee, v); visit(v.typeArguments, v); v.arguments.forEach((x) => (x === f ? func(f, n.id.name) : visit(x, v))); return; }
          }
        }
        visit(v, n);
        return;
      }
      case 'AssignmentExpression': {
        // module.exports = …, exports.x = …
        const lhs = n.left;
        if (lhs.type === 'MemberExpression' && !lhs.computed) {
          const isModule = lhs.object.name === 'module' && lhs.property.name === 'exports';
          const isNamed = lhs.object.name === 'exports' || (lhs.object.type === 'MemberExpression' && lhs.object.object.name === 'module' && lhs.object.property.name === 'exports');
          if (isModule) {
            if (!out.exports.some((x) => x.n === 'default')) addExport('default', n, 'const', nameOf(n.right));
            if (n.right.type === 'ObjectExpression') for (const p of n.right.properties) if (p.type === 'Property' && nameOf(p.key)) addExport(nameOf(p.key), p, 'const', nameOf(p.value), { cjs: 1 });
          } else if (isNamed && lhs.property.name !== '__esModule') addExport(lhs.property.name, n, kindOf(lhs.property.name, n.right, tsx), nameOf(n.right), { cjs: 1 });
        }
        break;
      }
      case 'FunctionDeclaration': bind([n.id].filter(Boolean)); func(n, n.id?.name); return;
      case 'FunctionExpression': case 'ArrowFunctionExpression': func(n, slot === 'default' ? 'default' : null); return;
      case 'ClassDeclaration': case 'ClassExpression': klass(n); return;
      case 'TSModuleDeclaration': visit(n.body, n); return;
      case 'TSEnumDeclaration': (n.body?.members || n.members || []).forEach((m) => visit(m.initializer, m)); return;
      case 'TSInterfaceDeclaration': visit(n.typeParameters, n); visit(n.extends, n); visit(n.body, n); return;
      case 'TSTypeAliasDeclaration': visit(n.typeParameters, n); visit(n.typeAnnotation, n); return;
      case 'Property':
        if (slot === 'pattern') { if (!n.computed) mention(nameOf(n.key)); else visit(n.key, n); if (n.value.type === 'AssignmentPattern') { visit(n.value.right, n); if (n.value.left.type !== 'Identifier') visit(n.value.left, n, 'pattern'); } else if (n.value.type !== 'Identifier') visit(n.value, n, 'pattern'); return; }
        if (n.computed) visit(n.key, n);
        if (wired && !n.computed && (inMeta ? isList(nameOf(n.key)) : nameOf(n.key) === 'providers')) register(n.value);
        if (wantAlias && !n.computed && nameOf(n.key) === 'alias') alias(n.value);
        if (/^(ArrowFunction|Function)Expression$/.test(n.value.type)) func(n.value, nameOf(n.key)); else visit(n.value, n);
        return;
      case 'ObjectPattern': for (const p of n.properties) if (p.type === 'Property') visit(p, n, 'pattern'); return;
      case 'ArrayPattern': for (const p of n.elements) if (p && p.type !== 'Identifier') visit(p, n, 'pattern'); return;
      case 'LabeledStatement': visit(n.body, n); return;
      default: break;
    }
    for (const k in n) {
      if (k === 'type' || k === 'start' || k === 'end' || k === 'id' || k === 'label') continue;
      if (k === 'key' && !n.computed) continue;
      const v = n[k];
      if (v && typeof v === 'object') visit(v, n, k);
    }
  }
  /** Bundler aliases: the last string in each value is the folder, whatever wraps it. */
  function alias(v) {
    out.alias ||= [];
    const text1 = (x) => { const s = []; const go = (y) => { if (!y || typeof y !== 'object') return; if (Array.isArray(y)) { y.forEach(go); return; } const t = str(y); if (t !== null) { s.push(t); return; } for (const k in y) if (y[k] && typeof y[k] === 'object') go(y[k]); }; go(x); return s.join('/'); };
    if (v.type === 'ObjectExpression') for (const p of v.properties) if (p.type === 'Property' && nameOf(p.key)) out.alias.push([nameOf(p.key), text1(p.value)]);
    if (v.type === 'ArrayExpression') for (const o of v.elements) if (o?.type === 'ObjectExpression') { const f = o.properties.find((p) => nameOf(p.key) === 'find'), r = o.properties.find((p) => nameOf(p.key) === 'replacement'); if (f && r) out.alias.push([str(f.value) ?? f.value.regex?.pattern.replace(/^\^|\\|\$$/g, '') ?? '', text1(r.value)]); }
  }
  // `const COMPONENTS = [A, B]` that is only ever spread into such a list registers what is in it.
  for (const [name, v] of [...locals, ...body.filter((n) => n.type === 'ExportNamedDeclaration' && n.declaration?.type === 'VariableDeclaration').flatMap((n) => n.declaration.declarations.filter((d) => d.id.name).map((d) => [d.id.name, d.init]))]) {
    const a = v?.type === 'ArrayExpression' ? v : v?.type === 'TSAsExpression' || v?.type === 'TSSatisfiesExpression' ? v.expression : null;
    if (a?.type === 'ArrayExpression' && a.elements.length && a.elements.every((x) => listed(x).length)) lists.set(name, listed({ ...a, type: 'ArrayExpression' }).map(([x, at]) => [x, line(at.start)]));
  }
  for (const n of body) visit(n, ast.program, n.type === 'ExportDefaultDeclaration' ? 'default' : undefined);

  /* ---- templates ---- */
  if (extra) {
    for (const w of extra.words) { ref(w); mention(w); }
    for (const [o, p] of extra.dotted) { ref(o); nsRef(o, p); }
    if (extra.component) out.exports.push({ n: 'default', k: 'component', l: 1, e: out.lines, local: null, as: extra.component });
  }

  // Files loaded by listing a folder: remember which folders are named.
  if (/\b(readdir(Sync)?|glob(Sync|by)?|fg|requireAll|requireContext|import\.meta\.glob)\s*\(/.test(code)) {
    out.scan = [];
    for (const m of code.matchAll(/(?:join|resolve)\(\s*(?:__dirname|import\.meta\.dirname)\s*,\s*((?:['"][\w./-]+['"]\s*,?\s*)+)\)/g)) out.scan.push([...m[1].matchAll(/['"]([\w./-]+)['"]/g)].map((x) => x[1]).join('/'));
    if (/readdir(Sync)?\(\s*__dirname/.test(code)) out.scan.push('.');
  }

  /* ---- settle ---- */
  // `import * as api` that is only ever read as api.x asks for x, not for everything.
  for (const [local, { imp, name }] of importedAs) {
    if (name === '*' && imp.n.includes('*')) {
      const names = nsNames.get(local);
      const reexported = out.exports.some((x) => x.k === 'reexport' && x.local === local);
      if (!reexported && names?.size && (refs.get(local) || 0) <= (nsRefs.get(local) || 0)) imp.n = [...imp.n.filter((x) => x !== '*'), ...names];
      else if (reexported && !(refs.get(local) > 0)) imp.n = imp.n.filter((x) => x !== '*');
    }
  }
  // A name that is only imported to be exported again is passing through, not being used.
  for (const x of out.exports) {
    if (x.k !== 'reexport' || !x.local) continue;
    const via = importedAs.get(x.local);
    if (via && !(refs.get(x.local) > 0)) { via.imp.n = via.imp.n.filter((y) => y !== via.name); if (!via.imp.n.length) via.imp.k = 'reexport'; }
  }
  if (ng.length || reg.size || lists.size) {
    const shown = new Set(out.exports.filter((x) => x.local).map((x) => x.local)), only = (name) => (reg.get(name) || 0) > 0 && (refs.get(name) || 0) <= reg.get(name);
    for (const [name, items] of lists) {
      const outside = shown.has(name) && !only(name) && !(refs.get(name) > 0);
      if (only(name) || outside) for (const [x, l] of items) { const k = x.replace('...', ''); reg.set(k, (reg.get(k) || 0) + 1); if (!regAt.has(k)) regAt.set(k, l); if (outside) (out.via ||= {})[k] = name; } else lists.delete(name);
    }
    for (const [local, { imp, name }] of importedAs) if (only(local)) (imp.r ||= []).push([name, out.via?.[local], regAt.get(local)]);
    if (ng.length) out.ng = ng;
    if (lists.size) out.lists = Object.fromEntries(lists);
    const named = new Set([...ng.flatMap((c) => [c.up, ...['imports', 'declarations', 'exports', 'providers', 'controllers'].flatMap((k) => (c[k] || []).map(([x]) => x))]), ...[...lists.values()].flat().map(([x]) => x)].filter(Boolean).map((x) => x.replace('...', '')));
    out.binds = Object.fromEntries([...named].filter((x) => importedAs.has(x)).map((x) => { const { imp, name } = importedAs.get(x); return [x, [imp.s, name]]; }));
    for (const x of out.exports) if (x.local && only(x.local)) x.reg = 1;
  }
  delete out.via;
  for (const x of out.exports) { if (x.k !== 'reexport') x.u = x.reg ? 0 : x.local ? refs.get(x.local) || 0 : 0; delete x.local; }
  if (extra?.tags.size) out.tags = [...extra.tags].filter((t) => !importedAs.has(t) && !locals.has(t));
  if (wantFree) out.free = [...refs.keys()].filter((r) => !importedAs.has(r) && !locals.has(r));
  if (tok) out.fp = fingerprints(text, tok, (l) => importLines.has(l));
  out.hash = hashText(text.replace(/\s+/g, ' '));
  return out;
}

/** Evaluate a JSON-with-comments file (tsconfig and friends) with the same parser. */
export function readJsonc(text) {
  const r = parseSync('x.js', `(${text.replace(/^\uFEFF/, '')}\n)`, { lang: 'js', preserveParens: false });
  const val = (n) => {
    if (!n) return undefined;
    if (n.type === 'ObjectExpression') return Object.fromEntries(n.properties.filter((p) => p.type === 'Property').map((p) => [nameOf(p.key), val(p.value)]));
    if (n.type === 'ArrayExpression') return n.elements.map(val);
    if (n.type === 'UnaryExpression') return -val(n.argument);
    return n.value;
  };
  const e = r.program.body[0];
  return e?.type === 'ExpressionStatement' ? val(e.expression) : undefined;
}
