// How much each brain was used, by day. Kept apart from threads, so deleting a thread does not change it.
import { existsSync } from 'node:fs';
import { readJson, writeJson } from './store.ts';
import type { Brain, Session, Usage as Tokens } from './types.ts';

export interface Row { day: string; provider: string; model: string; turns: number; input: number; output: number; cached: number; ms: number }
const dayOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export class Usage {
  private rows: Row[]; private file: string;
  constructor(file: string, old: Iterable<Session>) {
    this.file = file; const fresh = !existsSync(file); this.rows = readJson<Row[]>(file, []);
    if (fresh) { for (const s of old) for (const m of s.messages) if (m.brain && m.usage) this.count(m.brain, m.usage, m.ms ?? 0, m.at); if (this.rows.length) writeJson(file, this.rows); }
  }
  private count(b: Brain, u: Tokens, ms: number, at: number) { const day = dayOf(at); let r = this.rows.find(x => x.day === day && x.provider === b.provider && x.model === b.model); if (!r) this.rows.push(r = { day, provider: b.provider, model: b.model, turns: 0, input: 0, output: 0, cached: 0, ms: 0 }); r.turns++; r.input += u.input; r.output += u.output; r.cached += u.cached ?? 0; r.ms += ms; }
  add(b: Brain, u: Tokens, ms = 0, at = Date.now()) { this.count(b, u, ms, at); writeJson(this.file, this.rows); }
  since(days: number, now = Date.now()): Row[] { const from = dayOf(now - (days - 1) * 86_400_000); return this.rows.filter(r => r.day >= from).sort((a, b) => a.day.localeCompare(b.day)); }
}
