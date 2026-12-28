/** The projects the user gave access to, and the folder browser they pick them from. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { fail, sha, writeJson } from './util.js';

const FILE = path.join(config.dataDir, 'projects.json');
const SKIP = new Set(['node_modules', 'vendor', 'Library', 'AppData', 'dist', 'build', 'out', 'coverage', '$RECYCLE.BIN', 'System Volume Information']);
const MARKS = ['package.json', 'composer.json', 'nx.json', 'pnpm-workspace.yaml', 'angular.json', 'deno.json', 'artisan', '.git'];
const posix = (p) => p.split(path.sep).join('/');
const has = (p) => fs.access(p).then(() => true, () => false);
const json = (p) => fs.readFile(p, 'utf8').then(JSON.parse).catch(() => null);

let list = null; // paths relative to the folder we can see
async function load() {
  if (!list) {
    const saved = await fs.readFile(FILE, 'utf8').then(JSON.parse).catch(() => []);
    list = Array.isArray(saved) ? saved.filter((p) => typeof p === 'string') : [];
  }
  return list;
}

/** The path as it is on the user's computer, not inside the container. */
export function hostPath(rel) {
  const { hostRoot } = config;
  if (!hostRoot) return rel === '.' ? '/' : `/${rel}`;
  return rel === '.' ? hostRoot : `${hostRoot.replace(/\/$/, '')}/${rel}`;
}
const tilde = (p) => (config.hostHome && (p === config.hostHome || p.startsWith(`${config.hostHome}/`)) ? `~${p.slice(config.hostHome.length)}` : p);

/** Accepts what people paste: a full path on their computer, ~/code/app, quotes, or a path to a manifest. */
export function toRelative(input) {
  let p = String(input ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').replace(/\\/g, '/').replace(/\/(package|composer|nx)\.json$/, '');
  if (/^~(?=\/|$)/.test(p) && config.hostHome) p = config.hostHome + p.slice(1);
  if (/^([a-z]:)?\//i.test(p) && config.hostRoot) {
    // Windows drive letters and folder names are not case sensitive.
    const fold = (s) => (/^[a-z]:/i.test(s) ? s.toLowerCase() : s);
    const root = path.posix.normalize(config.hostRoot).replace(/\/$/, '');
    p = path.posix.normalize(p);
    if (fold(p) !== fold(root) && !fold(p).startsWith(`${fold(root)}/`)) throw fail(400, 'outside-root', root || '/');
    p = p.slice(root.length);
  }
  const rel = path.posix.normalize(p.replace(/^\/+/, '') || '.').replace(/\/$/, '');
  if (rel === '..' || rel.startsWith('../') || rel.includes('\0') || /^[a-z]:/i.test(rel)) throw fail(400, 'outside-root', hostPath('.'));
  return rel;
}

/** Turn a path into a real folder inside the one we can see; a symlink must not lead out of it. */
async function folder(rel) {
  try {
    const root = await fs.realpath(config.projectsDir);
    const dir = await fs.realpath(path.join(root, rel));
    if (dir !== root && !dir.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) throw fail(400, 'outside-root', hostPath('.'));
    if (!(await fs.stat(dir)).isDirectory()) throw fail(404, 'folder-not-found', hostPath(rel));
    return { root, dir, rel: posix(path.relative(root, dir)) || '.' };
  } catch (e) {
    if (e.status) throw e;
    const denied = e.code === 'EACCES' || e.code === 'EPERM';
    throw fail(denied ? 403 : 404, denied ? 'folder-no-access' : 'folder-not-found', hostPath(rel));
  }
}

const isProject = async (dir) => (await Promise.all(MARKS.map((m) => has(path.join(dir, m))))).some(Boolean);

async function describe(rel) {
  const dir = path.join(config.projectsDir, rel);
  const [pkg, php, there] = await Promise.all([json(path.join(dir, 'package.json')), json(path.join(dir, 'composer.json')), has(dir)]);
  const named = [php?.name, pkg?.name].find((n) => typeof n === 'string' && n && !/^(laravel\/laravel|html|root|workspace)$/.test(n));
  return { id: sha(rel).slice(0, 12), name: named || path.posix.basename(hostPath(rel)) || '/', path: rel, dir, full: hostPath(rel), short: tilde(hostPath(rel)), ...(there ? {} : { error: 'project-missing' }) };
}

export async function pickedProjects() {
  const all = await Promise.all((await load()).map(describe));
  return all.sort((a, b) => a.path.localeCompare(b.path));
}

export async function browse(input) {
  const { dir, rel } = await folder(toRelative(input));
  const added = new Set(await load());
  let entries;
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { throw fail(403, 'folder-no-access', hostPath(rel)); }
  // Hidden folders hold keys and settings, never projects, so they are not even listed.
  const names = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)).map((e) => e.name).sort((a, b) => a.localeCompare(b));
  const row = async (name, at, full) => ({ name, path: at, project: await isProject(full), added: added.has(at) });
  return {
    ...await row(path.basename(hostPath(rel)) || '/', rel, dir), full: hostPath(rel), short: tilde(hostPath(rel)),
    parent: rel === '.' ? null : path.posix.dirname(rel),
    folders: await Promise.all(names.map((n) => row(n, rel === '.' ? n : `${rel}/${n}`, path.join(dir, n)))),
  };
}

/** Add a folder as one project, or with `split` every project directly inside it. */
export async function addProjects(input, split = false) {
  const { rel } = await folder(toRelative(input));
  const want = split ? (await browse(rel)).folders.filter((f) => f.project).map((f) => f.path) : [rel];
  if (!want.length) throw fail(404, 'no-projects-here', hostPath(rel));
  // The whole home folder is not a project, and reading it would take forever.
  if (!split && hostPath(rel) === config.hostHome) throw fail(400, 'too-wide', hostPath(rel));
  const current = await load(), fresh = want.filter((p) => !current.includes(p));
  list = [...current, ...fresh];
  await writeJson(FILE, list);
  return { projects: (await Promise.all(want.map(describe))).map(({ id, name, path: at }) => ({ id, name, path: at })), fresh: fresh.length };
}

/** Forget a project. Its files are never touched. */
export async function removeProject(id) {
  const gone = (await pickedProjects()).find((p) => p.id === id);
  if (!gone) throw fail(404, 'project-not-found');
  list = (await load()).filter((p) => p !== gone.path);
  await writeJson(FILE, list);
}

/* What the user told us about a project: places that are used in a way no import shows. */
const keepFile = (id) => path.join(config.dataDir, 'keep', `${id}.json`);
export const readKeep = (id) => fs.readFile(keepFile(id), 'utf8').then(JSON.parse).then((k) => (Array.isArray(k) ? k.filter((x) => typeof x === 'string') : [])).catch(() => []);
export async function writeKeep(id, { add = [], remove = [] }) {
  const text = (l) => (Array.isArray(l) ? l : [l]).filter((x) => typeof x === 'string' && x.trim() && x.length < 400).map((x) => x.trim().replace(/^\.?\/+|\/+$/g, ''));
  const gone = new Set(text(remove)), next = [...new Set([...(await readKeep(id)).filter((k) => !gone.has(k)), ...text(add)])].slice(0, 500);
  await writeJson(keepFile(id), next);
  return next;
}

const sumFile = (id) => path.join(config.dataDir, 'last', `${id}.json`);
export const readLast = (id) => fs.readFile(sumFile(id), 'utf8').then(JSON.parse).catch(() => null);
export const writeLast = (id, value) => writeJson(sumFile(id), value);
