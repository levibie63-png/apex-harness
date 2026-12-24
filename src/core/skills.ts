// Skills: folders with a SKILL.md that teach a brain how to do one kind of job. The same open format other assistants use.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Skill } from './types.ts';

export function readSkill(dir: string, id: string, from: Skill['from']): Skill | null {
  const path = join(dir, id, 'SKILL.md'); if (!existsSync(path) || statSync(path).size > 400_000) return null;
  const head = readFileSync(path, 'utf8').slice(0, 6000), m = head.match(/^---\r?\n([\s\S]*?)\r?\n---/); if (!m) return null;
  const get = (k: string) => { const x = m[1].match(new RegExp(`^${k}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, 'm')); return x ? x[1].replace(/^[>|][+-]?\s*/, '').replace(/\s*\r?\n\s+/g, ' ').trim().replace(/^["']|["']$/g, '') : ''; };
  const description = get('description').slice(0, 500); return description ? { id: `${from}:${id}`, name: get('name') || id, description, path, from } : null;
}
export function findSkills(home: string, cwd: string | undefined, shared: boolean): Skill[] {
  const places: [string, Skill['from']][] = [[join(home, 'skills'), 'apex']];
  if (cwd) places.push([join(cwd, '.apex', 'skills'), 'project'], [join(cwd, '.claude', 'skills'), 'project'], [join(cwd, '.agents', 'skills'), 'project']);
  if (shared) places.push([join(homedir(), '.claude', 'skills'), 'shared'], [join(homedir(), '.codex', 'skills'), 'shared'], [join(homedir(), '.agents', 'skills'), 'shared']);
  const out = new Map<string, Skill>();
  for (const [dir, from] of places) { let names: string[] = []; try { names = readdirSync(dir); } catch { continue; } for (const n of names) try { const s = readSkill(dir, n, from); if (s && !out.has(s.name)) out.set(s.name, s); } catch { /* unreadable */ } }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}
