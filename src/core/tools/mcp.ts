// A small Model Context Protocol client: local programs and web addresses.
import { cleanEnv, findProgram, Rpc, SECRET_ENV } from '../proc.ts';
import type { McpServer } from '../types.ts';

export interface McpTool { server: string; name: string; description: string; inputSchema: Record<string, unknown> }
const HELLO = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'APEX', version: '1.2.1' } };

class HttpMcp {
  private id = 1; private session?: string; private s: McpServer;
  constructor(s: McpServer) { this.s = s; }
  async request(method: string, params: unknown, timeout = 60_000): Promise<any> {
    const id = this.id++, res = await this.post({ jsonrpc: '2.0', id, method, params }, timeout);
    const type = res.headers.get('content-type') ?? '';
    const all = type.includes('event-stream') ? (await res.text()).split('\n').filter(l => l.startsWith('data:')).map(l => JSON.parse(l.slice(5))) : [await res.json()];
    const m = all.find(x => x.id === id); if (!m) throw new Error('No answer from the server.');
    if (m.error) throw new Error(m.error.message); return m.result;
  }
  async notify(method: string) { await this.post({ jsonrpc: '2.0', method }, 10_000); }
  private async post(body: object, timeout: number) {
    let target: URL;
    try { target = new URL(this.s.url!); } catch { throw new Error('Invalid MCP server address.'); }
    if (!/^https?:$/.test(target.protocol)) throw new Error('MCP server address must use http or https.');
    const res = await fetch(target.href, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout), body: JSON.stringify(body), headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(this.session && { 'mcp-session-id': this.session }), ...this.s.headers } });
    if (!res.ok) throw new Error(`The server answered ${res.status}.`);
    this.session = res.headers.get('mcp-session-id') ?? this.session; return res;
  }
  close() {}
}
type Link = { request(m: string, p: unknown, t?: number): Promise<any>; notify(m: string): unknown; close(): void };

export class McpHub {
  private links = new Map<string, Promise<{ link: Link; tools: McpTool[]; sig: string }>>();
  status = new Map<string, { ok: boolean; tools: number; error?: string }>();
  private connect(s: McpServer) {
    const sig = JSON.stringify(s), old = this.links.get(s.name);
    const make = async () => {
      let link: Link;
      if (s.url) link = new HttpMcp(s);
      else {
        const exe = findProgram(s.command ?? ''); if (!exe) throw new Error(`${s.command} was not found.`);
        const rpc = new Rpc([...exe, ...(s.args ?? [])], { env: cleanEnv(SECRET_ENV, s.env) }); rpc.onClose = () => this.links.delete(s.name); link = rpc;
      }
      try {
        await link.request('initialize', HELLO, 30_000); await link.notify('notifications/initialized');
        const { tools } = await link.request('tools/list', {}, 30_000);
        return { link, sig, tools: tools.map((t: any) => ({ server: s.name, name: t.name, description: t.description ?? '', inputSchema: t.inputSchema ?? { type: 'object' } })) };
      } catch (e) { link.close(); throw e; }
    };
    const p = old ? old.then(o => o.sig === sig ? o : (o.link.close(), make()), make) : make();
    this.links.set(s.name, p); p.catch(() => this.links.delete(s.name)); return p;
  }
  async tools(servers: McpServer[]): Promise<McpTool[]> {
    const got = await Promise.all(servers.map(async s => {
      try { const { tools } = await this.connect(s); this.status.set(s.name, { ok: true, tools: tools.length }); return tools; }
      catch (e: any) { this.status.set(s.name, { ok: false, tools: 0, error: e.message }); return []; }
    }));
    return got.flat();
  }
  async call(s: McpServer, name: string, args: unknown): Promise<{ text: string; error: boolean }> {
    const r = await (await this.connect(s)).link.request('tools/call', { name, arguments: args }, 300_000);
    return { error: !!r.isError, text: (r.content ?? []).map((c: any) => c.type === 'text' ? c.text : c.type === 'resource' ? c.resource?.text ?? '[resource]' : `[${c.type}]`).join('\n').slice(0, 30_000) };
  }
  close() { for (const p of this.links.values()) p.then(l => l.link.close(), () => {}); this.links.clear(); }
}
