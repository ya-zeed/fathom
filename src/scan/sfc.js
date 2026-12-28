/** Vue, Svelte and Astro files: the script goes to the JS reader, the template tells which names it uses. */
import { readJs } from './js.js';
import { baseOf } from '../util.js';

const blank = (s) => s.replace(/[^\n]/g, ' ');
const pascal = (s) => s.replace(/(^|[-.:])(\w)/g, (_, __, c) => c.toUpperCase());

export function readSfc(file, text, opts) {
  let code = '', template = text, last = 0;
  const astro = file.endsWith('.astro') && /^---\r?\n([\s\S]*?)\n---/.exec(text);
  const cut = (from, to) => { code += blank(text.slice(last, from)) + text.slice(from, to); template = template.slice(0, from) + blank(text.slice(from, to)) + template.slice(to); last = to; };
  if (astro) cut(4, astro[0].length - 3);
  for (const m of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (m.index < last || (astro && /src=/.test(m[1]))) continue;
    const from = m.index + m[0].indexOf('>') + 1;
    cut(from, from + m[2].length);
  }
  code += blank(text.slice(last));
  template = template.replace(/<style\b[\s\S]*?<\/style>/gi, blank).replace(/<!--[\s\S]*?-->/g, blank);
  const words = new Set(), dotted = [], tags = new Set();
  for (const m of template.matchAll(/<([A-Za-z][\w.:-]*)/g)) {
    const t = m[1];
    if (/[A-Z]/.test(t[0]) || t.includes('-')) { const p = pascal(t); words.add(p); words.add(p[0].toLowerCase() + p.slice(1)); if (!t.includes('.')) tags.add(p); }
    if (t.includes('.')) { const [o, k] = t.split('.'); words.add(o); dotted.push([o, k]); }
  }
  // Only what sits inside an expression: attribute values and {{ … }}; plain text would make everything look used.
  for (const m of template.matchAll(/=\s*"([^"]*)"|=\s*'([^']*)'|\{([^{}]*)\}|(?:\b(?:v-|use:|on:|transition:|animate:)|[@:#])([\w-]+)/g)) {
    const e = m[1] ?? m[2] ?? m[3] ?? m[4] ?? '';
    for (const w of e.matchAll(/[A-Za-z_$][\w$]*(?:\.([A-Za-z_$][\w$]*))?/g)) { words.add(w[0].split('.')[0]); if (w[1]) { words.add(w[1]); dotted.push([w[0].split('.')[0], w[1]]); } }
    if (m[4]) words.add(`v${pascal(m[4])}`);
  }
  for (const m of template.matchAll(/\$([a-z]\w*)/g)) words.add(m[1]);
  const name = baseOf(file).replace(/\.\w+$/, '');
  const hasDefault = /export\s+default/.test(code);
  const out = readJs(file, text, { ...opts, code, extra: { words, dotted, tags, component: hasDefault && file.endsWith('.vue') ? null : name } });
  const d = out.exports.find((x) => x.n === 'default');
  if (d) Object.assign(d, { k: 'component', l: 1, e: out.lines, as: name });
  return out;
}
