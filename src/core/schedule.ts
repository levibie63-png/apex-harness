// When automations run. Pure date arithmetic, in the computer's own time zone.
import type { When } from './types.ts';

export function nextRun(w: When, after: number, last?: number): number | undefined {
  if (w.kind === 'once') return last === undefined && w.at > after - 1 ? w.at : undefined;
  if (w.kind === 'every') { const gap = Math.max(5, Math.floor(w.minutes) || 60) * 60_000; return Math.max(after, (last ?? after) + gap); }
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(w.time); if (!m || !w.days.length) return undefined;
  for (let i = 0; i < 8; i++) { const d = new Date(after); d.setDate(d.getDate() + i); d.setHours(+m[1], +m[2], 0, 0); if (d.getTime() > after && w.days.includes(d.getDay())) return d.getTime(); }
  return undefined;
}
const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function sayWhen(w: When): string {
  if (w.kind === 'once') return `Once, ${new Date(w.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;
  if (w.kind === 'every') return w.minutes % 60 ? `Every ${w.minutes} minutes` : w.minutes === 60 ? 'Every hour' : `Every ${w.minutes / 60} hours`;
  const d = [...w.days].sort().join(); return `${d === '0,1,2,3,4,5,6' ? 'Every day' : d === '1,2,3,4,5' ? 'Weekdays' : d === '0,6' ? 'Weekends' : [...w.days].sort().map(x => DAY[x]).join(', ')} at ${w.time}`;
}
