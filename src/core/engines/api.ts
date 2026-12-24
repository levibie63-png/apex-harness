// APEX's own agent loop, for models that are only a model: API services and local ones.
import { askModel, type Msg, type ToolCall } from './wires.ts';
import type { ToolBox } from '../tools/toolbox.ts';
import { EngineError, type Message, type ToolPart, type TurnRequest, type TurnResult, type Usage } from '../types.ts';

const size = (m: Msg) => (m.role === 'assistant' ? m.text.length + JSON.stringify(m.calls).length : m.role === 'tool' ? m.output.length : m.text.length + (m.images?.length ?? 0) * 4000) / 3.6;

/** Rebuild a provider-neutral history from what the thread shows. */
export function toMsgs(history: Message[]): Msg[] {
  const out: Msg[] = [];
  for (const m of history) {
    if (m.role === 'user') { out.push({ role: 'user', text: m.parts.map(p => p.type === 'text' ? p.text : p.type === 'image' ? '[image shared earlier]' : '').join('\n').trim() }); continue; }
    let text = '', calls: ToolCall[] = [], tools: Msg[] = [], step: number | undefined;
    const flush = () => { if (text.trim() || calls.length) out.push({ role: 'assistant', text: text.trim(), calls }); out.push(...tools); text = ''; calls = []; tools = []; };
    for (const p of m.parts) {
      if (p.type === 'text') { if (calls.length) flush(); text += p.text; }
      if (p.type === 'tool') {
        if (calls.length && p.step !== step) flush(); step = p.step;
        if (p.step === undefined) { text += `\n(Used ${p.name}: ${p.title.slice(0, 200)})\n`; continue; } // run by another engine
        calls.push({ id: p.id, name: p.name, args: p.input ?? {}, extra: p.extra }); tools.push({ role: 'tool', id: p.id, name: p.name, output: (p.output ?? '').slice(0, 4000), error: p.status !== 'done' });
      }
    }
    if (m.error?.code === 'stopped') text += '\n[the user stopped this reply here]';
    flush();
  }
  return out;
}
/** Drop the oldest exchanges until the rest fits, never splitting a tool call from its result. */
export function fit(msgs: Msg[], budget: number): { msgs: Msg[]; dropped: number } {
  let total = msgs.reduce((n, m) => n + size(m), 0), i = 0;
  while (total > budget && i < msgs.length - 1) { total -= size(msgs[i++]); while (i < msgs.length - 1 && msgs[i].role !== 'user') total -= size(msgs[i++]); }
  return { msgs: msgs.slice(i), dropped: i };
}

/** Small models can fall into saying the same lines forever. True once the latest stretch has come round eight times. */
export function loopWatch() {
  let t = '', since = 0;
  return (d: string) => { t = (t + d).slice(-9000); since += d.length; if (since < 300) return false; since = 0; const tail = t.slice(-160); return tail.length === 160 && new Set(tail).size > 10 && t.split(tail).length > 8; };
}
export async function runApi(r: TurnRequest, box: ToolBox, context: number): Promise<TurnResult> {
  const p = r.provider;
  if (!p.noKey && !r.key) throw new EngineError('auth', `Add a key for ${p.name} in Settings.`);
  if (!r.brain.model) throw new EngineError('model', `Choose a model for ${p.name}.`);
  if (p.freeOnly && !r.settings.freeGuardOff.includes(p.id) && !new RegExp(p.freeOnly, 'i').test(r.brain.model)) throw new EngineError('guard', `${r.brain.model} is not on ${p.name}'s free list, so APEX did not send it. You can turn this guard off in Settings.`);
  const tools = box.specs(), msgs: Msg[] = [...toMsgs(r.history), { role: 'user', text: r.prompt, images: r.images }];
  const total: Usage = { input: 0, output: 0, cached: 0 }, seen = new Map<string, number>(), ids = new Set<string>(); let told = false;
  const reserve = Math.min(8000, context * 0.25) + (r.instructions.length + JSON.stringify(tools).length) / 3.6;

  for (let step = 0; step < r.settings.maxSteps; step++) {
    const f = fit(msgs, Math.max(1500, context - reserve));
    if (f.dropped && !told) { told = true; r.emit({ type: 'notice', tone: 'info', text: 'This thread is longer than the model can hold, so the oldest messages were left out.' }); }
    const loop = new AbortController(), watch = loopWatch(), hear = (type: 'text' | 'thinking') => (d: string) => { if (loop.signal.aborted) return; r.emit({ type, delta: d }); if (watch(d)) loop.abort(); };
    let s; try { s = await askModel({ provider: p, key: r.key, model: r.brain.model, effort: r.brain.effort, system: r.instructions, messages: f.msgs, tools, signal: AbortSignal.any([r.signal, loop.signal]), context, onText: hear('text'), onThinking: hear('thinking') }); }
    catch (e) { if (!loop.signal.aborted || r.signal.aborted) throw e; r.emit({ type: 'notice', tone: 'warn', text: `${r.brain.model} started repeating itself, so APEX stopped it. Ask again in other words, or try a larger model.` }); return {}; }
    if (s.usage) { total.input += s.usage.input; total.output += s.usage.output; total.cached! += s.usage.cached ?? 0; r.emit({ type: 'usage', usage: { ...total } }); }
    if (!s.calls.length) {
      if (s.cut) r.emit({ type: 'notice', tone: 'warn', text: 'The reply hit the length limit. Say "continue" to get the rest.' });
      else if (!s.text.trim() && !step) return { error: { code: 'other', message: `${r.brain.model} returned an empty reply.` } };
      return {};
    }
    for (const c of s.calls) { if (ids.has(c.id) && !s.raw) c.id = `${c.id}_${step}`; ids.add(c.id); } // some services number calls from zero every step
    msgs.push({ role: 'assistant', text: s.text, calls: s.calls, raw: s.raw, reasoning: s.reasoning });
    // Helpers asked for in the same step work side by side; everything else keeps its order.
    const helpers = s.calls.filter(c => c.name === 'ask_helper' && !c.bad).slice(0, 6), early = new Map(helpers.length > 1 ? helpers.map(c => { r.emit({ type: 'tool', tool: { type: 'tool', id: c.id, name: c.name, kind: box.kind(c.name), title: box.title(c.name, c.args), status: 'running', input: c.args, extra: c.extra, step } }); return [c, box.call(c.name, c.args, r)] as const; }) : []);
    for (const c of s.calls) {
      const sig = c.name + JSON.stringify(c.args), n = (seen.get(sig) ?? 0) + 1; seen.set(sig, n);
      const base: ToolPart = { type: 'tool', id: c.id, name: c.name, kind: box.kind(c.name), title: box.title(c.name, c.args), status: 'running', input: c.args, extra: c.extra, step };
      r.emit({ type: 'tool', tool: base });
      const x = c.bad ? { status: 'error' as const, output: `The arguments were not valid JSON: ${c.bad.slice(0, 200)}` }
        : n > 3 ? { status: 'error' as const, output: 'You already made this exact call three times. Try something different, or explain what is blocking you.' }
        : await (early.get(c) ?? box.call(c.name, c.args, r));
      r.emit({ type: 'tool', tool: { ...base, ...x } });
      msgs.push({ role: 'tool', id: c.id, name: c.name, output: x.output, error: x.status !== 'done' });
      if (r.signal.aborted) return { error: { code: 'stopped', message: 'Stopped.' } };
    }
    if (s.text) r.emit({ type: 'text', delta: '\n\n' });
  }
  return { error: { code: 'other', message: `Stopped after ${r.settings.maxSteps} steps. Say "continue" to keep going.` } };
}
