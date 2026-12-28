/** Pieces and words shared by every screen. */
import { L, api, command, count, errorText, h, icon, inline, num, svg } from './ui.js';

export const nav = { id: null, view: 'map', at: '', sel: '' };
const enc = encodeURIComponent;
/** #/p/<project>/<view>/<place or section>/<selected> */
export const href = (view = nav.view, at = '', sel = '') => `#/p/${nav.id}/${view}${at || sel ? `/${enc(at)}` : ''}${sel ? `/${enc(sel)}` : ''}`;
/** Open something in the side panel without leaving the page behind it. */
export const open = (key) => href(nav.view, nav.at, key);
export const ask = (path) => api(`/projects/${nav.id}/${path}`);

export const base = (p) => p.slice(p.lastIndexOf('/') + 1);
export const dir = (p) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
export const quote = (p) => (/^[\w@./+-]+$/.test(p) ? p : `'${p.replaceAll("'", "'\\''")}'`);

export const kindIcon = (k) => ({ app: 'app', lib: 'box', e2e: 'flask', group: 'boxes', module: 'layers', loose: 'copy', file: 'file' }[k] || 'code');
export const kindName = (k) => ({ app: L('تطبيق', 'app'), lib: L('مكتبة داخلية', 'internal library'), e2e: L('اختبارات', 'tests'), group: L('مجموعة', 'group'), module: L('مديول', 'module'), loose: L('ملفات مفرّقة', 'loose files'), file: L('ملف', 'file'), function: L('دالة', 'function'), class: L('كلاس', 'class'), const: L('ثابت', 'constant'), type: L('نوع', 'type'), interface: L('نوع', 'interface'), enum: 'enum', component: L('كومبوننت', 'component'), trait: 'trait' }[k] || k);

/** The one colour and word a place gets. */
export function verdictOf(s) {
  if (s.state === 'dead') return { tone: 'bad', text: L('ما يُستخدم', 'Unused') };
  if (s.state === 'maybe') return { tone: 'wait', text: L('مشكوك فيه', 'Doubtful') };
  if (s.state === 'testOnly') return { tone: 'wait', text: L('للاختبارات بس', 'Tests only') };
  if (s.state === 'tests') return { tone: 'off', text: L('اختبارات', 'Tests') };
  if (s.pct === null || s.pct === undefined) return s.entry || s.kind !== 'file' ? { tone: 'ok', text: L('مدخل', 'Entry') } : { tone: 'ok', text: s.barrel ? 'index' : L('يُستخدم', 'Used') };
  return { tone: s.pct >= 80 ? 'ok' : s.pct >= 40 ? 'wait' : 'bad', text: `${s.pct}%` };
}
export const entryWhy = (why) => ({
  kept: L('أنت علّمته كمستخدم', 'You marked it as used'), config: L('ملف إعدادات تقراه أداة', 'A config file a tool reads'), test: L('ملف اختبار', 'A test file'), script: L('ينشغل من سكربت أو أمر', 'Run by a script or a command'),
}[why] || (why ? `${L('نقطة بداية', 'Starting point')}: ${why}` : L('نقطة بداية', 'Starting point')));
export const maybeWhy = (m) => ({
  string: L('اسمه مكتوب كنص في مكان ثاني، فممكن ينادى بالاسم.', 'Its name appears as text elsewhere, so it may be called by name.'),
  family: L('فيه ملفات كثيرة من نفس النوع وما يستوردها أحد، فغالبًا أداة تحمّلها بنفسها.', 'Many files of this kind exist and nobody imports them, so a tool probably loads them.'),
  side: L('ما يصدّر شيء ويشتغل لحاله لو انحمّل.', 'It exports nothing and simply runs when loaded.'),
  runs: L('ما يستخدمه أحد، بس ملف index يحمّله وفيه كود يشتغل لحاله. تأكد إن هذا الكود ماله داعي.', 'Nobody uses it, but an index file loads it and it has code that runs by itself. Make sure that code is not needed.'),
  behind: L('ما يستخدمه إلا ملف مشكوك فيه.', 'Only a doubtful file uses it.'),
}[m]);

export const chip = (text, cls = '', props) => h(`span.chip${cls ? `.${cls}` : ''}`, props, text);
export const lamp = (tone, text) => h(`span.lamp-label.tone-${tone}`, {}, h('i.lamp'), text);
export const meter = (pct, tone) => {
  const s = svg('svg', { class: `meter tone-${tone}`, viewBox: '0 0 100 6', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('rect', { width: 100, height: 6, class: 'rail' }), svg('rect', { width: Math.max(pct ? 2 : 0, pct || 0), height: 6, class: 'fill' }));
  return s;
};

/** A file name that opens in the side panel. Long paths lose their middle, never the name. */
export function fileLink(p, line, props) {
  return h('a.path', { href: open(`f:${p}${line ? `#${line}` : ''}`), title: `${p}${line ? `:${line}` : ''}`, ...props }, h('span.dir', {}, dir(p) && `${dir(p)}/`), h('b', {}, base(p), line ? h('i', {}, `:${line}`) : null));
}
export const placeLink = (key, name, cls = '') => h(`a.pkg${cls}`, { href: open(key), title: key.slice(2) }, name);
export const none = (text) => h('p.soft', {}, text);
export const cut = (n) => n > 0 && h('p.small.soft', {}, L(`و${num(n)} غيرها`, `and ${num(n)} more`));

/** Show some rows now and the rest when asked: a big project can have thousands. */
export function rows(list, draw, { first = 60, cls = 'list' } = {}) {
  const box = h(`div.${cls}`);
  let at = 0;
  const more = h('button.btn.quiet.more', { type: 'button', onclick: () => add() });
  const add = () => {
    const next = list.slice(at, at + first);
    at += next.length;
    more.remove();
    box.append(...next.map(draw));
    if (at < list.length) { more.textContent = L(`اعرض أكثر (باقي ${num(list.length - at)})`, `Show more (${num(list.length - at)} left)`); box.append(more); }
  };
  add();
  return box;
}
export const fold = (head, body) => {
  const d = h('details.fold', {}, h('summary', {}, head));
  d.addEventListener('toggle', () => { if (d.open && d.children.length === 1) d.append(h('div.in.stack', {}, body())); });
  return d;
};
/** Tabs inside a page; the choice lives in the address so that Back works. */
export const sections = (list, now) => h('nav.segmented.wide', { 'aria-label': L('أقسام', 'Sections') }, list.map(([k, name, n]) => h('a', { href: href(nav.view, k), 'aria-current': k === now ? 'true' : null }, name, n !== undefined && h('em.num', {}, num(n)))));

/* ---- asking the AI about something on screen ---- */
export const pending = { text: '' };
export const askButton = (text, label) => h('button.btn.quiet.ask', { type: 'button', title: L('اسأل عنه في opencode', 'Ask about it in opencode'), onclick: (e) => { e.preventDefault(); pending.text = typeof text === 'function' ? text() : text; location.hash = href('ask'); } }, icon('ask'), label ?? L('اسأل', 'Ask'));

/* ---- source code, only the lines that matter ---- */
export function code(p, from, to, mark = []) {
  const box = h('div.source', {}, h('p.small.soft', { role: 'status' }, L('نجيب الكود…', 'Loading the code…')));
  ask(`source?p=${encodeURIComponent(p)}&from=${from}&to=${to}`).then((s) => {
    const lit = new Set(mark);
    box.replaceChildren(h('pre', { tabindex: 0 }, s.text.map((t, i) => h(`span.ln${lit.has(s.from + i) ? '.on' : ''}`, { 'data-n': s.from + i }, `${t}\n`))));
  }, (e) => box.replaceChildren(errorText(e)));
  return box;
}
export { command, count, inline, num };
