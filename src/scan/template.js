/** What an Angular template uses: elements, attributes, pipes and classes. Attribute names lose their brackets; `quiet` ones had none. */
const plain = (a) => a.replace(/^(\[\(|\[|\(|\*|bind-|on-|bindon-|i18n-)/, '').replace(/[)\]]+$/, '').replace(/\.(once|debounce|[a-z]+)$/i, (m, x) => (/^(enter|escape|space|tab|once)$/.test(x) ? '' : m));

/** @returns {{ tags: string[], attrs: string[], pipes: string[], classes: string[], quiet: string[], els: [tag, line, names[]][] }} */
export function readTemplate(text, first = 1) {
  const tags = new Set(), attrs = new Set(), pipes = new Set(), classes = new Set(), quiet = new Set(), els = [];
  const clean = text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  let line = first, at = 0;
  const n = clean.length;
  for (let i = clean.indexOf('<'); i >= 0 && i < n; i = clean.indexOf('<', i)) {
    const m = /^<([a-zA-Z][\w:.-]*)/.exec(clean.slice(i, i + 120));
    if (!m) { i++; continue; }
    for (; at < i; at++) if (clean.charCodeAt(at) === 10) line++;
    const names = [], tag = m[1].toLowerCase();
    i += m[0].length;
    while (i < n) {
      while (i < n && /\s|\//.test(clean[i])) i++;
      if (i >= n || clean[i] === '>') { i++; break; }
      if (clean[i] === '<') break; // a stray one in text
      const from = i;
      while (i < n && !/[\s=>]/.test(clean[i]) && !(clean[i] === '/' && clean[i + 1] === '>')) i++;
      const raw = clean.slice(from, i);
      while (i < n && /\s/.test(clean[i])) i++;
      let value = '';
      if (clean[i] === '=') {
        i++;
        while (i < n && /\s/.test(clean[i])) i++;
        const q = clean[i];
        if (q === '"' || q === "'") { const end = clean.indexOf(q, i + 1); value = clean.slice(i + 1, end < 0 ? n : end); i = end < 0 ? n : end + 1; } else { const s = i; while (i < n && !/[\s>]/.test(clean[i])) i++; value = clean.slice(s, i); }
      }
      if (!raw || raw[0] === '#' || raw[0] === '@') continue;
      const name = plain(raw);
      if (!name) { i = Math.max(i, from + 1); continue; }
      if (raw.startsWith('[(')) names.push(name, `${name}Change`); else names.push(name);
      attrs.add(name);
      if (/^[a-zA-Z]/.test(raw)) quiet.add(name);
      // *appList="let x of items; trackBy: f" also sets appListOf and appListTrackBy.
      if (raw[0] === '*') for (const k of value.matchAll(/(?:^|[;,\s])([a-z]\w*)\s*:?\s+(?=[^\s=|&?])/gi)) if (!/^(let|as)$/.test(k[1])) attrs.add(name + k[1][0].toUpperCase() + k[1].slice(1));
      if (name === 'class') value.split(/\s+/).forEach((c) => c && classes.add(c)); else if (/^\[?class\./.test(raw.replace('[', ''))) classes.add(name.slice(6));
    }
    tags.add(tag);
    if (names.length || tag.includes('-')) els.push([tag, line, names]);
  }
  for (const m of clean.matchAll(/(?<!\|)\|(?!\|)\s*([A-Za-z_$][\w$]*)/g)) pipes.add(m[1]);
  return { tags: [...tags], attrs: [...attrs], pipes: [...pipes], classes: [...classes], quiet: [...quiet], els };
}

/** `button[appX], app-y:not(.z)` → [{ tag, attrs, classes }] */
export function readSelector(text) {
  return text.replace(/:not\([^)]*\)/g, '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const one = s.split(/\s+/).pop();
    return { tag: /^[a-zA-Z][\w-]*/.exec(one)?.[0].toLowerCase() || null, attrs: [...one.matchAll(/\[([\w.-]+)/g)].map((m) => m[1]), classes: [...one.replace(/\[[^\]]*\]/g, '').matchAll(/\.([\w-]+)/g)].map((m) => m[1]) };
  });
}
export const matches = (sel, tpl) => sel.some((s) => (!s.tag || tpl.tagSet.has(s.tag)) && s.attrs.every((a) => tpl.attrSet.has(a)) && s.classes.every((c) => tpl.classSet.has(c)) && (s.tag || s.attrs.length || s.classes.length));
