/** Where a project starts: the files a framework, a script or a tool loads by itself. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { baseOf, dirOf, join, norm } from '../util.js';

const X = '(tsx?|mts|cts|jsx?|mjs|cjs)';
const TEST = new RegExp(`(\\.|-|_)(test|spec|e2e-spec|e2e|cy|bench)(-d)?\\.${X}$|(^|/)(__tests__|__mocks__|__e2e__|__fixtures__|fixtures|e2e|cypress|playwright|tests?|testing|spec)/|(^|/)(jest|vitest|test)[.-]setup\\.|(^|/)setup-?tests?\\.|Test\\.php$|(^|/)TestCase\\.php$`, 'i');
const STORY = new RegExp(`\\.(stories|story)\\.${X}$|(^|/)(\\.storybook|__stories__|stories)/`);
const CONFIG = new RegExp(`(^|/)([\\w.-]+\\.(config|conf|workspace|preset|setup)\\.${X}|\\.[\\w-]+rc\\.(js|cjs|mjs|ts)|(webpack|rollup|vite|vitest|jest|babel|metro|karma|protractor|gulpfile|gruntfile|codegen|commitlint|lint-staged|tailwind|postcss|server|sw|service-worker|knexfile|ormconfig|jest\\.preset|decorate-angular-cli|setupTests|setupProxy)[\\w.-]*\\.${X})$`, 'i');

const PHP = [
  [/(^|\/)(routes|config|bootstrap|lang)\/.*\.php$/, 'framework'], [/(^|\/)public\/.*\.php$/, 'framework'], [/(^|\/)database\/(migrations|seeders|seeds|settings)\/.*\.php$/, 'framework'],
  [/(^|\/)(Providers|Console\/Commands|Listeners|Policies|Subscribers)\/.*\.php$/, 'framework'], [/(^|\/)(Console|Http)\/Kernel\.php$|(^|\/)Exceptions\/Handler\.php$/, 'framework'],
  [/(^|\/)app\/(Filament|Nova|Orchid|MoonShine)\/.*\.php$/, 'framework'], [/(^|\/)(server|artisan|index|wp-config|functions)\.php$/, 'framework'],
  [/(^|\/)resources\/views\/(errors|vendor|mail\/html)\/.*\.blade\.php$/, 'framework'], [/(^|\/)(_ide_helper|\.phpstorm\.meta|rector|ecs|pint|\.php-cs-fixer)[\w.-]*\.php$/, 'config'],
];

const FRAMEWORKS = [
  { dep: ['next'], re: [new RegExp(`^(src/)?pages/.*\\.${X}$`), new RegExp(`^(src/)?app/(.*/)?(page|layout|route|loading|error|not-found|template|default|global-error|global-not-found|forbidden|unauthorized|sitemap|robots|manifest|opengraph-image|twitter-image|icon|apple-icon)\\d*\\.${X}$`), new RegExp(`^(src/)?(middleware|proxy|instrumentation|instrumentation-client|mdx-components)\\.${X}$`)] },
  { dep: ['nuxt', 'nuxt3', '@nuxt/kit'], re: [/^(app\/|src\/)?(pages|layouts|middleware|plugins|modules)\/.*\.(vue|ts|js|mjs)$/, /^(app\/|src\/)?(app|error)\.vue$/, /^(src\/)?server\/(api|routes|middleware|plugins|tasks)\/.*\.(ts|js|mjs)$/, /^(app\/|src\/)?(app\.config|router\.options)\.ts$/, /^(app\/|src\/)?app\/router\.options\.ts$/] },
  { dep: ['@remix-run/react', '@remix-run/dev', '@react-router/dev'], re: [new RegExp(`^app/(routes/.*|root|routes|entry\\.(client|server))\\.${X}$`)] },
  { dep: ['@sveltejs/kit'], re: [/^src\/routes\/(.*\/)?\+[\w.-]+\.(svelte|ts|js)$/, /^src\/(hooks(\.\w+)?|service-worker|params\/.*)\.(ts|js)$/] },
  { dep: ['astro'], re: [/^src\/pages\/.*\.(astro|ts|js|tsx|jsx)$/, /^src\/(content\/config|content\.config|middleware|env\.d)\.ts$/] },
  { dep: ['expo-router'], re: [new RegExp(`^(src/)?app/.*\\.${X}$`)] },
  { dep: ['react-native', 'expo'], re: [new RegExp(`^(index|App|src/App)(\\.(ios|android|web|native))?\\.${X}$`)] },
  { dep: ['gatsby'], re: [new RegExp(`^src/(pages|templates|api)/.*\\.${X}$`), new RegExp(`^gatsby-\\w+\\.${X}$`)] },
  { dep: ['@tanstack/react-start', '@tanstack/router-plugin', '@tanstack/router-vite-plugin'], re: [new RegExp(`^(src|app)/(routes/.*|router|client|server|ssr)\\.${X}$`)] },
  { dep: ['vitepress'], re: [/(^|\/)\.vitepress\/(config|theme\/index)\.\w+$/] },
  { dep: ['typeorm', 'mikro-orm', '@mikro-orm/core', 'knex', 'sequelize', 'drizzle-orm', 'umzug'], re: [new RegExp(`(^|/)(migrations?|seeds?|seeders?)/.*\\.${X}$`), new RegExp(`\\.(entity|migration)\\.${X}$|(^|/)\\d{10,}[-_][\\w-]+\\.${X}$`)] },
  { dep: ['@vercel/node', '@vercel/functions'], re: [new RegExp(`^api/.*\\.${X}$`)] },
  { dep: ['@adonisjs/core'], re: [new RegExp(`^(start|config|providers|commands|database|bin)/.*\\.${X}$`)] },
];
const ALWAYS = [new RegExp(`^(supabase|netlify)/(edge-)?functions/([\\w-]+/)?[\\w-]+\\.${X}$`), new RegExp(`(^|/)functions/[\\w-]+/index\\.${X}$`)];
const MAIN = new RegExp(`^(src/|app/|client/|server/|resources/js/)?(main|index|server|app|bootstrap|cli|worker|main\\.server|polyfills|App)\\.${X}$`);

const TEXT = /(^|\/)([\w.-]+\.(ya?ml|toml|html|sh|bash|json5?|jsonc|tf|service|plist)|Dockerfile[\w.-]*|Makefile|Procfile|justfile)$|(^|\/)\.husky\/[\w-]+$|(^|\/)\.(eslintrc|babelrc|swcrc|mocharc|nycrc)$/;
const SKIP_TEXT = /(^|\/)(package(-lock)?|composer|[tj]sconfig[\w.-]*|pnpm-lock|yarn|bun|deno|nx|turbo|components|\.eslintrc|openapi|swagger|manifest\.dev|.*\.schema|cspell[\w.-]*|biome|\.?oxlintrc)\.(json|jsonc|ya?ml|lock)$|(^|\/)(locales?|lang|i18n|translations|messages|public\/(?!manifest))\//i;
const PATHS = /[\w@.$[\]-]*[\w@./$[\]-]*\.(?:tsx?|mts|cts|jsx?|mjs|cjs|vue|php)\b/g;

export const isTest = (f) => TEST.test(f);

/**
 * @returns {Promise<Map<string, {kind, why}>>} kinds: app, public, framework, config, test, story, types, script
 */
export async function findEntries({ root, files, code, facts, units, unitOf, resolver }) {
  const entries = new Map();
  // Production reasons win over tests and tooling.
  const RANK = { app: 6, framework: 5, public: 4, script: 3, config: 2, types: 2, story: 1, test: 1 };
  const add = (f, kind, why) => { const old = entries.get(f); if (!old || RANK[kind] > RANK[old.kind]) entries.set(f, { kind, why }); };
  const codeSet = new Set(code);
  const byDir = new Map(units.map((u) => [u.dir, u]));
  const reallyTest = isTest;
  const mention = (text, from, unit, why) => {
    // `node dist/main` has no extension, and what it runs was built from src/main.ts.
    const run = [...text.matchAll(/\b(?:node|nodemon|tsx|ts-node|bun|pm2 start|php)\s+(?:-\S+\s+)*([\w./-]+)/g)].map((m) => m[1]).filter((p) => /\//.test(p));
    for (const raw of new Set([...[...text.matchAll(PATHS)].map((m) => m[0]), ...run])) {
      const p = raw.replace(/^\.?\//, '');
      if (p.length > 200) continue;
      for (const base of new Set([dirOf(from), unit, ''])) {
        const n = norm(join(base, p));
        const f = n && (resolver.file(n) || (/(^|\/)(dist|build|lib|out)\//.test(p) && resolver.source(base, p)));
        if (f && codeSet.has(f)) { if (!reallyTest(f)) add(f, 'script', why); break; }
      }
    }
  };

  code.forEach((f, i) => {
    const u = byDir.get(unitOf(f)), rel = u.dir ? f.slice(u.dir.length + 1) : f;
    if (reallyTest(f) || u.type === 'e2e') add(f, 'test', 'test');
    if (STORY.test(f)) add(f, 'story', 'story');
    if (f.endsWith('.d.ts')) add(f, 'types', 'ambient');
    if (f.endsWith('.php')) {
      if (!reallyTest(f)) for (const [re, kind] of PHP) if (re.test(f)) { add(f, kind, kind === 'config' ? 'config' : 'laravel'); break; }
      if (facts[i].side && !facts[i].blade && !reallyTest(f)) add(f, 'script', 'plain-php');
      return;
    }
    if (CONFIG.test(f) && rel.split('/').length <= 3) add(f, 'config', 'config');
    if (/^(scripts?|tools?|bin|\.github)\//.test(rel) && (facts[i].side || !facts[i].exports.length)) add(f, 'script', 'scripts-folder');
    if (ALWAYS.some((re) => re.test(rel))) add(f, 'framework', 'functions');
    for (const fw of FRAMEWORKS) if (fw.dep.some((d) => u.all[d]) && fw.re.some((re) => re.test(rel)) && !reallyTest(f)) add(f, 'framework', fw.dep[0]);
  });

  await Promise.all(files.filter((f) => TEXT.test(f) && !SKIP_TEXT.test(f)).map(async (f) => {
    const st = await fs.stat(path.join(root, f)).catch(() => null);
    if (!st || st.size > 400_000) return;
    let text = await fs.readFile(path.join(root, f), 'utf8').catch(() => '');
    // Serverless handlers: src/handler.main
    if (/serverless|template\.ya?ml/.test(f)) text += [...text.matchAll(/handler:\s*['"]?([\w./-]+)\.\w+/gi)].map((m) => ` ${m[1]}.ts ${m[1]}.js`).join('');
    // Paths in project.json may start with {projectRoot} or be relative to the repository.
    mention(text.replace(/\{(projectRoot|workspaceRoot)\}\//g, ''), f, unitOf(f), baseOf(f));
  }));

  for (const u of units) {
    const p = u.pkg;
    if (p) {
      const bins = typeof p.bin === 'string' ? [p.bin] : Object.values(p.bin || {});
      for (const b of bins) { const f = resolver.source(u.dir, b); if (f) add(f, 'app', 'bin'); }
      mention(`${Object.values(p.scripts || {}).join(' ')} ${JSON.stringify([p.jest, p.prisma, p.nodemonConfig, p.sideEffects === true ? 0 : p.sideEffects])}`, join(u.dir, 'package.json'), u.dir, 'package.json');
      const published = !p.private && p.version && (units.length === 1 || p.publishConfig || p.files);
      const surface = new Set([resolver.mainOf(u), ...(p.exports && typeof p.exports === 'object' ? Object.keys(p.exports).filter((k) => k.startsWith('.') && !k.includes('*')).map((k) => resolver.exportsOf(u, k)) : [])].filter((f) => f && codeSet.has(f)));
      if (published) for (const f of surface) add(f, 'public', 'published');
      else if (u.type === 'app' && (p.main || p.module)) { const f = resolver.source(u.dir, p.main || p.module); if (f && codeSet.has(f)) add(f, 'app', 'main'); }
      u.surface = [...surface];
    }
    if (u.composer) for (const f of [...(u.composer.autoload?.files || []), ...(u.composer['autoload-dev']?.files || [])]) { const g = norm(join(u.dir, f)); if (codeSet.has(g)) add(g, 'framework', 'composer.json'); }
  }
  // Paths inside config code: vite inputs, jest setup files, webpack entries.
  code.forEach((f, i) => { if (entries.get(f)?.kind === 'config') for (const s of facts[i].paths) mention(s, f, unitOf(f), baseOf(f)); });
  code.forEach((f, i) => { if (f.endsWith('.blade.php')) for (const s of facts[i].paths) mention(s, f, unitOf(f), baseOf(f)); });
  // An app nobody described: fall back to the names everyone uses.
  for (const u of units) {
    const mine = code.filter((f) => unitOf(f) === u.dir);
    if (!mine.length || u.type === 'lib') continue;
    if (mine.some((f) => ['app', 'framework', 'script', 'public'].includes(entries.get(f)?.kind) && !f.endsWith('.php') && MAIN.test(u.dir ? f.slice(u.dir.length + 1) : f))) continue;
    for (const f of mine) if (MAIN.test(u.dir ? f.slice(u.dir.length + 1) : f)) add(f, 'app', 'convention');
  }
  return entries;
}
