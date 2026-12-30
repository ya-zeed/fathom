import { L, api, applyLang, count, date, errorText, h, icon, lang, num, setLang } from './ui.js';
import { ask, href, meter, nav, open } from './parts.js';
import { cleanView, dupesView, knotsView, modulesView, packagesView } from './views.js';
import { mapView } from './canvas.js';
import { accessPage } from './access.js';
import { chatView } from './chat.js';
import { inspect } from './inspector.js';
import { finder, keyFor } from './search.js';
import { openAdd } from './add.js';

const top = document.getElementById('top'), work = document.getElementById('work'), status = document.getElementById('status');
const VIEWS = { map: () => [L('الخريطة', 'Map'), 'map'], modules: () => [L('المديولات', 'Modules'), 'layers'], access: () => ['API', 'shield'], clean: () => [L('ما يُستخدم', 'Unused'), 'clean'], dupes: () => [L('المكرر', 'Duplicated'), 'copy'], knots: () => [L('اللي يلخبط', 'Tangled'), 'knot'], packages: () => [L('المكتبات', 'Packages'), 'box'], ask: () => [L('اسأل', 'Ask'), 'ask'] };

let projects = [];
let report = null;
let shown = null; // what is drawn, so opening the side panel does not redraw the page behind it
let map = null;
let token = 0; // discards answers for a page the user already left
const inspector = h('aside.inspector', { 'aria-label': L('التفاصيل', 'Details') });

/* ---------- shell ---------- */
function drawTop() {
  const p = projects.find((x) => x.id === nav.id), r = nav.id && report;
  top.replaceChildren(...[
    h('a.brand', { href: '#/' }, brandMark(), h('span', {}, 'fathom')),
    p && switcher(p),
    r && h('nav.views', { 'aria-label': L('الأقسام', 'Sections') }, Object.entries(VIEWS).filter(([k]) => k !== 'access' || r.total.access).map(([k, f]) => h('a.btn.quiet', { href: href(k), title: f()[0], 'aria-current': k === nav.view ? 'page' : null }, icon(f()[1]), h('span', {}, f()[0])))),
    h('span.spacer'),
    r && finder({ placeholder: L('ابحث بالاسم  /', 'Find by name  /'), cls: '.find', pick: (x) => { location.hash = nav.view === 'ask' ? href('map', '', keyFor(x)) : open(keyFor(x)); } }),
    h('button.btn.quiet', { type: 'button', lang: lang === 'ar' ? 'en' : 'ar', onclick: () => { setLang(lang === 'ar' ? 'en' : 'ar'); shown = null; delete inspector.dataset.sel; route(); } }, icon('globe'), h('span.long', {}, lang === 'ar' ? 'English' : 'العربية')),
    r && h('a.btn.icon', { href: `/api/projects/${nav.id}/report.md?lang=${lang}`, download: `fathom-${r.project.name.replace(/[^\w.-]+/g, '-')}.md`, title: L('حمّل التقرير', 'Download the report'), 'aria-label': L('حمّل التقرير', 'Download the report') }, icon('download')),
    r && h('button.btn.main', { type: 'button', 'aria-label': L('أعد الفحص', 'Scan again'), onclick: () => startScan(nav.id) }, icon('refresh'), h('span.word', {}, L('أعد الفحص', 'Scan again'))),
    !nav.id && projects.length > 0 && h('button.btn.main', { type: 'button', onclick: addProject }, icon('plus'), L('أضف مشروع', 'Add a project')),
  ].filter(Boolean));
}
function brandMark() {
  const i = document.createElement('img');
  Object.assign(i, { src: '/icon.svg', alt: '', width: 26, height: 26 });
  return i;
}
const toneFor = (p) => (p.error ? 'bad' : p.scanning ? 'wait' : !p.last ? 'off' : p.last.total.pct === null || p.last.total.pct >= 80 ? 'ok' : p.last.total.pct >= 40 ? 'wait' : 'bad');
const stateText = (p) => (p.error ? L('المجلد مو موجود', 'Folder is gone') : p.scanning ? L('جاري الفحص', 'Scanning') : !p.last ? L('ما انفحص', 'Not scanned') : p.last.total.pct === null ? L('انفحص', 'Scanned') : `${p.last.total.pct}%`);

function switcher(p) {
  const menu = h('div.menu', { hidden: true }, projects.filter((x) => !x.error).map((x) => h(`a.tone-${toneFor(x)}`, { href: `#/p/${x.id}`, 'aria-current': x.id === p.id ? 'true' : null }, h('i.lamp'), h('span.pkg', {}, x.name), h('span.small.soft.num', {}, stateText(x)), h('small.mono', {}, x.short))), h('button.btn.quiet', { type: 'button', onclick: () => { closeMenu(); addProject(); } }, icon('plus'), L('أضف مشروع', 'Add a project')));
  const btn = h('button.btn.quiet.switch', { type: 'button', 'aria-expanded': 'false', title: L('بدّل المشروع', 'Switch project'), onclick: () => { menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); } }, h('bdi', {}, p.name), icon('chevrons'));
  return h('div.menu-wrap', {}, btn, menu);
}
const closeMenu = () => { const m = top.querySelector('.menu:not([hidden])'); if (m) { m.hidden = true; top.querySelector('.switch').setAttribute('aria-expanded', 'false'); return true; } return false; };
document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('.menu-wrap')) closeMenu(); });
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !e.target.closest('input, textarea, dialog')) { const f = top.querySelector('.find input'); if (f) { e.preventDefault(); f.focus(); } }
  if (e.key !== 'Escape' || document.querySelector('dialog') || closeMenu()) return;
  if (work.contains(inspector)) location.hash = href(nav.view, nav.at);
});

function drawStatus() {
  const r = nav.id && report;
  if (!r) {
    const ready = projects.filter((p) => p.last && !p.error);
    status.className = `statusbar tone-${ready.length ? 'ok' : 'off'}`;
    status.replaceChildren(h('i.lamp'), h('span', {}, !projects.length ? L('ما فيه مشاريع.', 'No projects.') : `${count(projects.length, 'project')}${ready.length === projects.length ? L('، كلها مفحوصة.', ', all scanned.') : L(`، انفحص منها ${ready.length}.`, `, ${ready.length} scanned.`)}`), h('span.spacer'), h('span', {}, L('للقراءة فقط، ما نعدّل مشاريعك', 'Read-only: your projects are never changed')));
    return;
  }
  const t = r.total, tag = (n, tone, view, at, text) => n > 0 && h(`a.problems-btn.tone-${tone}`, { href: href(view, at) }, text);
  status.className = 'statusbar tone-ok';
  status.replaceChildren(...[h('i.lamp'), h('span', {}, `${count(t.files, 'file')}، ${count(t.modules, 'mod')}، ${count(t.links, 'link')}`.replaceAll('،', L('،', ','))), h('span.when', {}, `${L('آخر فحص', 'Scanned')} ${date(r.at, true)}`), h('span.spacer'),
    t.unread > 0 && h('span.small', { title: L('ملفات ما قدرنا نقراها كاملة، فنتائجها ناقصة', 'Files we could not read in full; their results are partial') }, L(`${count(t.unread, 'file')} انقرت ناقصة`, `${count(t.unread, 'file')} read in part`)),
    tag(t.access?.bad, 'bad', 'access', 'problems', L(`${num(t.access?.bad)} مشاكل في الـ API`, `${num(t.access?.bad)} API problems`)), tag(t.dead, 'bad', 'clean', 'files', L(`${num(t.dead)} ملف ميت`, `${num(t.dead)} dead files`)), tag(t.dupLines, 'wait', 'dupes', '', L(`${num(t.dupLines)} سطر مكرر`, `${num(t.dupLines)} duplicate lines`)), tag(t.cycles, 'wait', 'knots', 'cycles', count(t.cycles, 'cycle')), tag(t.unusedPackages, 'wait', 'packages', 'unused', L(`${count(t.unusedPackages, 'pkg')} بدون استخدام`, `${count(t.unusedPackages, 'pkg')} unused`))].filter(Boolean));
}
const stage = (...kids) => { work.className = 'workspace'; work.replaceChildren(h('div.stage', {}, kids)); };
const center = (...kids) => stage(h('div.center', {}, h('div.card.stack', {}, kids)));

/* ---------- projects ---------- */
async function home(mine) {
  const data = await api('/projects');
  if (mine !== token) return;
  projects = data.projects;
  document.title = 'fathom';
  drawTop(); drawStatus();
  if (!projects.length) {
    center(h('h2', {}, L('أضف أول مشروع', 'Add your first project')),
      h('p.soft', {}, L('اختر مجلد المشروع من جهازك، ونرسم لك كل ترابطاته: مين يستخدم مين، ووش اللي ميت، ووش المكرر.', 'Pick a project folder and we draw every link in it: who uses whom, what is dead, and what is duplicated.')),
      h('p.small.soft', {}, L('لو الواجهة والباك اند في مجلدين جنب بعض، أضف المجلد اللي يجمعهم كمشروع واحد.', 'If front end and back end sit side by side, add the folder that holds both as one project.')),
      h('div', {}, h('button.btn.main', { type: 'button', onclick: addProject }, icon('plus'), L('أضف مشروع', 'Add a project'))));
    return;
  }
  const yard = h('div.yard', {}, projects.map((p) => {
    const t = p.last?.total;
    return h('div.slot', {}, h(`a.node.tone-${toneFor(p)}${p.scanning ? '.is-busy' : ''}`, { href: p.error ? null : `#/p/${p.id}` }, h('span.node-spine'),
      h('span.node-head', {}, h('span.node-icon', {}, icon('container')), h('span.node-title', {}, h('strong', { title: p.name }, p.name), h('span.mono', { title: p.full }, p.short)), h('span.lamp-label', {}, h('i.lamp'), stateText(p))),
      h('span.node-body', {}, t ? [h('span.small.soft', {}, L(`${count(t.files, 'file')}، ${count(t.modules, 'mod')}`, `${count(t.files, 'file')}, ${count(t.modules, 'mod')}`)), h('span.small', {}, t.dead ? h('span.warnnum', {}, L(`${num(t.dead)} ميت`, `${num(t.dead)} dead`)) : L('ما فيه ميت', 'nothing dead'))] : h('span.small.soft', {}, p.error ? p.full : L('افتحه ونفحصه لك', 'Open it to scan'))), t?.pct !== null && t && meter(t.pct, toneFor(p))),
    h('button.drop', { type: 'button', 'aria-label': L(`شيل ${p.name} من القائمة`, `Take ${p.name} off the list`), title: L('شيله من القائمة (ملفاته ما تنحذف)', 'Take off the list (its files stay)'), onclick: () => dropProject(p.id) }, icon('x')));
  }));
  stage(h('div.page', {}, h('div.in.stack', {}, yard)));
  if (projects.some((p) => p.scanning)) setTimeout(() => { if (mine === token) home(mine).catch(() => {}); }, 1500);
}
/** New projects are scanned right away. One new project opens its map; several stay on the list. */
function addProject() {
  openAdd(async (ids) => {
    if (!ids.length) return;
    for (const id of ids) await api(`/projects/${id}/scan`, {}).catch(() => {});
    projects = (await api('/projects')).projects;
    const next = ids.length === 1 ? `#/p/${ids[0]}` : '#/';
    if (location.hash === next || (next === '#/' && !location.hash)) route(); else location.hash = next;
  });
}
async function dropProject(id) { await api(`/projects/${id}/remove`, {}).catch(() => {}); route(); }

/* ---------- scanning ---------- */
async function startScan(id) {
  try { await api(`/projects/${id}/scan`, {}); } catch (e) { center(errorText(e)); return; }
  rescan();
}
const rescan = () => { report = null; shown = null; delete inspector.dataset.sel; route(); };
async function scanning(id, mine) {
  const label = h('p.soft', { role: 'status' }), fill = h('i');
  center(h('h2', {}, L('نفكك المشروع', 'Taking the project apart')), label, h('div.bar', {}, fill), h('p.small.soft', {}, L('المشاريع الكبيرة تاخذ أقل من دقيقة. ما نعدّل ولا نشغّل شيء من ملفاتك.', 'Large projects take under a minute. None of your files are changed or run.')));
  while (mine === token) {
    const job = await api(`/projects/${id}/scan`);
    if (job.state !== 'running') return job;
    const p = job.progress;
    label.textContent = { queue: L('في الانتظار…', 'Waiting its turn…'), files: L('نعدّ الملفات…', 'Listing the files…'), read: L(`نقرا الكود: ${num(p.done || 0)} من ${num(p.total || 0)}`, `Reading the code: ${num(p.done || 0)} of ${num(p.total || 0)}`), link: L('نتبع كل استيراد لمصدره…', 'Following every import to its source…'), access: L('نشوف مين يدخل على كل راوت…', 'Working out who can reach each route…'), compare: L('ندوّر المكرر والمتشابك…', 'Looking for duplicates and tangles…') }[p.step];
    fill.style.width = `${{ queue: 1, files: 4, read: 5 + 35 * ((p.done || 0) / (p.total || 1)), link: 55, access: 70, compare: 85 }[p.step]}%`;
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}
function failed(id, error) {
  drawTop(); drawStatus();
  center(h('h2', {}, L('الفحص ما اكتمل', 'The scan did not finish')), errorText(error || {}), h('div', {}, h('button.btn.main', { type: 'button', onclick: () => startScan(id) }, L('جرّب مرة ثانية', 'Try again'))));
}

/** Make sure there is a report, scanning first when there is none. Returns false when the page moved on. */
async function ensureReport(id, mine) {
  if (report?.id === id) return true;
  if (!projects.some((p) => p.id === id)) projects = (await api('/projects')).projects;
  drawTop(); drawStatus();
  let job = await api(`/projects/${id}/scan`);
  for (let tries = 0; tries < 2; tries++) {
    if (job?.state === 'running') {
      job = await scanning(id, mine);
      if (!job || mine !== token) return false;
      projects = (await api('/projects')).projects;
    }
    if (job?.state === 'failed') { if (mine === token) failed(id, job.error); return false; }
    try {
      const r = await ask('report');
      if (mine !== token) return false;
      report = r;
      return true;
    } catch (e) {
      if (e.code !== 'not-scanned' || tries) throw e;
      job = await api(`/projects/${id}/scan`, {});
    }
  }
  return false;
}

/* ---------- a project ---------- */
async function project(id, mine) {
  if (report?.id !== id) { report = null; shown = null; stage(); }
  if (!await ensureReport(id, mine) || mine !== token) return;
  document.title = `${report.project.name} · fathom`;
  drawTop(); drawStatus();
  const now = `${id}/${nav.view}/${nav.at}`;
  if (shown !== now) {
    const draw = {
      map: async () => { map = mapView(await ask(`map?at=${encodeURIComponent(nav.at)}`)); return map.el; },
      modules: async () => modulesView(await ask('modules')), access: async () => accessPage(nav.at, report.at), clean: async () => cleanView(await ask('clean'), nav.at, rescan), dupes: async () => dupesView(await ask(`dupes?tests=${nav.at === 'tests' ? 1 : 0}`), nav.at), knots: async () => knotsView(await ask('knots'), nav.at), packages: async () => packagesView(await ask('packages'), nav.at),
      ask: async () => chatView(report),
    }[nav.view];
    const before = map;
    map = null;
    let el;
    try { el = await draw(); } catch (e) { map = before; throw e; }
    if (mine !== token) return;
    shown = now;
    stage(nav.view === 'map' || nav.view === 'ask' ? el : h('div.page', { tabindex: -1 }, h('div.in', {}, el)));
  }
  work.classList.toggle('has-inspector', Boolean(nav.sel));
  if (!nav.sel) { inspector.remove(); delete inspector.dataset.sel; map?.select(''); return; }
  if (!inspector.isConnected) work.append(inspector);
  map?.select(nav.sel.replace(/#\d+$/, ''));
  await inspect(inspector, nav.sel, () => mine !== token);
}

/* ---------- routing: #/p/<project>/<view>/<place or section>/<selected> ---------- */
async function route() {
  const mine = ++token;
  const [page, id, view, at = '', sel = ''] = location.hash.replace(/^#\/?/, '').split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  try {
    if (page === 'p' && id) Object.assign(nav, { id, view: VIEWS[view] ? view : innerWidth < 860 ? 'modules' : 'map', at, sel });
    else Object.assign(nav, { id: null, view: 'map', at: '', sel: '' });
    if (nav.id) await project(id, mine); else { report = null; shown = null; map = null; await home(mine); }
  } catch (e) {
    if (mine !== token) return;
    // The engine may have been closed to make room for another project; the page then scans again.
    if (e.code === 'not-scanned') { rescan(); return; }
    if (!e.code) console.error(e);
    shown = null;
    center(errorText(e), h('div.row', {}, nav.id && nav.at && h('a', { href: href('map') }, L('الخريطة كاملة', 'The whole map')), h('a', { href: '#/' }, L('كل المشاريع', 'All projects'))));
  }
}
addEventListener('hashchange', route);
applyLang();
route();
