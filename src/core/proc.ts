// Finding and talking to command-line programs, without ever going through a shell.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { EngineError } from './types.ts';

const win = process.platform === 'win32';
const home = homedir();
const extraDirs = [
  join(home, '.local', 'bin'), join(home, '.opencode', 'bin'), join(home, '.bun', 'bin'), join(home, '.cargo', 'bin'),
  ...(win ? [
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'OpenAI', 'Codex', 'bin'), join(process.env.LOCALAPPDATA ?? '', 'agy', 'bin'),
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama'), join(process.env.APPDATA ?? '', 'npm'),
  ] : ['/usr/local/bin', '/opt/homebrew/bin']),
];

/** Full argv prefix for a program, or null. npm's .cmd shims are unwrapped to `node script.js` so no arguments ever pass through cmd.exe. */
export function findProgram(name: string): string[] | null {
  if (/[\\/]/.test(name)) return existsSync(name) ? unwrap(name) : null;
  const dirs = [...(process.env.PATH ?? process.env.Path ?? '').split(delimiter), ...extraDirs].filter(Boolean);
  for (const ext of win ? ['.exe', '.cmd'] : ['']) for (const d of dirs) {
    const p = join(d, name + ext);
    if (existsSync(p)) { const u = unwrap(p); if (u) return u; }
  }
  return null;
}
function unwrap(path: string): string[] | null {
  if (!/\.(cmd|bat)$/i.test(path)) return [path];
  const m = readFileSync(path, 'utf8').match(/"%(?:~dp0|dp0%)\\?([^"]+?\.(?:c|m)?js)"/i);
  const node = m && findProgram('node');
  return m && node ? [...node, join(dirname(path), m[1])] : null;
}

/** The parent environment minus anything that could silently swap a plan for metered API billing or a proxy. */
export function cleanEnv(strip: RegExp, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (strip.test(k)) delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  return { ...env, ...extra };
}
export const SECRET_ENV = /(api_?key|token|secret|password|credential)/i;

export function killTree(p: ChildProcess) {
  if (p.exitCode !== null || !p.pid) return;
  if (win) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); else p.kill('SIGTERM');
}

/** A child process that exchanges one JSON object per line. */
export class LineProc {
  proc: ChildProcess; stderr = ''; closed = false;
  onMessage: (m: any) => void = () => {}; onExit: (code: number | null) => void = () => {};
  constructor(argv: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv }) {
    this.proc = spawn(argv[0], argv.slice(1), { cwd: opts.cwd, env: opts.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    createInterface({ input: this.proc.stdout!, crlfDelay: Infinity }).on('line', l => {
      if (!l.trim().startsWith('{')) return;
      let m; try { m = JSON.parse(l); } catch { return; }
      this.onMessage(m);
    });
    this.proc.stderr!.on('data', d => { this.stderr = (this.stderr + d).slice(-8000); });
    this.proc.stdin!.on('error', () => {});
    const end = (code: number | null) => { if (!this.closed) { this.closed = true; this.onExit(code); } };
    this.proc.on('error', e => { this.stderr += String(e); end(-1); });
    this.proc.on('close', end);
  }
  send(o: unknown) { if (!this.closed) this.proc.stdin!.write(JSON.stringify(o) + '\n'); }
  kill() { killTree(this.proc); }
}

/** JSON-RPC over a LineProc: used by Codex, ACP agents and MCP servers. */
export class Rpc {
  line: LineProc; private next = 1; private waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  private tag: object;
  onRequest: (method: string, params: any) => Promise<unknown> = async m => { throw new Error(`Unsupported: ${m}`); };
  onNotify: (method: string, params: any) => void = () => {};
  onClose: () => void = () => {};
  constructor(argv: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; jsonrpc?: boolean }) {
    this.tag = opts.jsonrpc === false ? {} : { jsonrpc: '2.0' };
    this.line = new LineProc(argv, opts);
    this.line.onMessage = m => this.receive(m);
    this.line.onExit = () => {
      const e = new EngineError('other', `The program closed unexpectedly. ${lastLine(this.line.stderr)}`.trim());
      for (const w of this.waiting.values()) w.no(e);
      this.waiting.clear(); this.onClose();
    };
  }
  get alive() { return !this.line.closed; }
  private receive(m: any) {
    if (m.method && m.id != null) {
      this.onRequest(m.method, m.params ?? {}).then(
        result => this.line.send({ ...this.tag, id: m.id, result }),
        e => this.line.send({ ...this.tag, id: m.id, error: { code: -32601, message: String(e?.message ?? e) } }));
    } else if (m.method) this.onNotify(m.method, m.params ?? {});
    else if (this.waiting.has(m.id)) {
      const w = this.waiting.get(m.id)!; this.waiting.delete(m.id);
      if (m.error) w.no(Object.assign(new Error(m.error.message ?? 'Request failed'), { rpc: m.error })); else w.ok(m.result);
    }
  }
  request<T = any>(method: string, params: unknown, timeoutMs = 0): Promise<T> {
    if (!this.alive) return Promise.reject(new EngineError('other', 'The program is not running.'));
    const id = this.next++;
    return new Promise<T>((ok, no) => {
      const t = timeoutMs ? setTimeout(() => { this.waiting.delete(id); no(new EngineError('other', `No answer to ${method} after ${timeoutMs / 1000}s.`)); }, timeoutMs) : undefined;
      this.waiting.set(id, { ok: v => { clearTimeout(t); ok(v); }, no: e => { clearTimeout(t); no(e); } });
      this.line.send({ ...this.tag, id, method, params });
    });
  }
  notify(method: string, params?: unknown) { this.line.send({ ...this.tag, method, ...(params === undefined ? {} : { params }) }); }
  close() { this.line.kill(); }
}
export const lastLine = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '').trim().split(/\r?\n/).filter(Boolean).at(-1)?.slice(0, 300) ?? '';

/** Run a program to completion with capped output. */
export function run(argv: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number; signal?: AbortSignal; input?: string; cap?: number }): Promise<{ code: number | null; out: string; timedOut: boolean }> {
  return new Promise(done => {
    const cap = opts.cap ?? 30_000; let out = '', cut = false, timedOut = false;
    const p = spawn(argv[0], argv.slice(1), { cwd: opts.cwd, env: opts.env, windowsHide: true });
    const add = (d: Buffer) => { if (out.length < cap) out += d.toString('utf8'); else cut = true; };
    p.stdout.on('data', add); p.stderr.on('data', add); p.stdin.on('error', () => {}); p.stdin.end(opts.input ?? '');
    const stop = () => killTree(p);
    const t = setTimeout(() => { timedOut = true; stop(); }, opts.timeoutMs ?? 120_000);
    opts.signal?.addEventListener('abort', stop, { once: true });
    const end = (code: number | null, extra = '') => { clearTimeout(t); opts.signal?.removeEventListener('abort', stop); done({ code, out: (out.slice(0, cap) + (cut || out.length > cap ? '\n… output cut' : '') + extra), timedOut }); };
    p.on('error', e => end(-1, String(e.message))); p.on('close', c => end(c));
  });
}
