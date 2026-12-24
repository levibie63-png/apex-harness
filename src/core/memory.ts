// Long-term memory. The ranking (rarity-weighted words plus recency) is ported from ApexSkydive's SemanticMemorySkill.
import { randomUUID } from 'node:crypto';
import { readJson, writeJson } from './store.ts';
import type { Memory } from './types.ts';

const STOP = new Set('the a an and or of to in on for is are was be it this that with my me i you your what how do does can el la los las un una y o de en por para es son que con mi me tu su como se lo'.split(' '));
export const words = (s: string) => (s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[\p{L}\p{N}_]{2,}/gu) ?? []).filter(w => !STOP.has(w));
const SECRET = /\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|AIza[\w-]{30,}|xox[abpr]-[\w-]{10,}|AKIA[A-Z0-9]{16}|nvapi-[\w-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY)|\b(password|contraseña|passcode|api[ _-]?key|secret|token)\b\s*(is|es|=|:)\s*\S+/i;

export class MemoryStore {
  private items: Memory[]; private file: string;
  constructor(file: string) { this.file = file; this.items = readJson<Memory[]>(file, []); }
  list() { return [...this.items].sort((a, b) => b.at - a.at); }
  add(text: string, project?: string): Memory {
    text = text.trim().slice(0, 1000);
    if (!text) throw new Error('Nothing to save.');
    if (SECRET.test(text)) throw new Error('This looks like a password or key, so it was not saved.');
    const same = this.items.find(m => m.text.toLowerCase() === text.toLowerCase() && m.project === project); if (same) return same;
    const m = { id: randomUUID(), text, project, at: Date.now() }; this.items.push(m); this.save(); return m;
  }
  remove(id: string) { this.items = this.items.filter(m => m.id !== id); this.save(); }
  recall(query: string, project?: string, limit = 5): Memory[] {
    const q = new Set(words(query)); if (!q.size) return [];
    const pool = this.items.filter(m => !m.project || m.project === project), docs = pool.map(m => words(m.text)), df = new Map<string, number>();
    for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
    return pool.map((m, i) => {
      let s = 0; for (const w of q) { const n = docs[i].filter(x => x === w).length; if (n) s += n / docs[i].length * (Math.log((pool.length + 1) / (df.get(w)! + 1)) + 1); }
      return { m, s: s && s * (1 + 0.2 * Math.exp(-(Date.now() - m.at) / 2.6e9)) };
    }).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, limit).map(x => x.m);
  }
  private save() { writeJson(this.file, this.items); }
}
