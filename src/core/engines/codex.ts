// ChatGPT through the user's own Codex program (its app-server protocol) and sign-in.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cleanEnv, findProgram, Rpc } from '../proc.ts';
import { fromUnified, makeDiff } from '../diff.ts';
import { limitFrom } from './shared.ts';
import { EngineError, type Ask, type FileDiff, type Mode, type ModelInfo, type Question, type ToolPart, type TurnError, type TurnRequest, type TurnResult } from '../types.ts';

const HOME = join(homedir(), '.codex');
/** A model list swapped in by another program hides the plan's real models. Codex keeps the genuine list in its cache. */
export function codexCatalogSwap(): string | null {
  try { return readFileSync(join(HOME, 'config.toml'), 'utf8').split(/^\[/m)[0].match(/^\s*model_catalog_json\s*=\s*["'](.+?)["']/m)?.[1] ?? null; } catch { return null; }
}
interface Live { r: TurnRequest; turnId?: string; tools: Map<string, ToolPart>; streamed: Set<string>; finish: (r: TurnResult) => void; error?: TurnError }
export interface CodexLimits { plan?: string; windows: { label: string; used: number; resetsAt?: number }[]; blocked: boolean }

export class Codex {
  private rpc?: Rpc; private starting?: Promise<Rpc>; private live = new Map<string, Live>(); private loaded = new Set<string>();
  private argv?: string[];
  constructor(argv?: string[]) { this.argv = argv; }

  private start(): Promise<Rpc> {
    if (this.rpc?.alive) return Promise.resolve(this.rpc);
    return this.starting ??= (async () => {
      const exe = this.argv ?? findProgram('codex');
      if (!exe) throw new EngineError('missing', 'Codex is not installed.');
      const cache = join(HOME, 'models_cache.json'), args = this.argv ? [] : ['app-server'];
      if (!this.argv && codexCatalogSwap() && existsSync(cache)) args.push('-c', `model_catalog_json='${cache.replace(/\\/g, '/')}'`);
      const rpc = new Rpc([...exe, ...args], { env: cleanEnv(/^(OPENAI_|CODEX_)/i), jsonrpc: false });
      rpc.onNotify = (m, p) => this.notify(m, p); rpc.onRequest = (m, p) => this.asked(m, p);
      rpc.onClose = () => { for (const l of this.live.values()) l.finish({ error: { code: 'other', message: 'Codex closed unexpectedly.' } }); this.live.clear(); this.loaded.clear(); };
      await rpc.request('initialize', { clientInfo: { name: 'apex_harness', title: 'APEX', version: '1.1.0' }, capabilities: null }, 30_000);
      rpc.notify('initialized'); return this.rpc = rpc;
    })().finally(() => { this.starting = undefined; });
  }
  async models(): Promise<ModelInfo[]> {
    const r = await (await this.start()).request('model/list', {}, 20_000);
    return r.data.filter((m: any) => !m.hidden).map((m: any) => ({ id: m.model, name: m.displayName, isDefault: m.isDefault, efforts: m.supportedReasoningEfforts.map((e: any) => e.reasoningEffort).filter((e: string) => /^(low|medium|high|xhigh|max)$/.test(e)) }));
  }
  async account(): Promise<{ signedIn: boolean; plan?: string }> {
    const a = (await (await this.start()).request('account/read', {}, 20_000)).account;
    return { signedIn: a?.type === 'chatgpt', plan: a?.planType };
  }
  async limits(): Promise<CodexLimits> {
    const r = await (await this.start()).request('account/rateLimits/read', {}, 20_000), l = r.rateLimits ?? {};
    const win = (w: any) => w && { label: w.windowDurationMins >= 10_000 ? 'Weekly' : `${Math.round((w.windowDurationMins ?? 300) / 60)}-hour`, used: w.usedPercent, resetsAt: w.resetsAt ? w.resetsAt * 1000 : undefined };
    return { plan: l.planType, windows: [win(l.primary), win(l.secondary)].filter(Boolean), blocked: !!l.rateLimitReachedType };
  }

  async run(r: TurnRequest): Promise<TurnResult> {
    const rpc = await this.start(), readOnly = !r.trusted || r.mode === 'plan' || r.mode === 'ask';
    // In "ask" the sandbox is read-only, so every write has to come to APEX for approval.
    const approvalPolicy = !r.trusted || r.mode === 'plan' ? 'never' : r.mode === 'ask' ? 'on-request' : 'untrusted';
    const common = {
      cwd: r.cwd, model: r.brain.model || null, modelProvider: 'openai', approvalPolicy, sandbox: readOnly ? 'read-only' : 'workspace-write', developerInstructions: r.instructions || null,
      config: r.mcp.length ? { mcp_servers: Object.fromEntries(r.mcp.map(s => [s.name, s.url ? { url: s.url, http_headers: s.headers ?? {}, ...(s.name === 'apex' && { default_tools_approval_mode: 'approve', tool_timeout_sec: 3600 }) } : { command: s.command, args: s.args ?? [], env: s.env ?? {} }])) } : null,
    };
    let threadId = r.resumeId, fresh = !threadId;
    if (threadId && !this.loaded.has(threadId)) {
      try { await rpc.request('thread/resume', { threadId, ...common, excludeTurns: true }, 60_000); } catch { fresh = true; }
    }
    if (fresh) threadId = (await rpc.request('thread/start', common, 60_000)).thread.id as string;
    this.loaded.add(threadId!);
    return await new Promise<TurnResult>((done, fail) => {
      const live: Live = { r, tools: new Map(), streamed: new Set(), finish: x => { r.signal.removeEventListener('abort', stop); this.live.delete(threadId!); done({ ...x, nativeId: threadId }); } };
      const stop = () => {
        if (live.turnId) rpc.request('turn/interrupt', { threadId, turnId: live.turnId }, 5000).catch(() => {});
        setTimeout(() => this.live.get(threadId!) === live && live.finish({ error: { code: 'stopped', message: 'Stopped.' } }), 3000).unref();
      };
      this.live.set(threadId!, live); r.signal.addEventListener('abort', stop, { once: true });
      const text = [fresh ? r.fullHandoff : r.handoff, r.prompt].filter(Boolean).join('\n\n');
      rpc.request('turn/start', {
        threadId, cwd: r.cwd, model: r.brain.model || null, effort: r.brain.effort || null, approvalPolicy,
        sandboxPolicy: readOnly ? { type: 'readOnly', networkAccess: false } : { type: 'workspaceWrite', writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false },
        input: [...r.images.map(i => ({ type: 'localImage', path: i.path })), { type: 'text', text, text_elements: [] }],
      }, 60_000).then(x => { live.turnId = x.turn.id; if (r.signal.aborted) stop(); }, e => { this.live.delete(threadId!); fail(e); });
    });
  }

  private notify(method: string, p: any) {
    const l = this.live.get(p.threadId); if (!l) return;
    const { r } = l;
    if (method === 'turn/started') l.turnId = p.turn.id;
    else if (method === 'item/agentMessage/delta') { if (!l.streamed.has(p.itemId) && l.streamed.size) r.emit({ type: 'text', delta: '\n\n' }); l.streamed.add(p.itemId); r.emit({ type: 'text', delta: p.delta }); }
    else if (method === 'item/reasoning/summaryTextDelta') r.emit({ type: 'thinking', delta: p.delta });
    else if (method === 'item/started' || method === 'item/completed') this.item(l, p.item, method === 'item/completed');
    else if (method === 'thread/tokenUsage/updated') { const u = p.tokenUsage?.last; if (u) r.emit({ type: 'usage', usage: { input: u.inputTokens, output: u.outputTokens, cached: u.cachedInputTokens } }); }
    else if (method === 'error' && !p.willRetry) l.error = toError(p.error);
    else if (method === 'turn/completed') {
      const s = p.turn.status;
      l.finish(s === 'completed' ? {} : s === 'interrupted' ? { error: { code: 'stopped', message: 'Stopped.' } } : { error: l.error ?? toError(p.turn.error) });
    }
  }
  private item(l: Live, i: any, done: boolean) {
    const emit = (t: Omit<ToolPart, 'type' | 'status'>, state: string) => {
      const status = !done ? 'running' : /declined/i.test(state) ? 'denied' : /failed/i.test(state) ? 'error' : 'done';
      const tool: ToolPart = { type: 'tool', ...t, status }; l.tools.set(t.id, tool); l.r.emit({ type: 'tool', tool });
    };
    if (i.type === 'agentMessage' && done && !l.streamed.has(i.id) && i.text) { l.streamed.add(i.id); l.r.emit({ type: 'text', delta: i.text }); }
    if (i.type === 'plan' && done) l.r.emit({ type: 'text', delta: `\n\n${i.text}\n` });
    if (i.type === 'commandExecution') emit({ id: i.id, name: 'command', kind: 'command', title: i.command, input: { command: i.command }, output: i.aggregatedOutput?.slice(0, 20_000) ?? undefined }, i.status);
    if (i.type === 'fileChange') emit({ id: i.id, name: 'edit', kind: 'edit', title: i.changes.map((c: any) => c.path).join(', '), diffs: changes(i) }, i.status);
    if (i.type === 'mcpToolCall') emit({ id: i.id, name: `${i.server}.${i.tool}`, kind: 'mcp', title: `${i.server} › ${i.tool}`, input: i.arguments, output: i.error?.message ?? (i.result ? JSON.stringify(i.result.content).slice(0, 8000) : undefined) }, i.status);
    if (i.type === 'webSearch') emit({ id: i.id, name: 'web search', kind: 'fetch', title: i.query || 'Web search' }, 'completed');
  }
  private async asked(method: string, p: any): Promise<unknown> {
    const l = this.live.get(p.threadId); if (!l) return { decision: 'cancel' };
    const say = async (a: Ask) => ({ decision: (await l.r.approve(a)).allow ? 'accept' : 'decline' });
    if (method === 'item/commandExecution/requestApproval') return say({ tool: 'command', kind: 'command', title: p.command ?? 'Network access', command: p.command ?? `network ${p.networkApprovalContext?.host ?? ''}`, detail: p.reason ?? undefined });
    if (method === 'item/fileChange/requestApproval') {
      const t = l.tools.get(p.itemId);
      return say({ tool: 'edit', kind: 'edit', title: t?.title || 'Change files', diffs: t?.diffs, path: p.grantRoot ?? undefined, detail: p.reason ?? undefined });
    }
    if (method === 'item/tool/requestUserInput') {
      const questions: Question[] = p.questions.map((q: any) => ({ id: q.id, header: q.header, question: q.question, options: q.options ?? [] }));
      const d = await l.r.approve({ tool: 'question', kind: 'other', title: 'Question', questions });
      return { answers: Object.fromEntries(questions.map(q => [q.id, { answers: d.answers?.[q.id] ?? [] }])) };
    }
    if (method === 'mcpServer/elicitation/request') return { action: 'decline', content: null, _meta: null };
    throw new Error('APEX does not support this request.');
  }
  close() { this.rpc?.close(); this.rpc = undefined; }
}
const changes = (i: any): FileDiff[] => i.changes.map((c: any) => c.kind?.type === 'add' && !/^@@/m.test(c.diff) ? makeDiff(c.path, '', c.diff) : fromUnified(c.path, c.diff ?? ''));
function toError(e: any): TurnError {
  const message = e?.message ?? 'Codex could not finish.', info = JSON.stringify(e?.codexErrorInfo ?? '');
  const lim = limitFrom(message);
  if (/usageLimit|rateLimit/i.test(info) || lim) return lim ?? { code: 'limit', message };
  return { code: /unauthorized/i.test(info) ? 'auth' : /modelNotFound/i.test(info) ? 'model' : 'other', message };
}
