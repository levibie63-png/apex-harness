import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { Harness, type HarnessEvent, type Vault } from '../src/core/harness.ts'; import type { Codex } from '../src/core/engines/codex.ts';
export const tmp = (t: { after: (f: () => void) => void }, name = 'apex-') => { const d = mkdtempSync(join(tmpdir(), name)); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 5 })); return d; };
export async function serve(t: { after: (f: () => void) => void }, on: (body: any, req: IncomingMessage, res: ServerResponse) => void) {
  const s = createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => on(b ? JSON.parse(b) : null, q, r)); });
  await new Promise<void>(k => s.listen(0, '127.0.0.1', k)); t.after(() => { s.closeAllConnections(); s.close(); }); return `http://127.0.0.1:${(s.address() as any).port}`;
}
export const sse = (r: ServerResponse, events: unknown[]) => { r.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) r.write(`data: ${JSON.stringify(e)}\n\n`); r.end('data: [DONE]\n\n'); };
export function memoryVault(): Vault { const m = new Map<string, string>(); return { has: i => m.has(i), get: i => m.get(i), set: (i, k) => { m.set(i, k); }, clear: i => { m.delete(i); } }; }
export function makeHarness(t: { after: (f: () => void | Promise<void>) => void }, home: string, codex?: Codex) {
  const events: HarnessEvent[] = []; let onAsk: (a: any) => any = () => ({ allow: true });
  const h = new Harness({ home, vault: memoryVault(), codex, emit: e => { events.push(e); if (e.type === 'ask') setImmediate(() => h.answer(e.ask.id, onAsk(e.ask))); } });
  t.after(() => h.close()); return { h, events, onAsk: (f: (a: any) => any) => { onAsk = f; } };
}
export const say = (h: Harness, id: string) => h.get(id).messages.at(-1)!.parts.filter(p => p.type === 'text').map(p => p.text).join('');
