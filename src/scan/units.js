/** The parts a project is made of: apps, libraries and packages, each with its own manifest. */
import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';
import { readJsonc } from './js.js';
import { CODE } from './walk.js';
import { baseOf, dirOf, join } from '../util.js';

const FIXTURE = /(^|\/)(__fixtures__|fixtures|testdata|__testdata__|stubs)(\/|$)/;

export async function readUnits(root, files) {
  const json = async (f) => { try { return readJsonc(await fs.readFile(path.join(root, f), 'utf8')) || {}; } catch { return {}; } };
  const dirs = new Map(); // dir -> { pkg, nx, composer }
  const at = (d) => dirs.get(d) || dirs.set(d, {}).get(d);
  await Promise.all(files.map(async (f) => {
    const b = baseOf(f), d = dirOf(f);
    if (FIXTURE.test(d)) return;
    if (b === 'package.json') { const p = await json(f); if (p.name || p.dependencies || p.scripts || d === '') at(d).pkg = p; }
    else if (b === 'project.json') { const p = await json(f); if (p.targets || p.projectType || p.sourceRoot || p.name) at(d).nx = p; }
    else if (b === 'composer.json') at(d).composer = await json(f);
    else if (b === 'module.json' && files.includes(join(d, 'composer.json'))) at(d).module = await json(f);
  }));
  // angular.json lists projects that have no manifest of their own.
  for (const f of files.filter((x) => /(^|\/)angular\.json$/.test(x))) {
    const a = await json(f);
    for (const [name, p] of Object.entries(a.projects || {})) if (p?.root) at(join(dirOf(f), p.root.replace(/\/$/, ''))).nx ||= { ...p, name };
  }
  if (!dirs.has('')) at('');

  const sorted = [...dirs.keys()].sort((a, b) => b.length - a.length);
  const cache = new Map();
  const unitDir = (dir) => {
    if (cache.has(dir)) return cache.get(dir);
    const r = dirs.has(dir) ? dir : dir === '' ? '' : unitDir(dirOf(dir));
    cache.set(dir, r);
    return r;
  };
  const count = new Map(sorted.map((d) => [d, 0]));
  for (const f of files) if (CODE.test(f)) count.set(unitDir(dirOf(f)), count.get(unitDir(dirOf(f))) + 1);
  const units = [];
  for (const [dir, m] of dirs) {
    const deps = { ...m.pkg?.dependencies, ...m.pkg?.devDependencies, ...m.pkg?.peerDependencies, ...m.pkg?.optionalDependencies };
    const name = m.pkg?.name || m.nx?.name || m.composer?.name || m.module?.name || (dir ? baseOf(dir) : null);
    units.push({ dir, name, label: m.nx?.name && m.nx.name !== '.' ? m.nx.name : name, pkg: m.pkg, nx: m.nx, composer: m.composer, deps, count: count.get(dir) });
  }
  units.sort((a, b) => a.dir.localeCompare(b.dir));
  const rootUnit = units.find((u) => u.dir === '');
  for (const u of units) { u.type = typeOf(u, files); u.all = { ...rootUnit?.deps, ...u.deps }; }
  return { units, unitOf: (file) => unitDir(dirOf(file)), workspaces: await workspaceGlobs(root, files, rootUnit) };
}

const APP_DEPS = ['next', 'nuxt', 'expo', 'react-scripts', '@nestjs/core', 'electron', 'gatsby', '@remix-run/node', '@react-router/dev', '@sveltejs/kit', 'astro', '@angular/platform-browser'];
function typeOf(u, files) {
  if (/(^|[-/])e2e(-tests?|-testing)?$/.test(u.dir)) return 'e2e';
  if (u.nx?.projectType) return u.nx.projectType === 'application' ? 'app' : 'lib';
  if (u.composer?.type === 'project' || files.includes(join(u.dir, 'artisan'))) return 'app';
  if (files.includes(join(u.dir, 'index.html')) || /(^|\/)(apps?|applications)\//.test(`${u.dir}/`)) return 'app';
  const p = u.pkg;
  if (p) {
    if (/(^|\/)(libs?|packages)\//.test(`${u.dir}/`) && (p.main || p.exports || p.module) && !APP_DEPS.some((d) => p.dependencies?.[d])) return 'lib';
    if (APP_DEPS.some((d) => p.dependencies?.[d]) || p.scripts?.start || p.scripts?.dev || p.scripts?.serve) return 'app';
  }
  return u.dir === '' ? 'app' : 'lib';
}

async function workspaceGlobs(root, files, rootUnit) {
  if (files.includes('pnpm-workspace.yaml')) { try { return YAML.parse(await fs.readFile(path.join(root, 'pnpm-workspace.yaml'), 'utf8'))?.packages || []; } catch { return []; } }
  const w = rootUnit?.pkg?.workspaces;
  return Array.isArray(w) ? w : w?.packages || [];
}
