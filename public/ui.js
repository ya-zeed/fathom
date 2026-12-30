import { BRANDS, LINE } from './icons.js';

export let lang = 'ar';
try { lang = localStorage.getItem('lang') === 'en' ? 'en' : 'ar'; } catch { /* storage blocked */ }
export function setLang(l) { lang = l; try { localStorage.setItem('lang', l); } catch { /* storage blocked */ } applyLang(); }
export function applyLang() { document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'; }
export const L = (ar, en) => (lang === 'ar' ? ar : en);
export const pick = (pair) => pair && pair[lang === 'ar' ? 0 : 1];

const N = (one, two, few, many, zero, en, ens) => ({ ar: { one, two, few: `# ${few}`, many: `# ${many}` }, zero, en: [en, ens || `${en}s`] });
const NOUNS = {
  file: N('ملف واحد', 'ملفين', 'ملفات', 'ملف', 'ولا ملف', 'file'),
  line: N('سطر واحد', 'سطرين', 'أسطر', 'سطر', 'ولا سطر', 'line'),
  mod: N('مديول واحد', 'مديولين', 'مديولات', 'مديول', 'ولا مديول', 'module'),
  link: N('ترابط واحد', 'ترابطين', 'ترابطات', 'ترابط', 'بدون ترابطات', 'link'),
  use: N('مرة وحدة', 'مرتين', 'مرات', 'مرة', 'ولا مرة', 'time'),
  pkg: N('مكتبة وحدة', 'مكتبتين', 'مكتبات', 'مكتبة', 'بدون مكتبات', 'package'),
  place: N('مكان واحد', 'مكانين', 'أماكن', 'مكان', 'ولا مكان', 'place'),
  step: N('خطوة وحدة', 'خطوتين', 'خطوات', 'خطوة', 'بدون خطوات', 'step'),
  test: N('اختبار واحد', 'اختبارين', 'اختبارات', 'اختبار', 'بدون اختبارات', 'test'),
  cycle: N('حلقة وحدة', 'حلقتين', 'حلقات', 'حلقة', 'بدون حلقات', 'cycle'),
  copy: N('نسخة وحدة', 'نسختين', 'نسخ', 'نسخة', 'بدون نسخ', 'copy', 'copies'),
  route: N('راوت واحد', 'راوتين', 'راوتات', 'راوت', 'ولا راوت', 'route'),
  value: N('قيمة وحدة', 'قيمتين', 'قيم', 'قيمة', 'ولا قيمة', 'value'),
  field: N('حقل واحد', 'حقلين', 'حقول', 'حقل', 'بدون حقول', 'field'),
  project: N('مشروع واحد', 'مشروعين', 'مشاريع', 'مشروع', 'بدون مشاريع', 'project'),
};
export const num = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : n);
export function count(n, noun) {
  const w = NOUNS[noun];
  if (lang === 'en') return `${num(n)} ${w.en[n === 1 ? 0 : 1]}`;
  if (n === 0) return w.zero;
  const r = n % 100;
  const f = n === 1 ? 'one' : n === 2 ? 'two' : r >= 3 && r <= 10 ? 'few' : 'many';
  return w.ar[f].replace('#', num(n));
}
export const date = (d, time) => (d ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en', time ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(new Date(d)) : '');

/** Build DOM nodes. Text is always set as text, so nothing in a project can inject markup. */
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'href' && !/^(#|\/|https?:\/\/)/.test(v)) continue;
    else el.setAttribute(k, v === true ? '' : v);
  }
  if (name === 'a' && /^https?:/.test(props?.href || '')) { el.target = '_blank'; el.rel = 'noopener noreferrer'; }
  el.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false && k !== ''));
  return el;
}

const NS = 'http://www.w3.org/2000/svg';
const NAMES = { good: 'ok' };
export function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
export function icon(name) {
  return svg('svg', { viewBox: '0 0 24 24', class: 'ico', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    ...LINE[NAMES[name] || name].map(([tag, attrs]) => svg(tag, attrs)));
}
const brandOf = new Map(Object.values(BRANDS).flatMap((b) => b.names.map((n) => [n, b])));
/** The project's own logo when it is well known, a plain box otherwise. */
export function pkgIcon(name) {
  const b = brandOf.get(name) || brandOf.get(name.replace(/\/.*$/, '/*'));
  return b ? svg('svg', { viewBox: '0 0 24 24', fill: b.color || 'currentColor', 'aria-hidden': 'true' }, svg('path', { d: b.path })) : icon('box');
}

const say = (t) => { document.getElementById('live').textContent = t; };
export function command(text) {
  const btn = h('button.btn', { type: 'button', onclick: async () => {
    let ok = true;
    try { await navigator.clipboard.writeText(text); } catch { ok = false; }
    if (!ok) { const r = document.createRange(); r.selectNodeContents(pre); getSelection().removeAllRanges(); getSelection().addRange(r); }
    btn.textContent = ok ? L('تم النسخ', 'Copied') : L('محدد، انسخه', 'Selected');
    say(btn.textContent);
    setTimeout(() => { btn.textContent = L('نسخ', 'Copy'); }, 1600);
  } }, L('نسخ', 'Copy'));
  const pre = h('pre', {}, text);
  return h('div.cmd', {}, pre, btn);
}

/** Small, safe Markdown subset for answers. `place` turns a file name into a link to it. */
export function markdown(text, place) {
  const root = h('div.md'), dir = /[\u0600-\u06ff]/.test(text) ? 'rtl' : 'ltr'; // a line that opens with a file name is still Arabic
  const say = (t) => inline(t, place);
  let list = null, fence = null, para = [], table = null;
  const flush = () => { if (para.length) root.append(h('p', { dir }, say(para.join(' ')))); para = []; table = null; };
  for (const line of String(text || '').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      if (fence) { root.append(h('pre', {}, fence.join('\n'))); fence = null; } else { flush(); list = null; fence = []; }
      continue;
    }
    if (fence) { fence.push(line); continue; }
    const head = /^#{1,6}\s+(.*)/.exec(line);
    const item = /^\s*(?:[*+-]|(\d+)[.)])\s+(.*)/.exec(line);
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = line.trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
      list = null;
      if (!table) { flush(); table = h('tbody'); root.append(h('div.scroll', { dir }, h('table', {}, h('thead', {}, h('tr', {}, cells.map((c) => h('th', {}, say(c))))), table))); } else table.append(h('tr', {}, cells.map((c) => h('td', {}, say(c)))));
    } else if (head) { flush(); list = null; root.append(h('h3', { dir }, say(head[1]))); }
    else if (item) { flush(); if (!list || list.tagName !== (item[1] ? 'OL' : 'UL')) root.append((list = h(item[1] ? 'ol' : 'ul', { dir }))); list.append(h('li', {}, say(item[2]))); }
    else if (!line.trim()) { flush(); list = null; }
    else if (list) list.lastChild.append(' ', ...say(line.trim()));
    else para.push(line.trim());
  }
  if (fence) root.append(h('pre', {}, fence.join('\n')));
  flush();
  return root;
}
export function inline(text, place) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(/`([^`]+)`|\*\*([^*]+)\*\*|\[((?:[^[\]]|\[[^\]]*\])*)\]\((https?:\/\/[^\s)]+)[^)]*\)|(https?:\/\/[^\s<>)]+)/g)) {
    out.push(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1]) { const to = place?.(m[1]); out.push(to ? h('a', { href: to }, h('code', {}, m[1])) : h('code', {}, m[1])); }
    else if (m[2]) out.push(h('strong', {}, inline(m[2], place)));
    else if (m[4]) out.push(h('a', { href: m[4] }, m[3].replace(/[`*]/g, '') || m[4]));
    else out.push(h('a', { href: m[5] }, m[5]));
  }
  out.push(text.slice(last));
  return out;
}

export async function api(path, body) {
  const res = await fetch(`/api${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}).catch((e) => { throw Object.assign(e, { code: 'server-off' }); });
  const data = await res.json().catch(() => ({ error: 'internal' }));
  if (!res.ok) throw Object.assign(new Error(data.error), { code: data.error, detail: data.detail });
  return data;
}
export function errorText(e) {
  const known = {
    'project-not-found': L('المشروع ما عاد في القائمة.', 'This project is no longer on the list.'),
    'project-missing': L('مجلد المشروع انحذف أو انتقل لمكان ثاني.', 'The project folder was moved or deleted.'),
    'no-projects-here': L('ما لقينا مشاريع داخل هذا المجلد.', 'There are no projects inside this folder.'),
    'no-code-here': L('ما لقينا ملفات كود نعرف نقراها هنا. ندعم JavaScript وTypeScript وVue وSvelte وAstro وPHP.', 'There are no code files we can read here. JavaScript, TypeScript, Vue, Svelte, Astro and PHP are supported.'),
    'too-wide': L('هذا مجلدك الرئيسي كامل. ادخل على مجلد المشروع وأضفه.', 'That is your whole home folder. Open the project folder and add that.'),
    'folder-not-found': L('ما لقينا هذا المجلد. تأكد من المسار.', 'This folder was not found. Check the path.'),
    'folder-no-access': L('ما عندنا صلاحية نقرأ هذا المجلد.', 'We are not allowed to read this folder.'),
    'outside-root': L('هذا المسار برا المجلد اللي تقدر الأداة تشوفه. لو مشاريعك في قرص ثاني، حط مساره في PROJECTS_DIR داخل ملف \u2066.env\u2069 وأعد التشغيل. المجلد الحالي:', 'This path is outside the folder this tool can see. If your projects are on another drive, set PROJECTS_DIR in .env and restart. Current folder:'),
    'file-not-found': L('هذا الملف مو ضمن آخر فحص. يمكن انحذف أو تغيّر اسمه.', 'This file is not in the last scan. It may have been moved or deleted.'),
    'module-not-found': L('هذا المديول مو ضمن آخر فحص.', 'This module is not in the last scan.'),
    'out-of-memory': L('المشروع أكبر من الذاكرة المتاحة. زِد ذاكرة Docker وجرّب مرة ثانية.', 'The project needs more memory than is available. Give Docker more memory and try again.'),
    'opencode-off': L('ما قدرنا نوصل لـ opencode. تأكد إن opencode serve شغال في الترمنال.', 'opencode could not be reached. Check that opencode serve is running in the terminal.'),
    'opencode-busy': L('opencode تأخر وما رد. أول تشغيل ياخذ دقيقة أو دقيقتين يجهّز نفسه، ونشيّك لحالنا كل شوي.', 'opencode has not answered yet. Its first start can take a minute or two; we keep checking.'),
    'opencode-password': L('كلمة مرور opencode مو صحيحة.', 'The opencode password is not right.'),
    'opencode-version': L('اللي رد على هذا المنفذ مو نسخة opencode نعرفها. حدّث opencode، أو تأكد من رقم المنفذ:', 'What answers on this port is not a version of opencode we know. Update opencode, or check the port number:'),
    'opencode-error': L('opencode رجّع خطأ:', 'opencode returned an error:'),
    'model-error': L('الموديل ما رد. تأكد من اشتراكه أو اختر موديل ثاني:', 'The model did not answer. Check your account with it, or choose another:'),
    'no-host-path': L('ما نعرف مسار المشروع على جهازك. حط مجلد مشاريعك في PROJECTS_DIR داخل ملف \u2066.env\u2069 وأعد التشغيل.', 'We do not know where the project is on your computer. Set PROJECTS_DIR in .env and restart.'),
  };
  const msg = known[e.code] || (e.code === 'server-off' ? L('السيرفر المحلي ما يرد. تأكد إن الحاوية شغالة.', 'The local server is not responding. Check that the container is running.') : L('صار خطأ وما اكتملت العملية.', 'Something failed and the operation did not finish.'));
  return h('div.note.tone-bad.stack.tight', { role: 'alert' }, h('p', {}, msg), (e.detail || (!known[e.code] && e.code !== 'server-off' && e.message)) && h('p.en.small.mono', {}, e.detail || e.message));
}
