import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyze } from '../src/analyze.js';

const roots = [];
/** A small project on disk, analysed for real. */
async function project(files, keep) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fathom-test-'));
  roots.push(dir);
  for (const [f, v] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dir, f)), { recursive: true }); await fs.writeFile(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v)); }
  return analyze({ id: 'x', name: 'x', path: 'x', dir }, () => {}, keep);
}
after(() => Promise.all(roots.map((r) => fs.rm(r, { recursive: true, force: true }))));
const status = (m, f) => m.g.status[m.code.indexOf(f)];
const verdict = (m, f, name) => m.facts[m.code.indexOf(f)].exports.find((x) => x.n === name).v;
const dead = (m) => m.clean().files.flatMap((x) => [x.p, ...x.tail]).sort();

const body = (name, a) => `export function ${name}(${a}) {\n  const rows = [];\n  for (const item of ${a}) {\n    if (item.price > 10 && item.count !== 0) {\n      rows.push({ id: item.id, total: item.price * item.count, label: item.name.trim() });\n    } else {\n      rows.push({ id: item.id, total: 0, label: 'none' });\n    }\n  }\n  rows.sort((x, y) => x.total - y.total);\n  return rows.filter((r) => r.total >= 0).map((r) => r.label + r.total);\n}\n`;
let m;
before(async () => {
  m = await project({
    'package.json': { name: 'shop', workspaces: ['libs/*'], scripts: { start: 'node src/main.ts' }, dependencies: { vue: '3', 'left-pad': '1' } },
    'libs/ui/package.json': { name: '@shop/ui', main: 'src/index.ts' },
    'libs/ui/src/index.ts': "export * from './button';\nexport * from './old';\nexport { deep as renamed } from './deep';\n",
    'libs/ui/src/button.ts': "import { shared } from './shared';\nexport const button = () => shared;\nexport const spare = 1;\n",
    'libs/ui/src/old.ts': "import { onlyOld } from './only-old';\nexport const old = onlyOld;\n",
    'libs/ui/src/only-old.ts': 'export const onlyOld = 2;\n',
    'libs/ui/src/shared.ts': 'export const shared = 3;\n',
    'libs/ui/src/deep.ts': 'export const deep = 4;\n',
    'src/main.ts': "import { ref } from 'vue';\nimport { button, renamed } from '@shop/ui';\nimport App from './app';\nimport { a } from './ring/a';\nimport './widgets';\nimport ghost from 'not-declared';\nimport './gone';\nbutton(); renamed; App; a; ref; ghost;\n",
    'src/app.ts': 'export function App() {}\nexport default App;\n',
    'src/ring/a.ts': "import { b } from './b';\nexport const a = () => b;\n",
    'src/ring/b.ts': "import { a } from './a';\nexport const b = () => a;\n",
    'src/widgets/index.ts': "export * from './clock';\n",
    'src/widgets/clock.ts': "export class Clock {}\ncustomElements.define('x-clock', Clock);\n",
    'src/tested.ts': 'export const tested = 1;\n',
    'src/tested.test.ts': "import { tested } from './tested';\ntested;\n",
    'src/one.ts': body('first', 'list'), 'src/two.ts': `// a copy\n${body('second', 'things')}`,
  });
});

test('names are followed through index files, renames included', () => {
  assert.equal(verdict(m, 'libs/ui/src/button.ts', 'button'), 'used');
  assert.equal(verdict(m, 'libs/ui/src/deep.ts', 'deep'), 'used');
  assert.equal(verdict(m, 'libs/ui/src/button.ts', 'spare'), 'none');
  assert.deepEqual(m.place('f:libs/ui/src/deep.ts').usedBy.map((u) => u.p), ['src/main.ts']);
});
test('a file only an index passes on is dead, together with what only it needs', () => {
  assert.equal(status(m, 'libs/ui/src/old.ts'), 'dead');
  const row = m.clean().files.find((x) => x.p === 'libs/ui/src/old.ts');
  assert.deepEqual(row.tail, ['libs/ui/src/only-old.ts']);
  assert.equal(row.barrel, 'libs/ui/src/index.ts');
  assert.ok(!dead(m).includes('libs/ui/src/shared.ts'));
});
test('importing an index just to run it keeps what it registers', () => {
  assert.equal(status(m, 'src/widgets/clock.ts'), 'live');
});
test('one thing exported by name and as default is used when either is', () => {
  assert.equal(verdict(m, 'src/app.ts', 'App'), 'used');
});
test('code that only tests touch is told apart', () => {
  assert.equal(status(m, 'src/tested.ts'), 'test');
  assert.deepEqual(m.clean().tests.map((t) => t.p), ['src/tested.ts']);
});
test('cycles, copies, broken imports and packages', () => {
  const k = m.knots();
  assert.equal(k.cycles.length, 1);
  assert.deepEqual(k.cycles[0].steps.map((s) => s.from).sort(), ['src/ring/a.ts', 'src/ring/b.ts']);
  assert.deepEqual(k.broken.map((b) => b.s), ['./gone']);
  assert.deepEqual(m.dupes().list[0].at.map((a) => a.p).sort(), ['src/one.ts', 'src/two.ts']);
  assert.deepEqual(m.clean().packages.map((p) => p.name), ['left-pad']);
  assert.deepEqual(m.packs().ghosts.map((g) => g.name), ['not-declared']);
});
test('the map links packages, and a way between two places is found', () => {
  const map = m.map('');
  const name = (k) => map.nodes.find((n) => n.key === k)?.name;
  assert.ok(map.edges.some((e) => /ui/.test(name(e.b)) && !/ui/.test(name(e.a))));
  assert.deepEqual(m.trace('f:src/main.ts', 'f:libs/ui/src/shared.ts').there.map((s) => s.to), ['libs/ui/src/button.ts', 'libs/ui/src/shared.ts']);
  assert.equal(m.trace('f:src/main.ts', 'f:libs/ui/src/shared.ts').back, null);
});
test('what the user keeps is alive, and so is what it needs', async () => {
  const p = await project({ 'package.json': { scripts: { start: 'node a.js' } }, 'a.js': '1', 'plugins/x.js': "import '../lib.js';\n", 'lib.js': 'export const l = 1;\n' }, ['plugins/**']);
  assert.deepEqual(dead(p), []);
});
test('a Vue template and an alias count as use', async () => {
  const p = await project({
    'package.json': { dependencies: { vue: '3', vite: '7' } }, 'index.html': '<script type="module" src="/src/main.ts"></script>', 'tsconfig.json': '{ // comment\n "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
    'src/main.ts': "import App from '@/App.vue';\nApp;\n", 'src/App.vue': '<script setup lang="ts">\nimport Card from "@/Card.vue";\nconst Later = () => import("./Later.vue");\n</script>\n<template><Card /><Later /></template>\n', 'src/Card.vue': '<template><b /></template>\n', 'src/Later.vue': '<template><i /></template>\n', 'src/Lost.vue': '<template><u /></template>\n',
  });
  assert.deepEqual(dead(p), ['src/Lost.vue']);
});
test('Laravel: routes, injected services and views are followed', async () => {
  const p = await project({
    'composer.json': { require: { 'laravel/framework': '^12' }, autoload: { 'psr-4': { 'App\\': 'app/' } } }, artisan: '#!/usr/bin/env php\n',
    'routes/web.php': "<?php\nuse App\\Http\\Controllers\\HomeController;\nRoute::get('/', [HomeController::class, 'index']);\n",
    'app/Http/Controllers/HomeController.php': "<?php\nnamespace App\\Http\\Controllers;\nuse App\\Services\\Greeter;\nclass HomeController { public function __construct(private Greeter $g) {} public function index() { return view('home.main'); } }\n",
    'app/Services/Greeter.php': '<?php\nnamespace App\\Services;\nclass Greeter { public function hi() {} }\n', 'app/Services/Forgotten.php': '<?php\nnamespace App\\Services;\nclass Forgotten { }\n',
    'resources/views/home/main.blade.php': '<b>hi</b>\n',
  });
  for (const f of ['app/Http/Controllers/HomeController.php', 'app/Services/Greeter.php', 'resources/views/home/main.blade.php']) assert.equal(status(p, f), 'live', f);
  assert.deepEqual(dead(p), ['app/Services/Forgotten.php']);
});
test('a folder with no code says so', () => assert.rejects(project({ 'readme.md': 'hi' }), { code: 'no-code-here' }));
test('what only a doubtful file uses is not called unused', async () => {
  const files = { 'package.json': { scripts: { start: 'node main.js' } }, 'main.js': "import { id } from './ids.js';\nid;\n", 'ids.js': 'export const id = 1;\nexport const slackId = 2;\nexport const lonely = 3;\n' };
  for (let i = 0; i < 8; i++) files[`jobs/job${i}.js`] = `import { slackId } from '../ids.js';\nexport const job${i} = slackId;\n`;
  const p = await project(files);
  assert.equal(verdict(p, 'ids.js', 'slackId'), 'maybe');
  assert.deepEqual(p.clean().exports.map((x) => [x.p, x.n.map((e) => e.n)]), [['ids.js', ['lonely']]]);
  assert.equal(p.map('').nodes.find((n) => n.key === 'd:jobs')?.state ?? 'maybe', 'maybe');
});
