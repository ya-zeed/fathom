/** List the project's own files: what git would track, minus installed packages and build output. */
import fs from 'node:fs/promises';
import path from 'node:path';
import ignore from 'ignore';

const NEVER = new Set(['node_modules', 'bower_components', '.git', '.next', '.nuxt', '.output', '.svelte-kit', '.turbo', '.cache', '.yarn', '.pnpm-store', '.vercel', '.angular', '.expo', '.nx', '.idea', '.gradle', 'Pods']);
const BUILT = new Set(['dist', 'build', 'out', 'coverage', 'target']);
const HIDDEN_OK = new Set(['.storybook', '.github', '.vitepress', '.husky', '.vuepress']);
export const CODE = /\.(tsx?|mts|cts|jsx?|mjs|cjs|vue|svelte|astro|php)$/;
const MAX_FILES = 250_000;

export async function walk(root) {
  const files = [];
  const limit = { free: 24, wait: [] };
  const read = async (dir) => {
    if (limit.free > 0) limit.free--; else await new Promise((go) => limit.wait.push(go));
    try { return await fs.readdir(dir, { withFileTypes: true }); } catch { return []; } finally { const next = limit.wait.shift(); if (next) next(); else limit.free++; }
  };
  const go = async (rel, rules) => {
    const entries = await read(path.join(root, rel));
    const names = new Set(entries.map((e) => e.name));
    if (names.has('.gitignore')) {
      const text = await fs.readFile(path.join(root, rel, '.gitignore'), 'utf8').catch(() => '');
      rules = [...rules, { at: rel, ig: ignore().add(text) }];
    }
    const ignored = (p, dir) => {
      for (let i = rules.length - 1; i >= 0; i--) {
        const { at, ig } = rules[i], r = ig.test((at ? p.slice(at.length + 1) : p) + (dir ? '/' : ''));
        if (r.ignored) return true;
        if (r.unignored) return false;
      }
      return false;
    };
    const dirs = [];
    for (const e of entries) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      // Symlinks are not followed, so nothing outside the project is ever read.
      if (e.isDirectory()) {
        if (NEVER.has(e.name) || (e.name.startsWith('.') && !HIDDEN_OK.has(e.name))) continue;
        if (e.name === 'vendor' && names.has('composer.json')) continue;
        if (BUILT.has(e.name) && !rules.length) continue;
        if (!ignored(p, true)) dirs.push(p);
      } else if (e.isFile() && !ignored(p, false)) {
        if (files.length >= MAX_FILES) throw Object.assign(new Error('too-many-files'), { status: 400, code: 'too-many-files' });
        files.push(p);
      }
    }
    await Promise.all(dirs.map((d) => go(d, rules)));
  };
  await go('', []);
  files.sort();
  // Lets others tell a file that is missing from one that is made by a build and kept out of git.
  const top = await fs.readFile(path.join(root, '.gitignore'), 'utf8').then((t) => ignore().add(t), () => null);
  Object.defineProperty(files, 'ignored', { value: (p) => Boolean(top && p && !p.startsWith('.') && !p.startsWith('/') && top.ignores(p)) });
  return files;
}
