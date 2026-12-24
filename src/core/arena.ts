// Live Bake-Off Arena: creates isolated workspace copies for competing models, diffs their outputs,
// detects previewable files, and safely applies the winning model's changes back to the real project.
// Note: workspace copies isolate files on disk; they are NOT OS/container process sandboxes.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { makeDiff } from './diff.ts';
import { inside, isSecretFile } from './policy.ts';
import { realPath } from './tools/toolbox.ts';
import type { FileDiff } from './types.ts';

export const ARENA_SKIP = new Set(['node_modules', '.git', '.next', '.venv', 'venv', '__pycache__', 'target', 'bin', 'obj', '.cache', 'release', 'coverage', 'Library', 'Temp', 'Intermediate', 'DerivedDataCache', 'Saved']);
export const ARENA_LIMITS = { files: 4000, file: 8_000_000, total: 120_000_000 };
const slash = (p: string) => p.replace(/\\/g, '/');

export interface TreeSnap {
  files: Record<string, { hash: string; size: number }>;
  skippedLarge?: { path: string; size: number }[];
  skippedSecrets?: number;
  skippedSymlinks?: number;
}

function hashFile(full: string): string | null {
  try {
    const st = lstatSync(full);
    if (!st.isFile() || st.isSymbolicLink()) return null;
    return createHash('sha1').update(readFileSync(full)).digest('hex');
  } catch { return null; }
}

/** Snapshot all non-secret, non-heavy regular files in a directory (never follows symlinks). */
export function snapshotTree(root: string): TreeSnap {
  const realRoot = realPath(root, '.');
  const files: Record<string, { hash: string; size: number }> = {};
  const skippedLarge: { path: string; size: number }[] = [];
  let count = 0, total = 0, skippedSecrets = 0, skippedSymlinks = 0;

  const walk = (dir: string) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isSymbolicLink()) { skippedSymlinks++; continue; }
      if (e.isDirectory()) {
        if (!ARENA_SKIP.has(e.name)) walk(full);
        continue;
      }
      if (!e.isFile()) continue;
      if (isSecretFile(full)) { skippedSecrets++; continue; }
      // Belt-and-suspenders: ensure the entry resolves inside root and is not a link.
      try {
        const ls = lstatSync(full);
        if (ls.isSymbolicLink() || !ls.isFile()) { skippedSymlinks++; continue; }
      } catch { continue; }
      if (!inside(realRoot, realPath(root, relative(root, full)))) { skippedSymlinks++; continue; }

      let size = 0;
      try { size = statSync(full).size; } catch { continue; }
      const rel = slash(relative(root, full));
      if (size > ARENA_LIMITS.file) {
        if (skippedLarge.length < 50) skippedLarge.push({ path: rel, size });
        continue;
      }
      if (++count > ARENA_LIMITS.files || (total += size) > ARENA_LIMITS.total) {
        throw new Error(
          `This folder is too large for isolated Bake-Off workspace copies (limit: ${ARENA_LIMITS.files.toLocaleString()} files or ${Math.round(ARENA_LIMITS.total / 1_000_000)} MB excluding node_modules, .git, and build caches). For large asset projects (like Unreal or Blender), pick a smaller subfolder or use a regular session.`,
        );
      }
      const data = readFileSync(full);
      const hash = createHash('sha1').update(data).digest('hex');
      files[rel] = { hash, size };
    }
  };
  walk(root);
  return { files, skippedLarge, skippedSecrets, skippedSymlinks };
}

/** Copy a project into an isolated sandbox directory, excluding secrets, symlinks, and heavy folders. */
export function cloneWorkspace(sourceCwd: string, sandboxDir: string): TreeSnap {
  const realSrcRoot = realPath(sourceCwd, '.');
  mkdirSync(sandboxDir, { recursive: true });
  const realDstRoot = realPath(sandboxDir, '.');
  const snap = snapshotTree(sourceCwd);
  for (const rel of Object.keys(snap.files)) {
    const src = resolve(sourceCwd, rel), dst = resolve(sandboxDir, rel);
    if (!inside(realSrcRoot, realPath(sourceCwd, rel)) || !inside(realDstRoot, realPath(sandboxDir, rel)) || isSecretFile(src)) continue;
    try {
      const ls = lstatSync(src);
      if (ls.isSymbolicLink() || !ls.isFile()) continue;
    } catch { continue; }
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
  deletions: string[];
  skippedLarge: { path: string; size: number }[];
} {
  const after = snapshotTree(sandboxDir);
  const paths = [...new Set([...Object.keys(base.files), ...Object.keys(after.files)])].sort();
  const changes: { path: string; how: 'added' | 'changed' | 'deleted' }[] = [];
  const deletions: string[] = [];
  const diffs: FileDiff[] = [];
  let added = 0, removed = 0;

  const readText = (p: string): string | null => {
    try {
      const ls = lstatSync(p);
      if (!ls.isFile() || ls.isSymbolicLink()) return null;
      const b = readFileSync(p);
      return b.subarray(0, 4000).includes(0) ? null : b.toString('utf8');
    } catch { return null; }
  };

  for (const rel of paths) {
    const a = base.files[rel]?.hash, b = after.files[rel]?.hash;
    if (a === b) continue;
    const how: 'added' | 'changed' | 'deleted' = !a ? 'added' : !b ? 'deleted' : 'changed';
    changes.push({ path: rel, how });
    if (how === 'deleted') deletions.push(rel);
    const oldText = a ? readText(resolve(sourceCwd, rel)) : '';
    const newText = b ? readText(resolve(sandboxDir, rel)) : '';
    if (oldText !== null && newText !== null && diffs.length < 40) {
      const d = makeDiff(rel, oldText, newText);
      diffs.push(d);
      added += d.added;
      removed += d.removed;
    }
  }
  return { changes, diffs, added, removed, deletions, skippedLarge: after.skippedLarge ?? [] };
}

export interface ApplyResult {
  applied: number;
  changes: { path: string; how: 'added' | 'changed' | 'deleted' }[];
  conflicts: string[];
  deletions: string[];
  needsConfirm?: boolean;
}

export interface ApplyPlan {
  steps: { rel: string; how: 'added' | 'changed' | 'deleted'; target: string; src: string }[];
  conflicts: string[];
  deletions: string[];
}

/** Read-only pre-flight inspection: computes exact file operations, concurrent user conflicts, and deletions. */
export function planWinner(sourceCwd: string, base: TreeSnap, sandboxDir: string): ApplyPlan {
  const realSrcRoot = realPath(sourceCwd, '.');
  const realBoxRoot = realPath(sandboxDir, '.');
  const after = snapshotTree(sandboxDir);
  const paths = [...new Set([...Object.keys(base.files), ...Object.keys(after.files)])].sort();

  const steps: ApplyPlan['steps'] = [];
  const conflicts: string[] = [];
  const deletions: string[] = [];

  for (const rel of paths) {
    const baseHash = base.files[rel]?.hash, nextHash = after.files[rel]?.hash;
    if (baseHash === nextHash) continue;
    const target = resolve(sourceCwd, rel), src = resolve(sandboxDir, rel);
    // Reject path traversal, secret files, or symlinks escaping either root.
    if (!inside(realSrcRoot, realPath(sourceCwd, rel)) || !inside(realBoxRoot, realPath(sandboxDir, rel)) || isSecretFile(target)) continue;
    if (existsSync(target)) {
      try { if (lstatSync(target).isSymbolicLink()) continue; } catch { continue; }
    }
    if (nextHash && existsSync(src)) {
      try { if (lstatSync(src).isSymbolicLink()) continue; } catch { continue; }
    }

    // Detect concurrent user modifications in sourceCwd since baseline was taken.
    const liveHash = existsSync(target) ? hashFile(target) : null;
    if (nextHash) {
      // AI added or changed `rel`. Conflict if live file differs from both baseline and target result.
      if (baseHash) {
        if (liveHash !== baseHash && liveHash !== nextHash) conflicts.push(rel);
      } else if (liveHash !== null && liveHash !== nextHash) {
        conflicts.push(rel);
      }
      steps.push({ rel, how: baseHash ? 'changed' : 'added', target, src });
    } else {
      // AI deleted `rel`. Conflict if live file was edited after baseline.
      if (liveHash !== null && liveHash !== baseHash) conflicts.push(rel);
      if (existsSync(target)) deletions.push(rel);
      steps.push({ rel, how: 'deleted', target, src });
    }
  }
  return { steps, conflicts, deletions };
}

/**
 * Safely apply only the files added/changed/deleted in the winning sandbox back to sourceCwd.
 * Checks live disk hashes before writing so concurrent user edits are never overwritten silently,
 * and flags file deletions so the caller can require explicit user approval when force is false.
 */
export function applyWinner(sourceCwd: string, base: TreeSnap, sandboxDir: string, force = false): ApplyResult {
  const { steps, conflicts, deletions } = planWinner(sourceCwd, base, sandboxDir);

  if (!force && (conflicts.length > 0 || deletions.length > 0)) {
    return { applied: 0, changes: [], conflicts, deletions, needsConfirm: true };
  }

  const changes: { path: string; how: 'added' | 'changed' | 'deleted' }[] = [];
  let applied = 0;
  for (const step of steps) {
    if (step.how === 'deleted') {
      if (existsSync(step.target)) rmSync(step.target, { force: true });
      changes.push({ path: step.rel, how: 'deleted' });
    } else {
      mkdirSync(dirname(step.target), { recursive: true });
      writeFileSync(step.target, readFileSync(step.src));
      changes.push({ path: step.rel, how: step.how });
    }
    applied++;
  }
  return { applied, changes, conflicts: [], deletions, needsConfirm: false };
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
