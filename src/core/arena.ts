// Live Bake-Off Arena: creates isolated workspace copies for competing models, diffs their outputs,
// detects previewable files, and safely applies the winning model's changes back to the real project.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { makeDiff } from './diff.ts';
import { inside, isSecretFile } from './policy.ts';
import type { FileDiff } from './types.ts';

const SKIP = new Set(['node_modules', '.git', '.next', '.venv', 'venv', '__pycache__', 'target', 'bin', 'obj', '.cache', 'release', 'coverage', 'Library', 'Temp', 'Intermediate', 'DerivedDataCache', 'Saved']);
const LIMITS = { files: 4000, file: 8_000_000, total: 120_000_000 };
const slash = (p: string) => p.replace(/\\/g, '/');

export interface TreeSnap {
  files: Record<string, { hash: string; size: number }>;
}

/** Snapshot all non-secret, non-heavy regular files in a directory (never follows symlinks). */
export function snapshotTree(root: string): TreeSnap {
  const files: Record<string, { hash: string; size: number }> = {};
  let count = 0, total = 0;
  const walk = (dir: string) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) walk(full);
        continue;
      }
      if (!e.isFile() || isSecretFile(full)) continue;
      let size = 0;
      try { size = statSync(full).size; } catch { continue; }
      if (size > LIMITS.file) continue;
      if (++count > LIMITS.files || (total += size) > LIMITS.total) {
        throw new Error('This folder is too large for an isolated Bake-Off copy (limit: 4,000 files or 120 MB excluding node_modules and .git).');
      }
      const data = readFileSync(full);
      const hash = createHash('sha1').update(data).digest('hex');
      files[slash(relative(root, full))] = { hash, size };
    }
  };
  walk(root);
  return { files };
}

/** Copy a project into an isolated sandbox directory, excluding secrets, symlinks, and heavy folders. */
export function cloneWorkspace(sourceCwd: string, sandboxDir: string): TreeSnap {
  mkdirSync(sandboxDir, { recursive: true });
  const snap = snapshotTree(sourceCwd);
  for (const rel of Object.keys(snap.files)) {
    const src = resolve(sourceCwd, rel), dst = resolve(sandboxDir, rel);
    if (!inside(sourceCwd, src) || !inside(sandboxDir, dst) || isSecretFile(src)) continue;
    mkdirSync(dirname(dst), { recursive: true });
    writeFileSync(dst, readFileSync(src));
  }
  return snap;
}

/** Compute diffs and line stats between a baseline snapshot and a competitor's sandbox folder. */
export function diffSandbox(base: TreeSnap, sourceCwd: string, sandboxDir: string): {
  changes: { path: string; how: 'added' | 'changed' | 'deleted' }[];
  diffs: FileDiff[];
  added: number;
  removed: number;
} {
  const after = snapshotTree(sandboxDir);
  const paths = [...new Set([...Object.keys(base.files), ...Object.keys(after.files)])].sort();
  const changes: { path: string; how: 'added' | 'changed' | 'deleted' }[] = [];
  const diffs: FileDiff[] = [];
  let added = 0, removed = 0;

  const readText = (p: string): string | null => {
    try {
      const b = readFileSync(p);
      return b.subarray(0, 4000).includes(0) ? null : b.toString('utf8');
    } catch { return null; }
  };

  for (const rel of paths) {
    const a = base.files[rel]?.hash, b = after.files[rel]?.hash;
    if (a === b) continue;
    const how: 'added' | 'changed' | 'deleted' = !a ? 'added' : !b ? 'deleted' : 'changed';
    changes.push({ path: rel, how });
    const oldText = a ? readText(resolve(sourceCwd, rel)) : '';
    const newText = b ? readText(resolve(sandboxDir, rel)) : '';
    if (oldText !== null && newText !== null && diffs.length < 40) {
      const d = makeDiff(rel, oldText, newText);
      diffs.push(d);
      added += d.added;
      removed += d.removed;
    }
  }
  return { changes, diffs, added, removed };
}

/** Safely apply only the files added/changed/deleted in the winning sandbox back to sourceCwd. */
export function applyWinner(sourceCwd: string, base: TreeSnap, sandboxDir: string): {
  applied: number;
  changes: { path: string; how: 'added' | 'changed' | 'deleted' }[];
} {
  const after = snapshotTree(sandboxDir);
  const paths = [...new Set([...Object.keys(base.files), ...Object.keys(after.files)])].sort();
  const changes: { path: string; how: 'added' | 'changed' | 'deleted' }[] = [];
  let applied = 0;

  for (const rel of paths) {
    const a = base.files[rel]?.hash, b = after.files[rel]?.hash;
    if (a === b) continue;
    const target = resolve(sourceCwd, rel), src = resolve(sandboxDir, rel);
    if (!inside(sourceCwd, target) || !inside(sandboxDir, src) || isSecretFile(target)) continue;
    if (b) {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, readFileSync(src));
      changes.push({ path: rel, how: a ? 'changed' : 'added' });
    } else {
      if (existsSync(target)) rmSync(target, { force: true });
      changes.push({ path: rel, how: 'deleted' });
    }
    applied++;
  }
  return { applied, changes };
}

/** Pick the best previewable entry file inside a sandbox (prefers index.html). */
export function detectPreviewFile(dir: string): string | null {
  try {
    const snap = snapshotTree(dir);
    const files = Object.keys(snap.files);
    return files.find(f => f.toLowerCase() === 'index.html')
      ?? files.find(f => /\/index\.html$/i.test(f))
      ?? files.find(f => /\.html?$/i.test(f))
      ?? files.find(f => /\.(svg|png)$/i.test(f))
      ?? null;
  } catch { return null; }
}
