// Talking to ApexSkydive 1.5 through its own local link: one line of JSON each way, with the token it leaves in the user's folder.
import { connect } from 'node:net';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface SkydiveJob { id: string; kind?: string; title?: string; state?: string; detail?: string; folder?: string; result?: string }
export interface SkydiveState { version: string; mode?: string; status?: string; busy?: boolean; task?: any; asks?: { id: string; summary: string; detail?: string }[]; can_answer?: boolean; said?: { n: number; kind: string; text: string; task_id?: string }[]; jobs?: SkydiveJob[] }

export class Skydive {
  dir: string;
  constructor(dir = join(process.env.FREEFALL_HOME || join(homedir(), '.freefall'))) { this.dir = dir; }
  private doors() { try { return readdirSync(this.dir).filter(f => /^control-\d+\.json$/.test(f)).map(f => join(this.dir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs); } catch { return []; } }
  /** Undefined when ApexSkydive is not open. */
  async ask(op: string, args: object = {}, timeout = 15_000): Promise<any> {
    let doors = this.doors().flatMap(f => { try { return [JSON.parse(readFileSync(f, 'utf8')) as { port: number; token: string }]; } catch { return []; } });
    // Files of an app that was ended by force stay behind, and Windows takes 2 s to refuse each one: knock on all of them at once.
    if (doors.length) { const there = await Promise.all(doors.map(d => isOpen(d.port))); doors = doors.filter((_, i) => there[i]); }
    for (const door of doors) {
      let line: string; try { line = await exchange(door.port, JSON.stringify({ op, token: door.token, ...args }) + '\n', timeout); } catch { continue; }
      const r = JSON.parse(line); if (r.offline) continue; if (r.error) throw new Error(String(r.error)); return r.value ?? null;
    }
    return undefined;
  }
  async state(since = 0): Promise<SkydiveState | null> { try { return await this.ask('link', { since }, 2500) ?? null; } catch { return null; } }
  /** Give it a task and wait until it is finished, needs the user, or `signal` stops it. */
  async run(text: string, signal: AbortSignal, note: (t: string) => void = () => {}): Promise<string> {
    const t = await this.ask('run_task', { text }); if (t === undefined) throw new Error('ApexSkydive is not open. Ask the user to start it.');
    const began = Date.now(), asked = new Set<string>(); let since = 0, last = '';
    for (;;) {
      if (signal.aborted) { await this.ask('stop').catch(() => {}); return 'Stopped.'; }
      const s = await this.state(since); if (!s) return 'ApexSkydive closed before it finished.';
      for (const x of s.said ?? []) { since = Math.max(since, x.n); if (!x.task_id || x.task_id === t.task_id) last = x.text; }
      for (const a of s.asks ?? []) if (!asked.has(a.id)) { asked.add(a.id); note(`ApexSkydive is asking: ${a.summary}`); }
      const now = await this.ask('task_status', { id: t.task_id }).catch(() => null);
      if (now?.outcome) { const job = s.jobs?.find(j => /^(waiting|working|checking|queued)$/.test(j.state ?? '')); return `${{ completed: 'Done', needs_input: 'It has a question for the user', stopped: 'Stopped' }[now.outcome as string] ?? now.outcome}. ${last || now.title || text}${job ? ` (a longer job is running: ${job.title})` : ''}`; }
      if (Date.now() - began > 30 * 60_000) return `Still working after 30 minutes. Last news: ${last || 'none'}`;
      await new Promise(r => setTimeout(r, 700));
    }
  }
}
function isOpen(port: number): Promise<boolean> {
  return new Promise(ok => { const c = connect(port, '127.0.0.1'), end = (r: boolean) => { clearTimeout(t); c.destroy(); ok(r); }, t = setTimeout(() => end(false), 500); c.on('connect', () => end(true)); c.on('error', () => end(false)); });
}
function exchange(port: number, line: string, timeout: number): Promise<string> {
  return new Promise((ok, no) => {
    const c = connect(port, '127.0.0.1'); let got = ''; c.setTimeout(timeout, () => c.destroy(new Error('no answer')));
    c.on('connect', () => c.write(line)); c.on('data', d => { got += d; const i = got.indexOf('\n'); if (i >= 0) { ok(got.slice(0, i)); c.destroy(); } }); c.on('error', no); c.on('close', () => no(new Error('closed')));
  });
}
