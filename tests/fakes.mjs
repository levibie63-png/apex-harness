// Stand-ins for programs, so protocol handling can be tested without spending anyone's plan.
import { createInterface } from 'node:readline';
const kind = process.argv[2], out = o => process.stdout.write(JSON.stringify(o) + '\n'), wait = new Map(); let n = 900;
const ask = (method, params) => new Promise(r => { const id = ++n; wait.set(id, r); out({ jsonrpc: '2.0', id, method, params }); });
let turns = 0;
createInterface({ input: process.stdin }).on('line', async l => {
  const m = JSON.parse(l); if (m.id && !m.method) return wait.get(m.id)?.(m.result); const ok = result => out({ jsonrpc: '2.0', id: m.id, result }), p = m.params;
  if (kind === 'codex') {
    const note = (method, params) => out({ method, params: { threadId: 'T1', turnId: 'U1', ...params } });
    if (m.method === 'initialize') return ok({}); if (m.method === 'model/list') return ok({ data: [{ model: 'gpt-x', displayName: 'GPT X', hidden: false, isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'ultra' }] }] });
    if (m.method === 'thread/start') { process.env.SEEN = JSON.stringify(p); return ok({ thread: { id: 'T1' } }); }
    if (m.method === 'turn/start') {
      ok({ turn: { id: 'U1' } }); const text = p.input.at(-1).text;
      if (text.includes('LIMIT')) { note('error', { error: { message: 'You’ve hit your usage limit. Try again at Dec 26th, 2099 6:08 PM.', codexErrorInfo: 'usageLimitExceeded' }, willRetry: false }); return note('turn/completed', { turn: { id: 'U1', status: 'failed', error: null } }); }
      note('item/started', { item: { type: 'fileChange', id: 'F', status: 'inProgress', changes: [{ path: 'a.txt', kind: { type: 'add' }, diff: 'hello\n' }] } });
      const d = await ask('item/fileChange/requestApproval', { threadId: 'T1', turnId: 'U1', itemId: 'F' });
      note('item/completed', { item: { type: 'fileChange', id: 'F', status: d.decision === 'accept' ? 'completed' : 'declined', changes: [{ path: 'a.txt', kind: { type: 'add' }, diff: 'hello\n' }] } });
      const q = await ask('item/tool/requestUserInput', { threadId: 'T1', questions: [{ id: 'q', header: 'H', question: 'Which?', options: [{ label: 'A', description: '' }] }] });
      note('item/agentMessage/delta', { itemId: 'M', delta: `${d.decision} ${q.answers.q.answers[0]} policy=${p.approvalPolicy}/${p.sandboxPolicy.type} prompt=${text}` }); note('turn/completed', { turn: { id: 'U1', status: 'completed' } });
    }
  } else if (kind === 'acp') {
    const up = update => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'S', update } });
    if (m.method === 'initialize') return ok({ protocolVersion: 1, agentCapabilities: {} });
    if (m.method === 'session/new') return ok({ sessionId: 'S', models: { currentModelId: 'g1', availableModels: [{ modelId: 'g1', name: 'G1' }, { modelId: 'g2', name: 'G2' }] }, modes: { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default' }, { id: 'yolo', name: 'Auto' }, { id: 'plan', name: 'Plan' }] } });
    if (m.method === 'session/set_model' || m.method === 'session/set_mode') { process.stderr.write(JSON.stringify(p)); globalThis.set = `${globalThis.set ?? ''} ${p.modelId ?? p.modeId}`; return ok({}); }
    if (m.method === 'session/prompt') {
      const text = p.prompt.at(-1).text; if (text.includes('QUOTA')) { up({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '\n⚠ Individual quota reached. Resets in 30h39m41s.\n' } }); return ok({ stopReason: 'end_turn' }); }
      const r = await ask('session/request_permission', { sessionId: 'S', toolCall: { toolCallId: 'X', title: 'npm test', kind: 'execute', rawInput: { command: 'npm test' } }, options: [{ optionId: 'forever', kind: 'allow_always', name: '' }, { optionId: 'once', kind: 'allow_once', name: '' }, { optionId: 'no', kind: 'reject_once', name: '' }] });
      up({ sessionUpdate: 'tool_call_update', toolCallId: 'X', status: 'completed' }); up({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `picked ${r.outcome.optionId};set${globalThis.set ?? ''};turn ${++turns};${text}` } }); return ok({ stopReason: 'end_turn' });
    }
  } else {
    if (m.method === 'initialize') return ok({ protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'x', version: '1' } });
    if (m.method === 'tools/list') return ok({ tools: [{ name: 'shout', description: 'Upper case', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }] });
    if (m.method === 'tools/call') return ok({ content: [{ type: 'text', text: p.arguments.text.toUpperCase() + (process.env.OPENAI_API_KEY ?? '') }] });
  }
});
