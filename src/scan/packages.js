/** Installed packages: who uses them, who only lists them, and which ones do the same job. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { push } from '../util.js';

/** Packages people install side by side without noticing. */
const SAME_JOB = {
  dates: ['moment', 'moment-timezone', 'dayjs', 'date-fns', 'luxon', '@js-joda/core', '@internationalized/date', 'temporal-polyfill'],
  http: ['axios', 'ky', 'got', 'node-fetch', 'superagent', 'ofetch', 'request', 'cross-fetch', 'isomorphic-fetch', 'needle', 'wretch'],
  helpers: ['lodash', 'lodash-es', 'underscore', 'ramda', 'remeda', 'radash', 'rambda', 'es-toolkit'],
  state: ['@reduxjs/toolkit', 'redux', 'zustand', 'jotai', 'recoil', 'mobx', 'valtio', 'effector', 'xstate', 'pinia', 'vuex', '@ngrx/store', '@ngxs/store'],
  data: ['@tanstack/react-query', '@tanstack/vue-query', 'react-query', 'swr', '@apollo/client', 'urql', '@urql/core', 'relay-runtime'],
  forms: ['formik', 'react-hook-form', '@tanstack/react-form', 'final-form', 'react-final-form', 'vee-validate', '@vuelidate/core', '@formkit/vue'],
  validation: ['zod', 'yup', 'joi', 'valibot', 'superstruct', 'class-validator', 'io-ts', 'arktype', 'typebox', '@sinclair/typebox'],
  classes: ['classnames', 'clsx', 'classcat'],
  css: ['styled-components', '@emotion/styled', '@linaria/react', '@stitches/react', '@vanilla-extract/css', 'styled-jsx'],
  icons: ['lucide-react', 'lucide-vue-next', 'react-icons', '@heroicons/react', '@heroicons/vue', '@tabler/icons-react', '@fortawesome/react-fontawesome', '@fortawesome/vue-fontawesome', '@phosphor-icons/react', 'phosphor-react', '@mui/icons-material', '@ant-design/icons', 'feather-icons', '@iconify/react', '@iconify/vue', '@mdi/font', 'react-feather', 'iconsax-react'],
  charts: ['recharts', 'chart.js', 'react-chartjs-2', 'echarts', 'echarts-for-react', 'highcharts', 'apexcharts', 'react-apexcharts', 'vue3-apexcharts', 'victory', '@nivo/core', 'plotly.js', 'd3', 'lightweight-charts'],
  ids: ['uuid', 'nanoid', 'cuid', '@paralleldrive/cuid2', 'ulid', 'shortid'],
  toasts: ['react-toastify', 'react-hot-toast', 'sonner', 'notistack', 'vue-toastification', 'vue-sonner', 'react-toast-notifications'],
  motion: ['framer-motion', 'motion', 'gsap', 'react-spring', '@react-spring/web', 'animejs', 'aos', '@formkit/auto-animate', 'lottie-react'],
  carousel: ['swiper', 'embla-carousel-react', 'react-slick', 'slick-carousel', 'keen-slider', 'splide', '@splidejs/react-splide', 'vue3-carousel'],
  ui: ['@mui/material', '@material-ui/core', 'antd', '@chakra-ui/react', '@mantine/core', 'react-bootstrap', 'primereact', 'primevue', 'element-plus', 'vuetify', 'quasar', 'naive-ui', 'ant-design-vue', '@headlessui/react', '@nextui-org/react', '@heroui/react', '@angular/material', 'ng-zorro-antd'],
  drag: ['react-dnd', '@dnd-kit/core', 'react-beautiful-dnd', '@hello-pangea/dnd', 'sortablejs', 'react-sortablejs', 'vuedraggable'],
  tables: ['@tanstack/react-table', 'react-table', 'ag-grid-react', 'ag-grid-community', 'react-data-grid', '@mui/x-data-grid', 'handsontable'],
  datepicker: ['react-datepicker', 'react-day-picker', 'flatpickr', 'react-flatpickr', 'react-date-range', 'vue-datepicker-next', '@vuepic/vue-datepicker', 'react-multi-date-picker'],
  select: ['react-select', 'downshift', 'cmdk', 'vue-select', 'vue-multiselect', '@vueform/multiselect'],
  dialogs: ['sweetalert2', 'sweetalert', 'react-modal', 'sweetalert2-react-content'],
  i18n: ['i18next', 'react-intl', '@lingui/core', 'vue-i18n', 'next-intl', 'next-translate', 'laravel-vue-i18n'],
  editor: ['@tiptap/core', '@tiptap/react', 'quill', 'react-quill', 'slate', 'draft-js', 'lexical', '@ckeditor/ckeditor5-react', 'tinymce', '@tinymce/tinymce-react'],
  maps: ['leaflet', 'react-leaflet', 'mapbox-gl', 'maplibre-gl', '@react-google-maps/api', '@vis.gl/react-google-maps', 'ol'],
  excel: ['xlsx', 'exceljs', 'xlsx-js-style', 'node-xlsx'],
  pdf: ['jspdf', 'pdfmake', '@react-pdf/renderer', 'pdf-lib', 'html2pdf.js', 'pdfkit', 'barryvdh/laravel-dompdf', 'mpdf/mpdf', 'barryvdh/laravel-snappy', 'spatie/laravel-pdf', 'spatie/browsershot', 'carlos-meneses/laravel-mpdf'],
  tests: ['jest', 'vitest', 'mocha', 'jasmine', 'ava', 'phpunit/phpunit', 'pestphp/pest'],
  logs: ['winston', 'pino', 'bunyan', 'log4js', 'loglevel', 'consola'],
  orm: ['typeorm', 'prisma', '@prisma/client', 'sequelize', 'drizzle-orm', 'mikro-orm', '@mikro-orm/core', 'mongoose', 'objection'],
};
// Halves of one thing, not rivals.
const PAIRS = [['moment', 'moment-timezone'], ['@reduxjs/toolkit', 'redux'], ['chart.js', 'react-chartjs-2'], ['echarts', 'echarts-for-react'], ['apexcharts', 'react-apexcharts'], ['apexcharts', 'vue3-apexcharts'], ['prisma', '@prisma/client'], ['mikro-orm', '@mikro-orm/core'], ['react-slick', 'slick-carousel'], ['splide', '@splidejs/react-splide'], ['quill', 'react-quill'], ['leaflet', 'react-leaflet'], ['tinymce', '@tinymce/tinymce-react'], ['sortablejs', 'react-sortablejs'], ['sortablejs', 'vuedraggable'], ['flatpickr', 'react-flatpickr'], ['ag-grid-react', 'ag-grid-community'], ['@tiptap/core', '@tiptap/react'], ['phpunit/phpunit', 'pestphp/pest'], ['sweetalert2', 'sweetalert2-react-content'], ['urql', '@urql/core'], ['final-form', 'react-final-form'], ['class-validator', 'typeorm'], ['@mui/material', '@mui/icons-material'], ['swiper', 'splide']];

// Tools are run, not imported.
const TOOLS = /^(typescript|tslib|eslint|prettier|husky|lint-staged|rimraf|concurrently|cross-env|nodemon|ts-node|tsx|nx|lerna|turbo|vite|vitest|jest|webpack(-cli)?|rollup|postcss|autoprefixer|tailwindcss|sass|sass-embedded|less|stylelint|zone\.js|react-dom|react|vue|svelte|electron|electron-builder|cypress|playwright|knip|depcheck|npm-run-all2?|only-allow|patch-package|core-js|regenerator-runtime|jsdom|happy-dom|source-map-support|pg|mysql2?|sqlite3|better-sqlite3|redis|reflect-metadata|sharp|encoding|bufferutil|pinst|is-ci|dotenv-cli|terser|esbuild|swc|graphql|expo|react-native|next|nuxt|gh-pages|serve|http-server|vercel|netlify-cli|wrangler|prisma|tsup|unbuild|tsc-alias|tsconfig-paths|laravel-vite-plugin|laravel-mix|resolve-url-loader|vue-template-compiler|@vue\/compiler-sfc|pestphp\/pest|phpunit\/phpunit|mockery\/mockery|fakerphp\/faker|nunomaduro\/collision|@angular\/(cli|compiler|compiler-cli|language-service|animations|platform-browser-dynamic)|laravel\/(framework|tinker|sail|pint|telescope|horizon|boost|pail))$|(^|\/)(eslint|babel|prettier|stylelint|postcss|rollup|webpack|vite|jest|karma|swc|commitlint|semantic-release|changesets|storybook|nx|tsconfig|parcel|metro|ts-jest)([-/]|$)|^@(babel|swc|nx|nrwl|storybook|commitlint|semantic-release|changesets|angular-devkit|schematics|typescript-eslint|esbuild|rollup|tailwindcss|vitejs|eslint|graphql-codegen|parcel|expo|react-native|types|nuxt|nuxtjs|microsoft)\//;

const PLATFORM = /^(php|ext-|lib-|composer-)/;

export async function readPackages({ root, files, code, units, unitOf, external, status, isTest, composer }) {
  const used = new Map(); // manager:name -> { files:Set, units:Set, prod }
  const byUnit = new Map();
  for (const x of external) {
    const key = `${x.php ? 'composer' : 'npm'}:${x.p}`;
    const u = used.get(key) || used.set(key, { files: new Map(), names: new Map(), live: 0, tests: 0 }).get(key);
    if (!u.files.has(x.f)) { u.files.set(x.f, x.l); if (status[x.f] === 'live') u.live++; else if (isTest(x.f) || status[x.f] === 'test') u.tests++; }
    for (const n of x.n) if (n && n !== 'default') u.names.set(n, (u.names.get(n) || 0) + 1);
    push(byUnit, unitOf(code[x.f]), key);
  }
  const unitUses = new Map([...byUnit].map(([k, v]) => [k, new Set(v)]));

  // Anything written in config, scripts or CI may be how a tool is switched on.
  const conf = files.filter((f) => /(^|\/)(\.?[\w.-]*(rc|config|conf|setup|preset)[\w.-]*\.(js|cjs|mjs|ts|mts|json|ya?ml)|\.[\w-]+rc|project\.json|angular\.json|nx\.json|app\.json|components\.json|tsconfig[\w.-]*\.json|Dockerfile[\w.-]*|Makefile)$|(^|\/)(\.github|\.storybook|\.husky)\//.test(f));
  let text = '';
  for (const f of conf) { const t = await fs.readFile(path.join(root, f), 'utf8').catch(() => ''); if (t.length < 300_000) text += `\n${t}`; }
  for (const u of units) if (u.pkg) { const { dependencies, devDependencies, peerDependencies, optionalDependencies, ...rest } = u.pkg; void dependencies; void devDependencies; void peerDependencies; void optionalDependencies; text += JSON.stringify(rest); }
  for (const u of units) if (u.composer) text += JSON.stringify([u.composer.scripts, u.composer.extra]);
  const css = files.filter((f) => /\.(css|scss|sass|less|html)$/.test(f)).slice(0, 4000);
  for (const f of css) { const t = await fs.readFile(path.join(root, f), 'utf8').catch(() => ''); for (const m of t.matchAll(/@(?:import|use|forward|plugin|config)[^;\n]*|node_modules\/[\w@./-]+/g)) text += `\n${m[0]}`; }
  const bare = (n) => n.replace(/^@[^/]+\//, '').replace(/^(eslint-(plugin|config)-|babel-(plugin|preset)-|prettier-plugin-)/, '');
  const written = (name) => text.includes(name) || (/(eslint|babel|prettier)-(plugin|config|preset)/.test(name) && text.includes(bare(name)));

  const all = new Map();
  const list = (u, manager, name, range, kind) => {
    const key = `${manager}:${name}`;
    const p = all.get(key) || all.set(key, { key, manager, name, in: [] }).get(key);
    p.in.push({ unit: u.dir, range, kind });
  };
  const own = new Set(units.map((u) => u.pkg?.name).filter(Boolean));
  for (const u of units) {
    for (const [kind, deps] of [['prod', u.pkg?.dependencies], ['dev', u.pkg?.devDependencies], ['optional', u.pkg?.optionalDependencies], ['peer', u.pkg?.peerDependencies]]) for (const [n, r] of Object.entries(deps || {})) if (!own.has(n)) list(u, 'npm', n, String(r), kind);
    for (const [kind, deps] of [['prod', u.composer?.require], ['dev', u.composer?.['require-dev']]]) for (const [n, r] of Object.entries(deps || {})) if (!PLATFORM.test(n)) list(u, 'composer', n, String(r), kind);
  }
  const peers = await readPeers(root, files, units, new Set([...all.values()].map((p) => p.name)));
  const listed = new Map(units.map((u) => [u.dir, new Set(Object.keys(u.deps))]));
  const packages = [];
  for (const p of all.values()) {
    const u = used.get(p.key), files1 = u ? [...u.files].map(([f, l]) => ({ f, l })) : [];
    const typesOf = p.name.startsWith('@types/') ? p.name.slice(7).replace('__', '/').replace(/^([^@][^/]*)\/(.+)$/, '@$1/$2') : null;
    const companion = typesOf && (used.has(`npm:${typesOf}`) || /^(node|jest|mocha|react|react-dom|google|chrome|web|webpack-env)/.test(typesOf) || written(typesOf));
    const auto = p.manager === 'composer' && composer.locked.get(p.name)?.auto;
    const lock = p.manager === 'composer' ? composer.locked.get(p.name) : null;
    const why = files1.length ? 'code' : companion ? 'types' : auto ? 'auto' : TOOLS.test(p.name) || (p.manager === 'composer' && (['phpstan-extension', 'metapackage', 'composer-plugin'].includes(lock?.type) || lock?.bin)) ? 'tool' : lock?.functions ? 'functions' : peers.has(p.key) ? 'peer' : lock?.suggested ? 'driver' : written(p.name) ? 'config' : null;
    const onlyPeer = p.in.every((x) => x.kind === 'peer');
    const known = p.manager === 'npm' || composer.locked.size > 0;
    packages.push({ ...p, files: files1.length, live: u?.live || 0, tests: u?.tests || 0, at: files1.slice(0, 400), names: u ? [...u.names].sort((a, b) => b[1] - a[1]).slice(0, 40) : [], why, state: files1.length ? (u.live ? 'used' : u.tests ? 'tests' : 'dead') : why ? 'indirect' : onlyPeer || !known ? 'peer' : 'unused', prod: p.in.some((x) => x.kind === 'prod'), versions: [...new Set(p.in.filter((x) => x.kind !== 'peer' && !/^(workspace:|catalog:|\*$|link:|file:)/.test(x.range)).map((x) => x.range))] });
  }
  packages.sort((a, b) => b.files - a.files || a.name.localeCompare(b.name));

  /* imported, but written in no manifest that covers the file */
  const ghosts = new Map();
  for (const x of external) {
    if (x.php || x.ty) continue;
    let ok = false;
    for (let d = unitOf(code[x.f]); ; d = d.includes('/') ? d.slice(0, d.lastIndexOf('/')) : '') { if (listed.get(d)?.has(x.p) || listed.get(d)?.has(`@types/${x.p.replace(/^@/, '').replace('/', '__')}`)) { ok = true; break; } if (d === '') break; }
    if (!ok && !own.has(x.p)) push(ghosts, x.p, { f: x.f, l: x.l });
  }
  const twins = [];
  for (const [job, names] of Object.entries(SAME_JOB)) {
    let have = names.filter((n) => used.get(`npm:${n}`)?.live || used.get(`composer:${n}`)?.live).map((n) => ({ name: n, files: (used.get(`npm:${n}`) || used.get(`composer:${n}`)).files.size, units: units.filter((u) => unitUses.get(u.dir)?.has(`npm:${n}`) || unitUses.get(u.dir)?.has(`composer:${n}`)).map((u) => u.dir) }));
    for (const [a, b] of PAIRS) if (have.some((x) => x.name === a) && have.some((x) => x.name === b)) have = have.filter((x) => x.name !== b);
    if (have.length > 1) twins.push({ job, list: have.sort((a, b) => b.files - a.files) });
  }
  return { packages, ghosts: [...ghosts].map(([name, at]) => ({ name, at: at.slice(0, 50), count: at.length })).sort((a, b) => b.count - a.count), twins };
}

/** Packages that another installed package asks to have next to it. */
async function readPeers(root, files, units, wanted) {
  const out = new Set(), note = (by, name) => { if (by !== name && wanted.has(by) && wanted.has(name)) out.add(`npm:${name}`); };
  for (const f of files.filter((x) => /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/.test(x)).slice(0, 10)) {
    const text = await fs.readFile(path.join(root, f), 'utf8').catch(() => '');
    if (f.endsWith('.json')) {
      try { for (const [at, p] of Object.entries(JSON.parse(text).packages || {})) for (const n of Object.keys(p.peerDependencies || {})) note(at.split('node_modules/').pop(), n); } catch { /* unreadable lock */ }
      continue;
    }
    let who = '', deep = -1;
    for (const line of text.split('\n')) {
      const pad = line.length - line.trimStart().length, t = line.trim();
      if (deep >= 0) { if (pad > deep) { note(who, t.split(':')[0].replace(/['"]/g, '')); continue; } deep = -1; }
      if (t === 'peerDependencies:') deep = pad; else if (t.endsWith(':') && pad <= 2) { const m = /^['"]?((?:@[^/'"]+\/)?[^@'"/\s]+)@/.exec(t); if (m) who = m[1]; }
    }
  }
  // An installed copy says the same when the lock file does not.
  await Promise.all([...wanted].flatMap((n) => [...new Set(['', ...units.filter((u) => u.all[n]).map((u) => u.dir)])].slice(0, 4).map(async (d) => {
    try { for (const x of Object.keys(JSON.parse(await fs.readFile(path.join(root, d, 'node_modules', n, 'package.json'), 'utf8')).peerDependencies || {})) note(n, x); } catch { /* not installed there */ }
  })));
  return out;
}
