/** One search box for files, modules and exported names. */
import { L, h, icon } from './ui.js';
import { ask, kindIcon, kindName } from './parts.js';

export function finder({ placeholder, pick, cls = '' }) {
  let turn = 0, at = -1, found = [], timer;
  const list = h('ul.found', { role: 'listbox', hidden: true });
  const input = h('input.input', { type: 'search', placeholder, 'aria-label': placeholder, autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'false' });
  const box = h(`div.finder${cls}`, {}, icon('search'), input, list);
  const show = (on) => { list.hidden = !on; input.setAttribute('aria-expanded', String(on)); };
  const choose = (x) => { show(false); input.value = ''; input.blur(); pick(x); };
  const mark = (i) => { at = i; [...list.children].forEach((li, k) => { li.setAttribute('aria-selected', String(k === i)); if (k === i) li.scrollIntoView({ block: 'nearest' }); }); };
  async function look() {
    const q = input.value.trim(), mine = ++turn;
    if (!q) { show(false); return; }
    const all = await ask(`search?q=${encodeURIComponent(q)}`).catch(() => []);
    if (mine !== turn) return;
    found = all.slice(0, 24); at = -1;
    list.replaceChildren(...(found.length ? found.map((x) => h('li', { role: 'option', onpointerdown: (e) => { e.preventDefault(); choose(x); } }, icon(kindIcon(x.kind)), h('span', {}, h('b.mono', {}, x.name), h('small.mono', {}, x.path === x.name ? '' : x.path)), h('small', {}, kindName(x.kind)))) : [h('li.soft', {}, L('ما لقينا شيء بهذا الاسم.', 'Nothing has that name.'))]));
    show(true);
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(look, 140); });
  input.addEventListener('focus', () => { if (input.value) look(); });
  input.addEventListener('blur', () => show(false));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (found.length) mark((at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length); } else if (e.key === 'Enter') { e.preventDefault(); const x = found[Math.max(0, at)]; if (x) choose(x); } else if (e.key === 'Escape') { e.stopPropagation(); input.value = ''; show(false); input.blur(); }
  });
  return box;
}
export const keyFor = (x) => (x.key[0] === 'f' && x.l ? `${x.key}#${x.l}` : x.key);
