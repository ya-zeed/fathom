import { findingText, outKind, sentence, serviceName, verdict } from '../public/access-words.js';

/** The findings as one Markdown file, to keep or to hand to someone. */
export function markdownReport(m, lang) {
  const L = (ar, en) => (lang === 'ar' ? ar : en), t = m.total, c = m.clean(), k = m.knots(), d = m.dupes({ limit: 60 }), p = m.packs(), out = [];
  const list = (all, n, f) => { out.push(...all.slice(0, n).map((x) => `- ${f(x)}`)); if (all.length > n) out.push(`- ${L(`… و${all.length - n} غيرها`, `… and ${all.length - n} more`)}`); if (!all.length) out.push(L('ما فيه شيء.', 'None.')); out.push(''); };
  const head = (x) => out.push(`## ${x}`, ''), sub = (x) => out.push(`### ${x}`, '');
  out.push(`# ${L('تقرير', 'Report')}: ${m.project.name}`, '', `${m.at.slice(0, 16).replace('T', ' ')} UTC`, '',
    `| | |`, `|---|---|`, ...[[L('الملفات', 'Files'), t.files], [L('الأسطر', 'Lines'), t.lines], [L('المديولات', 'Modules'), t.modules], [L('الترابطات', 'Links'), t.links], [L('نسبة الاستخدام', 'Used'), t.pct === null ? '–' : `${t.pct}%`], [L('ملفات ما تُستخدم', 'Unused files'), `${t.dead} (${t.deadLines} ${L('سطر', 'lines')})`], [L('ملفات مشكوك فيها', 'Doubtful files'), t.maybe], [L('أسطر مكررة', 'Duplicated lines'), t.dupLines], [L('حلقات', 'Cycles'), t.cycles]].map(([a, b]) => `| ${a} | ${b} |`), '');
  head(L('المديولات', 'Modules'));
  out.push(`| ${L('المديول', 'Module')} | ${L('ملفات', 'Files')} | ${L('الاستخدام', 'Used')} | ${L('يستخدمه', 'Used by')} | ${L('يستخدم', 'Uses')} | ${L('ما يُستخدم', 'Unused files')} |`, '|---|--:|--:|--:|--:|--:|', ...m.moduleRows().slice(0, 300).map((r) => `| \`${r.path || r.name}\` | ${r.files} | ${r.pct === null ? L('مدخل', 'entry') : `${r.pct}%`} | ${r.in} | ${r.out} | ${r.dead || ''} |`), '');
  head(L('اللي ما يُستخدم', 'Unused'));
  sub(L('ملفات', 'Files')); list(c.files, 400, (x) => `\`${x.p}\` (${x.lines})${x.tail.length ? ` + ${x.tail.map((y) => `\`${y}\``).join(', ')}` : ''}`);
  sub(L('أنواع ملفات يمكن أداة تحمّلها', 'Kinds of file a tool may load')); list(c.families, 60, (x) => `\`${x.key}\`: ${x.count}`);
  if (c.spare.length) { sub(L('مسجلة بدون داعي (Angular وNest)', 'Registered for nothing (Angular and Nest)')); list(c.spare, 200, (x) => `\`${x.at}\` ← \`${x.n}\` (\`${x.p}:${x.l}\`)`); }
  if (c.silent.length) { sub('Inputs / Outputs'); list(c.silent, 200, (x) => `\`${x.c}.${x.n}\` (\`${x.p}:${x.l}\`)`); }
  sub('Exports'); list(c.exports, 300, (x) => `\`${x.p}\`: ${x.n.map((e) => `\`${e.n}\`:${e.l}`).join(', ')}`);
  sub(L('مكتبات', 'Packages')); list(c.packages, 200, (x) => `\`${x.name}\``);
  head(L('المكرر', 'Duplicated')); list(d.list, 60, (x) => `${x.lines} ${L('سطر', 'lines')} × ${x.n}: ${x.at.slice(0, 6).map((a) => `\`${a.p}:${a.l}\``).join(', ')}`);
  head(L('اللي يلخبط', 'Tangled'));
  sub(L('حلقات', 'Cycles')); list(k.cycles.filter((x) => !x.test), 60, (x) => `${x.steps.map((s) => `\`${s.from}\``).join(' → ')} (${x.size})`);
  sub(L('مديولات يحتاج بعضها بعض', 'Modules that need each other')); list(k.mutual, 60, (x) => `\`${x.a.key.slice(2)}\` ⇄ \`${x.b.key.slice(2)}\` (${x.there} / ${x.back})`);
  if (k.repeated.length) { sub(L('service تنصنع أكثر من مرة', 'Services created more than once')); list(k.repeated, 60, (x) => `\`${x.n}\`: ${x.at.map((a) => a.n).join(', ')}`); }
  if (k.unimported.length) { sub(L('في القالب وما هو مستورد', 'In a template but not imported')); list(k.unimported, 60, (x) => `\`${x.sel}\`: \`${x.h || x.p}\``); }
  sub(L('نفس الاسم لأكثر من شيء', 'One name, several things')); list(k.sameName.filter((x) => !x.types), 60, (x) => `\`${x.name}\`: ${x.at.slice(0, 5).map((a) => `\`${a.p}\``).join(', ')}`);
  sub(L('مستوردة وما هي مكتوبة في package.json', 'Imported but not declared')); list(p.ghosts, 60, (x) => `\`${x.name}\` (${x.count})`);
  const a = m.access;
  if (a?.routes.length) {
    head(L('مين يدخل (NestJS)', 'Who gets in (NestJS)'));
    out.push(L(`${a.total.routes} راوت: ${a.total.closed} محمي، ${a.total.open} مفتوح (${a.total.marked} منها بقصد)، ${a.total.unsure} ما نقدر نجزم.`, `${a.total.routes} routes: ${a.total.closed} protected, ${a.total.open} open (${a.total.marked} on purpose), ${a.total.unsure} not sure.`), '');
    sub(L('مشاكل', 'Problems')); list(a.findings, 200, (f) => { const t = findingText(f, L); return `**${t.title}**${f.p ? ` (\`${f.p}:${f.l}\`)` : ''}: ${t.text}${f.routes.length ? ` ${f.routes.slice(0, 10).map((i) => `\`${a.routes[i].method} ${a.routes[i].path}\``).join(', ')}` : ''}`; });
    const go = m.outgoing(), come = m.incoming();
    sub(L('الخدمات الخارجية', 'Outside services')); list(m.services().list.filter((s) => s.zone !== 'mine'), 200, (s) => `**${serviceName(s, L)}** (${outKind(s.kind, L)})${s.hosts.length ? ` \`${s.hosts.join('`, `')}\`` : ''}${s.envs.length ? ` \`${s.envs.join('`, `')}\`` : ''}${s.creds.length ? `، ${L('المفاتيح', 'keys')}: \`${s.creds.join('`, `')}\`` : ''}`.replace('،', L('،', ',')));
    sub(L('وش يدخل', 'What comes in')); list(come.inputs, 200, (x) => { const s = come.shapes[x.ref]; return `\`${s?.name || '{ … }'}\`${x.unchecked ? ` **${L('ما ينفحص', 'unchecked')}**` : ''} (${x.routes.length}): ${s?.fields.map((f) => `\`${f.n}${f.opt ? '?' : ''}\``).join(', ')}`; });
    sub(L('وش يرجع للعميل', 'What goes back')); list(go.answers.filter((x) => go.shapes[x.ref]?.name), 200, (x) => { const s = go.shapes[x.ref]; return `\`${s.name}\`${x.leaks.length ? ` **${L('يطلع', 'leaves')}: ${x.leaks.join(', ')}**` : ''} (${x.routes.length}): ${s.fields.map((f) => `\`${f.n}\``).join(', ')}`; });
    sub(L('وش يطلع لغيره', 'What is sent to others')); list(go.to, 300, (x) => `${outKind(x.kind, L)}: \`${x.n}\`${x.what ? ` (${x.what})` : ''}${x.to ? ` → \`${x.to}\`` : ''} \`${x.p}:${x.l}\``);
    sub(L('الراوتات', 'Routes'));
    out.push(`| ${L('الراوت', 'Route')} | ${L('مين يدخل', 'Who')} | ${L('الشرح', 'In words')} |`, '|---|---|---|', ...a.routes.slice(0, 1000).map((r) => `| \`${r.method} ${r.path}\` | ${verdict(r, L).text} | ${sentence(r, L).replaceAll('|', '\\|')} |`), '');
  }
  return out.join('\n');
}
