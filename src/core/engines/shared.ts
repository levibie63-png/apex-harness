import { readFileSync } from 'node:fs';
import type { TurnError } from '../types.ts';

export const imageData = (path: string) => readFileSync(path).toString('base64');

/** Recognise "you ran out" messages from any provider and work out when it ends. */
export function limitFrom(text: string, now = Date.now()): TurnError | null {
  if (!/(usage|rate|weekly|session|quota|\d+-hour|hour|opus|sonnet)[\w\s-]{0,20}limit|limit (reached|exceeded)|quota (reached|exceeded|exhausted)|hit your[\w\s]*limit|resource_?exhausted|too many requests/i.test(text)) return null;
  return { code: 'limit', message: text.replace(/^[\s⚠️]+/u, '').trim().slice(0, 500), resetsAt: resetFrom(text, now) };
}
export function resetFrom(text: string, now = Date.now()): number | undefined {
  const rel = text.match(/(?:resets?|try again|available|retry)\s+(?:in|after)\s+((?:\d+(?:\.\d+)?\s*(?:d|h|m|s)[a-z]*[\s,]*)+)/i);
  if (rel) {
    let ms = 0; for (const [, n, u] of rel[1].matchAll(/(\d+(?:\.\d+)?)\s*(d|h|m|s)/gi)) ms += +n * { d: 864e5, h: 36e5, m: 6e4, s: 1e3 }[u.toLowerCase() as 'd']!;
    if (ms) return now + ms;
  }
  const abs = text.match(/(?:try again|resets?)\s+(?:at|on)?\s*([A-Z][a-z]{2} \d{1,2})(?:st|nd|rd|th)?,? (\d{4}),? (\d{1,2}:\d{2} [AP]M)/i);
  if (abs) { const t = Date.parse(`${abs[1]}, ${abs[2]} ${abs[3]}`); if (t > now) return t; }
  return undefined;
}
