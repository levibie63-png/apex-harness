// Four ways to ask a model for its next step, one common answer.
import { imageData, limitFrom, resetFrom } from './shared.ts';
import { EngineError, type Effort, type ModelInfo, type Provider, type Usage } from '../types.ts';

export interface ToolSpec { name: string; description: string; parameters: Record<string, unknown> }
export interface ToolCall { id: string; name: string; args: any; bad?: string; extra?: unknown }
export type Msg =
  | { role: 'user'; text: string; images?: { path: string; mime: string }[] }
  | { role: 'assistant'; text: string; calls: ToolCall[]; raw?: unknown; reasoning?: string }
  | { role: 'tool'; id: string; name: string; output: string; error?: boolean };
export interface Ask1 { provider: Provider; key?: string; model: string; effort?: Effort; system: string; messages: Msg[]; tools: ToolSpec[]; signal: AbortSignal; context: number; onText: (d: string) => void; onThinking: (d: string) => void }
export interface Step { text: string; calls: ToolCall[]; usage?: Usage; raw?: unknown; reasoning?: string; cut?: boolean }

function headers(p: Provider, key?: string): Record<string, string> {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  if (p.wire === 'anthropic') { h['anthropic-version'] = '2023-06-01'; if (key) h['x-api-key'] = key; } else if (key) h.authorization = `Bearer ${key}`;
  if (p.id === 'openrouter') h['x-title'] = 'APEX';
  return h;
}
const url = (p: Provider, path: string) => p.baseUrl!.replace(/\/+$/, '') + path;

async function post(p: Provider, key: string | undefined, path: string, body: any, signal: AbortSignal): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try { res = await fetch(url(p, path), { method: 'POST', headers: headers(p, key), body: JSON.stringify(body), signal, redirect: 'error' }); }
    catch (e: any) { if (signal.aborted) throw e; throw new EngineError('network', p.kind === 'local' ? `${p.name} is not running at ${p.baseUrl}.` : `Could not reach ${p.name}. ${e.cause?.code ?? e.message}`); }
    if (res.ok) return res;
    const text = (await res.text()).slice(0, 4000), detail = errorText(text);
    // Not every "compatible" service accepts every option. Drop what it names and try once more.
    if (res.status === 400 || res.status === 422) {
      const drop = ['stream_options', 'reasoning_effort', 'reasoning', 'output_config', 'think', 'tools'].find(k => k in body && (new RegExp(`\\b${k}\\b`, 'i').test(detail) || k === 'tools' && /tool|function/i.test(detail) && /support/i.test(detail)));
      if (drop && attempt < 4) { delete body[drop]; if (drop === 'tools') delete body.tool_choice; continue; }
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      const wait = Math.min(+(res.headers.get('retry-after') ?? 0) * 1000 || 1500 * 2 ** attempt, 60_000);
      if (wait <= 10_000 && !/quota|billing|credit/i.test(detail)) { await sleep(wait, signal); continue; }
    }
    const lead = `${p.name}: `;
    if (res.status === 401 || res.status === 403) throw new EngineError('auth', `${lead}the key was not accepted. ${detail}`);
    if (res.status === 402 || /insufficient[_ ](quota|credit|balance|funds)|credit balance/i.test(detail)) throw new EngineError('credit', `${lead}${detail || 'no credit left.'}`);
    if (res.status === 429) throw new EngineError('limit', `${lead}${detail || 'rate limit reached.'}`, resetFrom(detail));
    if (res.status === 404 || /model.*(not found|does not exist|not exist)/i.test(detail)) throw new EngineError('model', `${lead}${detail || 'model not found.'}`);
    throw new EngineError('other', `${lead}${detail || `error ${res.status}`}`);
  }
}
const sleep = (ms: number, s: AbortSignal) => new Promise<void>((ok, no) => { const t = setTimeout(ok, ms); s.addEventListener('abort', () => { clearTimeout(t); no(s.reason); }, { once: true }); });
function errorText(t: string): string {
  try { let j = JSON.parse(t); if (Array.isArray(j)) j = j[0]; const e = j.error ?? j; return String(e.message ?? e.detail ?? (typeof e === 'string' ? e : t)).slice(0, 500); } catch { return t.replace(/<[^>]+>/g, ' ').trim().slice(0, 300); }
}
async function* lines(res: Response): AsyncGenerator<string> {
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true }); let i;
    while ((i = buf.indexOf('\n')) >= 0) { yield buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); }
  }
  if (buf.trim()) yield buf;
}
async function* sse(res: Response): AsyncGenerator<any> {
  for await (const l of lines(res)) {
    if (!l.startsWith('data:')) continue;
    const d = l.slice(5).trim(); if (!d || d === '[DONE]') continue;
    let j; try { j = JSON.parse(d); } catch { continue; }
    yield j;
  }
}
const streamError = (p: Provider, e: any): never => { const m = String(e?.message ?? e ?? 'the reply was interrupted'); throw limitFrom(m) ? new EngineError('limit', `${p.name}: ${m}`, resetFrom(m)) : new EngineError('other', `${p.name}: ${m}`); };
function parseArgs(s: string): { args: any; bad?: string } {
  if (!s.trim()) return { args: {} };
  try { const a = JSON.parse(s); return a && typeof a === 'object' ? { args: a } : { args: {}, bad: s }; } catch { return { args: {}, bad: s }; }
}

/** Routes <think>…</think> text from open models to the thinking stream. */
export function thinkSplitter(onText: (s: string) => void, onThinking: (s: string) => void) {
  let inside = false, buf = '';
  const push = (s: string, end = false) => {
    buf += s;
    for (;;) {
      const tag = inside ? '</think>' : '<think>', i = buf.indexOf(tag);
      if (i >= 0) { const head = buf.slice(0, i); if (head) (inside ? onThinking : onText)(head); buf = buf.slice(i + tag.length); inside = !inside; continue; }
      let keep = 0; if (!end) for (let k = Math.min(tag.length - 1, buf.length); k > 0; k--) if (tag.startsWith(buf.slice(-k))) { keep = k; break; }
      const out = buf.slice(0, buf.length - keep); if (out) (inside ? onThinking : onText)(out);
      buf = buf.slice(buf.length - keep); return;
    }
  };
  return { push, end: () => push('', true) };
}

async function chat(a: Ask1): Promise<Step> {
  const messages: any[] = [{ role: 'system', content: a.system }];
  for (const m of a.messages) {
    if (m.role === 'user') messages.push({ role: 'user', content: m.images?.length ? [...m.images.map(i => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${imageData(i.path)}` } })), { type: 'text', text: m.text }] : m.text });
    else if (m.role === 'assistant') messages.push({ role: 'assistant', content: m.text || (m.calls.length ? null : ''), ...(m.reasoning && { reasoning_content: m.reasoning }), ...(m.calls.length && { tool_calls: m.calls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.bad ?? JSON.stringify(c.args) }, ...(c.extra as object) })) }) });
    else messages.push({ role: 'tool', tool_call_id: m.id, content: m.output });
  }
  const body: any = { model: a.model, messages, stream: true, stream_options: { include_usage: true } };
  if (a.tools.length) body.tools = a.tools.map(t => ({ type: 'function', function: t }));
  if (a.effort) body.reasoning_effort = a.effort;
  const res = await post(a.provider, a.key, '/chat/completions', body, a.signal);
  let text = '', reasoning = '', usage: Usage | undefined, cut = false; const calls: { id: string; name: string; args: string; extra: any }[] = [];
  const split = thinkSplitter(d => { text += d; a.onText(d); }, a.onThinking);
  for await (const j of sse(res)) {
    if (j.error) streamError(a.provider, j.error);
    if (j.usage) usage = { input: j.usage.prompt_tokens ?? 0, output: j.usage.completion_tokens ?? 0, cached: j.usage.prompt_tokens_details?.cached_tokens };
    const c = j.choices?.[0]; if (!c) continue; const d = c.delta ?? {};
    if (d.reasoning_content) { reasoning += d.reasoning_content; a.onThinking(d.reasoning_content); } else if (typeof d.reasoning === 'string' && d.reasoning) a.onThinking(d.reasoning);
    if (typeof d.content === 'string' && d.content) split.push(d.content);
    for (const t of d.tool_calls ?? []) {
      const n = t.index ?? (t.id ? calls.length : Math.max(0, calls.length - 1)); const slot = calls[n] ??= { id: '', name: '', args: '', extra: {} };
      if (t.id) slot.id = t.id; if (t.function?.name) slot.name = slot.name || t.function.name; if (t.function?.arguments) slot.args += typeof t.function.arguments === 'string' ? t.function.arguments : JSON.stringify(t.function.arguments);
      const { index: _i, id: _id, type: _t, function: _f, ...extra } = t; Object.assign(slot.extra, extra); // Gemini sends signatures here that must come back
    }
    if (c.finish_reason === 'length') cut = true;
  }
  split.end();
  return { text, reasoning: reasoning || undefined, usage, cut, calls: calls.filter(Boolean).map((c, i) => ({ id: c.id || `call_${Date.now()}_${i}`, name: c.name, ...parseArgs(c.args), ...(Object.keys(c.extra).length && { extra: c.extra }) })) };
}

async function responses(a: Ask1): Promise<Step> {
  const input: any[] = [];
  for (const m of a.messages) {
    if (m.role === 'user') input.push({ role: 'user', content: [...(m.images ?? []).map(i => ({ type: 'input_image', image_url: `data:${i.mime};base64,${imageData(i.path)}` })), { type: 'input_text', text: m.text }] });
    else if (m.role === 'assistant') { if (m.raw) input.push(...m.raw as any[]); else { if (m.text) input.push({ role: 'assistant', content: [{ type: 'output_text', text: m.text }] }); for (const c of m.calls) input.push({ type: 'function_call', call_id: c.id, name: c.name, arguments: c.bad ?? JSON.stringify(c.args) }); } }
    else input.push({ type: 'function_call_output', call_id: m.id, output: m.output });
  }
  const body: any = { model: a.model, instructions: a.system, input, stream: true, store: false, include: ['reasoning.encrypted_content'], reasoning: { summary: 'auto', ...(a.effort && { effort: a.effort }) } };
  if (a.tools.length) body.tools = a.tools.map(t => ({ type: 'function', ...t, strict: false }));
  const res = await post(a.provider, a.key, '/responses', body, a.signal);
  let text = '', usage: Usage | undefined, cut = false; const calls: ToolCall[] = [], raw: any[] = [];
  for await (const j of sse(res)) {
    if (j.type === 'response.output_text.delta') { text += j.delta; a.onText(j.delta); }
    else if (j.type === 'response.reasoning_summary_text.delta') a.onThinking(j.delta);
    else if (j.type === 'response.output_item.done') { const { id: _id, status: _s, ...item } = j.item; raw.push(item); if (item.type === 'function_call') calls.push({ id: item.call_id, name: item.name, ...parseArgs(item.arguments) }); }
    else if (j.type === 'response.completed' || j.type === 'response.incomplete') { const u = j.response.usage; if (u) usage = { input: u.input_tokens, output: u.output_tokens, cached: u.input_tokens_details?.cached_tokens }; cut = j.type.endsWith('incomplete'); }
    else if (j.type === 'response.failed' || j.type === 'error') streamError(a.provider, j.response?.error ?? j.error ?? j);
  }
  return { text, calls, usage, raw, cut };
}

async function anthropic(a: Ask1): Promise<Step> {
  const messages: any[] = [], push = (role: string, blocks: any[]) => { const last = messages.at(-1); if (last?.role === role) last.content.push(...blocks); else messages.push({ role, content: blocks }); };
  for (const m of a.messages) {
    if (m.role === 'user') push('user', [...(m.images ?? []).map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: imageData(i.path) } })), { type: 'text', text: m.text || ' ' }]);
    else if (m.role === 'assistant') { const b = m.raw as any[] ?? [...(m.text.trim() ? [{ type: 'text', text: m.text }] : []), ...m.calls.map(c => ({ type: 'tool_use', id: c.id, name: c.name, input: c.args }))]; if (b.length) push('assistant', b); }
    else push('user', [{ type: 'tool_result', tool_use_id: m.id, content: m.output || '(no output)', is_error: m.error }]);
  }
  const body: any = { model: a.model, max_tokens: 32_000, stream: true, system: [{ type: 'text', text: a.system, cache_control: { type: 'ephemeral' } }], messages };
  if (a.tools.length) body.tools = a.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  if (a.effort) body.output_config = { effort: a.effort };
  const res = await post(a.provider, a.key, '/messages', body, a.signal);
  const blocks: any[] = []; let text = '', input = 0, output = 0, cached = 0, cut = false;
  for await (const j of sse(res)) {
    if (j.type === 'message_start') { const u = j.message.usage ?? {}; cached = u.cache_read_input_tokens ?? 0; input = (u.input_tokens ?? 0) + cached + (u.cache_creation_input_tokens ?? 0); }
    else if (j.type === 'content_block_start') blocks[j.index] = { ...j.content_block, ...(j.content_block.type === 'tool_use' && { input: '' }) };
    else if (j.type === 'content_block_delta') {
      const b = blocks[j.index], d = j.delta;
      if (d.type === 'text_delta') { b.text += d.text; text += d.text; a.onText(d.text); }
      else if (d.type === 'thinking_delta') { b.thinking += d.thinking; a.onThinking(d.thinking); }
      else if (d.type === 'signature_delta') b.signature = (b.signature ?? '') + d.signature;
      else if (d.type === 'input_json_delta') b.input += d.partial_json;
    } else if (j.type === 'message_delta') { output = j.usage?.output_tokens ?? output; cut = j.delta?.stop_reason === 'max_tokens'; }
    else if (j.type === 'error') streamError(a.provider, j.error);
  }
  const calls: ToolCall[] = [];
  for (const b of blocks) if (b?.type === 'tool_use') { const p = parseArgs(b.input); b.input = p.args; calls.push({ id: b.id, name: b.name, ...p }); }
  return { text, calls, usage: { input, output, cached }, raw: blocks.filter(b => b && !(b.type === 'text' && !b.text)), cut };
}

async function ollama(a: Ask1): Promise<Step> {
  const messages: any[] = [{ role: 'system', content: a.system }];
  for (const m of a.messages) {
    if (m.role === 'user') messages.push({ role: 'user', content: m.text, ...(m.images?.length && { images: m.images.map(i => imageData(i.path)) }) });
    else if (m.role === 'assistant') messages.push({ role: 'assistant', content: m.text, ...(m.calls.length && { tool_calls: m.calls.map(c => ({ function: { name: c.name, arguments: c.args } })) }) });
    else messages.push({ role: 'tool', tool_name: m.name, content: m.output });
  }
  const body: any = { model: a.model, messages, stream: true, options: { num_ctx: a.context } };
  if (a.tools.length) body.tools = a.tools.map(t => ({ type: 'function', function: t }));
  if (a.effort) body.think = true;
  const res = await post(a.provider, a.key, '/api/chat', body, a.signal);
  let text = '', usage: Usage | undefined, cut = false; const calls: ToolCall[] = [], split = thinkSplitter(d => { text += d; a.onText(d); }, a.onThinking);
  for await (const l of lines(res)) {
    let j: any; try { j = JSON.parse(l); } catch { continue; }
    if (j.error) streamError(a.provider, j.error);
    if (j.message?.thinking) a.onThinking(j.message.thinking);
    if (j.message?.content) split.push(j.message.content);
    for (const t of j.message?.tool_calls ?? []) calls.push({ id: `call_${Date.now()}_${calls.length}`, name: t.function.name, args: t.function.arguments ?? {} });
    if (j.done) { usage = { input: j.prompt_eval_count ?? 0, output: j.eval_count ?? 0 }; cut = j.done_reason === 'length'; }
  }
  split.end(); return { text, calls, usage, cut };
}
export const askModel = (a: Ask1): Promise<Step> => ({ chat, responses, anthropic, ollama })[a.provider.wire ?? 'chat'](a);

/** Ask a service which models it has. */
export async function listModels(p: Provider, key?: string): Promise<ModelInfo[]> {
  const path = p.wire === 'ollama' ? '/api/tags' : p.wire === 'anthropic' ? '/models?limit=100' : '/models', address = url(p, path);
  let res: Response;
  try { res = await fetch(address, { headers: headers(p, key), signal: AbortSignal.timeout(p.kind === 'local' ? 2500 : 15_000), redirect: 'error' }); }
  catch { if (p.models) return p.models.map(id => ({ id, name: id })); throw new EngineError('network', p.kind === 'local' ? 'Not running.' : 'Could not be reached.'); }
  if (!res.ok) {
    if (p.models && res.status === 404) return p.models.map(id => ({ id, name: id }));
    throw new EngineError(res.status === 401 || res.status === 403 ? 'auth' : 'other', res.status === 401 || res.status === 403 ? 'The key was not accepted.' : `Error ${res.status}`);
  }
  const j: any = await res.json(), list: any[] = Array.isArray(j) ? j : j.data ?? j.models ?? [];
  const chatty = list.some(m => m.capabilities) ? list.filter(m => m.capabilities?.includes('completion')) : list; // Ollama says what each model can do
  const guard = p.freeOnly && new RegExp(p.freeOnly, 'i');
  return chatty.map(m => { const id = String(m.id ?? m.model ?? m.name).replace(/^models\//, ''); return { id, name: m.display_name ?? (m.name && p.wire !== 'ollama' ? String(m.name) : id), context: m.context_length ?? m.context_window ?? m.max_input_tokens, free: guard ? guard.test(id) : /:free$/.test(id) || undefined }; })
    .filter(m => !/embed|whisper|tts|rerank|moderation|dall-e|imagen|veo|lyria|-image|transcribe|guard/i.test(m.id)).sort((x, y) => x.id.localeCompare(y.id));
}
