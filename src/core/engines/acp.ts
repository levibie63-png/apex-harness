// Any agent that speaks the Agent Client Protocol: Antigravity, Copilot, OpenCode, Cline and more.
import { basename } from 'node:path';
import { cleanEnv, findProgram, Rpc } from '../proc.ts';
import { fromUnified, makeDiff } from '../diff.ts';
import { imageData, limitFrom } from './shared.ts';
import { EngineError, type FileDiff, type Mode, type ModelInfo, type ToolKind, type ToolPart, type TurnRequest, type TurnResult } from '../types.ts';

interface Sess { cwd: string; models: ModelInfo[]; modes: { id: string; name: string }[]; config: any[]; model?: string; mode?: string }
interface Live { r: TurnRequest; tools: Map<string, ToolPart>; text: string }

export class Acp {
  private rpc?: Rpc; private starting?: Promise<Rpc>; private caps: any = {}; private sessions = new Map<string, Sess>(); private live = new Map<string, Live>();
  private command: string[];
  constructor(command: string[]) { this.command = command; }

  private start(): Promise<Rpc> {
    if (this.rpc?.alive) return Promise.resolve(this.rpc);
    return this.starting ??= (async () => {
      const exe = findProgram(this.command[0]);
      if (!exe) throw new EngineError('missing', `${basename(this.command[0])} is not installed.`);
      const rpc = new Rpc([...exe, ...this.command.slice(1)], { env: cleanEnv(/^(GEMINI_|GOOGLE_API|GOOGLE_GEMINI|ANTIGRAVITY_|CLAUDE|ANTHROPIC_)/i) });
      rpc.onNotify = (m, p) => { if (m === 'session/update') this.update(p.sessionId, p.update); };
      rpc.onRequest = (m, p) => this.asked(m, p); rpc.onClose = () => this.sessions.clear();
      const i = await rpc.request('initialize', { protocolVersion: 1, clientInfo: { name: 'apex-harness', title: 'APEX', version: '1.2.1' }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }, 45_000);
      this.caps = i.agentCapabilities ?? {}; return this.rpc = rpc;
    })().finally(() => { this.starting = undefined; });
  }
  private keep(id: string, cwd: string, x: any) {
    const s: Sess = {
      cwd, config: x?.configOptions ?? [], modes: x?.modes?.availableModes ?? [], mode: x?.modes?.currentModeId, model: x?.models?.currentModelId,
      models: (x?.models?.availableModels ?? x?.configOptions?.find((c: any) => c.category === 'model' || c.id === 'model')?.options?.flatMap((o: any) => o.options ?? [o]).map((o: any) => ({ modelId: o.value, name: o.name })) ?? []).map((m: any) => ({ id: m.modelId, name: m.name, isDefault: m.modelId === x?.models?.currentModelId })),
    };
    this.sessions.set(id, s); return s;
  }
  private async open(cwd: string, mcp: TurnRequest['mcp']): Promise<string> {
    const rpc = await this.start();
    const pairs = (o?: Record<string, string>) => Object.entries(o ?? {}).map(([name, value]) => ({ name, value }));
    try {
      const x = await rpc.request('session/new', { cwd, mcpServers: mcp.map(s => s.url ? { type: 'http', name: s.name, url: s.url, headers: pairs(s.headers) } : { name: s.name, command: s.command, args: s.args ?? [], env: pairs(s.env) }) }, 60_000);
      this.keep(x.sessionId, cwd, x); return x.sessionId;
    } catch (e: any) { if (e.rpc?.code === -32000 || /auth/i.test(e.message)) throw new EngineError('auth', `Sign in to ${basename(this.command[0])} first.`); throw e; }
  }
  /** Can this agent use tools offered at a web address? */
  async webTools() { try { await this.start(); return !!this.caps.mcpCapabilities?.http; } catch { return false; } }
  async models(cwd: string): Promise<ModelInfo[]> { return this.sessions.get(await this.open(cwd, []))!.models; }

  async run(r: TurnRequest): Promise<TurnResult> {
    const rpc = await this.start(); let id = r.resumeId, fresh = !id;
    if (id && this.sessions.get(id)?.cwd !== r.cwd) {
      if (this.caps.sessionCapabilities?.resume) try { this.keep(id, r.cwd, await rpc.request('session/resume', { sessionId: id, cwd: r.cwd, mcpServers: [] }, 45_000)); } catch { fresh = true; }
      else fresh = true;
    }
    if (fresh) id = await this.open(r.cwd, r.mcp);
    const s = this.sessions.get(id!)!;
    if (r.brain.model && r.brain.model !== s.model) { await this.setModel(rpc, id!, s, r.brain.model); s.model = r.brain.model; }
    const want = pickMode(s.modes, r.trusted ? r.mode : 'plan');
    if (want && want !== s.mode) { await rpc.request('session/set_mode', { sessionId: id, modeId: want }, 15_000); s.mode = want; }
    else if (!want && (!r.trusted || r.mode === 'plan')) throw new EngineError('other', 'This agent has no read-only mode, so it cannot be used in Plan mode or in a folder you have not trusted.');

    const live: Live = { r, tools: new Map(), text: '' }; this.live.set(id!, live);
    const stop = () => rpc.notify('session/cancel', { sessionId: id }); r.signal.addEventListener('abort', stop, { once: true });
    const guide = fresh && r.instructions ? `<instructions from="the user's APEX settings">\n${r.instructions}\n</instructions>` : '';
    const text = [guide, fresh ? r.fullHandoff : r.handoff, r.prompt].filter(Boolean).join('\n\n');
    const images = this.caps.promptCapabilities?.image ? r.images.map(i => ({ type: 'image', mimeType: i.mime, data: imageData(i.path) })) : [];
    try {
      const x = await rpc.request('session/prompt', { sessionId: id, prompt: [...images, { type: 'text', text }] });
      for (const t of live.tools.values()) if (t.status === 'running') r.emit({ type: 'tool', tool: { ...t, status: x.stopReason === 'cancelled' ? 'error' : 'done' } });
      if (x.stopReason === 'cancelled' || r.signal.aborted) return { nativeId: id, error: { code: 'stopped', message: 'Stopped.' } };
      if (x.stopReason === 'refusal') return { nativeId: id, error: { code: 'other', message: 'The model declined to continue.' } };
      // Some agents report "out of quota" as an ordinary short reply.
      const lim = live.text.length < 600 && !live.tools.size ? limitFrom(live.text) : null;
      return { nativeId: id, ...(lim && { error: lim }) };
    } catch (e: any) {
      const lim = limitFrom(e.message ?? ''); if (lim) return { nativeId: id, error: lim }; throw e;
    } finally { r.signal.removeEventListener('abort', stop); this.live.delete(id!); }
  }
  private async setModel(rpc: Rpc, sessionId: string, s: Sess, model: string) {
    const opt = s.config.find((c: any) => c.category === 'model' || c.id === 'model');
    try { await rpc.request('session/set_model', { sessionId, modelId: model }, 15_000); }
    catch (e) { if (!opt) throw e; await rpc.request('session/set_config_option', { sessionId, configId: opt.id, value: model }, 15_000); }
  }
  private update(id: string, u: any) {
    const l = this.live.get(id); if (!l) return; const { r } = l;
    if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') { l.text += u.content.text; r.emit({ type: 'text', delta: u.content.text }); }
    else if (u.sessionUpdate === 'agent_thought_chunk' && u.content?.type === 'text') r.emit({ type: 'thinking', delta: u.content.text });
    else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') r.emit({ type: 'tool', tool: this.tool(l, u) });
  }
  private tool(l: Live, u: any): ToolPart {
    const old = l.tools.get(u.toolCallId), content: any[] = u.content ?? [];
    const diffs: FileDiff[] = content.filter(c => c.type === 'diff').map(c => makeDiff(c.path, c.oldText ?? '', c.newText ?? ''));
    const text = content.filter(c => c.type === 'content' && c.content?.type === 'text').map(c => c.content.text).join('\n');
    const status = { pending: 'running', in_progress: 'running', completed: 'done', failed: 'error' }[u.status as string] as ToolPart['status'] | undefined;
    const t: ToolPart = { type: 'tool', id: u.toolCallId, name: u.kind ?? old?.name ?? 'tool', kind: u.kind ? kindOf(u.kind) : old?.kind ?? 'other', title: u.title ?? old?.title ?? 'Tool', status: status ?? old?.status ?? 'running', input: u.rawInput ?? old?.input, output: text ? text.slice(0, 20_000) : old?.output, diffs: diffs.length ? diffs : old?.diffs };
    l.tools.set(t.id, t); return t;
  }
  private async asked(method: string, p: any): Promise<unknown> {
    if (method !== 'session/request_permission') throw new Error('not supported');
    const cancelled = { outcome: { outcome: 'cancelled' } }, l = this.live.get(p.sessionId); if (!l) return cancelled;
    const t = this.tool(l, p.toolCall), i: any = t.input ?? {};
    const command = i.command ?? i.CommandLine ?? i.commandLine ?? i.cmd;
    const d = await l.r.approve({
      tool: t.name, kind: command ? 'command' : t.kind, title: t.title, diffs: t.diffs, detail: t.diffs || command ? undefined : t.output ?? (t.input ? JSON.stringify(t.input, null, 2).slice(0, 4000) : undefined),
      command: Array.isArray(command) ? command.join(' ') : command ?? (t.kind === 'command' ? t.title : undefined), url: i.url ?? i.Url, path: i.path ?? i.file_path ?? i.TargetFile ?? i.AbsolutePath ?? p.toolCall.locations?.[0]?.path,
    });
    const o = p.options.find((x: any) => x.kind === (d.allow ? 'allow_once' : 'reject_once')) ?? p.options.find((x: any) => String(x.kind).startsWith(d.allow ? 'allow' : 'reject'));
    return o ? { outcome: { outcome: 'selected', optionId: o.optionId } } : cancelled;
  }
  close() { this.rpc?.close(); this.rpc = undefined; }
}
const kindOf = (k: string): ToolKind => ({ read: 'read', search: 'read', think: 'read', edit: 'edit', delete: 'edit', move: 'edit', execute: 'command', fetch: 'fetch' } as Record<string, ToolKind>)[k] ?? 'other';
/** Never pick an agent's own "approve everything" mode: approvals must keep reaching APEX. */
export function pickMode(modes: { id: string; name: string }[], mode: Mode): string | undefined {
  const find = (re: RegExp) => modes.find(m => re.test(m.id) || re.test(m.name))?.id;
  if (mode === 'plan') return find(/plan|read.?only|architect/i);
  const ask = find(/^(default|ask|manual|normal|build|code|agent)$/i);
  return mode === 'ask' ? ask : find(/accept.?edits|auto.?edit/i) ?? ask;
}
export { fromUnified };
