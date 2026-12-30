/** Opens files again as syntax trees and answers what a name in one of them stands for, across files. */
import fs from 'node:fs';
import path from 'node:path';
import { parseSync } from 'oxc-parser';
import { lineIndex } from '../js.js';

const LANG = { ts: 'ts', mts: 'ts', cts: 'ts', tsx: 'tsx', js: 'jsx', mjs: 'jsx', cjs: 'jsx', jsx: 'jsx' };
const nameOf = (n) => (n?.type === 'Identifier' ? n.name : n?.type === 'Literal' ? String(n.value) : null);

export class Names {
  constructor({ root, code, resolver }) { Object.assign(this, { root, code, resolver, index: new Map(code.map((f, i) => [f, i])), files: new Map() }); }

  /** One file: its statements, what it declares, imports and exports. Null when it cannot be read. */
  open(i) {
    if (this.files.has(i)) return this.files.get(i);
    let out = null;
    const ext = this.code[i].slice(this.code[i].lastIndexOf('.') + 1);
    try {
      const text = LANG[ext] ? fs.readFileSync(path.join(this.root, this.code[i]), 'utf8') : '';
      if (text && text.length < 1_500_000) out = this.read(i, text, parseSync(this.code[i], text, { lang: LANG[ext], sourceType: 'module', preserveParens: false }).program.body);
    } catch { /* gone or unreadable: the names in it stay unknown */ }
    this.files.set(i, out);
    return out;
  }
  read(i, text, body) {
    const f = { i, text, body, line: lineIndex(text), decls: new Map(), imports: new Map(), exports: new Map(), stars: [] };
    const declare = (d, on) => {
      if (d.type === 'VariableDeclaration') for (const v of d.declarations) on(v.id.type === 'Identifier' ? [[v.id.name, v]] : patternNames(v.id).map((n) => [n, { type: 'Picked', name: n, from: v, start: v.start }]));
      else if (d.id?.name) on([[d.id.name, d]]);
    };
    for (const n of body) {
      const d = n.type === 'ExportNamedDeclaration' || n.type === 'ExportDefaultDeclaration' ? n.declaration : n;
      if (d) declare(d, (list) => { for (const [k, v] of list) { if (!f.decls.has(k) || v.type !== 'TSInterfaceDeclaration') f.decls.set(k, v); if (n.type === 'ExportNamedDeclaration') f.exports.set(k, { local: k }); } });
      if (n.type === 'ImportDeclaration') for (const s of n.specifiers) f.imports.set(s.local.name, [n.source.value, s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportNamespaceSpecifier' ? '*' : nameOf(s.imported)]);
      else if (n.type === 'TSImportEqualsDeclaration' && n.moduleReference.expression) f.imports.set(n.id.name, [n.moduleReference.expression.value, '*']);
      else if (n.type === 'ExportAllDeclaration') { if (n.exported) f.exports.set(nameOf(n.exported), { spec: n.source.value, name: '*' }); else f.stars.push(n.source.value); }
      else if (n.type === 'ExportNamedDeclaration') for (const s of n.specifiers || []) f.exports.set(nameOf(s.exported), n.source ? { spec: n.source.value, name: nameOf(s.local) } : { local: nameOf(s.local) });
      else if (n.type === 'ExportDefaultDeclaration') f.exports.set('default', d.type === 'Identifier' ? { local: d.name } : d.id?.name ? { local: d.id.name } : { node: d });
      else if (n.type === 'VariableDeclaration') for (const v of n.declarations) if (v.init?.type === 'CallExpression' && v.init.callee.name === 'require' && typeof v.init.arguments[0]?.value === 'string') {
        if (v.id.type === 'Identifier') f.imports.set(v.id.name, [v.init.arguments[0].value, '*']);
        else if (v.id.type === 'ObjectPattern') for (const p of v.id.properties) if (p.value?.type === 'Identifier') f.imports.set(p.value.name, [v.init.arguments[0].value, nameOf(p.key)]);
      }
    }
    return f;
  }

  /** @returns {{ i, node } | { pkg, name } | { all } | null} a declaration here, a name from a package, or a whole file */
  find(i, name) {
    const f = this.open(i);
    if (!f) return null;
    if (f.imports.has(name)) return this.follow(i, ...f.imports.get(name));
    const node = f.decls.get(name);
    return node ? { i, node } : null;
  }
  follow(i, spec, name, seen) {
    const r = this.resolver.resolve(this.code[i], spec);
    if (r.pkg || r.builtin || r.virtual) return { pkg: r.pkg || spec.replace(/^node:/, ''), name };
    const t = r.file === undefined ? undefined : this.index.get(r.file);
    return t === undefined ? null : name === '*' ? { all: t } : this.exported(t, name, seen);
  }
  exported(i, name, seen = new Set()) {
    const f = this.open(i), key = `${i}\0${name}`;
    if (!f || seen.has(key)) return null;
    seen.add(key);
    const x = f.exports.get(name);
    if (x) return x.node ? { i, node: x.node } : x.spec ? this.follow(i, x.spec, x.name, seen) : this.find(i, x.local);
    for (const s of f.stars) { const r = this.follow(i, s, name, seen); if (r && !r.pkg) return r; }
    return null;
  }
}

export function patternNames(p, out = []) {
  if (!p) return out;
  if (p.type === 'Identifier') out.push(p.name);
  else if (p.type === 'ObjectPattern') p.properties.forEach((x) => patternNames(x.type === 'RestElement' ? x.argument : x.value, out));
  else if (p.type === 'ArrayPattern') p.elements.forEach((x) => patternNames(x, out));
  else if (p.type === 'AssignmentPattern') patternNames(p.left, out);
  else if (p.type === 'RestElement') patternNames(p.argument, out);
  return out;
}
/** Every node of a tree, parents first. */
export function each(n, on) {
  if (Array.isArray(n)) { for (const x of n) if (x) each(x, on); return; }
  if (n.type) on(n);
  for (const k in n) { const v = n[k]; if (v && typeof v === 'object') each(v, on); }
}
export const keyName = nameOf;
