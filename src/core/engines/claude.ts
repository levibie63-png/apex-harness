// Claude through the user's own, unmodified Claude Code program and sign-in.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { cleanEnv, findProgram, lastLine, LineProc } from '../proc.ts';
import { fromUnified, makeDiff } from '../diff.ts';
import { imageData, limitFrom } from './shared.ts';
import { EngineError, type Ask, type FileDiff, type ModelInfo, type ToolKind, type ToolPart, type TurnRequest, type TurnResult } from '../types.ts';

export const CLAUDE_MODELS: ModelInfo[] = [
  { id: 'opus', name: 'Opus (latest)', isDefault: true }, { id: 'sonnet', name: 'Sonnet (latest)' },
  { id: 'haiku', name: 'Haiku (latest)' }, { id: 'fable', name: 'Fable (latest)' },
].map(m => ({ ...m, efforts: ['low', 'medium', 'high', 'xhigh', 'max'] }));

/** Tools that schedule, message or outlive the turn. APEX has no way to show or stop those, so they stay off. */
const OFF = ['CronCreate', 'CronDelete', 'CronList', 'ScheduleWakeup', 'RemoteTrigger', 'PushNotification', 'SendToProject', 'SendToProjectContext', 'SavePlugin', 'Monitor', 'EnterWorktree', 'ExitWorktree'];
/** Claude's own housekeeping, which would only clutter the thread. */
const HIDDEN = /^(ExitPlanMode|EnterPlanMode|AskUserQuestion|ToolSearch)$/;
const INTERNAL = /^(Task|Agent|Skill|TodoWrite|Task(Create|Update|List|Get|Output|Stop)|ToolSearch|EnterPlanMode|ReportFindings|ListAgents|SendMessage|ListMcpResourcesTool|ReadMcpResourceTool|ReadMcpResourceDirTool|McpTaskCheck|Workflow)$/;

/** Does the user's own settings file send Claude somewhere other than Anthropic? */
export function claudeReroute(): string | null {
  try { return JSON.parse(readFileSync(join(homedir(), '.claude', 'settings.json'), 'utf8')).env?.ANTHROPIC_BASE_URL ?? null; } catch { return null; }
}
export const claudeEnv = () => cleanEnv(/^(ANTHROPIC_|CLAUDE)/i);

export function claudeKind(name: string): ToolKind {
  if (/^(Read|Glob|Grep|LS|NotebookRead)$/.test(name)) return 'read';
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(name)) return 'edit';
  if (/^(Bash|PowerShell|BashOutput|KillShell)$/.test(name)) return 'command';
  if (/^Web(Fetch|Search)$/.test(name)) return 'fetch';
  return name.startsWith('mcp__') ? 'mcp' : 'other';
}
export function claudeTitle(name: string, i: any = {}): string {
  if (name.startsWith('mcp__apex__')) return `${name.slice(11).replace(/_/g, ' ')}: ${Object.values(i).filter(v => typeof v === 'string').join(', ').slice(0, 200)}`;
  const p = i.file_path ?? i.notebook_path ?? i.path;
  if (p) return `${name} ${p}`;
  return i.command ?? i.url ?? i.query ?? (i.pattern && `${name} ${i.pattern}`) ?? i.description ?? name.replace(/^mcp__/, '').replace(/__/g, ' › ');
}
function toAsk(tool: string, i: any, description?: string): Ask {
  const kind = claudeKind(tool), path = i.file_path ?? i.notebook_path ?? (kind === 'read' ? i.path : undefined);
  let diffs: FileDiff[] | undefined;
  if (tool === 'Edit') diffs = [makeDiff(path, i.old_string ?? '', i.new_string ?? '')];
  if (tool === 'MultiEdit') diffs = (i.edits ?? []).map((e: any) => makeDiff(path, e.old_string ?? '', e.new_string ?? ''));
  if (tool === 'Write') { let old = ''; try { if (existsSync(path)) old = readFileSync(path, 'utf8'); } catch { /* shown as new */ } diffs = [makeDiff(path, old, i.content ?? '')]; }
  return { tool, kind, title: claudeTitle(tool, i), detail: description ?? (kind === 'mcp' || kind === 'other' ? JSON.stringify(i, null, 2).slice(0, 4000) : undefined), command: kind === 'command' ? i.command : undefined, path, url: i.url, diffs };
}
const textOf = (c: any): string => typeof c === 'string' ? c : Array.isArray(c) ? c.map(b => b.type === 'text' ? b.text : `[${b.type}]`).join('\n') : '';

export async function runClaude(r: TurnRequest, tmpDir: string): Promise<TurnResult> {
  const exe = findProgram('claude');
  if (!exe) throw new EngineError('missing', 'Claude Code is not installed.');
  mkdirSync(tmpDir, { recursive: true });
  const servers = Object.fromEntries(r.mcp.map(s => [s.name, s.url ? { type: 'http', url: s.url, headers: s.headers } : { command: s.command, args: s.args ?? [], env: s.env ?? {} }]));
  const mcpFile = join(tmpDir, `mcp-${randomUUID()}.json`);
  if (r.mcp.length) writeFileSync(mcpFile, JSON.stringify({ mcpServers: servers }), { mode: 0o600 });
  // Project settings can start programs, so they only load in folders the user trusts.
  const sources = [r.settings.claudeUserSettings && 'user', r.trusted && 'project', r.trusted && 'local'].filter(Boolean).join(',');
  const mode = !r.trusted || r.mode === 'plan' ? 'plan' : r.mode === 'ask' ? 'manual' : 'acceptEdits';

  const attempt = async (resume?: string): Promise<TurnResult & { stale?: boolean }> => {
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--permission-prompt-tool', 'stdio', '--permission-mode', mode, `--setting-sources=${sources}`, '--strict-mcp-config',
      '--disallowedTools', OFF.join(','), '--model', r.brain.model || 'opus'];
    if (r.brain.effort) args.push('--effort', r.brain.effort);
    if (r.mcp.length) args.push('--mcp-config', mcpFile);
    if (r.instructions) args.push('--append-system-prompt', r.instructions.slice(0, 16_000));
    if (resume) args.push('--resume', resume);
    const p = new LineProc([...exe, ...args], { cwd: r.cwd, env: { ...claudeEnv(), MCP_TOOL_TIMEOUT: '3600000' } });
    const tools = new Map<string, ToolPart>(), streamed = new Set<string>(); let nativeId = resume, current = '', limitReset: number | undefined, out: TurnResult & { stale?: boolean } = {};
    return await new Promise(done => {
      let asked = false;
      const stop = () => {
        if (asked) return; asked = true;
        p.send({ type: 'control_request', request_id: 'stop', request: { subtype: 'interrupt' } });
        setTimeout(() => p.kill(), 2500).unref();
      };
      r.signal.addEventListener('abort', stop, { once: true });
      p.onExit = () => {
        r.signal.removeEventListener('abort', stop);
        if (r.signal.aborted) out = { error: { code: 'stopped', message: 'Stopped.' } };
        else if (!('ok' in out) && !out.error) {
          const why = lastLine(p.stderr);
          out = /no conversation found|session.*not found/i.test(p.stderr) ? { stale: true } : { error: { code: /log ?in|auth/i.test(why) ? 'auth' : 'other', message: why || 'Claude Code closed before it finished.' } };
        }
        for (const t of tools.values()) if (t.status === 'running') r.emit({ type: 'tool', tool: { ...t, status: 'error', output: t.output ?? 'Did not finish.' } });
        done({ ...out, nativeId });
      };
      p.onMessage = async m => {
        const nested = !!m.parent_tool_use_id;
        if (m.type === 'system' && m.subtype === 'init') nativeId = m.session_id;
        else if (m.type === 'stream_event' && !nested) {
          const e = m.event;
          if (e.type === 'message_start') current = e.message.id;
          if (e.type === 'content_block_start' && e.content_block.type === 'text' && streamed.size) r.emit({ type: 'text', delta: '\n\n' });
          if (e.type === 'content_block_delta') {
            if (e.delta.type === 'text_delta') { streamed.add(current); r.emit({ type: 'text', delta: e.delta.text }); }
            if (e.delta.type === 'thinking_delta' && e.delta.thinking) r.emit({ type: 'thinking', delta: e.delta.thinking });
          }
        } else if (m.type === 'assistant') {
          for (const b of m.message.content ?? []) {
            if (b.type === 'text' && !nested && !streamed.has(m.message.id)) r.emit({ type: 'text', delta: b.text });
            if (b.type === 'tool_use' && !HIDDEN.test(b.name) && !/[\\/]\.claude[\\/]plans[\\/]/.test(b.input?.file_path ?? '')) {
              const t: ToolPart = { type: 'tool', id: b.id, name: b.name, kind: claudeKind(b.name), title: claudeTitle(b.name, b.input), status: 'running', input: b.input };
              tools.set(b.id, t); r.emit({ type: 'tool', tool: t });
            }
          }
        } else if (m.type === 'user' && Array.isArray(m.message?.content)) {
          for (const b of m.message.content) if (b.type === 'tool_result' && tools.has(b.tool_use_id)) {
            const t = tools.get(b.tool_use_id)!, res = m.tool_use_result;
            t.status = b.is_error ? (/declined this in APEX|blocked/i.test(textOf(b.content)) ? 'denied' : 'error') : 'done';
            t.output = textOf(b.content).slice(0, 20_000);
            if (!b.is_error && t.kind === 'edit' && res?.filePath) {
              const hunks = (res.structuredPatch ?? []).map((h: any) => `@@ line ${h.newStart} @@\n${h.lines.join('\n')}`).join('\n');
              t.diffs = [hunks ? fromUnified(res.filePath, hunks) : makeDiff(res.filePath, res.originalFile ?? '', res.content ?? '')];
            }
            r.emit({ type: 'tool', tool: { ...t } });
          }
        } else if (m.type === 'rate_limit_event') {
          const l = m.rate_limit_info ?? {}; if (l.status === 'rejected' && l.resetsAt) limitReset = l.resetsAt * 1000;
        } else if (m.type === 'control_request' && m.request?.subtype === 'can_use_tool') {
          const { tool_name: name, input } = m.request;
          const reply = (response: object) => p.send({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response } });
          const deny = (message: string) => reply({ behavior: 'deny', message });
          if (name === 'ExitPlanMode') { if (input.plan) r.emit({ type: 'text', delta: `\n\n${input.plan}\n` }); return deny('The plan is now shown to the user in APEX. Stop here and wait for their reply.'); }
          if (name === 'AskUserQuestion') {
            const qs = (input.questions ?? []).map((q: any, i: number) => ({ id: String(i), question: q.question, header: q.header, multi: q.multiSelect, options: q.options ?? [] }));
            const d = await r.approve({ tool: name, kind: 'other', title: 'Question', questions: qs });
            return d.allow ? reply({ behavior: 'allow', updatedInput: { ...input, answers: Object.fromEntries(qs.map((q: any) => [q.question, (d.answers?.[q.id] ?? []).join(', ')])) } }) : deny('The user skipped the question.');
          }
          if (INTERNAL.test(name)) return reply({ behavior: 'allow', updatedInput: input });
          // Your own notes beside CLAUDE.md are part of the instructions Claude Code already loads.
          const note = name === 'Read' && dirname(resolve(String(input.file_path ?? ''))).toLowerCase() === join(homedir(), '.claude').toLowerCase() && /\.md$/i.test(input.file_path);
          const d = note ? { allow: true, reason: undefined } : await r.approve(toAsk(name, input, m.request.description));
          return d.allow ? reply({ behavior: 'allow', updatedInput: input }) : deny(d.reason ?? 'The user declined this in APEX. Do not try it another way.');
        } else if (m.type === 'result') {
          const u = m.usage ?? {};
          r.emit({ type: 'usage', usage: { input: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens ?? 0, cached: u.cache_read_input_tokens ?? 0 } });
          const msg = String(m.result ?? m.errors?.join('\n') ?? '');
          if (/no conversation found/i.test(msg)) out = { stale: true };
          else if (m.is_error || m.subtype !== 'success') {
            const lim = limitFrom(msg);
            out = { error: lim ? { ...lim, resetsAt: limitReset ?? lim.resetsAt } : { code: /log ?in|authenticat|401/i.test(msg) ? 'auth' : 'other', message: msg.slice(0, 600) || `Claude stopped (${m.subtype}).` } };
          } else out = { ok: true } as TurnResult;
          p.proc.stdin!.end(); setTimeout(() => p.kill(), 4000).unref();
        }
      };
      p.send({ type: 'control_request', request_id: 'init', request: { subtype: 'initialize' } });
      const text = [resume ? r.handoff : r.fullHandoff, r.prompt].filter(Boolean).join('\n\n');
      p.send({ type: 'user', message: { role: 'user', content: [...r.images.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: imageData(i.path) } })), { type: 'text', text }] } });
    });
  };
  try {
    const first = await attempt(r.resumeId);
    return first.stale ? await attempt() : first;
  } finally { rmSync(mcpFile, { force: true }); }
}
