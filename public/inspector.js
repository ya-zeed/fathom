/** The side panel: one file, one module, or one arrow, with everything we know about it. */
import { L, count, errorText, h, icon, num } from './ui.js';
import { ask, askButton, base, chip, code, cut, entryWhy, fileLink, fold, href, kindIcon, kindName, lamp, maybeWhy, meter, nav, none, open, placeLink, rows, verdictOf } from './parts.js';
import { finder } from './search.js';

const tabOf = { file: 'about', module: 'about' };
const enc = encodeURIComponent;

/** @param stale tells whether the user already moved on to something else */
export async function inspect(box, sel, stale) {
  const close = h('a.btn.quiet.icon', { href: href(nav.view, nav.at), 'aria-label': L('إغلاق', 'Close'), title: L('إغلاق', 'Close') }, icon('x'));
  if (box.dataset.sel !== sel.replace(/#\d+$/, '')) box.replaceChildren(h('div.inspector-head', {}, h('div', {}, h('h2', {}, base(sel.replace(/#\d+$/, '').slice(2)))), close), h('div.pane', {}, h('p.soft', { role: 'status' }, L('لحظة…', 'One moment…'))));
  box.dataset.sel = sel.replace(/#\d+$/, '');
  try {
    if (sel[0] === '>') { const [, a, b] = sel.split('>'); const e = await ask(`edge?a=${enc(a)}&b=${enc(b)}`); if (!stale()) edge(box, e, close); return; }
    const [key, line] = sel.split('#'), p = await ask(`place?key=${enc(key)}`);
    if (stale()) return;
    if (key[0] === 'f') file(box, p, close, Number(line) || 0); else module(box, p, close);
  } catch (e) { if (!stale()) box.replaceChildren(h('div.inspector-head', {}, h('div'), close), h('div.pane', {}, errorText(e))); }
}

function shell(box, kind, { title, sub, ico, close, about, extra }, tabs, start) {
  const pane = h('div.pane', { role: 'tabpanel', tabindex: 0 });
  const show = (k) => {
    if (!tabs.some((t) => t[0] === k)) k = tabs[0][0];
    tabOf[kind] = k;
    bar.childNodes.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === k)));
    pane.replaceChildren(h('div.stack', {}, tabs.find((t) => t[0] === k)[3]()));
    pane.scrollTop = 0;
  };
  const bar = h('div.tabs', { role: 'tablist' }, tabs.map(([k, name, n]) => h('button', { type: 'button', role: 'tab', 'data-tab': k, onclick: () => show(k) }, name, n > 0 && h('em.num', {}, num(n)))));
  box.replaceChildren(h('div.inspector-head', {}, h('span.node-icon', {}, icon(ico)), h('div', {}, h('h2', {}, title), h('div.row.small.soft', {}, sub.map((x) => h('span', {}, x)))), close), h('div.inspector-acts', {}, askButton(about), extra), bar, pane);
  show(start || tabOf[kind]);
}

/** Where a change here would be felt. */
const impact = (i) => h('section.stack.tight', {}, h('h3', {}, L('لو عدّلت هنا، وش يتأثر؟', 'If you change this, what is affected?')),
  i.files ? [h('p', {}, L(`${count(i.files, 'file')} تعتمد عليه مباشرة أو عن طريق غيره (${i.pct}% من المشروع)، في ${count(i.moduleCount, 'mod')}.`, `${count(i.files, 'file')} depend on it directly or through others (${i.pct}% of the project), in ${count(i.moduleCount, 'mod')}.`)), h('div.row', {}, i.modules.map((m) => h('a.chip.mono', { href: open(m.key), title: m.key.slice(2) }, m.name, h('b.num', {}, num(m.n)))))] : h('p.soft', {}, L('ولا ملف. تغييره ما يأثر على غيره.', 'Nothing. Changing it affects nobody else.')),
  i.tests > 0 && h('p.small.soft', {}, L(`${count(i.tests, 'test')} يمر عليه.`, `${count(i.tests, 'test')} go through it.`)));

/** "How do I get from here to there?" */
function route(key, name) {
  const out = h('div', { 'aria-live': 'polite' });
  const list = (steps, a, b) => (steps ? h('div.stack.tight', {}, h('strong', {}, L(`${a} يوصل لـ ${b} في ${count(steps.length, 'step')}`, `${a} reaches ${b} in ${count(steps.length, 'step')}`)), h('ol.way', {}, h('li', {}, fileLink(steps[0].from, steps[0].l)), steps.map((s) => h('li', {}, h('span.small.soft', {}, s.n.length ? [L('ياخذ ', 'takes '), h('code', {}, s.n.join(', '))] : L('يشغّله', 'runs it')), fileLink(s.to))))) : h('p.soft', {}, L(`${a} ما يوصل لـ ${b} أبدًا.`, `${a} never reaches ${b}.`)));
  const box = finder({ placeholder: L('اكتب اسم مديول أو ملف', 'Type a module or file name'), pick: async (x) => {
    out.replaceChildren(h('p.soft', {}, L('ندوّر الطريق…', 'Looking for the way…')));
    try { const t = await ask(`trace?a=${enc(key)}&b=${enc(x.key)}`); out.replaceChildren(h('div.stack', {}, list(t.there, name, t.b.name), list(t.back, t.b.name, name))); } catch (e) { out.replaceChildren(errorText(e)); }
  } });
  return h('section.stack.tight', {}, h('h3', {}, L('وش الطريق بينه وبين شيء ثاني؟', 'What connects it to something else?')), box, out);
}

function module(box, p, close) {
  const s = p.stats, v = verdictOf({ ...s, kind: p.kind });
  const flow = (list, empty) => () => (list.length ? rows(list, (x) => fold([h('span.grow', {}, placeLink(x.key, x.name)), h('span.small.soft.num', {}, L(`${count(x.files, 'file')}، ${count(x.n, 'use')}`, `${count(x.files, 'file')}, ${count(x.n, 'use')}`))], () => [h('p.small.soft.mono', {}, x.path), h('div.row', {}, x.names.map((n) => chip(n, 'mono'))), cut(x.more), h('a.btn', { href: open(list === p.usedBy ? `>${x.key}>${p.key}` : `>${p.key}>${x.key}`) }, icon('eye'), L('وين بالضبط', 'Exactly where'))])) : none(empty));
  const dead = p.dead.filter((d) => !d.maybe).length;
  shell(box, 'module', {
    title: p.name, ico: kindIcon(p.kind), close, about: L(`اشرح لي ${p.path || p.name}: وش يسوي، وعلى وش يعتمد، ومين يعتمد عليه، ووش اللي فيه ما يُستخدم أو يحتاج ترتيب؟`, `Explain ${p.path || p.name}: what it does, what it depends on, who depends on it, and what in it is unused or needs tidying.`),
    sub: [lamp(v.tone, v.text), kindName(p.kind), count(s.files, 'file'), count(s.lines, 'line')], extra: h('a.btn.quiet', { href: href('map', p.key) }, icon('fit'), L('افتحه في الخريطة', 'Open on the map')),
  }, [
    ['about', L('الملخص', 'Summary'), 0, () => [
      p.path && h('p.mono.small.soft', {}, p.path),
      s.pct !== null && h('section.stack.tight', {}, h('div.row.between', {}, h('strong', {}, L('كم يُستخدم منه', 'How much of it is used')), h('span.num', {}, `${s.pct}%`)), meter(s.pct, v.tone), h('p.small.soft', {}, L(`${num(s.used)} من ${num(s.offers)} شيء يصدّره له من يستخدمه.`, `${num(s.used)} of the ${num(s.offers)} things it exports have a user.`))),
      h('dl.facts', {}, [[L('يستخدمه', 'Used by'), p.usedBy.length ? count(p.usedBy.length, 'mod') : L('ولا أحد من برا', 'nobody outside')], [L('يستخدم', 'Uses'), count(p.uses.length, 'mod')], [L('للاستعمال الداخلي', 'Internal only'), count(p.private, 'file')], s.testOnly > 0 && [L('للاختبارات بس', 'Tests only'), count(s.testOnly, 'file')], s.circle > 0 && [L('داخل حلقة', 'In a cycle'), h('a', { href: href('knots', 'cycles') }, count(s.circle, 'file'))]].filter(Boolean).map(([a, b]) => [h('dt', {}, a), h('dd', {}, b)])),
      p.mutual.length > 0 && h('div.note.tone-wait.stack.tight', {}, h('strong', {}, L('متشابك مع', 'Tangled with')), p.mutual.slice(0, 6).map((m) => { const o = m.a.key === p.key ? m.b : m.a; return h('div.row', {}, placeLink(o.key, o.name), h('span.small.soft', {}, L(`${m.there} رايح، ${m.back} راجع`, `${m.there} one way, ${m.back} back`))); })),
      impact(p.impact),
      p.top.length > 0 && h('section.stack.tight', {}, h('h3', {}, L('أكثر شيء يُطلب منه', 'What others take from it most')), h('div.list', {}, p.top.slice(0, 10).map((t) => h('div.item', {}, h('div.grow', {}, h('code', {}, t.n === 'default' ? base(t.p) : t.n), h('div', {}, fileLink(t.p))), h('span.small.soft.num', {}, count(t.count, 'file')))))),
      route(p.key, p.name),
      p.packages.length > 0 && h('section.stack.tight', {}, h('h3', {}, L('مكتبات برا يعتمد عليها', 'Outside packages it relies on')), h('div.row', {}, p.packages.slice(0, 30).map((x) => chip([x.p, h('b.num', {}, num(x.n))], 'mono')))),
    ]],
    ['in', L('مين يستخدمه', 'Used by'), p.usedBy.length, flow(p.usedBy, L('ما فيه أحد من برا يستخدمه.', 'Nothing outside uses it.'))],
    ['out', L('وش يستخدم', 'Uses'), p.uses.length, flow(p.uses, L('ما يعتمد على شيء ثاني في المشروع.', 'It relies on nothing else in the project.'))],
    ['files', L('الملفات', 'Files'), p.files.length, () => rows(p.files, (f) => h('div.item', {}, h('div.grow', {}, fileLink(f.p)), f.st === 'dead' ? lamp('bad', L('ما يُستخدم', 'Unused')) : f.st === 'test' ? lamp('wait', L('للاختبارات', 'Tests')) : f.entry ? h('span.small.soft', {}, L('مدخل', 'Entry')) : h('span.small.soft.num', {}, L(`يستخدمه ${num(f.in)}`, `used by ${num(f.in)}`))))],
    ...(p.dead.length + p.unused.length ? [['dead', L('ما يُستخدم', 'Unused'), p.dead.length + p.unused.length, () => [p.dead.length > 0 && h('section.stack.tight', {}, h('h3', {}, L(`ملفات (${dead || p.dead.length})`, `Files (${dead || p.dead.length})`)), h('div.list', {}, p.dead.map((d) => h('div.item', {}, h('div.grow', {}, fileLink(d.p), d.maybe && h('div.small.soft', {}, maybeWhy(d.maybe))), h('span.small.soft', {}, count(d.lines, 'line')))))), p.unused.length > 0 && h('section.stack.tight', {}, h('h3', {}, 'Exports'), h('div.list', {}, p.unused.map((x) => h('div.item', {}, h('div.grow', {}, h('code', {}, x.as || x.n), h('div', {}, fileLink(x.p, x.l))), x.v === 'local' && h('span.small.soft', {}, L('داخل ملفه بس', 'only in its own file'))))))]]] : []),
  ]);
}

function file(box, p, close, line) {
  const v = p.status === 'dead' ? (p.sure ? { tone: 'wait', text: L('مشكوك فيه', 'Doubtful') } : { tone: 'bad', text: L('ما يُستخدم', 'Unused') }) : p.test ? { tone: 'off', text: L('اختبار', 'Test') } : p.status === 'test' ? { tone: 'wait', text: L('للاختبارات بس', 'Tests only') } : verdictOf({ ...p, kind: 'file', state: 'ok' });
  const users = p.usedBy.filter((x) => !x.test), tests = p.usedBy.filter((x) => x.test), byFile = (list) => [...list.reduce((m, x) => { const o = m.get(x.p) || m.set(x.p, { ...x, n: [] }).get(x.p); o.n.push(...x.n); return m; }, new Map()).values()];
  const link = (x) => h('div.item', {}, h('div.grow', {}, fileLink(x.p, x.l), h('div.small.soft', {}, x.n.length ? h('code', {}, [...new Set(x.n)].slice(0, 8).join(', ')) : L('يشغّله بس', 'only runs it'), x.via && [L('، عن طريق ', ', through '), h('code', {}, base(x.via))], x.ty && L('، كنوع بس', ', as a type only'), x.k === 'template' && [L('، في قالبه', ', in its template'), x.h && [' ', h('code', {}, base(x.h))]], x.rg && h('span.warnnum', {}, L('، يسجّله بس وما يستخدمه', ', only registers it')))), x.st === 'dead' && lamp('bad', L('هو نفسه ميت', 'itself unused')));
  const state = { maybe: 'wait', used: 'ok', local: 'wait', tests: 'wait', none: 'bad' };
  const listed = users.filter((x) => x.rg), idle = p.members.filter((m) => m.v === 'none');
  shell(box, 'file', {
    title: p.name, ico: 'file', close, about: L(`وش يسوي الملف ${p.path}؟ ومين يستخدمه، وهل فيه شيء زايد أو يحتاج تعديل؟`, `What does ${p.path} do, who uses it, and is anything in it unneeded or worth changing?`),
    sub: [lamp(v.tone, v.text), count(p.lines, 'line'), h('a', { href: open(p.module) }, p.moduleName)],
  }, [
    ['about', L('الملخص', 'Summary'), 0, () => [
      h('p.mono.small.soft.wrap-path', {}, p.path),
      p.status === 'dead' && h(`div.note.tone-${p.sure ? 'wait' : 'bad'}.stack.tight`, {}, h('p', {}, p.sure ? maybeWhy(p.sure.maybe) : L('ما فيه طريق يوصل له من أي نقطة بداية في المشروع.', 'No starting point in the project leads to it.')), p.usedByCount > 0 && !users.some((x) => x.rg) && h('p.small', {}, L('فيه من يستورده، بس اللي يستوردونه هم بعد ما يُستخدمون.', 'Something imports it, but whatever imports it is itself unused.')), p.sure?.of && fileLink(p.sure.of), p.status === 'dead' && listed.length > 0 && h('p.small', {}, L(`مسجّل في ${count(new Set(listed.map((x) => x.p)).size, 'file')}، بس ما ينعرض في أي قالب وما أحد يحقنه.`, `Registered in ${count(new Set(listed.map((x) => x.p)).size, 'file')}, but no template shows it and nothing injects it.`))),
      p.broken && h('div.note.tone-wait', {}, L('ما قدرنا نقرا الملف كامل، فالنتائج ناقصة.', 'The file could not be read in full, so these results are partial.')),
      p.entry && h('p', {}, entryWhy(p.entry.why || p.entry.kind)),
      p.pct !== null && !p.test && h('section.stack.tight', {}, h('div.row.between', {}, h('strong', {}, L('كم يُستخدم منه', 'How much of it is used')), h('span.num', {}, `${p.pct}%`)), meter(p.pct, v.tone), h('p.small.soft', {}, L(`${p.used} من ${p.offers}`, `${p.used} of ${p.offers}`))),
      p.chain.length > 1 && h('section.stack.tight', {}, h('h3', {}, L('كيف نوصل له', 'How the project gets to it')), h('ol.way', {}, p.chain.map((c) => h('li', {}, c.n?.length > 0 && h('span.small.soft', {}, L('ياخذ ', 'takes '), h('code', {}, c.n.join(', '))), fileLink(c.p))))),
      impact(p.impact),
      p.cycles.length > 0 && h('div.note.tone-wait', {}, L('داخل حلقة استيراد: ', 'Part of an import cycle: '), p.cycles.map((c) => h('a', { href: href('knots', 'cycles') }, count(c.size, 'file')))),
      p.dupes.length > 0 && h('section.stack.tight', {}, h('h3', {}, L('فيه كود مكرر', 'Has duplicated code')), h('ul.bul', {}, p.dupes.map((d) => h('li', {}, L(`السطور ${d.l}-${d.e} موجودة في ${count(d.n, 'place')}`, `Lines ${d.l}-${d.e} exist in ${count(d.n, 'place')}`)))), h('a', { href: href('dupes') }, L('شوف المكرر', 'See duplicates'))),
      p.missing.length > 0 && h('div.note.tone-bad.stack.tight', {}, h('strong', {}, L('يستورد شيء مو موجود', 'Imports something that is not there')), p.missing.map((x) => h('code', {}, `${x.l}: ${x.s}`))),
      route(p.key, p.name),
    ]],
    ['exports', L('وش يقدّم', 'Offers'), p.exports.length, () => (p.exports.length || p.members.length ? [rows(p.exports, (x) => fold([h('i.lamp-dot', { class: `lamp tone-${state[x.v]}` }), h('code.grow', {}, x.n === 'default' ? x.as || 'default' : x.n), h('span.small.soft', {}, kindName(x.k)), h('span.small.soft.num', {}, x.v === 'used' ? (x.count ? count(x.count, 'file') : L('بمجرد تشغيله', 'by running it')) : { maybe: L('ملف مشكوك فيه', 'a doubtful file'), local: L('داخل الملف بس', 'inside the file only'), tests: L('للاختبارات بس', 'tests only'), none: L('ولا أحد', 'nobody') }[x.v])], () => [x.uses.length > 0 && h('div.list', {}, x.uses.map((u) => h('div.item', {}, fileLink(u.p, u.l), u.st === 'dead' && lamp('bad', L('ميت', 'dead'))))), code(p.path, x.l, Math.min(x.l + 14, p.lines), [x.l])])), idle.length > 0 && h('section.stack.tight', {}, h('h3', {}, L('دوال ما ينادي عليها أحد', 'Methods nobody calls')), h('p.small.soft', {}, L('ندوّر على الاسم في المشروع كله، فتأكد قبل الحذف.', 'We look for the name across the project, so check before deleting.')), h('div.list', {}, idle.map((m) => h('div.item', {}, h('a.grow', { href: open(`f:${p.path}#${m.l}`) }, h('code', {}, `${m.o}.${m.n}`)), h('span.small.soft.num', {}, L(`سطر ${m.l}`, `line ${m.l}`))))))] : none(L('ما يصدّر شيء.', 'It exports nothing.')))],
    ['in', L('مين يستخدمه', 'Used by'), byFile(p.usedBy).length, () => [users.length ? rows(byFile(users), link) : none(L('ما فيه ملف يستخدمه.', 'No file uses it.')), tests.length > 0 && h('section.stack.tight', {}, h('h3', {}, L('اختبارات', 'Tests')), rows(byFile(tests), link))]],
    ['out', L('وش يستخدم', 'Uses'), byFile(p.uses).length, () => [p.uses.length ? rows(byFile(p.uses), link) : none(L('ما يعتمد على ملف ثاني.', 'It relies on no other file.')), p.packages.length > 0 && h('section.stack.tight', {}, h('h3', {}, L('مكتبات', 'Packages')), h('div.list', {}, p.packages.map((x) => h('div.item', {}, h('span.pkg.grow', {}, x.p), h('code.small.soft', {}, x.n.slice(0, 6).join(', '))))))]],
    ['code', L('الكود', 'Code'), 0, () => { const from = line ? Math.max(1, line - 30) : 1; return [from > 1 && h('button.btn.quiet', { type: 'button', onclick: (e) => e.currentTarget.replaceWith(code(p.path, 1, from - 1)) }, L('اعرض اللي فوق', 'Show what is above')), code(p.path, from, from + 399, line ? [line] : [])]; }],
  ], line ? 'code' : undefined);
  if (line) setTimeout(() => box.querySelector('.ln.on')?.scrollIntoView({ block: 'center' }), 250);
}

function edge(box, e, close) {
  const live = e.at.filter((x) => !x.test), tests = e.at.length - live.length;
  const row = (x) => h('div.item', {}, h('div.grow.stack.tight', {}, fileLink(x.from, x.l), h('div.small.soft', {}, x.n.length ? [L('ياخذ ', 'takes '), h('code', {}, x.n.slice(0, 8).join(', '))] : L('يشغّل', 'runs'), L(' من ', ' from ')), fileLink(x.to), x.via && h('div.small.soft', {}, L('عن طريق ', 'through '), h('code', {}, base(x.via)))));
  box.replaceChildren(h('div.inspector-head', {}, h('span.node-icon', {}, icon('route')), h('div', {}, h('h2.plain', {}, h('a', { href: open(e.a.key) }, h('bdi', {}, e.a.name)), h('span.soft', {}, L(' يستخدم ', ' uses ')), h('a', { href: open(e.b.key) }, h('bdi', {}, e.b.name))), h('div.small.soft', {}, count(e.count, 'use'))), close),
    h('div.inspector-acts', {}, askButton(L(`ليش ${e.a.key.slice(2)} يستخدم ${e.b.key.slice(2)}؟ وهل هذا الترابط له داعي أو نقدر نفكه؟`, `Why does ${e.a.key.slice(2)} use ${e.b.key.slice(2)}? Is the link needed, or can it be cut?`)), h('a.btn.quiet', { href: open(`>${e.b.key}>${e.a.key}`) }, icon('route'), L('والعكس؟', 'And the other way?'))),
    h('div.pane', { tabindex: 0 }, h('div.stack', {}, live.length ? rows(live, row, { first: 40 }) : none(L('ما فيه أي استخدام بهذا الاتجاه.', 'Nothing is used in this direction.')), tests > 0 && h('p.small.soft', {}, L(`غير ${count(tests, 'use')} في الاختبارات.`, `Plus ${count(tests, 'use')} in tests.`)))));
}
