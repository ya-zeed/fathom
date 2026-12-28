/** Which Composer package a PHP class comes from, read from composer.lock. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { dirOf } from '../util.js';

export async function readComposer(root, files) {
  const prefixes = [], locked = new Map(), hints = new Set(), short = new Map(), classes = new Map();
  for (const f of files.filter((x) => /(^|\/)composer\.lock$/.test(x))) {
    try {
      const lock = JSON.parse(await fs.readFile(path.join(root, f), 'utf8'));
      for (const p of [...(lock.packages || []), ...(lock['packages-dev'] || [])]) {
        locked.set(p.name, { version: p.version, type: p.type, unit: dirOf(f), auto: Boolean(p.extra?.laravel?.providers || p.extra?.laravel?.aliases), bin: Boolean(p.bin?.length), functions: Boolean(p.autoload?.files?.length && !p.autoload['psr-4'] && !p.autoload['psr-0']) });
        for (const s of Object.keys(p.suggest || {})) hints.add(s);
        short.set(p.name.split('/')[1].toLowerCase().replace(/[^a-z0-9]/g, ''), p.name);
        for (const k of ['psr-4', 'psr-0']) for (const ns of Object.keys(p.autoload?.[k] || {})) if (ns) prefixes.push([ns.toLowerCase(), p.name]);
      }
    } catch { /* unreadable lock */ }
  }
  for (const s of hints) if (locked.has(s)) locked.get(s).suggested = true;
  // Older packages have classes without a namespace; an installed vendor folder lists them all.
  for (const f of files.filter((x) => /(^|\/)composer\.json$/.test(x)).slice(0, 10)) {
    const map = await fs.readFile(path.join(root, dirOf(f), 'vendor/composer/autoload_classmap.php'), 'utf8').catch(() => '');
    for (const m of map.matchAll(/'([^']+)' => \$vendorDir \. '\/([^/']+\/[^/']+)\//g)) classes.set(m[1].replaceAll('\\\\', '\\').toLowerCase(), m[2]);
  }
  prefixes.sort((a, b) => b[0].length - a[0].length);
  const memo = new Map();
  return {
    locked,
    packageOf(fq) {
      const low = fq.toLowerCase();
      if (!memo.has(low)) memo.set(low, prefixes.find(([ns]) => low.startsWith(ns))?.[1] || classes.get(low) || (low.includes('\\') ? null : short.get(low)) || null);
      return memo.get(low);
    },
  };
}
