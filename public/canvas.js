/** The map: every part as a card, an arrow from whoever uses to what is used. Open a card to go inside it. */
import { L, count, h, icon, lang, num, svg } from './ui.js';
import { chip, href, kindIcon, meter, nav, verdictOf } from './parts.js';
import { W, layout } from './layout.js';

const cams = new Map(); // where the user left each level
let all = false;
export const edgeKey = (e) => `>${e.a}>${e.b}`;

export function mapView(m) {
  const id = `${nav.id}/${m.key}/${lang}`;
  const cam = cams.get(id) || cams.set(id, { x: 0, y: 0, z: 1, fitted: false }).get(id);
  const stage = h('div.canvas', { 'aria-label': L('خريطة الترابطات', 'Map of links') });
  const many = m.edges.some((e) => e.x);
  const pressed = () => stage.querySelectorAll('.canvas-tools button').forEach((b, i) => b.setAttribute('aria-pressed', String(Boolean(i) === all)));
  const toggle = (v) => () => { all = v; draw(); pressed(); };
  const tools = many && h('div.canvas-tools.segmented', {}, h('button', { type: 'button', title: L('نخفي الخط اللي له طريق ثاني يوصل لنفس المكان', 'Hides a line when another route already leads there'), onclick: toggle(false) }, L('الخطوط المهمة', 'Main lines')), h('button', { type: 'button', onclick: toggle(true) }, L('كل الخطوط', 'All lines')));
  const crumbs = m.crumbs.length > 1 && h('nav.crumb', { 'aria-label': L('وين أنت', 'Where you are') }, m.crumbs.map((c, i) => [i > 0 && h('i', { 'aria-hidden': 'true' }, '/'), i === m.crumbs.length - 1 ? h('strong', { title: c.key.slice(2) }, c.name) : h('a', { href: href('map', c.key), title: c.key.slice(2) }, c.name)]));
  const key = h('div.legend', {}, h('span', {}, svg('svg', { viewBox: '0 0 34 8', class: 'k' }, svg('path', { d: 'M1 4H26' }), svg('path', { d: 'M25 .8 31 4 25 7.200z', class: 'tip' })), L('يستخدم', 'uses')), h('span.two', {}, svg('svg', { viewBox: '0 0 34 8', class: 'k' }, svg('path', { d: 'M8 4H26' }), svg('path', { d: 'M25 .8 31 4 25 7.200z', class: 'tip' }), svg('path', { d: 'M9 .8 3 4 9 7.200z', class: 'tip' })), L('كل واحد يحتاج الثاني', 'need each other')));
  const zoom = (f) => () => zoomAt(f, stage.clientWidth / 2, stage.clientHeight / 2);
  const controls = h('div.controls', {}, [['plus', L('تكبير', 'Zoom in'), zoom(1.25)], ['zoomOut', L('تصغير', 'Zoom out'), zoom(0.8)], ['fit', L('عرض الكل', 'Fit everything'), () => fit()]].map(([i, t, fn]) => h('button', { type: 'button', title: t, 'aria-label': t, onclick: fn }, icon(i))));
  const world = h('div.world');
  let drag = null, size = { w: 1, h: 1 }, chosen = '';
  const place = () => { world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`; stage.classList.toggle('is-far', cam.z < 0.5); };
  function zoomAt(f, x, y) {
    const z = Math.min(1.6, Math.max(0.12, cam.z * f));
    cam.x = x - (x - cam.x) * (z / cam.z); cam.y = y - (y - cam.y) * (z / cam.z); cam.z = z;
    place();
  }
  /** Fit the drawing, but never shrink cards until they cannot be read; then start from the beginning. */
  function fit(least = 0.12) {
    const w = stage.clientWidth, hh = stage.clientHeight;
    if (!w) return;
    const top = crumbs || tools ? 62 : 24, z = Math.min(1, Math.max(least, Math.min((w - 48) / size.w, (hh - top - 24) / size.h)));
    cam.z = z;
    cam.x = size.w * z + 48 <= w ? (w - size.w * z) / 2 : lang === 'ar' ? w - size.w * z - 24 : 24;
    cam.y = size.h * z + top + 24 <= hh ? top + (hh - top - 24 - size.h * z) / 2 : top;
    cam.fitted = true;
    place();
  }

  const card = (n) => {
    const v = verdictOf(n), go = n.open && href('map', n.key), dead = n.dead > 0 && n.state !== 'dead';
    return h(`div.node.tone-${v.tone}${n.state === 'dead' ? '.is-dead' : ''}`, { 'data-id': n.key }, h('span.node-spine'),
      h('a.node-link', { href: href('map', nav.at, n.key), draggable: 'false', 'aria-label': `${n.name}, ${v.text}` }, h('span.node-head', {}, h('span.node-icon', {}, icon(kindIcon(n.kind))), h('span.node-title', {}, h('strong', { title: n.path || n.name }, n.name === '/' ? L('ملفات الجذر', 'root files') : n.name), h('span', {}, n.kind === 'file' ? count(n.lines, 'line') : count(n.files, 'file'))), h('span.lamp-label', {}, n.pct !== null && n.pct !== undefined && ['ok', 'partial'].includes(n.state) ? h('span.num.pct', {}, v.text) : [h('i.lamp'), v.text])),
        h('span.node-body', {}, h('span.flow', { title: L(`${n.in} ملف من برا يستخدمه، وهو يستخدم ${n.out} ملف`, `${n.in} files outside use it, and it uses ${n.out}`) }, h('span', {}, L('يستخدمه ', 'used by '), h('b.num', {}, num(n.in))), h('span', {}, L('يستخدم ', 'uses '), h('b.num', {}, num(n.out)))), dead && chip(L(`${num(n.dead)} ميت`, `${num(n.dead)} dead`), 'warn')),
        n.pct !== null && n.pct !== undefined && meter(n.pct, v.tone)),
      go && h('a.node-open', { href: go, draggable: 'false', title: L('ادخل داخله', 'Go inside'), 'aria-label': L(`ادخل داخل ${n.name}`, `Go inside ${n.name}`) }, icon('fit')));
  };
  const ghost = (g) => h('div.node.ghost', { 'data-id': g.key }, h('a.node-link', { href: href('map', nav.at, g.key), draggable: 'false' }, h('span.node-head', {}, icon(kindIcon(g.kind)), h('span.node-title', {}, h('strong', { title: g.path || g.name }, g.name)), h('span.small.soft', {}, L('برا', 'outside')))));

  function draw() {
    const box = layout(m.nodes, m.ghosts, m.edges);
    size = box;
    const rtl = lang === 'ar', fx = (x) => (rtl ? box.w - x : x);
    const tip = (name) => svg('marker', { id: `tip-${name}`, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 9, markerHeight: 9, orient: 'auto', markerUnits: 'userSpaceOnUse', class: name }, svg('path', { d: 'M0 0 8 4 0 8z' }));
    const edges = svg('svg', { class: 'edges', 'aria-hidden': 'true' }, svg('defs', {}, tip('line'), tip('on'), tip('bad')));
    const top = Math.max(1, ...m.edges.map((e) => e.n));
    // Every card keeps at least its heaviest line, so nothing that is linked looks alone.
    const plain = new Set(m.edges.filter((e) => !e.x));
    for (const k of box.at.keys()) { const mine = m.edges.filter((e) => e.a === k || e.b === k); if (mine.length && !mine.some((e) => plain.has(e))) plain.add(mine.reduce((x, y) => (y.n > x.n ? y : x))); }
    for (const e of m.edges) {
      const a = box.at.get(e.a), b = box.at.get(e.b);
      if (!a || !b) continue;
      const ahead = b.x > a.x + 1, same = Math.abs(b.x - a.x) <= 1;
      const x1 = fx(ahead || same ? a.x + a.w : a.x), x2 = fx(ahead ? b.x : b.x + b.w), y1 = a.y + a.h / 2, y2 = b.y + b.h / 2;
      const s = (rtl ? -1 : 1) * (ahead || same ? 1 : -1), bend = same ? 46 : Math.min(220, Math.max(42, Math.abs(x2 - x1) * 0.45));
      const d = `M${x1} ${y1}C${x1 + s * bend} ${y1} ${x2 + (same ? s : -s) * bend} ${y2} ${x2} ${y2}`;
      const ghosty = !m.nodes.some((n) => n.key === e.a) || !m.nodes.some((n) => n.key === e.b);
      const p = svg('path', { d, class: `line${e.both ? ' bad' : ''}${!plain.has(e) && !all ? ' extra' : ''}${ghosty ? ' far' : ''}` });
      p.style.strokeWidth = (1 + 2.6 * (Math.log2(1 + e.n) / Math.log2(1 + top))).toFixed(1);
      const hit = svg('path', { d, class: 'hit' }, svg('title', {}));
      const nm = (k) => (m.nodes.find((n) => n.key === k) || m.ghosts.find((n) => n.key === k)).name;
      hit.firstChild.textContent = L(`${nm(e.a)} يستخدم ${nm(e.b)} ${count(e.n, 'use')}`, `${nm(e.a)} uses ${nm(e.b)} ${count(e.n, 'use')}`);
      for (const el of [p, hit]) { el.dataset.a = e.a; el.dataset.b = e.b; }
      if (!plain.has(e) && !all) hit.classList.add('extra');
      edges.append(p, hit);
    }
    world.replaceChildren(edges);
    if (box.alone) { const t = h('p.alone', {}, L('ما بينها وبين الباقي أي ترابط', 'No links to anything else here')); t.style.top = `${box.alone.y}px`; t.style.width = `${box.w}px`; world.append(t); }
    for (const [n, make] of [...m.nodes.map((x) => [x, card]), ...m.ghosts.map((x) => [x, ghost])]) {
      const p = box.at.get(n.key), el = make(n);
      el.style.left = `${rtl ? box.w - p.x - W : p.x}px`; el.style.top = `${p.y}px`; el.style.height = `${p.h}px`;
      world.append(el);
    }
    light(chosen);
    if (cam.fitted) place(); else fit(0.66);
  }

  /** Follow one card's arrows, or one arrow, and dim the rest. */
  function light(key) {
    const pair = key?.[0] === '>' ? key.slice(1).split('>') : null, lit = new Set(pair || (key ? [key] : []));
    const any = Boolean(key) && [...world.querySelectorAll('.node')].some((n) => lit.has(n.dataset.id));
    world.querySelectorAll('.edges .line').forEach((p) => {
      const { a, b } = p.dataset, on = any && (pair ? a === pair[0] && b === pair[1] : a === key || b === key);
      p.classList.toggle('on', on);
      if (on) { lit.add(a); lit.add(b); }
    });
    world.querySelectorAll('.node').forEach((n) => { n.classList.toggle('is-selected', !pair && n.dataset.id === chosen); n.classList.toggle('on', lit.has(n.dataset.id)); });
    world.classList.toggle('has-focus', any);
  }

  for (const type of ['pointerover', 'focusin']) stage.addEventListener(type, (e) => {
    if (chosen || drag) return;
    const n = e.target.closest?.('.node'), p = e.target.closest?.('.hit');
    if (n) light(n.dataset.id); else if (p) light(`>${p.dataset.a}>${p.dataset.b}`);
  });
  stage.addEventListener('pointerout', (e) => { if (!chosen && !e.relatedTarget?.closest?.('.node, .hit')) light(''); });
  stage.addEventListener('click', (e) => { const p = e.target.closest?.('.hit'); if (p) location.hash = href('map', nav.at, `>${p.dataset.a}>${p.dataset.b}`); else if (chosen && !e.target.closest('.node, .controls, .segmented, .crumb, .legend')) location.hash = href('map', nav.at); });
  stage.addEventListener('dblclick', (e) => { const n = e.target.closest?.('.node')?.querySelector('.node-open'); if (n) location.hash = n.getAttribute('href'); });
  stage.append(world, ...[crumbs, tools, controls, key].filter(Boolean));
  // Drag to move, wheel to zoom. A drag that starts on a card must not count as a click.
  const touches = new Map();
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.controls, .segmented, .crumb')) return;
    touches.set(e.pointerId, e);
    drag = touches.size === 1 ? { x: e.clientX - cam.x, y: e.clientY - cam.y, sx: e.clientX, sy: e.clientY, moved: false } : { pinch: true, moved: true };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || !touches.has(e.pointerId)) return;
    if (touches.size === 2) {
      const [a, b] = [...touches.values()], before = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      touches.set(e.pointerId, e);
      const [c, d] = [...touches.values()], r = stage.getBoundingClientRect();
      zoomAt(Math.hypot(c.clientX - d.clientX, c.clientY - d.clientY) / (before || 1), (c.clientX + d.clientX) / 2 - r.left, (c.clientY + d.clientY) / 2 - r.top);
      return;
    }
    if (drag.pinch || (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5)) return;
    if (!drag.moved) { drag.moved = true; stage.setPointerCapture(e.pointerId); stage.classList.add('is-dragging'); }
    cam.x = e.clientX - drag.x; cam.y = e.clientY - drag.y;
    place();
  });
  const end = (e) => {
    touches.delete(e.pointerId);
    if (touches.size) return;
    if (drag?.moved) { const eat = (c) => { c.preventDefault(); c.stopPropagation(); }; stage.addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => stage.removeEventListener('click', eat, { capture: true }), 0); }
    drag = null; stage.classList.remove('is-dragging');
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('dragstart', (e) => e.preventDefault());
  stage.addEventListener('wheel', (e) => { e.preventDefault(); const b = stage.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - b.left, e.clientY - b.top); }, { passive: false });
  // Keyboard users: bring a focused card into view.
  stage.addEventListener('focusin', (e) => { stage.scrollTo(0, 0); const n = e.target.closest?.('.node'); if (n && e.target.matches(':focus-visible')) reveal(n); });
  function reveal(n) {
    const s = stage.getBoundingClientRect(), b = n.getBoundingClientRect(), g = 20;
    if (b.left < s.left + g) cam.x += s.left + g - b.left; else if (b.right > s.right - g) cam.x -= b.right - s.right + g;
    if (b.top < s.top + g) cam.y += s.top + g - b.top; else if (b.bottom > s.bottom - g) cam.y -= b.bottom - s.bottom + g;
    place();
  }
  pressed();
  requestAnimationFrame(draw);
  return { el: stage, select: (k) => { chosen = k || ''; light(chosen); if (chosen && chosen[0] !== '>') requestAnimationFrame(() => { const n = [...world.querySelectorAll('.node')].find((x) => x.dataset.id === chosen); if (n) reveal(n); }); } };
}
