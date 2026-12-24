// A copy of the project before and after each reply, so any reply's file changes can be taken back, whichever brain made them.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { inside, isSecretFile } from './policy.ts';
import { readJson, writeJson } from './store.ts';

type Entry = [hash: string, size: number, mtime: number];
interface Snap { id: string; cwd: string; files: Record<string, Entry> }
export interface Change { path: string; how: 'added' | 'changed' | 'deleted' }
const SKIP = new Set(['node_modules', '.git', '.next', '.venv', 'venv', '__pycache__', 'target', 'bin', 'obj', '.cache', 'release', 'coverage', 'Library', 'Temp', 'Intermediate', 'DerivedDataCache', 'Saved']);
/** Past these sizes a copy before every reply would cost more than it is worth. */
export const LIMITS = { files: 6000, file: 8_000_000, total: 150_000_000 };
const slash = (p: string) => p.replace(/\\/g, '/');

export class Checkpoints {
  private last = new Map<string, Snap>(); private n = 0; private dir: string;
  constructor(dir: string) { this.dir = dir; }
  private at(session: string, ...p: string[]) { return join(this.dir, session, ...p); }

  /** Null when the folder is too large to copy. */
  async take(session: string, cwd: string): Promise<Snap | null> {
    const found: { rel: string; full: string; size: number; mtime: number }[] = []; let total = 0;
    const walk = async (d: string): Promise<boolean> => {
      let list; try { list = await readdir(d, { withFileTypes: true }); } catch { return true; }
      for (const e of list) {
        const full = join(d, e.name);
        if (e.isDirectory()) { if (!SKIP.has(e.name) && !await walk(full)) return false; continue; }
        if (!e.isFile() || isSecretFile(full)) continue; // links are not followed, keys are not copied
        try { const s = await stat(full); if (s.size > LIMITS.file) continue; found.push({ rel: slash(relative(cwd, full)), full, size: s.size, mtime: s.mtimeMs }); total += s.size; } catch { continue; }
        if (found.length > LIMITS.files || total > LIMITS.total) return false;
      }
      return true;
    };
    if (!await walk(cwd)) return null;
    const old = this.last.get(session), files: Record<string, Entry> = {}, blobs = this.at(session, 'blobs'); mkdirSync(blobs, { recursive: true });
    for (let i = 0; i < found.length; i += 24) await Promise.all(found.slice(i, i + 24).map(async f => {
      const o = old?.cwd === cwd ? old.files[f.rel] : undefined; if (o && o[1] === f.size && o[2] === f.mtime) { files[f.rel] = o; return; }
      try { const b = await readFile(f.full), hash = createHash('sha1').update(b).digest('hex'); if (!existsSync(join(blobs, hash))) await writeFile(join(blobs, hash), b); files[f.rel] = [hash, f.size, f.mtime]; } catch { /* gone or locked: leave it out */ }
    }));
    const snap = { id: `${Date.now().toString(36)}-${++this.n}`, cwd, files }; this.last.set(session, snap); return snap;
  }
  keep(session: string, ...snaps: Snap[]) { for (const s of snaps) writeJson(this.at(session, `${s.id}.json`), s); }
  private load(session: string, id: string): Snap { const s = readJson<Snap | null>(this.at(session, `${id}.json`), null); if (!s) throw new Error('The saved copy of these files is gone, so this cannot be undone.'); return s; }
  static diff(a: Snap, b: Snap): Change[] {
    const out: Change[] = [];
    for (const p of new Set([...Object.keys(a.files), ...Object.keys(b.files)])) { const x = a.files[p]?.[0], y = b.files[p]?.[0]; if (x !== y) out.push({ path: p, how: !x ? 'added' : !y ? 'deleted' : 'changed' }); }
    return out.sort((x, y) => x.path.localeCompare(y.path));
  }
  changes(session: string, before: string, after: string) { return Checkpoints.diff(this.load(session, before), this.load(session, after)); }
  /** List relative file paths captured inside a saved checkpoint snapshot. */
  listSnap(session: string, snapId: string): string[] {
    return Object.keys(this.load(session, snapId).files).sort();
  }
  /** Read a single file directly from a saved checkpoint blob store without touching disk. */
  readSnapFile(session: string, snapId: string, relPath: string): { path: string; data: Buffer } | null {
    const snap = this.load(session, snapId);
    const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
    const candidates = clean ? [clean, `${clean}/index.html`] : ['index.html'];
    for (const key of candidates) {
      if (key.includes('..') || isSecretFile(key)) continue;
      const entry = snap.files[key];
      if (!entry) continue;
      const blob = this.at(session, 'blobs', entry[0]);
      if (existsSync(blob)) return { path: key, data: readFileSync(blob) };
    }
    return null;
  }
  /**
   * Put the files that differ between `from` and `to` back to how `to` had them.
   * Files edited since `from` was taken are reported first and only touched with `force`.
   */
  async restore(session: string, from: string, to: string, force = false): Promise<{ done: number; conflicts: string[] }> {
    const a = this.load(session, from), b = this.load(session, to), list = Checkpoints.diff(a, b), now = await this.take(session, a.cwd); if (!now) throw new Error('The project is now too large to undo this safely.');
    const conflicts = list.filter(c => now.files[c.path]?.[0] !== a.files[c.path]?.[0] && now.files[c.path]?.[0] !== b.files[c.path]?.[0]).map(c => c.path);
    if (conflicts.length && !force) return { done: 0, conflicts };
    let done = 0;
    for (const c of list) {
      const full = resolve(a.cwd, c.path), want = b.files[c.path]; if (!inside(a.cwd, full) || now.files[c.path]?.[0] === want?.[0]) continue;
      if (want) { await mkdir(dirname(full), { recursive: true }); await writeFile(full, await readFile(this.at(session, 'blobs', want[0]))); } else await rm(full, { force: true });
      done++;
    }
    return { done, conflicts: [] };
  }
  forget(session: string) { this.last.delete(session); rmSync(this.at(session), { recursive: true, force: true }); }
}
