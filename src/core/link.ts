// APEX Link: a door that only programs on this computer can use, and only with the token from the user's own folder.
//   /v1/…  lets local companion apps start work, follow it and pass on answers.
//   /mcp/… gives a plan's own program (Claude Code, Codex, Antigravity) APEX's extra tools during one turn.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { writeJson } from './store.ts';
import type { ToolBox } from './tools/toolbox.ts';
import type { McpServer, TurnRequest } from './types.ts';

export type Route = (body: any, url: URL) => unknown | Promise<unknown>;
export class LinkError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export class Link {
  private server?: Server; private port = 0; private token = randomBytes(24).toString('hex'); private turns = new Map<string, { box: ToolBox; r: TurnRequest }>(); private starting?: Promise<void>; private file: string; private version: string;
  /** Companion requests, by "GET /v1/state" style names. Null while the user has the link switched off. */
  routes: Record<string, Route> | null = null;
  constructor(file: string, version: string) { this.file = file; this.version = version; }

  private listen(): Promise<void> {
    return this.starting ??= new Promise((ok, no) => {
      const s = createServer((q, a) => { void this.serve(q, a).catch(e => { if (!a.headersSent) send(a, e instanceof LinkError ? e.status : 400, { error: e.message ?? String(e) }); else a.end(); }); });
      s.requestTimeout = 0; s.on('error', no); s.listen(0, '127.0.0.1', () => { this.server = s; this.port = (s.address() as { port: number }).port; s.unref(); ok(); });
    });
  }
  async open(routes: Record<string, Route>) { this.routes = routes; await this.listen(); writeJson(this.file, { url: `http://127.0.0.1:${this.port}`, token: this.token, version: this.version, pid: process.pid }, 0o600); }
  shut() { this.routes = null; rmSync(this.file, { force: true }); }
  close() { this.shut(); this.server?.closeAllConnections(); this.server?.close(); }
  get on() { return !!this.routes; }

  /** Offer APEX's tools to one turn of a plan's program. The address stops working when the turn ends. */
  async lend(box: ToolBox, r: TurnRequest): Promise<{ server: McpServer; end: () => void }> {
    await this.listen(); const key = randomBytes(18).toString('hex'); this.turns.set(key, { box, r });
    return { server: { name: 'apex', enabled: true, url: `http://127.0.0.1:${this.port}/mcp`, headers: { Authorization: `Bearer ${key}` } }, end: () => { this.turns.delete(key); } };
  }

  private async serve(q: IncomingMessage, a: ServerResponse) {
    // A web page can reach local ports, but it always sends an Origin and cannot fake the Host.
    if (q.headers.origin || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(q.headers.host ?? '')) throw new LinkError(403, 'Only programs on this computer may use this.');
    const url = new URL(q.url ?? '/', 'http://127.0.0.1'), key = (q.headers.authorization ?? '').replace(/^Bearer /, '');
    if (url.pathname === '/mcp') { const t = this.turns.get(key); if (!t) throw new LinkError(401, 'This turn is over.'); if (q.method !== 'POST') { a.writeHead(405).end(); return; } return this.mcp(t, await body(q), a); }
    if (!same(key, this.token)) throw new LinkError(401, 'Wrong or missing token.');
    if (!this.routes) throw new LinkError(403, 'The link is switched off in APEX.');
    const path = url.pathname.replace(/^(\/v1\/sessions\/)[\w-]+/, '$1:id'), f = this.routes[`${q.method} ${path}`]; if (!f) throw new LinkError(404, 'There is nothing at this address.');
    const id = url.pathname.match(/^\/v1\/sessions\/([\w-]+)/)?.[1]; send(a, 200, await f({ ...(q.method === 'POST' ? await body(q) : {}), ...(id && { id }) }, url) ?? { ok: true });
  }
  private async mcp(t: { box: ToolBox; r: TurnRequest }, m: any, a: ServerResponse) {
    if (m.id === undefined) { a.writeHead(202).end(); return; }
    const reply = (result: unknown) => ({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'initialize') return send(a, 200, reply({ protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'apex', version: this.version }, instructions: 'Extra abilities from the APEX app the user is working in.' }));
    if (m.method === 'ping') return send(a, 200, reply({}));
    if (m.method === 'tools/list') return send(a, 200, reply({ tools: t.box.specs().map(s => ({ name: s.name, description: s.description, inputSchema: s.parameters, annotations: { readOnlyHint: t.box.kind(s.name) === 'read' } })) }));
    if (m.method !== 'tools/call') return send(a, 200, { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Not supported.' } });
    // Some of these take minutes, so the answer is a stream that stays alive.
    a.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); a.write(': working\n\n'); const beat = setInterval(() => a.write(': working\n\n'), 10_000);
    try { const x = await t.box.call(String(m.params?.name), m.params?.arguments ?? {}, t.r); a.end(`event: message\ndata: ${JSON.stringify(reply({ content: [{ type: 'text', text: x.output }], isError: x.status !== 'done' }))}\n\n`); } finally { clearInterval(beat); }
  }
}
function send(a: ServerResponse, status: number, value: unknown) { const b = JSON.stringify(value); a.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); a.end(b); }
async function body(q: IncomingMessage): Promise<any> { const all: Buffer[] = []; let n = 0; for await (const d of q) { n += d.length; if (n > 30_000_000) throw new LinkError(413, 'That is too large.'); all.push(d as Buffer); } if (!n) return {}; try { return JSON.parse(Buffer.concat(all).toString('utf8')); } catch { throw new LinkError(400, 'That is not valid JSON.'); } }
