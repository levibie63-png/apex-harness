import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Whole-file JSON with atomic replace, so a crash never leaves half a file. */
export function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  try { return JSON.parse(readFileSync(path, 'utf8')) as T; }
  catch { try { renameSync(path, `${path}.damaged-${Date.now()}`); } catch { /* leave it */ } return fallback; }
}
export function writeJson(path: string, value: unknown, mode?: number) { writeText(path, JSON.stringify(value, null, 2), mode); }
export function writeText(path: string, value: string, mode?: number) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`; writeFileSync(tmp, value, mode !== undefined ? { mode } : undefined);
  for (let i = 0; ; i++) try { renameSync(tmp, path); return; } catch (e) { if (i >= 5) { rmSync(tmp, { force: true }); throw e; } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); }
}
export const filesIn = (dir: string, ext: string) => existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith(ext)).map(f => join(dir, f)) : [];
export const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
