/** Who gets in, what comes in and what goes out: every route of a Nest app, and a page for each guard and decorator. */
import { L as say, count, errorText, h, icon, lang, num } from './ui.js';
import { ask, askButton, chip, code, cut, fileLink, fold, href, lamp, meter, nav, none, rows, sections } from './parts.js';
import { actName, checkText, decoratorGroup, decoratorText, errorText2, findingText, groupName, howText, jobText, keyName, levelName, lineText, markName, outKind, outOrder, paramText, partIntro, partKind, proofName, ruleName, sentence, serviceName, stepText, verbName, verdict, zoneName, zoneNote } from './access-words.js';

// Names from the code keep their own direction inside an Arabic sentence, or @Roles turns into Roles@.
const RUN = /@?[A-Za-z](?:[\w.@$'()/#-]*[\w$')])?(?:[ :=,]+[A-Za-z@'](?:[\w.@$'()/#-]*[\w$')])?)*/g;
const L = (ar, en) => (lang === 'ar' ? ar.replace(RUN, (x) => (x.endsWith(')') && !x.includes('(') ? `\u2066${x.slice(0, -1)}\u2069)` : `\u2066${x}\u2069`)) : say(ar, en));
const grow = (...k) => h('div.grow', {}, k);
const verb = (r) => h('span.verb.mono', {}, r.method);
const at = (x, line = x.l) => (x.p ? fileLink(x.p, line) : x.pkg ? h('code.soft', {}, x.pkg) : null);
const page = (kind, id) => href('access', `${kind}-${id}`);
const sec = (title, note, ...kids) => h('section.stack.tight', {}, h('h3', {}, title), note && h('p.small.soft', {}, note), kids);
/** An object put together on the spot has no name of its own. */
const typeName = (s) => (!s ? '' : /^\{ … \}/.test(s) ? L(s.endsWith('[]') ? 'قائمة كائنات' : 'كائن', s.endsWith('[]') ? 'a list of objects' : 'an object') : `\u2066${s}\u2069`);
const pair = (k, v) => (v ? [h('dt', {}, k), h('dd', {}, v)] : []);
const chips = (list, cls = 'mono') => h('div.row.names', {}, list.map((x) => chip(x, cls)));

/* The lists are large and change only with a scan, so they are asked for once. Filters and scroll survive a visit to a detail page. */
let stamp = '';
const got = new Map(), kept = {};
const once = (path) => { if (!got.has(path)) got.set(path, ask(path).catch((e) => { got.delete(path); throw e; })); return got.get(path); };
const stay = (key, el) => { requestAnimationFrame(() => { const box = el.closest('.page'); if (!box) return; box.scrollTop = kept[`top ${key}`] || 0; box.addEventListener('scroll', () => { kept[`top ${key}`] = box.scrollTop; }, { passive: true }); }); return el; };

const TABS = (t) => [['routes', L('الراوتات', 'Routes'), t.routes], ['in', L('الداخل', 'Coming in')], ['out', L('الطالع', 'Going out')], ['services', L('الخدمات الخارجية', 'Outside services'), t.talks], ['parts', L('الحراس والخطوات', 'Guards and steps'), t.steps], ['decorators', 'Decorators', t.decorators], ['problems', L('مشاكل', 'Problems'), t.findings], ['setup', L('الإعداد والشهادات', 'Setup and certificates')]];
const INTRO = () => ({
  routes: L('مشينا على كل خطوة قدام كل راوت كأننا طلب غريب ما معه توكن ولا كوكي ولا شهادة. «محمي» معناها أثبتنا إن الغريب ينرفض، وغير كذا نقول ما نقدر نجزم. اضغط أي راوت وتشوف كل شيء يدخل ويطلع منه.', 'We walked every step in front of every route as a stranger with no token, cookie or certificate. “Protected” means we proved a stranger is refused; anything less is called not sure. Open a route to see everything that comes in and goes out.'),
  in: L('كل شيء يقدر يوصل للسيرفر من برا: مين يفحصه، وبأي شروط.', 'Everything that can reach the server from outside: who checks it, and by which rules.'), out: L('كل شيء يطلع من السيرفر: وش يرجع للعميل، ووش ينرسل لغيره.', 'Everything that leaves the server: what goes back to the caller, and what is sent to others.'),
  services: L('كل جهة يكلمها السيرفر: مين هي، وعنوانها من وين، وأي مفاتيح تحتاج، ووش ينرسل لها، ومن وين.', 'Everybody the server talks to: who they are, where the address comes from, which keys they need, what they are sent and from where.'),
  parts: L('كل شيء يمر عليه الطلب. اضغط أي واحد وتشوف كيف يقرر سطر بسطر، وش سوّى على كل راوت.', 'Everything a request passes. Open one to see how it decides, line by line, and what it did on each route.'), decorators: L('كل decorator في المشروع. اضغط أي واحد وتشوف وش يسوي، ومين يقراه، وكل مكان مكتوب فيه.', 'Every decorator in the project. Open one to see what it does, who reads it and everywhere it is written.'),
});

export async function accessPage(where, version) {
  if (stamp !== `${nav.id} ${version}`) { got.clear(); for (const k in kept) delete kept[k]; stamp = `${nav.id} ${version}`; }
  const one = /^(route|part|decorator)-(\d+)$/.exec(where);
  if (one) { const x = await once(`${one[1]}?n=${one[2]}`); return stay(where, { route: routePage, part: partPage, decorator: decoratorPage }[one[1]](x)); }
  const svc = /^service-(\d+)$/.exec(where);
  if (svc) { const d = await once('services'), s = d.list[svc[1]]; return stay(where, s ? servicePage(s, d.routes) : h('div.stack', {}, back('services', L('كل الخدمات', 'All services')), none(L('ما عادت موجودة في آخر فحص.', 'It is no longer in the last scan.')))); }
  const a = await once('access');
  if (!a?.routes.length) return h('div.stack', {}, h('h2', {}, L('مين يدخل', 'Who gets in')), none(L('هذا القسم لمشاريع NestJS، وما لقينا فيها راوتات هنا.', 'This section is for NestJS projects, and we found no routes here.')));
  const tabs = TABS({ ...a.total, talks: a.talks }), now = tabs.some((x) => x[0] === where) ? where : 'routes';
  const body = await { routes: () => routesTab(a), in: async () => inTab(await once('incoming')), out: async () => outTab(await once('outgoing')), services: async () => servicesTab(await once('services')), parts: () => partsTab(a), decorators: () => decoratorsTab(a), problems: () => problemsTab(a), setup: () => setupTab(a) }[now]();
  return stay(now, h('div.stack', {}, h('header.stack.tight', {}, h('h2', {}, L('مين يدخل، ووش يدخل ويطلع', 'Who gets in, and what comes in and goes out')), INTRO()[now] && h('p.soft', {}, INTRO()[now])), sections(tabs, now), body));
}

/** A list with a few filters and a search box that remember themselves. */
function filtered(key, list, groups, text, hint, draw, { first = 80, extra } = {}) {
  const s = (kept[key] ||= { only: 'all', q: '' }), box = h('div');
  const bar = h('div.segmented', { role: 'group', 'aria-label': L('فلتر', 'Filter') }, groups.map(([k, name, test]) => [k, name, list.filter(test).length]).filter(([k, , n]) => n || k === 'all').map(([k, name, n]) => h('button', { type: 'button', 'aria-pressed': String(k === s.only), onclick: (e) => { s.only = k; bar.childNodes.forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); show(); } }, name, ' ', h('em.num', {}, num(n)))));
  const show = () => { const test = groups.find((g) => g[0] === s.only)?.[2] || (() => true), l = list.filter((x) => test(x) && (!s.q || text(x).toLowerCase().includes(s.q))); box.replaceChildren(l.length ? draw(l) : none(L('ما لقينا شيء بهذا الاسم.', 'Nothing by that name.'))); };
  const input = h('input.input.grow', { type: 'search', placeholder: hint, 'aria-label': hint, value: s.q, oninput: (e) => { s.q = e.target.value.trim().toLowerCase(); show(); } });
  show();
  return h('div.stack', {}, h('div.row', {}, bar, input, extra?.(show)), box);
}
const back = (tab, name) => h('a.back', { href: href('access', tab) }, icon('back'), name);
const linkRow = (to, ...kids) => h('a.item.go', { href: to }, kids);
const routeLine = (r, ...more) => { const v = verdict(r, L); return linkRow(page('route', r.id), verb(r), grow(h('span.mono.route-path', {}, r.path)), more, lamp(v.tone, v.text)); };
const findingNotes = (list) => list.map((f) => { const t = findingText(f, L); return h(`div.note.stack.tight.tone-${f.tone}`, {}, h('strong', {}, t.title), h('p.small', {}, t.text), f.p && h('div.small', {}, fileLink(f.p, f.l))); });

/* ================= routes ================= */
const FITS = () => [['all', L('كلها', 'All'), () => true], ['open', L('مفتوح', 'Open'), (r) => r.state === 'open'], ['closed', L('محمي', 'Protected'), (r) => r.state === 'closed'], ['who', L('بصلاحيات', 'By role'), (r) => r.who.length > 0], ['cert', L('بشهادة', 'Certificate'), (r) => r.tags.includes('cert')], ['unsure', L('ما نقدر نجزم', 'Not sure'), (r) => r.state === 'unsure'], ['denied', L('ما يدخله أحد', 'Nobody'), (r) => r.state === 'denied'], ['look', L('فيها ملاحظات', 'With notes'), (r) => r.notes?.length > 0]];
function routesTab(a) {
  const many = new Set(a.routes.map((r) => r.app)).size > 1;
  const line = (r) => { const v = verdict(r, L), io = [r.io.in > 0 && L(`يدخل ${r.io.in}`, `${r.io.in} in`), r.io.back && L(`يرجع ${typeName(r.io.back)}`, `returns ${typeName(r.io.back)}`), r.io.to.length > 0 && r.io.to.map((k) => outKind(k, L)).join(L('، ', ', '))].filter(Boolean); return linkRow(page('route', r.id), verb(r), grow(h('span.mono.route-path', {}, r.path), h('div.small.soft.dots-ui', {}, r.summary ? `${r.summary}  ·  ` : '', io.join('  ·  '))), r.notes?.length > 0 && chip(L('شوفه', 'Look'), 'warn'), lamp(v.tone, v.text)); };
  return filtered('routes', a.routes, FITS(), (r) => `${r.method} ${r.path} ${r.name} ${r.summary || ''} ${r.who.map((w) => `${w.by} ${w.vals}`)}`, L('ابحث بالرابط أو الدور أو الدالة', 'Find by path, role or handler'), (l) => {
    const groups = [...l.reduce((m, r) => { const k = `${r.app} ${r.name.split('.')[0]} ${r.p}`; if (m.has(k)) m.get(k).push(r); else m.set(k, [r]); return m; }, new Map()).values()];
    return rows(groups, (g) => h('section.stack.tight', {}, h('div.row', {}, h('h3.mono', {}, g[0].name.split('.')[0]), many && chip(g[0].app, 'mono'), fileLink(g[0].p)), h('div.list', {}, g.map(line))), { first: 25, cls: 'stack' });
  });
}

/* ---------- fields ---------- */
/** The fields of a type: what they must be on the way in, or whether they leave on the way out. */
function fields(shapes, ref, { out, gone = {}, depth = 0, live } = {}) {
  const s = shapes[ref];
  if (!s) return null;
  if (!s.fields.length) return h('p.small.soft', {}, L('ما قدرنا نقرا حقوله.', 'We could not read its fields.'));
  const hid = new Set(gone[ref] || []);
  const row = (f) => {
    const off = out && hid.has(f.n), rules = (f.rules || []).map((r) => ruleName(r, L)), inner = f.t.ref !== undefined && shapes[f.t.ref]?.fields.length && depth < 3 && f.t.ref !== ref;
    const notes = [!out && rules.join(L('، ', ', ')), f.t.vals?.length && h('span', {}, L('القيم: ', 'Values: '), h('code', {}, f.t.vals.slice(0, 12).join(' | '), f.t.vals.length > 12 ? ' …' : '')), f.doc, f.conv?.length && !out && h('span', {}, L('يتحول: ', 'Converted: '), h('code', {}, f.conv.join(', '))), out && off && (f.hide === 'exclude' ? L('عليه @Exclude، فما يطلع.', 'Marked @Exclude, so it stays behind.') : f.hide === 'select' ? L('select: false، فما ينقرا من قاعدة البيانات أصلًا.', 'select: false, so it is not even read from the database.') : L('مو مسموح له يطلع.', 'Not let out.')), out && f.rel && !off && live && L('علاقة: تطلع بس لو انطلبت.', 'A relation: it leaves only when asked for.')].filter(Boolean);
    const head = [grow(h('div.row', {}, h(`code.field${off ? '.off' : ''}`, {}, f.n), h('code.small.soft', {}, f.t.s || '?'), f.mark && chip(markName(f.mark, L), f.mark === 'secret' ? (out && !off ? 'major' : 'warn') : ''), !out && !f.checked && s.fields.some((x) => x.checked) && chip(L('بدون شرط', 'no rule'), 'warn')), notes.length > 0 && h('div.small.soft', {}, notes.flatMap((n, k) => (k ? [' · ', n] : [n])))), !out ? h('span.small.soft', {}, f.opt ? L('اختياري', 'optional') : L('مطلوب', 'required')) : off ? lamp('ok', L('ما يطلع', 'stays')) : f.mark === 'secret' ? lamp('bad', L('يطلع', 'leaves')) : f.opt ? h('span.small.soft', {}, L('أحيانًا', 'sometimes')) : null];
    return inner ? fold(head, () => [fields(shapes, f.t.ref, { out, gone, depth: depth + 1, live })]) : h('div.item.top', {}, head);
  };
  return rows(s.fields, row, { first: 40 });
}
const shapeHead = (s) => s && h('div.row.small', {}, h(s.name ? 'strong.mono' : 'strong', {}, s.name || L('كائن مكتوب في الكود', 'an object written in the code')), s.p && fileLink(s.p, s.l), s.entity && chip(L('جدول في قاعدة البيانات', 'a database table')), s.how === 'zod' && chip('zod', 'mono'), s.how === 'prisma' && chip('Prisma', 'mono'));

/* ---------- one route ---------- */
function routePage(r) {
  const i = r.in, o = r.out, v = verdict(r, L), n = i.params.length + i.query.length + i.files.length + i.headers.length + i.cookies.length + (i.bodyParts?.length || 0) + (i.body ? r.shapes[i.body.t.ref]?.fields.length || 1 : 0), gates = r.steps.filter((s) => s.kind === 'guard' || (s.kind === 'middleware' && s.act !== 'runs')), kinds = [...new Set(o.to.map((x) => x.kind))].sort((a, b) => outOrder.indexOf(a) - outOrder.indexOf(b));
  const parts = { who: whoSection(r), in: inSection(r), back: backSection(r), to: toSection(r) };
  const tile = (key, label, big, small, tone) => h(`button.tile.tone-${tone || 'off'}`, { type: 'button', onclick: () => parts[key].scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }, h('span.small.soft', {}, label), h('strong', {}, big), h('span.small.soft.dots-ui', {}, small || '\u00a0'));
  return h('div.stack.wide', {}, back('routes', L('كل الراوتات', 'All routes')),
    h('header.stack.tight', {}, h('h2.row.route-title', {}, h('span.verb.mono', {}, r.method), h('span.mono.route-path', {}, r.path)), r.summary && h('p.soft', {}, r.summary), h('div.row.small', {}, h('code', {}, r.name), fileLink(r.p, r.l))),
    h('div.tiles', {}, tile('who', L('مين يدخل', 'Who gets in'), v.text, L(gates.length ? `يمر على ${gates.length}` : 'ما فيه حارس', gates.length ? `${gates.length} on the way` : 'nothing on the way'), v.tone),
      tile('in', L('وش يدخل', 'What comes in'), n ? count(n, 'value') : L('ولا شيء', 'nothing'), i.body?.t.s || [i.params.length && L('من الرابط', 'from the address'), i.files.length && L('ملفات', 'files')].filter(Boolean).join(L('، ', ', ')), i.body || i.bodyParts ? checkText(i.check, L).tone : 'off'),
      tile('back', L('وش يرجع للعميل', 'What goes back'), o.redirect ? L('تحويل', 'a redirect') : typeName((o.real || o.type).s) || L('ما نعرف', 'unknown'), o.status ? String(o.status) : '', r.findings.some((f) => /^(leak|exclude-idle)$/.test(f.k) && f.tone === 'bad') ? 'bad' : 'off'),
      tile('to', L('وش يطلع لغيره', 'What goes to others'), kinds.length ? kinds.slice(0, 2).map((k) => outKind(k, L)).join(L('، ', ', ')) : L('ولا شيء شفناه', 'nothing we saw'), kinds.slice(2).map((k) => outKind(k, L)).join(L('، ', ', ')), o.to.some((x) => x.risk) ? 'bad' : 'off')),
    findingNotes(r.findings), parts.who, parts.in, parts.back, parts.to,
    sec('Decorators', null, h('div.list', {}, r.decorators.map((d) => h('div.item.top', {}, grow(d.id !== undefined ? h('a.wrap-path', { href: page('decorator', d.id) }, h('code', {}, d.text)) : h('code.wrap-path', {}, d.text), d.into && h('div.row.names', {}, h('span.small.soft', {}, L('يتفكك إلى', 'opens up to')), d.into.map((x) => chip(x, 'mono')))), h('span.small.soft', {}, d.on === 'class' ? L('الكنترولر', 'controller') : L('الراوت', 'route')))))),
    fold(h('strong.grow', {}, L('كود الدالة', 'The handler’s code')), () => [code(r.p, r.from, Math.min(r.e, r.from + 120))]),
    h('div', {}, askButton(L(`اشرح لي ${r.method} ${r.path} (${r.name} في ${r.p}:${r.l}): مين يقدر يوصل له، وش يدخل له، ووش يطلع منه، وهل فيه ثغرة؟`, `Explain ${r.method} ${r.path} (${r.name} in ${r.p}:${r.l}): who can reach it, what comes in, what goes out, and whether there is a hole.`))));
}

function whoSection(r) {
  const real = r.steps.filter((s) => s.kind === 'guard' || (s.kind === 'middleware' && (s.act !== 'runs' || s.sets))), rest = r.steps.filter((s) => !real.includes(s)), stop = r.steps.find((s) => s.stranger === 'refused');
  const step = (s) => { const a = actName(s, L), last = s === stop; return h(`li${last ? '.stops' : ''}`, {}, h('div.row', {}, h('a', { href: page('part', s.part) }, h('code', {}, s.n)), chip(s.kind, 'mono'), s.at !== s.kind && chip(levelName(s.at, L)), lamp(a.tone, a.text)), stepText(s, L).map((x) => h('p.small', {}, x)), last && h('p.small.stop', {}, L('الغريب يوقف هنا.', 'A stranger is stopped here.')), h('div.row.small.soft', {}, s.p && h('span', {}, L('الكود: ', 'Code: '), at(s)), s.set?.p && h('span', {}, L('مفعّل من: ', 'Switched on in: '), fileLink(s.set.p, s.set.l)))); };
  return sec(L('مين يدخل', 'Who gets in'), null, h('p.lead', {}, sentence(r, L)),
    h('ol.way.gates', {}, real.map(step), h('li', {}, h('div.row', {}, h('code', {}, r.name), chip(L('الدالة', 'handler'))))),
    rest.length > 0 && h('div.row.small.soft', {}, L('ويمر بعد على:', 'It also passes:'), [...new Map(rest.map((s) => [s.part, s])).values()].map((s) => h('a.chip.mono', { href: page('part', s.part) }, s.n))),
    r.lost && h('p.small.soft', {}, L(`ما قدرنا نفك: @${r.lost.join('، @')}.`, `We could not open up: @${r.lost.join(', @')}.`)));
}

function inSection(r) {
  const i = r.in, line = (x, note) => h('div.item.top', {}, grow(h('div.row', {}, h('code.field', {}, x.n), x.t.s && h('code.small.soft', {}, x.t.s), x.mark && chip(markName(x.mark, L), 'warn'), (x.pipes || []).map((p) => chip(p, 'mono'))), note && h('div.small.soft', {}, note)), x.opt && h('span.small.soft', {}, L('اختياري', 'optional')));
  const from = (x) => (x.via === 'code' ? L('الدالة تقراه من الطلب مباشرة.', 'The handler reads it straight from the request.') : x.via ? L(`يقراه ${x.via}.`, `Read by ${x.via}.`) : x.idle ? L('موجود في الرابط والدالة ما تستخدمه.', 'It is in the address, but the handler does not use it.') : x.all ? L('كلها في كائن واحد.', 'All of them, in one object.') : '');
  const group = (title, list) => list.length > 0 && h('div.stack.tight', {}, h('h4', {}, title), h('div.list', {}, list.flatMap((x) => (x.t.ref !== undefined && r.shapes[x.t.ref] ? [h('div.sub-in', {}, shapeHead(r.shapes[x.t.ref]), fields(r.shapes, x.t.ref))] : [line(x, from(x))]))));
  const c = checkText(i.check, L), any = i.params.length || i.query.length || i.body || i.bodyParts || i.headers.length || i.cookies.length || i.files.length || i.other.length || i.whole;
  if (!any) return sec(L('وش يدخل', 'What comes in'), null, none(L('ولا قيمة. ما يستقبل إلا الرابط نفسه.', 'No values. It takes nothing but the address itself.')));
  return sec(L('وش يدخل', 'What comes in'), null, group(L('من مسار الرابط', 'From the path'), i.params), group(L('من الرابط بعد ؟', 'From the address, after ?'), i.query),
    (i.body || i.bodyParts) && h('div.stack.tight', {}, h('h4', {}, L('محتوى الطلب', 'The request body')), h(`p.small.check-line.tone-${c.tone}`, {}, h('i.lamp'), c.text, i.check?.set?.p && [' ', fileLink(i.check.set.p, i.check.set.l)]), i.body && (r.shapes[i.body.t.ref] ? [shapeHead(r.shapes[i.body.t.ref]), fields(r.shapes, i.body.t.ref)] : h('p.small.soft', {}, L(`نوعه ${i.body.t.s || 'any'}، فما نعرف وش فيه.`, `Its type is ${i.body.t.s || 'any'}, so there is no telling what is in it.`))), i.bodyParts && group('', i.bodyParts)),
    (i.files.length > 0 || i.upload) && h('div.stack.tight', {}, h('h4', {}, L('ملفات', 'Files')), h('div.list', {}, h('div.item.top', {}, grow(h('code', {}, i.upload?.field || i.files[0]?.n || i.upload?.by), h('div.small.soft', {}, [i.upload?.max && L(`${i.upload.max} ملفات بالكثير`, `at most ${i.upload.max} files`), i.upload?.size ? L(`الحد: ${i.upload.size} بايت`, `limit: ${i.upload.size} bytes`) : i.upload && !i.upload.unknown && L('بدون حد للحجم', 'no size limit'), i.upload?.filter && L('فيه فلتر للنوع', 'its type is filtered')].filter(Boolean).join(' · ')))))),
    group(L('من الهيدرات', 'From the headers'), i.headers), group(L('من الكوكيز', 'From cookies'), i.cookies),
    i.other.length > 0 && h('div.stack.tight', {}, h('h4', {}, L('قيم يجهزها السيرفر', 'Values the server prepares')), h('div.list', {}, i.other.map((x) => line(x, `@${x.by}${x.read ? ` · ${paramText(x, L)}` : ''}`)))),
    i.whole && h('p.small.soft', {}, L('الدالة تاخذ الطلب كامل (@Req)، فتقدر تقرا منه أي شيء.', 'The handler takes the whole request (@Req), so it can read anything from it.')));
}

function backSection(r) {
  const o = r.out, t = o.real || o.type, s = r.shapes[t.ref], errs = o.errors.map((e) => ({ ...errorText2(e, L), from: e.from, p: e.p, l: e.l })), known = errs.filter((e, k) => o.errors[k].status), odd = errs.filter((e, k) => !o.errors[k].status);
  return sec(L('وش يرجع للعميل', 'What goes back'), null,
    h('dl.facts', {}, ...pair(L('رقم الرد', 'Status'), o.status && h('code', {}, o.status)), ...pair(L('النوع', 'Type'), o.redirect ? h('span', {}, L('تحويل إلى ', 'Redirect to '), h('code', {}, o.redirect.to || '?')) : o.stream ? L('بث مستمر', 'a stream of events') : o.view ? h('span', {}, L('صفحة ', 'Page '), h('code', {}, o.view)) : h('span', {}, h('code', {}, typeName(o.type.s) || '?'), h('span.small.soft', {}, `  ${howText(o.type.how, L)}`))),
      ...pair(L('اللي يرجع فعلًا', 'What really goes back'), o.real && h('code', {}, o.real.s === '{ … }' ? s?.name || L('كائن مكتوب في الكود', 'an object written in the code') : o.real.s)), ...pair(L('التنظيف', 'Cleaning'), o.serial && h('code', {}, o.serial)),
      ...pair(L('الغلاف', 'Envelope'), o.wraps && h('div.stack.tight', {}, o.wraps.map((w) => h('div', {}, h('code', {}, w.changes ? w.by : `{ ${w.fields.map((f) => (f.data ? `${f.n}: ${L('الرد', 'the answer')}` : f.n)).join(', ')} }`), w.p && [' ', fileLink(w.p, w.l)], w.changes && h('span.small.soft', {}, L(' يغيّر الرد بطريقة ما قدرنا نقراها.', ' changes the answer in a way we could not read.')))))),
      ...pair(L('هيدرات', 'Headers'), o.headers.length && h('div.stack.tight', {}, o.headers.map((x) => h('div.row', {}, h('code', {}, `${x.n}: ${x.v ?? '…'}`), fileLink(x.p, x.l))))), ...pair(L('كوكيز', 'Cookies'), o.cookies.length && h('div.stack.tight', {}, o.cookies.map(cookieLine)))),
    o.manual && h('p.small.soft', {}, L('الدالة ترد بنفسها عن طريق @Res، فالـ interceptors ما تشوف الرد.', 'The handler answers by itself through @Res, so interceptors never see the answer.')),
    s && !o.redirect && h('div.stack.tight', {}, shapeHead(s), t.list && h('p.small.soft', {}, L('قائمة، وكل عنصر فيها:', 'A list, each item with:')), fields(r.shapes, t.ref, { out: true, gone: r.gone, live: o.live || s.entity })),
    h('div.stack.tight', {}, h('h4', {}, L('الأخطاء اللي ممكن ترجع', 'Errors that can come back')), known.length ? rows(known, (e) => h('div.item.top', {}, h('code.status', {}, e.status), grow(h('span', {}, e.text), h('div.small.soft', {}, e.from, e.p && [' · ', fileLink(e.p, e.l)]))), { first: 12 }) : none(L('ما لقينا خطأ مكتوب. أي مشكلة غير متوقعة ترجع 500.', 'No error is written down. Anything unexpected comes back as 500.')), odd.length > 0 && fold(h('span.grow.small.soft', {}, L(`و${odd.length} أخطاء داخلية تطلع للعميل كـ 500 بدون تفاصيل`, `and ${odd.length} internal errors the caller sees as a bare 500`)), () => [h('div.list', {}, odd.map((e) => h('div.item.top', {}, grow(h('span', {}, e.text), e.p && h('div', {}, fileLink(e.p, e.l))))))])),
    o.docs && fold(h('span.grow.small', {}, L('وش مكتوب في Swagger', 'What Swagger says')), () => [h('div.list', {}, o.docs.map((d) => h('div.item', {}, h('code.status', {}, d.status || '—'), grow(d.d || '', d.name && h('code', {}, ` ${d.name}${d.list ? '[]' : ''}`)))))]));
}
const cookieLine = (c) => h('div.row', {}, h('code', {}, c.n), c.clear ? h('span.small.soft', {}, L('ينحذف', 'removed')) : [['httpOnly', c.httpOnly], ['secure', c.secure]].map(([k, v]) => h(`span.lamp-label.tone-${v ? 'ok' : v === false ? 'bad' : 'off'}`, {}, h('i.lamp'), v === false ? L(`بدون ${k}`, `no ${k}`) : v ? k : `${k} ?`)), c.sameSite && h('span.small.soft', {}, `sameSite: ${c.sameSite}`), fileLink(c.p, c.l));

const send = (x, more) => h('div.item.top', {}, grow(h('div.row', {}, h('code', {}, x.n), x.what && chip(x.what, 'mono'), h('span.small.soft', {}, verbName(x.verb, L)), x.maybe && !more && h('span.small.soft', {}, L('أحيانًا', 'sometimes')), x.risk && chip(L('انتبه', 'Careful'), 'major')), x.to && h('div', {}, h('code.small.wrap-path', {}, x.to)), x.sends?.length > 0 && h('div.small.soft', {}, L('يرسل: ', 'Sends: '), h('code', {}, x.sends.join(', '))), x.takes?.length > 0 && h('div.small.soft', {}, L('ومعه من الطلب: ', 'Along with, from the request: '), h('code', {}, x.takes.join(', '))), x.p && h('div.small', {}, fileLink(x.p, x.l)), more));
const byKind = (list) => outOrder.map((k) => [k, list.filter((x) => x.kind === k)]).filter(([, l]) => l.length);
function toSection(r) {
  const o = r.out;
  return sec(L('وش يطلع لغيره', 'What goes to others'), L('تتبعنا الدالة والخدمات اللي تناديها، وهذا كل شيء لقيناه يطلع من السيرفر.', 'We followed the handler and the services it calls; this is everything we found leaving the server.'), o.to.length ? byKind(o.to).map(([k, l]) => h('div.stack.tight', {}, h('h4', {}, outKind(k, L)), rows(l, (x) => send(x), { first: 12 }))) : none(L('ما لقينا شيء يطلع. لو فيه خدمة ما نعرف نوعها ما راح تبان هنا.', 'We found nothing leaving. A service whose type we do not know would not show here.')), o.cut && h('p.small.soft', {}, L('الدالة كبيرة ووقفنا قبل النهاية، فممكن فيه أكثر.', 'The handler is large and we stopped before the end, so there may be more.')));
}

/* ================= coming in ================= */
const routesUnder = (ids, all, bad) => rows(ids.map((k) => all[k]).filter(Boolean), (r) => routeLine(r, bad?.includes(r.id) && chip(L('يطلع منه السري', 'the secret leaves here'), 'major')), { first: 12 });
function inTab(d) {
  const kind = { http: 'HTTP', graphql: 'GraphQL', ws: 'WebSocket', rpc: L('رسائل', 'messages') }, c = checkText(d.check, L), odd = d.body - d.checked;
  return h('div.stack.wide', {},
    h('div.tiles', {}, h('div.tile', {}, h('span.small.soft', {}, L('أبواب الدخول', 'Ways in')), h('strong', {}, Object.entries(d.kinds).map(([k, n]) => `${num(n)} ${kind[k]}`).join(' · ')), h('span.small.soft', {}, d.jobs.length ? L(`و${d.jobs.length} يشتغل لحاله`, `and ${d.jobs.length} that start by themselves`) : '\u00a0')),
      h(`div.tile.tone-${odd ? 'wait' : 'ok'}`, {}, h('span.small.soft', {}, L('محتوى الطلبات ينفحص', 'Request bodies checked')), h('strong', {}, L(`${d.checked} من ${d.body}`, `${d.checked} of ${d.body}`)), meter(d.body ? Math.round((d.checked / d.body) * 100) : 100, odd ? 'wait' : 'ok')),
      h(`div.tile.tone-${c.tone}`, {}, h('span.small.soft', {}, L('الفحص العام', 'Check for the whole app')), h('strong', {}, d.check?.by || L('ما فيه', 'none')), h('span.small.soft', {}, d.check ? (d.check.whitelist ? L('يمسح الحقول الزايدة', 'removes extra fields') : L('الحقول الزايدة تدخل', 'extra fields get in')) : '\u00a0'))),
    sec(L('أشكال البيانات اللي تدخل', 'Shapes that come in'), L('كل DTO يستقبله السيرفر، وشروط كل حقل.', 'Every DTO the server accepts, with the rules on each field.'), d.inputs.length ? rows(d.inputs, (x) => { const s = d.shapes[x.ref]; return fold([grow(h('code', {}, s?.name || '{ … }'), h('div.small.soft', {}, `${x.how.map((k) => (k === 'body' ? L('محتوى الطلب', 'body') : L('من الرابط', 'address'))).join(L('، ', ', '))} · ${count(s?.fields.length || 0, 'field')}`)), s?.fields.some((f) => f.mark === 'secret') && chip(markName('secret', L), 'warn'), x.unchecked > 0 && lamp('bad', L('ما ينفحص', 'unchecked')), h('span.small.soft.num', {}, count(x.routes.length, 'route'))], () => [shapeHead(s), fields(d.shapes, x.ref), h('h4', {}, L('وين يدخل', 'Where it comes in')), routesUnder(x.routes, d.routes)]); }, { first: 30 }) : none(L('ما فيه.', 'None.'))),
    d.raw.length > 0 && sec(L('محتوى بدون شكل معروف', 'Bodies with no known shape'), L('السيرفر يستقبل أي شيء هنا.', 'The server accepts anything here.'), rows(d.raw, (x) => routeLine(d.routes[x.id], h('code.small.soft', {}, x.t || 'any')), { first: 15 })),
    d.names.length > 0 && sec(L('هيدرات وكوكيز ينقرون', 'Headers and cookies that are read'), null, rows(d.names, (x) => h('div.item', {}, grow(h('code', {}, x.n), x.by.length > 0 && h('div.small.soft', {}, L('يقراه ', 'Read by '), h('code', {}, x.by.join(', ')))), chip(x.k === 'cookies' ? L('كوكي', 'cookie') : L('هيدر', 'header')), h('span.small.soft.num', {}, count(x.routes, 'route'))), { first: 20 })),
    d.files.length > 0 && sec(L('رفع ملفات', 'Uploads'), null, h('div.list', {}, d.files.map((x) => routeLine(d.routes[x.id], h('span.small.soft', {}, x.size ? L(`الحد ${x.size}`, `limit ${x.size}`) : x.unknown ? L('الحد في الإعدادات', 'limit set elsewhere') : L('بدون حد', 'no limit')))))),
    d.jobs.length > 0 && sec(L('يشتغل لحاله', 'Starts by itself'), L('ما يحتاج طلب من برا: ساعة، أو حدث، أو طابور.', 'No request needed: a clock, an event or a queue.'), rows(d.jobs, (j) => h('div.item.top', {}, grow(h('code', {}, j.name), h('div.small.soft', {}, jobText(j, L)), h('div', {}, fileLink(j.p, j.l))), h('div.row.names', {}, [...new Set(j.out.map((x) => x.kind))].map((k) => chip(outKind(k, L))))), { first: 25 })));
}

/* ================= going out ================= */
function outTab(d) {
  const leaks = d.answers.filter((x) => x.leaks.length), kinds = byKind(d.to);
  return h('div.stack.wide', {},
    h('div.tiles', {}, h('div.tile', {}, h('span.small.soft', {}, L('أشكال ترجع للعميل', 'Shapes sent back')), h('strong', {}, num(d.answers.length)), h('span.small.soft', {}, d.bare.length ? L(`و${d.bare.length} راوت ما عرفنا شكل رده`, `and ${d.bare.length} routes whose answer we could not tell`) : '\u00a0')),
      h(`div.tile.tone-${leaks.length ? 'bad' : 'ok'}`, {}, h('span.small.soft', {}, L('حقول سرية تطلع', 'Secret fields that leave')), h('strong', {}, leaks.length ? num(leaks.reduce((n, x) => n + x.leaks.length, 0)) : L('ولا واحد', 'none')), h('span.small.soft.dots-ui', {}, leaks.slice(0, 2).map((x) => `${d.shapes[x.ref]?.name || ''}.${x.leaks[0]}`).join(L('، ', ', ')) || '\u00a0')),
      h('div.tile', {}, h('span.small.soft', {}, L('السيرفر يكلم', 'The server talks to')), h('strong', {}, kinds.length ? kinds.slice(0, 3).map(([k]) => outKind(k, L)).join(L('، ', ', ')) : L('ما لقينا أحد', 'nobody we found')), h('span.small.soft.dots-ui', {}, kinds.slice(3).map(([k]) => outKind(k, L)).join(L('، ', ', ')) || '\u00a0'))),
    sec(L('يطلع لغير العميل', 'Sent to others'), L('قاعدة البيانات، والخدمات الثانية، والإيميلات، والملفات. ومع كل واحد أي قيم من الطلب تروح معه.', 'The database, other services, email, files; and with each, which values of the request go along.'), kinds.length ? h('div.list', {}, kinds.map(([k, l]) => { const names = k === 'db' ? [...l.reduce((m, x) => { const key = x.what || x.n; if (m.has(key)) m.get(key).push(x); else m.set(key, [x]); return m; }, new Map())].sort((a, b) => b[1].length - a[1].length) : null, one = (x) => send(x, h('div.small.soft', {}, x.jobs.length > 0 && h('span', {}, L('من ', 'From '), h('code', {}, x.jobs.join(', ')), '  '), x.routes.length > 0 && fold(h('span.small', {}, count(x.routes.length, 'route')), () => [routesUnder(x.routes, d.routes)]))); return fold([h('strong.grow', {}, outKind(k, L)), l.some((x) => x.risk) && chip(L('انتبه', 'Careful'), 'major'), h('span.small.soft.num', {}, count(names ? names.length : l.length, 'place'))], () => [names ? rows(names, ([key, list]) => fold([h('code.grow', {}, key), h('span.small.soft', {}, [...new Set(list.map((x) => verbName(x.verb, L)))].join(L('، ', ', '))), h('span.small.soft.num', {}, count(list.length, 'place'))], () => [rows(list, one, { first: 15 })]), { first: 40 }) : rows(l, one, { first: 25 })]); })) : none(L('ما لقينا شيء يطلع.', 'We found nothing leaving.'))),
    sec(L('أشكال الردود', 'Shapes of the answers'), L('كل شكل يرجع للعميل. اللي فيه حقل سري يطلع مكتوب أول.', 'Every shape sent back. Those with a secret field that leaves come first.'), d.answers.length ? rows(d.answers, (x) => { const s = d.shapes[x.ref]; return fold([grow(h('code', {}, s?.name || (s?.p ? `${s.p.split('/').pop()}:${s.l}` : '{ … }')), x.leaks.length > 0 && h('div.small', {}, L('يطلع: ', 'Leaves: '), h('code', {}, x.leaks.join(', ')))), s?.entity && chip(L('جدول كامل', 'a whole table'), x.leaks.length ? 'major' : ''), h('span.small.soft.num', {}, count(x.routes.length, 'route'))], () => [shapeHead(s), fields(d.shapes, x.ref, { out: true, gone: { [x.ref]: (s?.fields || []).filter((f) => f.hide && !x.leaks.includes(f.n)).map((f) => f.n) } }), h('h4', {}, L('الراوتات اللي ترجعه', 'Routes that return it')), routesUnder([...x.bad, ...x.routes.filter((k) => !x.bad.includes(k))], d.routes, x.bad)]); }, { first: 30 }) : none(L('ما فيه.', 'None.'))),
    d.wraps.length > 0 && sec(L('الغلاف حول الردود', 'The envelope around answers'), null, h('div.list', {}, d.wraps.map((w) => h('div.item', {}, grow(h('code', {}, w.changes ? w.by : `{ ${w.fields.map((f) => (f.data ? `${f.n}: ${L('الرد', 'the answer')}` : f.n)).join(', ')} }`)), w.p && fileLink(w.p, w.l))))),
    d.cookies.length > 0 && sec(L('كوكيز ينحطون عند العميل', 'Cookies set on the caller'), null, h('div.list', {}, d.cookies.map((c) => h('div.item', {}, grow(cookieLine(c)), h('span.small.soft.num', {}, count(c.routes.length, 'route')))))));
}

/* ================= who the server talks to ================= */
const markChips = (s) => ['secret', 'personal'].filter((k) => s.marks[k]).map((k) => chip(k === 'secret' ? L('يوصلها شيء سري', 'gets secrets') : L('يوصلها بيانات شخصية', 'gets personal data'), 'warn'));
function servicesTab(d) {
  const zones = ['outside', 'unnamed', 'caller', 'unknown', 'mine'], line = (s) => linkRow(page('service', s.id), grow(h('div.row', {}, h('strong', {}, h('bdi', {}, serviceName(s, L))), s.name && h('span.small.soft', {}, outKind(s.kind, L))), h('div.small.soft.dots', {}, s.hosts.filter((x) => x !== s.name).slice(0, 3).join('  ·  ') || s.envs.slice(0, 3).join('  ·  ') || s.pkgs.join('  ·  '))), s.hard && lamp('bad', L('مفتاحه في الكود', 'key in the code')), s.plain && lamp('wait', L('بدون تشفير', 'not encrypted')), markChips(s), h('span.small.soft.num', {}, count(s.calls.length, 'place')), h('span.small.soft.num', {}, s.routes.length ? count(s.routes.length, 'route') : s.jobs.length ? L('مهام', 'jobs') : ''));
  if (!d.list.length) return none(L('ما لقينا أي اتصال ببرا.', 'We found nothing the server talks to.'));
  return filtered('services', d.list, [['all', L('كلها', 'All'), () => true], ...zones.map((z) => [z, zoneName(z, L), (s) => s.zone === z])], (s) => `${serviceName(s, L)} ${outKind(s.kind, L)} ${s.hosts} ${s.envs} ${s.pkgs} ${s.creds}`, L('ابحث باسم الخدمة أو العنوان أو المتغير', 'Find by name, address or variable'), (l) => h('div.stack.wide', {}, zones.map((z) => [z, l.filter((s) => s.zone === z)]).filter(([, x]) => x.length).map(([z, x]) => sec(zoneName(z, L), zoneNote(z, L), rows(x, line, { first: 60 })))));
}
function servicePage(s, all) {
  const from = s.from.includes('sample') ? L('العنوان من ملف الإعدادات المثال، وممكن يختلف عندك.', 'The address is from the sample settings, and may differ on your server.') : s.from.includes('spare') ? L('هذا العنوان الاحتياطي في الكود لو المتغير مو موجود.', 'This is the fallback in the code, used when the variable is missing.') : '', secret = new Set(s.marks.secret), personal = new Set(s.marks.personal), field = (n) => { const x = n.slice(n.lastIndexOf('.') + 1); return chip(n, `mono${secret.has(x) ? '.major' : personal.has(x) ? '.warn' : ''}`); };
  const call = (c) => h('div.item.top', {}, grow(h('div.row', {}, h('code', {}, c.n), c.what && chip(c.what, 'mono'), h('span.small.soft', {}, verbName(c.verb, L)), c.risk && chip(L('انتبه', 'Careful'), 'major')), c.to && h('div', {}, h('code.small.wrap-path', {}, c.to)), c.sends?.length > 0 && h('div.small.soft', {}, L('يرسل: ', 'Sends: '), h('code', {}, c.sends.join(', '))), h('div.small', {}, c.from && [L('من ', 'From '), fileLink(c.from.p, c.from.l), L(' عن طريق ', ' through ')], fileLink(c.p, c.l)), c.jobs.length > 0 && h('div.small.soft', {}, L('مهمة: ', 'Job: '), h('code', {}, c.jobs.join(', '))), c.routes.length > 0 && fold(h('span.small', {}, count(c.routes.length, 'route')), () => [routesUnder(c.routes, all)])));
  return h('div.stack.wide', {}, back('services', L('كل الخدمات', 'All services')),
    h('header.stack.tight', {}, h('div.row', {}, h('h2', {}, h('bdi', {}, serviceName(s, L))), chip(outKind(s.kind, L)), chip(zoneName(s.zone, L))), h('p.soft', {}, zoneNote(s.zone, L))),
    s.hard && h('div.note.tone-bad', {}, L('مفتاح هذي الخدمة مكتوب في الكود. انقله إلى متغير بيئة وغيّره.', 'The key of this service is written in the code. Move it to an environment variable and replace it.')), s.plain && h('div.note.tone-wait', {}, L('فيه اتصال فيها بـ http بدون تشفير.', 'Some calls to it use plain http.')),
    h('dl.facts', {}, ...pair(L('العنوان', 'Address'), s.hosts.length && h('div.stack.tight', {}, h('div.row.names', {}, s.hosts.map((x) => chip(x, 'mono'))), from && h('span.small.soft', {}, from))), ...pair(L('متغير العنوان', 'Address variable'), s.envs.length && chips(s.envs)), ...pair(L('المفاتيح اللي تحتاجها', 'Keys it needs'), s.creds.length && chips(s.creds)), ...pair(L('عن طريق', 'Through'), h('code', {}, s.pkgs.join(', '))), ...pair(L('من وين تنادى', 'Called from'), h('span', {}, [s.routes.length && count(s.routes.length, 'route'), s.jobs.length && L(`${s.jobs.length} مهام تشتغل لحالها`, `${s.jobs.length} jobs that start by themselves`), count(s.calls.length, 'place')].filter(Boolean).join(' · ')))),
    (s.sends.length > 0 || s.takes.length > 0) && sec(L('وش ينرسل لها', 'What it is sent'), L('أسماء الحقول اللي شفناها في الكود. الملوّن بيانات شخصية أو سرية.', 'The field names seen in the code. Coloured ones are personal or secret.'), s.sends.length > 0 && h('div.row.names', {}, s.sends.map(field)), s.takes.length > 0 && h('div.row.names', {}, h('span.small.soft', {}, L('من الطلب مباشرة:', 'Straight from the request:')), s.takes.map(field))),
    sec(L('كل اتصال', 'Every call'), null, rows(s.calls, call, { first: 25 })),
    s.routes.length > 0 && sec(L('الراوتات اللي توصل لها', 'Routes that lead to it'), null, routesUnder(s.routes, all)),
    h('div', {}, askButton(L(`اشرح لي كيف يستخدم المشروع ${serviceName(s, L)}: متى يناديها، وش يرسل لها، ووش يصير لو طاحت؟`, `Explain how this project uses ${serviceName(s, L)}: when it is called, what it is sent, and what happens when it is down.`))));
}

/* ================= guards and the other steps ================= */
function partsTab(a) {
  const kinds = ['guard', 'middleware', 'interceptor', 'pipe', 'filter'], line = (g) => linkRow(page('part', g.id), grow(h('code', {}, g.n), h('div.small.soft', {}, partIntro(g, L))), Object.entries(g.acts).filter(([k]) => k !== 'runs').slice(0, 3).map(([k, n]) => { const x = actName({ act: k }, L); return lamp(x.tone, `${x.text} ${num(n)}`); }), h('span.small.soft.num', {}, count(g.routes, 'route')));
  const list = [...a.steps].sort((x, y) => kinds.indexOf(x.kind) - kinds.indexOf(y.kind) || y.routes - x.routes);
  return h('div.stack', {}, filtered('parts', list, [['all', L('كلها', 'All'), () => true], ...kinds.map((k) => [k, partKind(k, L), (g) => g.kind === k])], (g) => `${g.n} ${g.p || g.pkg || ''} ${g.proof.join(' ')}`, L('ابحث بالاسم أو الملف', 'Find by name or file'), (l) => rows(l, line, { first: 80 })),
    a.strategies.length > 0 && sec(L('استراتيجيات passport', 'Passport strategies'), null, h('div.list', {}, a.strategies.map((s) => h('div.item.top', {}, grow(h('div.row', {}, h('code', {}, s.name), h('span.small.soft', {}, `${s.n}${s.pkg ? ` · ${s.pkg}` : ''}`)), h('p.small', {}, strategyText(s))), fileLink(s.p, s.l))))));
}
function strategyText(s) {
  const from = s.secret?.replace(/^env\./, 'process.env.').replace(/^config\./, 'config: ');
  const out = [s.from?.length && L(`ياخذ التوكن من ${s.from.join('، ')}.`, `Takes the token from ${s.from.join(', ')}.`), s.secret && (s.secret === 'literal' ? L('السر مكتوب في الكود!', 'The secret is written in the code!') : L(`السر من ${from}.`, `The secret comes from ${from}.`)), s.issuer && L(`يتأكد من المُصدر: ${s.issuer}.`, `Checks the issuer: ${s.issuer}.`), s.audience && L(`ويتأكد من الجمهور: ${s.audience}.`, `Checks the audience: ${s.audience}.`), s.forever && L('يقبل التوكن المنتهي!', 'Accepts expired tokens!'), s.kind === 'anonymous' && L('يمرر الكل، حتى اللي ما معه شيء.', 'Lets everybody by, even with nothing.'), s.looks && L('ويبحث عن المستخدم بعدها.', 'Then looks the user up.')].filter(Boolean);
  return out.join(' ') || proofName(s.kind, L);
}

function partPage(g) {
  const acts = Object.entries(g.acts).filter(([k]) => k !== 'runs'), decides = g.kind === 'guard' || g.kind === 'middleware', faults = g.faults.map((f) => ({ ...errorText2(f, L), p: f.p, l: f.l }));
  const told = (s) => { // lines under one condition stand together
    const groups = [];
    for (const x of s.lines) { const t = lineText(x, g.kind, L), was = groups.at(-1); if (was && was.why === t.why) was.list.push({ x, t }); else groups.push({ why: t.why, list: [{ x, t }] }); }
    return h('div.stack.tight', {}, h('div.row.small', {}, h('code', {}, `${s.of}()`), fileLink(s.p, s.l)), h('ol.way.tale', {}, groups.map((b) => h(`li${b.why ? '.when' : ''}`, {}, b.why && h('p.small.why', {}, b.why), b.list.map(({ x, t }) => h(`div.beat.tone-${t.tone}`, {}, h('i.lamp'), h('span', {}, t.text), x.p && h('a.small.soft.mono', { href: `${href('access', nav.at, `f:${x.p}#${x.l}`)}`, title: `${x.p}:${x.l}` }, x.p === g.p ? `:${x.l}` : `${x.p.split('/').pop()}:${x.l}`)))))), s.cut && h('p.small.soft', {}, L('طويل، ووقفنا قبل النهاية.', 'It is long, and we stopped before the end.')));
  };
  return h('div.stack.wide', {}, back('parts', L('كل الحراس والخطوات', 'All guards and steps')),
    h('header.stack.tight', {}, h('div.row', {}, h('h2.mono.route-path', {}, g.n), chip(partKind(g.kind, L))), h('p.lead', {}, partIntro(g, L)), h('div.row.small', {}, at(g))),
    decides && acts.length > 0 && h('div.row', {}, acts.map(([k, n]) => { const x = actName({ act: k }, L); return lamp(x.tone, `${x.text}: ${num(n)}`); }), h('span.small.soft', {}, L(`من ${g.routes.length} راوت`, `of ${g.routes.length} routes`))),
    findingNotes(g.findings),
    g.story.length > 0 ? sec(L('كيف يشتغل، خطوة خطوة', 'How it works, step by step'), L('بترتيب الكود، ومعه الشرط اللي توقف عليه كل خطوة. اضغط رقم السطر وتشوفه.', 'In the order of the code, with the condition each step depends on. Click a line number to see it.'), g.story.map(told), g.bare && h('p.small.stop', {}, L(`جربناه بطلب فاضي ما معه شيء: يوقف عند السطر ${g.bare.l} ويرجّع ${g.bare.status || g.bare.n}.`, `Tried with an empty request that carries nothing: it stops at line ${g.bare.l} with ${g.bare.status || g.bare.n}.`))) : null,
    sec(L('وش ياخذ ووش يعطي', 'What it takes and gives'), null, h('dl.facts', {}, ...pair(L('يقرا من الطلب', 'Reads from the request'), g.read.length && chips(g.read)), ...pair(L('العلامات اللي يقراها', 'Marks it reads'), g.keys.length && chips(g.keys.map((k) => [keyName(k.key), ' ', h('i', {}, k.on.includes('class') ? L('الدالة والكلاس', 'method and class') : L('الدالة بس', 'method only'))]))), ...pair(L('مين يكتب هذي العلامات', 'Who writes those marks'), g.marks.length && h('div.row.names', {}, g.marks.map((d) => h('a.chip.mono', { href: page('decorator', d.id) }, `@${d.n}`, h('b.num', {}, num(d.count)))))), ...pair(L('يحط على الطلب', 'Puts on the request'), g.sets && h('code', {}, 'request.user')), ...pair('passport', g.via && h('div.row', {}, g.via.map((v) => (v.p ? h('span', {}, h('code', {}, v.name), ' ', fileLink(v.p, v.l)) : h('code', {}, v.name))))), ...pair(L('إعداداته', 'Its options'), g.opts && h('div.row.names', {}, Object.entries(g.opts).map(([k, v]) => chip(`${k}: ${v && typeof v === 'object' ? JSON.stringify(v) : v}`, 'mono')))), ...pair(L('يحتاج عشان يشتغل', 'Needs to work'), g.needs.length && h('div.stack.tight', {}, g.needs.map((x) => h('code.small', {}, `${x.n}: ${x.t}`)))))),
    faults.length > 0 && sec(L('وش يقول للي يرفضه', 'What it tells those it refuses'), null, h('div.list', {}, faults.map((e) => h('div.item.top', {}, h('code.status', {}, e.status), grow(h('span', {}, e.text), e.n !== e.text && h('div.small.soft', {}, h('code', {}, e.n))), e.p && fileLink(e.p, e.l))))),
    g.places.length > 0 && sec(L('مفعّل من وين', 'Where it is switched on'), null, rows(g.places, (x) => h('div.item', {}, grow(fileLink(x.p, x.l)), x.how && h('code.small.soft', {}, x.how), x.by && h('code.small.soft', {}, `@${x.by}`), chip(levelName(x.at, L)), h('span.small.soft.num', {}, count(x.n, 'route'))), { first: 12 })),
    g.routes.length > 0 ? sec(L('وش سوّى على كل راوت', 'What it did on each route'), null, filtered(`part ${g.id}`, g.routes, [['all', L('كلها', 'All'), () => true], ...(acts.length > 1 ? acts.map(([k]) => [k, actName({ act: k }, L).text, (r) => r.act === k]) : [])], (r) => `${r.method} ${r.path} ${r.name}`, L('ابحث بالرابط', 'Find by path'), (l) => rows(l, (r) => routeLine(r, decides && r.act !== 'runs' && h('span.small.soft', {}, actName({ act: r.act }, L).text)), { first: 30 }))) : sec(L('الراوتات', 'Routes'), null, none(L('ما هو على أي راوت.', 'It is not on any route.'))),
    g.p && fold(h('strong.grow', {}, L('الكود كامل', 'The whole code')), () => [code(g.p, g.l, Math.min(g.end || g.l + 160, g.l + 220))]),
    h('div', {}, askButton(L(`اشرح لي ${g.n}${g.p ? ` في ${g.p}:${g.l}` : ''}: كيف يقرر، وهل فيه طريقة يتجاوزه أحد؟`, `Explain ${g.n}${g.p ? ` in ${g.p}:${g.l}` : ''}: how it decides, and whether anyone could get around it.`))));
}

/* ================= decorators ================= */
function decoratorsTab(a) {
  const s = (kept.mine ||= { on: a.decorators.some((d) => d.p) }), order = ['who', 'route', 'in', 'out', 'docs', 'data', 'wire'], list = a.decorators.map((d) => ({ ...d, group: decoratorGroup(d) }));
  const line = (d) => linkRow(page('decorator', d.id), grow(h('code', {}, `@${d.n}`), h('div.small.soft', {}, decoratorText(d, L).join(' '))), d.p ? chip(L('من كودك', 'yours'), 'minor') : h('span.small.soft.mono', {}, d.pkg || '?'), h('span.small.soft', {}, groupName(d.group, L)), h('span.small.soft.num', {}, count(d.count, 'use')));
  return filtered('decorators', list, [['all', L('كلها', 'All'), () => true], ...order.map((g) => [g, groupName(g, L), (d) => d.group === g])], (d) => `${d.n} ${d.pkg || ''} ${d.p || ''}`, L('ابحث بالاسم أو المكتبة', 'Find by name or package'), (l) => { const m = s.on ? l.filter((d) => d.p) : l; return m.length ? rows(m, line, { first: 80 }) : none(L('ما فيه شيء من كودك هنا. شيل علامة «اللي من كودي بس».', 'None of your own here. Untick “Only my own”.')); }, { extra: (show) => h('label.check', {}, h('input', { type: 'checkbox', checked: s.on, onchange: (e) => { s.on = e.target.checked; show(); } }), L('اللي من كودي بس', 'Only my own')) });
}

function decoratorPage(d) {
  const x = d.does || {}, on = { class: L('كلاسات', 'classes'), method: L('دوال', 'methods'), field: L('حقول', 'fields'), param: L('مدخلات دوال', 'arguments') }, partOf = (n) => d.parts.find((p) => p.n === n), link = (n) => { const p = partOf(n); return p ? h('a', { href: page('part', p.id) }, h('code', {}, n)) : h('code', {}, n); };
  return h('div.stack.wide', {}, back('decorators', L('كل الـ decorators', 'All decorators')),
    h('header.stack.tight', {}, h('div.row', {}, h('h2.mono', {}, `@${d.n}`), chip(groupName(decoratorGroup(d), L)), d.p ? chip(L('من كودك', 'yours'), 'minor') : h('code.soft', {}, d.pkg || '?')), h('p.lead', {}, decoratorText(d, L).join(' ')), d.p && h('div', {}, fileLink(d.p, d.l))),
    h('div.row.small.soft', {}, L(`مكتوب ${d.count} مرة على:`, `Written ${d.count} times, on:`), Object.entries(d.on).map(([k, n]) => chip([on[k], ' ', h('b.num', {}, num(n))]))),
    findingNotes(d.findings),
    d.p && sec(L('كيف مكتوب', 'How it is written'), null, code(d.p, d.l, d.l + 25)),
    x.into?.length > 0 && sec(L('وش يصير لما تكتبه', 'What writing it does'), L('يتفكك لهذي، بترتيب تطبيقها. القيم من أول مكان استُخدم فيه.', 'It opens up to these, in the order they are applied. The values are from the first place it is used.'), h('ol.way', {}, x.into.map((y) => h('li', {}, h('code.wrap-path', {}, y.x), h('span.small.soft', {}, y.pkg || ''))))),
    x.meta?.length > 0 && sec(L('العلامة اللي يكتبها', 'The mark it writes'), L('الـ decorator لحاله ما يسوي شيء: يكتب علامة، وواحد ثاني يقراها ويتصرف.', 'By itself it does nothing: it writes a mark, and somebody else reads it and acts.'), h('div.list', {}, x.meta.map((m) => h('div.item.top', {}, grow(h('code', {}, m.key), m.readers.length ? m.readers.map((r) => h('div.row.small', {}, L('يقراها', 'read by'), link(r.n), fileLink(r.p, r.l))) : h('p.small', {}, L('ما لقينا أحد يقراها، فما لها تأثير في كودك.', 'We found nobody who reads it, so it has no effect in your code.'))))))),
    x.guards?.length > 0 && sec(L('الحراس اللي يشغّلهم', 'Guards it switches on'), null, h('div.row', {}, [...new Set(x.guards)].map(link))),
    x.gives && sec(L('وش يعطي الدالة', 'What it hands the function'), null, x.gives.length ? chips(x.gives.map((g) => `request.${g}`)) : none(L('قيمة ما قدرنا نحددها من الكود.', 'A value we could not work out from the code.'))),
    d.routes.length > 0 && sec(L('الراوتات اللي عليها', 'Routes it is on'), null, rows(d.routes, (r) => routeLine(r, h('code.small.soft.dots', {}, r.with)), { first: 20 })),
    sec(L('كل مكان مكتوب فيه', 'Everywhere it is written'), d.ways.length > 1 ? L('مجموعة حسب القيم، والأكثر أول.', 'Grouped by its values, most used first.') : null, rows(d.ways, (w) => fold([h('code.grow.dots', {}, w.x), h('span.small.soft.num', {}, count(w.n, 'use'))], () => [h('div.list', {}, w.at.map((y) => h('div.item', {}, grow(fileLink(y.p, y.l)), h('code.small.soft', {}, y.of)))), cut(w.n - w.at.length)]), { first: 25 })),
    h('div', {}, askButton(L(`اشرح لي @${d.n}${d.p ? ` في ${d.p}:${d.l}` : ` من ${d.pkg}`}: وش يسوي بالضبط في هذا المشروع، ووش يصير لو شلته؟`, `Explain @${d.n}${d.p ? ` in ${d.p}:${d.l}` : ` from ${d.pkg}`}: what exactly does it do in this project, and what happens if I remove it?`))));
}

/* ================= problems ================= */
function problemsTab(a) {
  if (!a.findings.length) return none(L('ما لقينا مشاكل. راجع الراوتات المفتوحة بنفسك بعد.', 'No problems found. Still look over the open routes yourself.'));
  const names = { bad: L('مهم', 'Serious'), wait: L('تأكد منه', 'Check it'), off: L('للعلم', 'Note') }, DATA = /^(leak|exclude-idle|rules-idle|field-dropped|extra-fields|body-free|upload-free|cookie-open|open-redirect|ssrf|sql|command|path|cors-any|tls-off|token-url|plain-http|service-key)$/;
  return filtered('problems', a.findings, [['all', L('كلها', 'All'), () => true], ['bad', names.bad, (f) => f.tone === 'bad'], ['who', L('الدخول', 'Access'), (f) => !DATA.test(f.k)], ['data', L('البيانات', 'Data'), (f) => DATA.test(f.k)]], (f) => { const t = findingText(f, L); return `${t.title} ${t.text} ${f.p || ''}`; }, L('ابحث في المشاكل', 'Find a problem'), (l) => rows(l, (f) => {
    const t = findingText(f, L);
    return fold([grow(h('strong', {}, t.title), f.p && h('div.small.soft.mono.dots', {}, `${f.p}:${f.l}`)), f.routes.length > 0 && h('span.small.soft.num', {}, count(f.routes.length, 'route')), lamp(f.tone, names[f.tone])], () => [h('p', {}, t.text), f.p && h('div', {}, fileLink(f.p, f.l)), f.p && code(f.p, Math.max(1, f.l - 3), f.l + 12, [f.l]),
      f.routes.length > 0 && h('div.stack.tight', {}, h('h4', {}, L('الراوتات المتأثرة', 'Routes it touches')), routesUnder(f.routes, a.routes)),
      h('div', {}, askButton(L(`${t.title}${f.p ? ` في ${f.p}:${f.l}` : ''}. ${t.text} تأكد من الكود، وعطني التعديل.`, `${t.title}${f.p ? ` in ${f.p}:${f.l}` : ''}. ${t.text} Check the code and show me the change.`), L('كيف أصلحها؟', 'How do I fix it?')))]);
  }, { first: 40 }));
}

/* ================= setup ================= */
function setupTab(a) {
  const certs = a.routes.filter((r) => r.tags.includes('cert')).length;
  return h('div.stack', {}, a.setup.map((s) => h('section.card.stack', {}, h('div.row.between', {}, h('h3', {}, s.none ? L('كل المديولات', 'All modules') : s.name), s.p && fileLink(s.p, s.l)),
    s.none && h('p.small.soft', {}, L('ما لقينا NestFactory.create، فما نعرف الإعدادات العامة لو كانت في مكان ثاني.', 'We found no NestFactory.create, so global settings made elsewhere are unknown to us.')),
    s.lost && h('p.small.soft', {}, L('فيه مديولات تنضاف وقت التشغيل وما قدرنا نشوفها، فممكن فيه راوتات ناقصة.', 'Some modules are added at run time and could not be seen, so routes may be missing.')),
    h('dl.facts', {}, ...pair(L('بداية الرابط', 'Prefix'), s.prefix && h('code', {}, `/${s.prefix}`)),
      ...pair(L('guards على كل التطبيق', 'Guards for the whole app'), s.globals.length ? h('div.stack.tight', {}, s.globals.map((g) => h('div.row', {}, h('code', {}, g.n), h('span.small.soft', {}, g.how), fileLink(g.set.p, g.set.l)))) : L('ما فيه. كل راوت لازم يحمي نفسه.', 'None. Every route has to protect itself.')),
      ...pair('middleware', s.ware.length && h('div.stack.tight', {}, s.ware.map((w) => h('div.row', {}, h('code', {}, w.n), h('span.small.soft', {}, w.everywhere ? L('على كل شيء', 'everywhere') : L('على راوتات محددة', 'on some routes')), w.set.p && fileLink(w.set.p, w.set.l))))),
      ...pair(L('التحقق من المدخلات', 'Input validation'), s.pipes.length ? h('code.wrap-path', {}, s.pipes.join(', ')) : L('ما فيه ValidationPipe عام.', 'No global ValidationPipe.')),
      ...pair(L('ماسك الأخطاء', 'Exception filters'), s.filters?.length && h('code.wrap-path', {}, s.filters.join(', '))),
      ...pair(L('الشهادات (TLS)', 'Certificates (TLS)'), tlsText(s.tls)),
      ...pair('CORS', s.cors ? L(`المواقع المسموحة: ${s.cors.origin}${s.cors.credentials ? '، مع الكوكيز' : ''}`, `Allowed sites: ${s.cors.origin}${s.cors.credentials ? ', with cookies' : ''}`) : L('مقفل: بس نفس الموقع.', 'Off: same site only.'))))),
  sec(L('شهادات العميل (mTLS)', 'Client certificates (mTLS)'), null, h('p.soft', {}, certs ? L(`${count(certs, 'route')} يحتاج شهادة. شوفها بفلتر «بشهادة» في الراوتات.`, `${count(certs, 'route')} need a certificate. See them with the Certificate filter under Routes.`) : L('ما لقينا أي guard يقرا شهادة العميل. لو nginx أو step-ca يفحصها قبل التطبيق، فهذا ما يبان من الكود.', 'No guard reads a client certificate. If nginx or step-ca checks it in front of the app, the code does not show it.'))));
}
function tlsText(t) {
  if (!t) return L('التطبيق نفسه يشتغل HTTP. غالبًا البروكسي قدامه هو اللي عليه الشهادة.', 'The app itself speaks plain HTTP. The proxy in front most likely holds the certificate.');
  if (t.unknown) return L('فيه httpsOptions، بس قيمها تنعرف وقت التشغيل.', 'There are httpsOptions, but their values are only known at run time.');
  return [L('التطبيق نفسه يشتغل HTTPS.', 'The app itself speaks HTTPS.'), t.ask ? L('ويطلب شهادة من العميل', 'It asks the client for a certificate') + (t.refuse === false ? L('، بس ما يرفض اللي شهادته غلط.', ', but does not refuse a bad one.') : t.ca ? L('، ويرفض أي شهادة مو من الـ CA حقكم.', ', and refuses any that your CA did not sign.') : L('، ويرفض الغلط.', ', and refuses a bad one.')) : L('وما يطلب شهادة من العميل.', 'It does not ask the client for one.')].join(' ');
}
