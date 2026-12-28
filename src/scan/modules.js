/** Cut a unit into the modules a person would name: src/features/auth, not src and not every file. */
import { baseOf, dirOf, join, push } from '../util.js';

const CONTAINER = new Set(['src', 'app', 'apps', 'lib', 'libs', 'packages', 'source', 'client', 'server', 'resources', 'js', 'ts', 'assets', 'features', 'feature', 'modules', 'module', 'domains', 'domain', 'pages', 'views', 'screens', 'containers', 'sections', 'components', 'engine', 'core', 'core-modules', 'metadata-modules', 'shared', 'common', 'Http', 'Modules', 'Domain', 'Domains', 'frontend', 'backend', 'web', 'main']);
const SMALL = 12;

/**
 * Keys: `u:<dir>` a whole unit, `d:<dir>` a folder with everything below it, `l:<dir>` only the files directly in a folder.
 * @returns {{ list: {key, unit}[], of: string[] }} the modules, and the module of every file
 */
export function findModules(code, units, unitOf) {
  const of = new Array(code.length), list = [];
  const mine = new Map();
  code.forEach((f, i) => push(mine, unitOf(f), i));
  for (const u of units) {
    const files = mine.get(u.dir);
    if (!files) continue;
    if (files.length <= SMALL && units.length > 1) { list.push({ key: `u:${u.dir}`, unit: u.dir }); for (const i of files) of[i] = `u:${u.dir}`; continue; }
    const cut = (dir, ids, open) => {
      const sub = new Map(), loose = [];
      for (const i of ids) { const rest = dir ? code[i].slice(dir.length + 1) : code[i], s = rest.indexOf('/'); if (s < 0) loose.push(i); else push(sub, rest.slice(0, s), i); }
      const only = sub.size === 1 && loose.length <= 3;
      if (!open && !only) { list.push({ key: `d:${dir}`, unit: u.dir }); for (const i of ids) of[i] = `d:${dir}`; return; }
      if (loose.length) { list.push({ key: `l:${dir}`, unit: u.dir }); for (const i of loose) of[i] = `l:${dir}`; }
      for (const [name, inner] of sub) { const d = join(dir, name); cut(d, inner, CONTAINER.has(name) && inner.length > SMALL); }
    };
    cut(u.dir, files, true);
  }
  return { list, of };
}

export const nameOf = (key, units) => {
  const dir = key.slice(2);
  if (key[0] === 'u') return units.get(dir)?.label || baseOf(dir) || '/';
  return dir ? baseOf(dir) : '/';
};
export const homeOf = (key) => dirOf(key.slice(2));
