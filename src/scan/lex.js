/** A forgiving tokenizer for JS-like and PHP code. It never fails: odd input costs a wrong token, not the file. */
export const T = { name: 1, num: 2, str: 3, op: 4, var: 5 };

const isWord = (c) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95 || c === 36 || c > 127;
const isDigit = (c) => c >= 48 && c <= 57;

/** @returns {{t:number[], s:number[], e:number[], l:number[]}} type, start, end and line of every token */
export function lex(text, php = false) {
  const t = [], s = [], e = [], l = [], n = text.length;
  let i = 0, line = 1;
  const add = (type, from, to, at) => { t.push(type); s.push(from); e.push(to); l.push(at); };
  const skipTo = (end) => { for (; i < end; i++) if (text.charCodeAt(i) === 10) line++; };
  if (php) { const open = text.indexOf('<?'); skipTo(open < 0 ? n : open + (text.startsWith('<?php', open) ? 5 : text.startsWith('<?=', open) ? 3 : 2)); }
  while (i < n) {
    const c = text.charCodeAt(i);
    if (c === 10) { line++; i++; continue; }
    if (c <= 32) { i++; continue; }
    const d = text.charCodeAt(i + 1);
    if (c === 47 && d === 47) { while (i < n && text.charCodeAt(i) !== 10 && !(php && text.startsWith('?>', i))) i++; continue; }
    if (c === 47 && d === 42) { const end = text.indexOf('*/', i + 2); skipTo(end < 0 ? n : end + 2); continue; }
    if (php) {
      if (c === 35 && d !== 91) { while (i < n && text.charCodeAt(i) !== 10 && !text.startsWith('?>', i)) i++; continue; }
      if (c === 63 && d === 62) { const open = text.indexOf('<?', i); add(T.op, i, i + 2, line); skipTo(open < 0 ? n : open + (text.startsWith('<?php', open) ? 5 : text.startsWith('<?=', open) ? 3 : 2)); continue; }
      if (c === 60 && text.startsWith('<<<', i)) {
        const m = /^<<<[ \t]*(['"]?)(\w+)\1\r?\n/.exec(text.slice(i, i + 120));
        if (m) {
          const close = new RegExp(`^[ \\t]*${m[2]}\\b`, 'm');
          const rest = text.slice(i + m[0].length), hit = close.exec(rest);
          const end = hit ? i + m[0].length + hit.index + hit[0].length : n;
          add(T.str, i, end, line); skipTo(end); continue;
        }
      }
    }
    if (c === 34 || c === 39) {
      const from = i, at = line;
      let j = i + 1, ok = false;
      for (; j < n; j++) {
        const x = text.charCodeAt(j);
        if (x === 92) { j++; continue; }
        if (x === c) { ok = true; break; }
        if (x === 10 && !php) break;
      }
      if (!ok) { add(T.op, i, i + 1, line); i++; continue; } // an apostrophe in text
      add(T.str, from, j + 1, at); skipTo(j + 1); continue;
    }
    if (isDigit(c)) { let j = i + 1; while (j < n && (isWord(text.charCodeAt(j)) || (text.charCodeAt(j) === 46 && isDigit(text.charCodeAt(j + 1))))) j++; add(T.num, i, j, line); i = j; continue; }
    if (isWord(c) || (php && c === 92 && isWord(d))) {
      let j = i + 1;
      while (j < n && (isWord(text.charCodeAt(j)) || (php && c !== 36 && text.charCodeAt(j) === 92 && isWord(text.charCodeAt(j + 1))))) j++;
      add(php && c === 36 ? T.var : T.name, i, j, line); i = j; continue;
    }
    if (php) {
      if (text.startsWith('?->', i)) { add(T.op, i, i + 3, line); i += 3; continue; }
      if ((c === 45 && d === 62) || (c === 58 && d === 58) || (c === 35 && d === 91) || (c === 61 && d === 62)) { add(T.op, i, i + 2, line); i += 2; continue; }
    }
    add(T.op, i, i + 1, line); i++;
  }
  return { t, s, e, l };
}

export function hashText(text, from = 0, to = text.length) {
  let h = 0x811c9dc5;
  for (let i = from; i < to; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h | 0;
}

export const GRAM = 45, WINDOW = 16, BASE = 0x01000193;

/**
 * Winnowed fingerprints of a token stream: any copied run of GRAM + WINDOW tokens is guaranteed to leave a mark.
 * @returns {Int32Array} rows of [hash, token index, first line, last line]
 */
export function fingerprints(text, tok, skip = () => false) {
  const hs = [], ls = [];
  for (let i = 0; i < tok.t.length; i++) if (!skip(tok.l[i])) { hs.push(hashText(text, tok.s[i], tok.e[i])); ls.push(tok.l[i]); }
  const n = hs.length - GRAM + 1;
  if (n < 1) return new Int32Array(0);
  let pow = 1;
  for (let i = 1; i < GRAM; i++) pow = Math.imul(pow, BASE);
  const g = new Uint32Array(n);
  let h = 0;
  for (let i = 0; i < hs.length; i++) {
    if (i >= GRAM) h = (h - Math.imul(hs[i - GRAM], pow)) | 0;
    h = (Math.imul(h, BASE) + hs[i]) | 0;
    if (i >= GRAM - 1) g[i - GRAM + 1] = h >>> 0;
  }
  const out = [];
  let last = -1;
  for (let w = 0; w <= Math.max(0, n - WINDOW); w++) {
    let min = w;
    for (let j = w; j < Math.min(n, w + WINDOW); j++) if (g[j] <= g[min]) min = j;
    if (min !== last) { out.push(g[min] | 0, min, ls[min], ls[min + GRAM - 1]); last = min; }
  }
  return Int32Array.from(out);
}

/** Hash of a function's tokens with its own local names numbered, so a copy with renamed variables still matches. */
export function shapeHash(text, tok, from, to, locals, self) {
  let lo = 0, hi = tok.s.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (tok.s[m] < from) lo = m + 1; else hi = m; }
  const ids = new Map();
  let a = 0x811c9dc5, b = 17, count = 0;
  for (let i = lo; i < tok.s.length && tok.s[i] < to; i++, count++) {
    let word = null;
    if (tok.t[i] === T.name || tok.t[i] === T.var) {
      const w = text.slice(tok.s[i], tok.e[i]);
      const prev = i > lo ? text.charCodeAt(tok.s[i - 1]) : 0;
      if (w === self) word = '\u0001self';
      else if ((tok.t[i] === T.var && w !== '$this') || (locals.has(w) && prev !== 46)) { if (!ids.has(w)) ids.set(w, `\u0001${ids.size}`); word = ids.get(w); }
    }
    const h = word ? hashText(word) : hashText(text, tok.s[i], tok.e[i]);
    a = Math.imul(a ^ h, 0x01000193); b = (Math.imul(b, 31) + h) | 0;
  }
  return { hash: `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`, count };
}
