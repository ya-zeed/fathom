/** Ask opencode, running on this computer, about the project. */
import { L, command, count, errorText, h, icon, lang, markdown } from './ui.js';
import { ask, nav, open, pending } from './parts.js';
import * as oc from './opencode.js';

const talks = new Map(); // project id -> { session, turns, stop }
const talk = (id) => talks.get(id) || talks.set(id, { session: null, turns: [], stop: null }).get(id);

const TOOLS = { fathom_overview: L2('شاف ملخص المشروع', 'Looked at the overview'), fathom_search: L2('بحث في الخريطة', 'Searched the map'), fathom_map: L2('شاف الخريطة', 'Looked at the map'), fathom_inspect: L2('شاف تفاصيل', 'Inspected'), fathom_who_uses: L2('شاف مين يستخدم', 'Checked who uses'), fathom_trace: L2('تتبع الطريق', 'Traced the way'), fathom_unused: L2('شاف اللي ما يُستخدم', 'Checked what is unused'), fathom_duplicates: L2('شاف المكرر', 'Checked duplicates'), fathom_tangles: L2('شاف التشابك', 'Checked tangles'), fathom_packages: L2('شاف المكتبات', 'Checked packages'), fathom_grep: L2('بحث في الكود', 'Searched the code'), fathom_read_source: L2('قرا', 'Read'), read: L2('قرا', 'Read'), glob: L2('دوّر ملفات', 'Looked for files'), list: L2('شاف المجلد', 'Listed a folder'), todowrite: L2('رتّب خطواته', 'Planned its steps') };
function L2(ar, en) { return () => L(ar, en); }

const place = (t) => { const m = /^\/?([\w@.+()[\]-]+(?:\/[\w@.+()[\]$-]+)*\.(?:tsx?|jsx?|mjs|cjs|mts|cts|vue|svelte|astro|php))(?::(\d+))?(?:-\d+)?$/.exec(t.trim()); return m && m[1].includes('/') ? open(`f:${m[1]}${m[2] ? `#${m[2]}` : ''}`) : null; };

export function chatView(report) {
  const root = h('div.chat');
  const state = h('div.chat-state', { 'aria-live': 'polite' });
  const log = h('div.log.stack', { tabindex: 0, role: 'log' });
  const t = talk(nav.id);
  const box = h('textarea.input', { rows: 2, 'aria-label': L('سؤالك', 'Your question'), placeholder: L('اسأل عن أي شيء في المشروع…', 'Ask anything about the project…'), onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } } });
  const go = h('button.btn.main', { type: 'button', onclick: () => (t.stop ? t.stop.abort() : send()) });
  const button = () => { go.replaceChildren(icon(t.stop ? 'stop' : 'send'), t.stop ? L('وقّف', 'Stop') : L('اسأل', 'Ask')); go.disabled = !t.stop && !ai?.ok; };
  let ai = null, brief = null; // ai: what we know about opencode right now

  const total = report.total;
  const ideas = [
    L('اشرح لي المشروع: وش أجزاءه الرئيسية وكيف مربوطة ببعض؟', 'Explain the project: what are its main parts and how do they connect?'),
    total.dead > 0 && L(`وش أول ${Math.min(10, total.dead)} ملفات أقدر أحذفها وأنا مطمن؟`, `Which ${Math.min(10, total.dead)} files can I delete first with confidence?`),
    total.mutual + total.cycles > 0 && L('وش أكثر شيء ملخبط في المشروع، ومن وين أبدأ أرتبه؟', 'What is the most tangled part, and where should I start?'),
    total.dupes > 0 && L('أي كود مكرر يستاهل نوحده أول؟', 'Which duplicated code is most worth merging first?'),
  ].filter(Boolean);

  const steps = (turn) => { const list = [...turn.tools.values()]; return list.length > 0 && h('details.steps', { open: false }, h('summary', {}, turn.done ? L(`سوّى ${count(list.length, 'step')}`, `Took ${count(list.length, 'step')}`) : `${(TOOLS[list.at(-1).name] || (() => list.at(-1).name))()} ${list.at(-1).input.split(' ')[0].slice(-60)}`), h('ul.stack.tight', {}, list.map((x) => h('li.small', {}, icon(x.state === 'error' ? 'x' : 'check'), (TOOLS[x.name] || (() => x.name))(), ' ', h('code', {}, x.input))))); };
  const paint = (turn) => {
    const kids = [steps(turn)];
    const text = [...turn.text.values()].join('\n\n');
    if (text) kids.push(markdown(text, place));
    if (turn.error) kids.push(errorText(turn.error));
    if (!turn.done && !text) kids.push(h('p.soft.is-busy.tone-wait', { role: 'status' }, h('i.lamp'), ' ', turn.waits != null ? L(`الموديل مشغول، ونعيد المحاولة. ${turn.waits}`, `The model is busy; trying again. ${turn.waits}`) : turn.tools.size ? L('يشتغل…', 'Working…') : L('يفكر…', 'Thinking…')));
    if (turn.done && !text && !turn.error) kids.push(h('p.soft', {}, turn.stopped ? L('وقّفته.', 'Stopped.') : L('خلص بدون ما يكتب شيء. جرّب موديل ثاني.', 'It finished without writing anything. Try another model.')));
    turn.el.replaceChildren(...kids.filter(Boolean));
  };
  const add = (turn) => { turn.el = h('div.reply.stack.tight'); log.append(h('div.asked', { dir: 'auto' }, turn.ask), turn.el); paint(turn); };
  const near = () => log.scrollHeight - log.scrollTop - log.clientHeight < 120;

  function drawLog() {
    log.replaceChildren();
    if (!t.turns.length) log.append(h('div.stack.hello', {}, h('h2', {}, L('اسأل عن المشروع', 'Ask about the project')), h('p.soft', {}, L('opencode عندك يقرا الكود ويسأل الخريطة، فيجاوبك من الترابطات الحقيقية مو بالتخمين. يقرا بس، ما يقدر يعدّل ملف ولا يشغّل أمر.', 'Your own opencode reads the code and asks the map, so answers come from real links, not guesses. It can only read: it cannot change a file or run a command.')), h('div.ideas', {}, ideas.map((q) => h('button.btn', { type: 'button', disabled: !ai?.ok, onclick: () => send(q) }, q)))));
    else t.turns.forEach(add);
    log.scrollTop = log.scrollHeight;
  }

  async function send(text = box.value) {
    text = text.trim();
    if (!text || t.stop || !ai?.ok) return;
    if (!t.turns.length) log.replaceChildren();
    box.value = '';
    const { id } = nav, turn = { ask: text, tools: new Map(), text: new Map(), done: false };
    t.turns.push(turn); add(turn); if (fresh) fresh.hidden = false;
    t.stop = new AbortController(); button();
    log.scrollTop = log.scrollHeight;
    let late = false;
    const soon = () => { if (late) return; late = true; requestAnimationFrame(() => { late = false; const stick = near(); paint(turn); if (stick) log.scrollTop = log.scrollHeight; }); };
    const heard = (e) => {
      if (e.type !== 'retry') turn.waits = null;
      if (e.type === 'session') t.session = e.session;
      else if (e.type === 'text') turn.text.set(e.id, (turn.text.get(e.id) || '') + e.delta);
      else if (e.type === 'tool') { if (e.name !== 'invalid') turn.tools.set(e.id, { ...e, input: short(e.input || turn.tools.get(e.id)?.input || '', brief.dir) }); } else if (e.type === 'retry') turn.waits = e.detail || '';
      else if (e.type === 'error') turn.error = e;
      soon();
    };
    try { await oc.question({ brief, mcp: `${location.origin.replace('//localhost', '//127.0.0.1')}/mcp/${id}`, text, session: t.session, model: oc.settings.model, lang, signal: t.stop.signal }, heard); } catch (e) {
      if (t.stop.signal.aborted) turn.stopped = true; else { turn.error = e; if (['opencode-off', 'opencode-password'].includes(e.code)) { ai = null; watch(); } }
    }
    turn.done = true; t.stop = null;
    paint(turn); button();
  }

  /* ---- connecting: the page keeps knocking until opencode opens ---- */
  let shown = null;
  const show = (what, ...kids) => { if (shown !== what) { shown = what; state.replaceChildren(what === 'ready' ? kids[0] : h('div.card.stack', {}, kids.flat().filter(Boolean))); } };
  const waiting = () => h('p.row.soft.tone-wait.is-busy', { role: 'status' }, h('i.lamp'), L('ننتظر opencode…', 'Waiting for opencode…'));
  const off = () => [h('h3', {}, L('اربط opencode', 'Connect opencode')),
    h('p', {}, L('افتح الترمنال على جهازك (برا Docker) وشغّل هذا، وخله مفتوح. الصفحة تتصل فيه لحالها.', 'Open a terminal on your computer (outside Docker), run this, and leave it open. This page connects by itself.')), command(oc.startCommand(brief?.dir)), waiting(),
    h('details.small', {}, h('summary', {}, L('ما عندك opencode، أو ما اتصل؟', 'No opencode yet, or it does not connect?')), h('div.stack.tight', {},
      h('p', {}, L('ثبّته، واربطه بالموديل اللي تبيه:', 'Install it, and sign in to the model you want:')), command('npm install -g @opencode/cli'), command('opencode auth login'),
      h('p', {}, L('لو طلع لك في الترمنال رقم غير 4096، اكتبه هنا:', 'If the terminal shows a port other than 4096, enter it here:')),
      h('div', {}, h('input.input', { type: 'number', min: 1, max: 65535, value: oc.settings.port, 'aria-label': L('المنفذ', 'Port'), onchange: (e) => { oc.settings.port = e.target.value === '4096' ? '' : e.target.value; shown = null; look(); } }))))];
  const locked = () => {
    const input = h('input.input', { type: 'password', autocomplete: 'off', required: true, 'aria-label': L('كلمة مرور opencode', 'opencode password') });
    return [h('h3', {}, L('لقينا opencode، وباقي كلمة المرور', 'opencode is running; it needs its password')),
      h('p', {}, L('أوقفه في الترمنال (Ctrl+C) وشغّله بهذا الأمر، ونتصل لحالنا كل مرة:', 'Stop it in the terminal (Ctrl+C) and start it with this command. From then on this page connects by itself:')), command(oc.startCommand(brief?.dir)),
      h('p', {}, L('أو خله شغال، والصق هنا الأمر اللي شغّلته فيه (مثل أمر npm-guard)، أو الكلمة اللي طلعت لك جنب server password:', 'Or leave it running and paste the command you started it with (the one from npm-guard, say), or what the terminal shows after “server password”:')),
      h('form.row', { onsubmit: (e) => { e.preventDefault(); oc.settings.password = oc.passwordIn(input.value); shown = null; look(); } }, input, h('button.btn.main', { type: 'submit' }, L('اتصل', 'Connect')))];
  };
  function bar(version, m) {
    if (!m.groups.some((g) => g.models.some((x) => x.id === oc.settings.model))) oc.settings.model = '';
    const pick = h('select.input', { 'aria-label': L('الموديل', 'Model'), title: L('الموديل اللي يجاوب. الكود اللي يحتاجه السؤال يروح له.', 'The model that answers. The code a question needs is sent to it.'), onchange: (e) => { oc.settings.model = e.target.value; } },
      h('option', { value: '' }, m.current ? L(`الافتراضي عندك: ${m.current}`, `Your default: ${m.current}`) : L('الافتراضي في opencode', 'opencode’s default')),
      m.groups.map((g) => h('optgroup', { label: g.name }, g.models.map((x) => h('option', { value: x.id, selected: x.id === oc.settings.model }, x.name)))));
    fresh = h('button.btn.quiet', { type: 'button', hidden: !t.turns.length, onclick: () => { t.stop?.abort(); t.session = null; t.turns = []; fresh.hidden = true; drawLog(); } }, icon('plus'), L('محادثة جديدة', 'New chat'));
    return h('div.row', {}, h('span.lamp-label.tone-ok', {}, h('i.lamp'), h('bdi', {}, `opencode ${version}`)), pick, h('span.spacer'), fresh);
  }
  let fresh = null;
  async function look() {
    try {
      brief ||= await ask('brief');
      const { version } = await oc.health();
      if (!brief.dir) { show('path', errorText({ code: 'no-host-path' })); return; }
      if (!await oc.sees(brief.dir, brief.entry)) { show('elsewhere', h('h3', {}, L('opencode ما يشوف مجلد المشروع', 'opencode cannot see the project folder')), h('p', {}, L('لازم يشتغل على نفس الجهاز اللي عليه المشروع. المسار اللي ندور عليه:', 'It has to run on the computer that holds the project. The path we look for:')), h('p.mono.en', {}, brief.dir)); return; }
      const m = await oc.models(brief.dir);
      if (!m.groups.length) { show('empty', h('h3', {}, L('opencode متصل، بس ما فيه موديل', 'opencode is connected, but has no model')), h('p', {}, L('اربطه بموديل، ثم أعد تشغيل opencode serve:', 'Sign in to one, then restart opencode serve:')), command('opencode auth login')); return; }
      ai = { ok: true, version };
      show('ready', bar(version, m)); button(); drawLog();
      const q = pending.text || (pending.kept === box.value ? box.value : '');
      pending.text = pending.kept = '';
      if (q && !t.stop) { box.value = ''; send(q); }
    } catch (e) {
      if (e.code === 'opencode-password') show('locked', locked());
      else if (e.code === 'opencode-off') show('off', off());
      else show(`${e.code}${e.detail || ''}`, h('h3', {}, L('اربط opencode', 'Connect opencode')), errorText(e), ['opencode-version', 'opencode-busy'].includes(e.code) && [command(oc.startCommand(brief?.dir)), waiting()]);
    }
  }
  async function watch() {
    if (!shown) state.replaceChildren(h('p.small.soft', {}, L('ندوّر على opencode…', 'Looking for opencode…')));
    shown = null; button();
    await look();
    // A question that came from another page waits in the box until opencode is there.
    if (!ai && pending.text) { box.value = pending.kept = pending.text; pending.text = ''; }
    while (!ai) { await new Promise((ok) => setTimeout(ok, 2000)); if (!root.isConnected) return; if (!ai) await look(); }
  }
  root.append(state, log, h('form.composer', { onsubmit: (e) => { e.preventDefault(); send(); } }, box, go));
  drawLog(); watch();
  requestAnimationFrame(() => box.focus({ preventScroll: true }));
  return root;
}
/** Paths come back absolute; the part inside the project is what matters. */
const short = (s, dir) => (s.startsWith(`${dir}/`) ? s.slice(dir.length + 1) : s);
