/** What one PHP or Blade file offers and asks for. Names are resolved against `use` lines; the project index settles the rest. */
import { T, fingerprints, hashText, lex, shapeHash } from './lex.js';
import { FN_TOKENS, lineIndex } from './js.js';

const NOT_CLASS = new Set(('abstract and array as bool break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum exit extends false final finally float fn for foreach function global goto if implements include include_once instanceof insteadof int interface isset iterable list match mixed namespace never new null object or parent print private protected public readonly require require_once return self static string switch this throw trait true try unset use var void while xor yield from die').split(' '));
// Called by Laravel, Symfony or PHP itself.
const HOOKS = new Set(('boot register handle rules authorize messages attributes prepareForValidation withValidator passedValidation failedValidation failedAuthorization toArray with up down run definition configure render mount hydrate dehydrate via toMail toArray toDatabase toBroadcast toSms toSlack broadcastOn broadcastAs broadcastWith envelope content attachments build middleware terminate schedule commands register failed retryUntil backoff uniqueId tags shouldQueue '
  + 'getFacadeAccessor index show store update destroy create edit creating created updating updated saving saved deleting deleted restoring restored forceDeleting forceDeleted retrieved replicating before after viewAny view delete restore forceDelete get set cast castUsing serialize validate passes message apply newFactory resolveRouteBinding getRouteKeyName registerMediaCollections registerMediaConversions casts setUp tearDown main share version rootView providers aliases panel form table infolist getPages getRelations subscribe collection headings map styles title query model chunkSize batchSize').split(' '));
const VIEW_FN = new Set(['view', 'make', 'markdown', 'include', 'includeIf', 'includeWhen', 'includeUnless', 'includeFirst', 'extends', 'extendsFirst', 'component', 'each', 'first', 'layout', 'loadView', 'html', 'text', 'livewire', 'renderWhen']);
const WORD = /^[A-Za-z_]\w*$/;

/** All identifier-like words in a string, for "is this name spelled anywhere". */
const wordsOf = (s, out) => { if (s.length < 400) for (const m of s.matchAll(/[A-Za-z_]\w+/g)) out.add(m[0]); };

export function readPhp(file, text, { fp = true } = {}) {
  const tok = lex(text, true), { t, s, e, l } = tok, n = t.length;
  const line = lineIndex(text);
  const out = { lines: line(text.length), php: 1, exports: [], members: [], fns: [], imports: [], mentions: new Set(), paths: new Set(), refs: [], views: [], pages: [], calls: new Set() };
  const w = (i) => (i >= 0 && i < n ? text.slice(s[i], e[i]) : '');
  let ns = '';
  const uses = new Map(), refs = new Map();
  const resolve = (name) => { if (name[0] === '\\') return name.slice(1); if (name.startsWith('namespace\\')) return ns ? `${ns}\\${name.slice(10)}` : name.slice(10); const i = name.indexOf('\\'), head = i < 0 ? name : name.slice(0, i), u = uses.get(head.toLowerCase()); return u ? u + (i < 0 ? '' : name.slice(i)) : ns ? `${ns}\\${name}` : name; };
  const ref = (fq, at) => { if (!refs.has(fq)) refs.set(fq, at); };
  let depth = 0;
  const scopes = []; // classes and functions we are inside of: { kind, name, depth }
  const inClass = () => { for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i].kind === 'class') return scopes[i]; return null; };
  /** Index just past the matching bracket. */
  const past = (i, open, close) => { let d = 0; for (; i < n; i++) { const x = w(i); if (x === open || (open === '[' && x === '#[')) d++; else if (x === close && --d === 0) return i + 1; } return n; };
  let pendingAttr = false;

  for (let i = 0; i < n; i++) {
    const type = t[i];
    if (type === T.op) {
      const c = w(i);
      if (c === '{') depth++;
      else if (c === '}') { depth--; while (scopes.length && scopes[scopes.length - 1].depth > depth) { const done = scopes.pop(); if (done.export) done.export.e = l[i]; if (done.fn) endFn(done, e[i], l[i]); } } else if (c === '#[') pendingAttr = true; else if (c === ';') pendingAttr = false;
      else if ((c === '->' || c === '?->' || c === '::') && t[i + 1] === T.name) out.mentions.add(w(i + 1));
      continue;
    }
    if (type === T.str) {
      const v = text.slice(s[i] + 1, e[i] - 1);
      const before = w(i - 1), fn = before === '(' || before === ',' || before === '[' ? w(before === '(' ? i - 2 : i - 3) : '';
      if (WORD.test(v)) out.mentions.add(v); else wordsOf(v, out.mentions);
      const start = /^\\{0,2}([A-Z]\w*(?:\\{1,2}[A-Z]\w*)*)\\{1,2}(?=$|\{?\$|%s)/.exec(v); // 'App\\Tools\\' . $name
      if (start) (out.dynamic ||= []).push(start[1].replace(/\\\\/g, '\\'));
      if (/^[A-Z]\w*(\\\\?[A-Z]\w*)+/.test(v)) ref(v.replace(/\\\\/g, '\\').replace(/@.*$/, ''), l[i]);
      if (/^[\w:.\/-]+$/.test(v) && v.length < 160) {
        if (before === '(' && fn === 'render' && w(i - 4) === 'Inertia') out.pages.push([v, l[i]]);
        else if (before === '(' && fn === 'inertia' && w(i - 3) !== '->') out.pages.push([v, l[i]]);
        else if ((before === '(' && VIEW_FN.has(fn)) || (before === ',' && w(i - 5) === 'view' && w(i - 4) === '(') || (before === ':' && ['view', 'markdown', 'html', 'text'].includes(w(i - 2)))) out.views.push([v, l[i]]);
        else if (/[./]/.test(v) && out.paths.size < 300) out.paths.add(v);
      }
      // require __DIR__.'/x.php'
      if (/\.php$/.test(v)) for (let j = i - 1; j > i - 8 && j >= 0; j--) if (/^(include|require)(_once)?$/.test(w(j))) { out.imports.push({ s: `.${v.startsWith('/') ? '' : '/'}${v}`, k: 'side', n: [], l: l[i] }); break; }
      continue;
    }
    if (type !== T.name) continue;
    const x = w(i), low = x.toLowerCase(), prev = w(i - 1);
    if (prev === '->' || prev === '?->') continue;
    if (prev === '::') continue;
    if (low === 'namespace' && t[i + 1] === T.name) { ns = w(i + 1); i++; continue; }
    if (low === 'use' && prev !== ')') {
      const cls = inClass();
      if (cls && scopes[scopes.length - 1] === cls) { // traits
        for (i++; i < n && w(i) !== ';' && w(i) !== '{'; i++) if (t[i] === T.name) { ref(resolve(w(i)), l[i]); }
        if (w(i) === '{') i = past(i, '{', '}') - 1;
        continue;
      }
      let kind = 'class', prefix = '', at = l[i];
      for (i++; i < n && w(i) !== ';'; i++) {
        const y = w(i);
        if (y === 'function' || y === 'const') { kind = y; continue; }
        if (y === '{') continue;
        if (y === '\\' && w(i + 1) === '{') { continue; }
        if (t[i] !== T.name) continue;
        const next = w(i + 1);
        if (next === '\\' && w(i + 2) === '{') { prefix = `${y.replace(/^\\/, '')}\\`; continue; }
        const full = prefix + y.replace(/^\\/, '');
        let as = full.slice(full.lastIndexOf('\\') + 1);
        if (next === 'as') { as = w(i + 2); i += 2; }
        if (kind === 'class') { uses.set(as.toLowerCase(), full); ref(full, at); } else if (kind === 'function') { out.calls.add(full); }
      }
      continue;
    }
    if ((low === 'class' || low === 'interface' || low === 'trait' || low === 'enum') && t[i + 1] === T.name && !['extends', 'implements'].includes(w(i + 1)) && prev !== 'new') {
      const name = w(i + 1), fq = ns ? `${ns}\\${name}` : name;
      const x1 = { n: name, k: low, l: l[i], e: l[i], fq, u: 0 };
      out.exports.push(x1);
      const cls = { kind: 'class', name, depth: depth + 1, export: x1, type: low };
      pendingAttr = false;
      for (i += 2; i < n && w(i) !== '{'; i++) if (t[i] === T.name && !NOT_CLASS.has(w(i).toLowerCase())) { const fq2 = resolve(w(i)); ref(fq2, l[i]); (x1.up ||= []).push(fq2); }
      i--;
      scopes.push(cls);
      continue;
    }
    if (low === 'class' && prev === 'new') { // anonymous class
      let j = i + 1; if (w(j) === '(') j = past(j, '(', ')');
      for (; j < n && w(j) !== '{'; j++) if (t[j] === T.name && !NOT_CLASS.has(w(j).toLowerCase())) ref(resolve(w(j)), l[j]);
      scopes.push({ kind: 'class', name: null, depth: depth + 1 });
      continue;
    }
    if (low === 'function' && (t[i + 1] === T.name || (w(i + 1) === '&' && t[i + 2] === T.name))) {
      const at = t[i + 1] === T.name ? i + 1 : i + 2, name = w(at), cls = inClass();
      const owner = scopes.length && scopes[scopes.length - 1].kind === 'class' ? cls : null;
      let vis = 'public', first = i;
      for (let j = i - 1; j >= 0 && /^(public|protected|private|static|final|abstract)$/.test(w(j)); j--) { if (/^(protected|private)$/.test(w(j))) vis = w(j); first = j; }
      const abstract = owner && (owner.type === 'interface' || w(first) === 'abstract' || w(i - 1) === 'abstract');
      let m = null;
      if (owner?.name) {
        if (!name.startsWith('__') && !HOOKS.has(name) && !pendingAttr && !abstract) out.members.push((m = { o: owner.name, n: name, l: l[i], e: l[i], ...(vis !== 'public' ? { p: 1 } : {}) }));
      } else if (!cls && !scopes.length) out.exports.push((m = { n: name, k: 'function', l: l[i], e: l[i], fq: ns ? `${ns}\\${name}` : name, u: 0 }));
      pendingAttr = false;
      // Jump over the signature by hand so that types in it are still read below.
      let j = past(at + 1, '(', ')');
      while (j < n && w(j) !== '{' && w(j) !== ';') j++;
      if (w(j) === '{') scopes.push({ kind: 'fn', depth: depth + 1, fn: { name: owner?.name ? `${owner.name}::${name}` : name, bare: name, from: s[first], line: l[i] }, export: m });
      i = at;
      continue;
    }
    if (low === 'const' || low === 'goto') { if (t[i + 1] === T.name && w(i + 2) === '=') i++; continue; }
    if (low === 'case' && inClass()?.type === 'enum' && t[i + 1] === T.name && scopes[scopes.length - 1].kind === 'class') { i++; continue; }
    if (NOT_CLASS.has(low)) continue;
    if (w(i + 1) === '(' && prev !== 'new' && prev !== '#[') { out.calls.add(x.replace(/^\\/, '')); if (ns && !x.includes('\\')) out.calls.add(`${ns}\\${x}`); if (prev !== ',') continue; }
    if (w(i + 1) === ':' && w(i + 2) !== ':' && (prev === '(' || prev === ',')) continue; // named argument
    ref(resolve(x), l[i]);
  }
  function endFn(done, end, at) {
    const { hash, count } = shapeHash(text, tok, done.fn.from, end, new Set(), done.fn.bare);
    if (count >= FN_TOKENS) out.fns.push({ n: done.fn.name, l: done.fn.line, e: at, h: hash, c: count });
  }
  if (/\b(Finder|glob|scandir|allFiles|DirectoryIterator|RecursiveDirectoryIterator)\b/.test(text)) out.scan = /(->in\(|glob\(|scandir\(|allFiles\(|Iterator\()\s*(__DIR__|dirname\(__FILE__\))\s*(\)|\.\s*'\/\*)/.test(text) ? 2 : 1;
  // A plain script: it runs when loaded.
  out.side = !out.exports.length;
  const ups = new Set(out.exports.flatMap((x) => x.up || []));
  out.refs = [...refs].map(([fq, at]) => (ups.has(fq) ? [fq, at, 1] : [fq, at]));
  if (fp) {
    const skip = new Set();
    for (let i = 0; i < n; i++) if (t[i] === T.name && (w(i) === 'use' || w(i) === 'namespace') && w(i - 1) !== ')') skip.add(l[i]);
    out.fp = fingerprints(text, tok, (k) => skip.has(k));
  }
  out.hash = hashText(text.replace(/\s+/g, ' '));
  return out;
}

const DIRECTIVE = /@(includeIf|includeWhen|includeUnless|includeFirst|include|extendsFirst|extends|component|each|livewire|layout)\s*\(([^)]*)/g;

export function readBlade(file, text, { fp = true } = {}) {
  const line = lineIndex(text);
  const out = { lines: line(text.length), php: 1, blade: 1, exports: [{ n: 'view', k: 'view', l: 1, e: 1, u: 0 }], members: [], fns: [], imports: [], mentions: new Set(), paths: new Set(), refs: [], views: [], pages: [], calls: new Set(), xtags: [] };
  out.exports[0].e = out.lines;
  const clean = text.replace(/\{\{--[\s\S]*?--\}\}/g, (m) => m.replace(/[^\n]/g, ' '));
  for (const m of clean.matchAll(DIRECTIVE)) for (const q of m[2].matchAll(/(['"])([\w:./-]+)\1/g)) (m[1] === 'livewire' ? out.xtags : out.views).push([m[1] === 'livewire' ? `livewire:${q[2]}` : q[2], line(m.index)]);
  for (const m of clean.matchAll(/<(x-|livewire:)([\w:.-]+)/g)) if (!/^(slot|dynamic-component)/.test(m[2])) out.xtags.push([m[1] === 'x-' ? m[2].replace(/^slot:.*/, '') : `livewire:${m[2]}`, line(m.index)]);
  for (const m of clean.matchAll(/\\?\b([A-Z]\w*(?:\\[A-Z]\w*)+)/g)) out.refs.push([m[1], line(m.index)]);
  for (const m of clean.matchAll(/@vite\s*\(([\s\S]*?)\)/g)) for (const q of m[1].matchAll(/(['"])([\w./-]+)\1/g)) out.paths.add(q[2]);
  for (const m of clean.matchAll(/\b([a-z_]\w*)\s*\(/g)) out.calls.add(m[1]);
  for (const m of clean.matchAll(/(?:->|::|['"])([A-Za-z_]\w*)/g)) out.mentions.add(m[1]);
  if (fp) out.fp = fingerprints(clean, lex(clean));
  out.hash = hashText(text.replace(/\s+/g, ' '));
  return out;
}
