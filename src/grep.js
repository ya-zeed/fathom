/** Search the text of a project. Exists because opencode's own search would also print what is inside .env files. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { baseOf, under } from './util.js';

const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|icns|bmp|woff2?|ttf|otf|eot|mp[34]|m4a|wav|ogg|flac|webm|mov|pdf|zip|t?gz|br|7z|rar|jar|wasm|node|so|dll|dylib|exe|psd|sqlite3?|db|map)$/i;
/** Files that usually hold passwords and keys. The rules for opencode's `read` come from the same list. */
export const SECRET = ['.env', '.env.*', '.npmrc', 'auth.json', '*.pem', '*.key', '*.p12', '*.pfx'];
export const HARMLESS = ['.env.example', '.env.sample', '.env.template'];
const matcher = (l) => new RegExp(`^(${l.map((s) => s.replace(/[.]/g, '\\.').replace(/\*/g, '.*')).join('|')})$`, 'i');
const secret = matcher(SECRET), harmless = matcher(HARMLESS);
export const isSecret = (p) => secret.test(baseOf(p)) && !harmless.test(baseOf(p));

const BIG = 1_000_000, TIME = 20_000;

/** The text of a file, or nothing when it is too big, binary, a link or gone. */
function read(full) {
  let h;
  try {
    h = fs.openSync(full, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    if (fs.fstatSync(h).size > BIG) return '';
    const text = fs.readFileSync(h, 'utf8');
    return text.includes('\0') ? '' : text;
  } catch { return ''; } finally { if (h !== undefined) fs.closeSync(h); }
}

/** @returns {{ hits: {p,l,text}[], more: boolean, literal: boolean }} */
export async function grep(root, files, { pattern, folder = '', limit = 40 }) {
  let re, literal = false;
  try { re = new RegExp(pattern, 'i'); } catch { literal = true; re = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); }
  // A pattern can be written so that it never ends; run inside a context, it can be stopped. Starting a timer
  // costs more than searching one file, so files go in together.
  const box = vm.createContext({ re, files: null }), script = new vm.Script(`(() => { const all = files, r = re, out = [];
    for (let f = 0; f < all.length; f++) { const lines = all[f].text.split(/\\r?\\n/); for (let i = 0, n = 0; i < lines.length && n < 20; i++) { const l = lines[i].length > 2000 ? lines[i].slice(0, 2000) : lines[i]; if (r.test(l)) { n++; out.push({ p: all[f].p, l: i + 1, text: l.trim().slice(0, 200) }); } } }
    return out; })()`);
  const list = files.filter((f) => (!folder || f === folder || under(f, folder)) && !BINARY.test(f) && !isSecret(f)), hits = [], end = Date.now() + TIME;
  let more = false;
  for (let at = 0; at < list.length;) {
    if (hits.length >= limit || Date.now() > end) { more = true; break; }
    const batch = [];
    for (let size = 0; at < list.length && size < 4_000_000 && batch.length < 400;) { const p = list[at++], text = read(path.join(root, p)); if (text) { batch.push({ p, text }); size += text.length; } }
    box.files = batch;
    try { hits.push(...script.runInContext(box, { timeout: 2000 })); } catch (e) { if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw e; more = true; break; }
    await new Promise((r) => setImmediate(r)); // let other questions in between
  }
  hits.sort((a, b) => a.p.localeCompare(b.p) || a.l - b.l);
  return { hits: hits.slice(0, limit), more: more || hits.length > limit, literal };
}
