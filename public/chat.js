/** Ask opencode, running on this computer, about the project. */
import { L, api, command, count, errorText, h, icon, lang, markdown } from './ui.js';
import { nav, open, pending } from './parts.js';

const talks = new Map(); // project id -> { session, turns, stop }
let ai = null, model = null;
try { model = localStorage.getItem('model'); } catch { /* storage blocked */ }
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
  const picker = h('div.finder.models');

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
    if (!turn.done && !text) kids.push(h('p.soft.is-busy.tone-wait', { role: 'status' }, h('i.lamp'), ' ', turn.tools.size ? L('يشتغل…', 'Working…') : L('يفكر…', 'Thinking…')));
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
    const turn = { ask: text, tools: new Map(), text: new Map(), done: false };
    t.turns.push(turn); add(turn);
    t.stop = new AbortController(); button();
    log.scrollTop = log.scrollHeight;
    let late = false;
    const soon = () => { if (late) return; late = true; requestAnimationFrame(() => { late = false; const stick = near(); paint(turn); if (stick) log.scrollTop = log.scrollHeight; }); };
    try {
      const res = await fetch(`/api/projects/${nav.id}/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: t.stop.signal, body: JSON.stringify({ text, session: t.session, model: model || ai.model || undefined, lang }) });
      if (!res.ok) { const e = await res.json().catch(() => ({})); throw Object.assign(new Error(e.error), { code: e.error, detail: e.detail }); }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (let rest = ''; ;) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = (rest + value).split('\n');
        rest = lines.pop();
        for (const l of lines.filter(Boolean)) {
          const e = JSON.parse(l);
          if (e.type === 'session') t.session = e.session;
          else if (e.type === 'text') turn.text.set(e.id, (turn.text.get(e.id) || '') + e.delta);
          else if (e.type === 'tool') { if (e.name !== 'invalid') turn.tools.set(e.id, { ...e, input: short(e.input || turn.tools.get(e.id)?.input || '', report) }); } else if (e.type === 'error') turn.error = { code: e.code || 'opencode-error', detail: e.detail };
          soon();
        }
      }
    } catch (e) { if (t.stop.signal.aborted) turn.stopped = true; else turn.error = e; }
    turn.done = true; t.stop = null;
    paint(turn); button();
  }

  function drawState() {
    if (!ai) state.replaceChildren(h('p.small.soft', {}, L('ندوّر على opencode…', 'Looking for opencode…')));
    else if (ai.ok) {
      const now = model || ai.model, m = ai.models.find((x) => x.id === now);
      const input = h('input.input', { type: 'search', list: 'models', 'aria-label': L('الموديل', 'Model'), placeholder: L('الموديل الافتراضي', 'Default model'), autocomplete: 'off', value: m ? m.id : '', onchange: (e) => { const v = e.target.value.trim(); if (v && !ai.models.some((x) => x.id === v)) { e.target.value = m?.id || ''; return; } model = v || null; try { if (v) localStorage.setItem('model', v); else localStorage.removeItem('model'); } catch { /* storage blocked */ } } });
      picker.replaceChildren(input, h('datalist', { id: 'models' }, ai.models.slice(0, 2000).map((x) => h('option', { value: x.id }, `${x.name} · ${x.provider}`))));
      state.replaceChildren(h('div.row', {}, h('span.lamp-label.tone-ok', {}, h('i.lamp'), h('bdi', {}, `opencode ${ai.version}`)), picker, h('span.spacer'), t.turns.length > 0 && h('button.btn.quiet', { type: 'button', onclick: () => { t.stop?.abort(); t.session = null; t.turns = []; drawLog(); drawState(); } }, icon('plus'), L('محادثة جديدة', 'New chat'))));
    } else {
      const other = ai.error === 'opencode-other', old = ai.error === 'opencode-old', two = ai.error === 'opencode-two', off = ai.error === 'opencode-off', busy = ai.error === 'opencode-busy';
      // Version two keeps its own chats; a database of its own keeps version one away from them.
      const serve = `${two ? 'OPENCODE_DB=fathom.db npx -y opencode-ai@1.19.6' : 'opencode'} serve --port ${other || two ? 4097 : 4096}${ai.listen ? ` --hostname ${ai.listen}` : ''}`;
      state.replaceChildren(h('div.card.stack', {}, h('h3', {}, L('شغّل opencode على جهازك', 'Start opencode on your computer')),
        !off && errorText({ code: ai.error, detail: ai.detail }),
        old && command('opencode upgrade'),
        other && [h('p.soft', {}, L('تبي تعرف وش اللي ماخذ المنفذ؟', 'To see what is using the port:')), command('lsof -nP -iTCP:4096 -sTCP:LISTEN')],
        !busy && [h('p.soft', {}, other ? L('أو اتركه، وشغّل opencode على منفذ ثاني ونلقاه لحالنا:', 'Or leave it and start opencode on another port; we find it by ourselves:') : L('افتح الطرفية وشغّل هذا الأمر، وخلّه مفتوح:', 'Open a terminal, run this, and leave it open:')), command(serve)],
        two && h('p.small.soft', {}, L('لو ما لقيت موديلك في القائمة، سجّل دخولك فيه مرة وحدة: ', 'If your model is not on the list, sign in there once: '), h('code', {}, 'npx -y opencode-ai@1.19.6 auth login')),
        h('p.small.soft', {}, L('يستخدم الموديل والاشتراك اللي أنت مسجل فيهم أصلًا في opencode، وما نشوف مفاتيحك.', 'It uses the model and account you already have in opencode; we never see your keys.')),
        off && h('p.small.soft', {}, L('ندوّر عليه هنا: ', 'We look for it at: '), h('code', {}, ai.url)),
        h('div', {}, h('button.btn.main', { type: 'button', onclick: () => check() }, icon('refresh'), L('شيّك مرة ثانية', 'Check again')))));
    }
  }
  async function check() {
    ai = null; drawState(); button();
    try { ai = await api('/ai'); } catch (e) { ai = { ok: false, url: '', error: e.code, detail: e.detail }; }
    drawState(); button(); drawLog();
    const q = pending.text;
    pending.text = '';
    if (q) { if (ai.ok && !t.stop) send(q); else box.value = q; }
  }
  root.append(state, log, h('form.composer', { onsubmit: (e) => { e.preventDefault(); send(); } }, box, go));
  check();
  requestAnimationFrame(() => box.focus({ preventScroll: true }));
  return root;
}
/** Paths come back absolute; the part inside the project is what matters. */
const short = (s, report) => { const i = s.indexOf(`/${report.project.path}/`); return s.startsWith('/') && i >= 0 ? s.slice(i + report.project.path.length + 2) : s; };
