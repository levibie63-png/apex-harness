import type { FileDiff } from './types.ts';

/** A compact unified-style line diff with three lines of context. */
export function makeDiff(path: string, before: string, after: string): FileDiff {
  const split = (t: string) => t === '' ? [] : t.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n'), a = split(before), b = split(after);
  let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0; while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const x = a.slice(s, a.length - e), y = b.slice(s, b.length - e);
  const mid: string[] = [];
  if (x.length * y.length > 4_000_000) mid.push(...x.map(l => '-' + l), ...y.map(l => '+' + l));
  else {
    const w = y.length + 1, t = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--)
      t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { mid.push(' ' + x[i]); i++; j++; }
      else if (i < x.length && (j >= y.length || t[(i + 1) * w + j] >= t[i * w + j + 1])) mid.push('-' + x[i++]);
      else mid.push('+' + y[j++]);
    }
  }
  const lines = [...a.slice(Math.max(0, s - 3), s).map(l => ' ' + l), ...mid, ...a.slice(a.length - e, a.length - e + 3).map(l => ' ' + l)];
  return { path, diff: mid.length ? `@@ line ${s + 1} @@\n${lines.join('\n')}` : '', ...count(mid) };
}
const count = (l: string[]) => ({ added: l.filter(x => x[0] === '+').length, removed: l.filter(x => x[0] === '-').length });
export function fromUnified(path: string, diff: string): FileDiff {
  return { path, diff, ...count(diff.split('\n').filter(l => !/^(\+\+\+|---)( |$)/.test(l))) };
}
