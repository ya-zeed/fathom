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
  return out.join('\n');
}
