import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, writeFileSync, existsSync } from 'node:fs'; import { join } from 'node:path';
import { makeHarness, say, serve, sse, tmp } from './helpers.ts'; import { fit, toMsgs } from '../src/core/engines/api.ts'; import { listModels, thinkSplitter } from '../src/core/engines/wires.ts'; import type { Wire } from '../src/core/types.ts';

const reply: Record<Wire, (text: string) => unknown[]> = {
  chat: t => [{ choices: [{ delta: { content: t } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } }],
  responses: t => [{ type: 'response.output_text.delta', delta: t }, { type: 'response.output_item.done', item: { id: 'm', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: t }] } }, { type: 'response.completed', response: { usage: { input_tokens: 5, output_tokens: 2 } } }],
  anthropic: t => [{ type: 'message_start', message: { usage: { input_tokens: 5 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } }],
  ollama: t => [{ message: { content: t } }, { done: true, prompt_eval_count: 5, eval_count: 2 }],
};
const args = { path: 'hello.txt', content: 'hi there' }, half = JSON.stringify(args);
const call: Record<Wire, unknown[]> = {
  chat: [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'write_file', arguments: half.slice(0, 9) }, extra_content: { google: { thought_signature: 'SIG' } } }] } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: half.slice(9) } }] } }] }],
  responses: [{ type: 'response.output_item.done', item: { id: 'r', type: 'reasoning', encrypted_content: 'ENC', summary: [] } }, { type: 'response.output_item.done', item: { id: 'f', type: 'function_call', call_id: 'c1', name: 'write_file', arguments: half } }, { type: 'response.completed', response: {} }],
  anthropic: [{ type: 'message_start', message: {} }, { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hm' } }, { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'SIG' } }, { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'c1', name: 'write_file', input: {} } }, { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: half } }],
  ollama: [{ message: { content: '', tool_calls: [{ function: { name: 'write_file', arguments: args } }] } }, { done: true }],
};
const echo: Record<Wire, RegExp> = { chat: /"thought_signature":"SIG"/, responses: /"encrypted_content":"ENC"/, anthropic: /"signature":"SIG"/, ollama: /"role":"tool"/ };

for (const wire of ['chat', 'responses', 'anthropic', 'ollama'] as Wire[]) test(`${wire}: streams, runs a tool after approval, and feeds the result back`, async t => {
  const bodies: any[] = [], heads: any[] = [], url = await serve(t, (b, q, r) => { bodies.push(b); heads.push(q.headers); const ev = bodies.length === 1 ? call[wire] : reply[wire]('All done'); if (wire === 'ollama') { for (const e of ev) r.write(JSON.stringify(e) + '\n'); r.end(); } else sse(r, ev); });
  const home = tmp(t), cwd = tmp(t), { h, events } = makeHarness(t, home); h.trust(cwd);
  const p = h.saveProvider({ name: 'Mock', baseUrl: url, wire }); h.setKey(p, 'test-key-123');
  const s = h.create({ cwd, brain: { provider: p, model: 'm' }, mode: 'ask' }); await h.send(s.id, { text: 'make a file' });
  const m = h.get(s.id).messages.at(-1)!; assert.equal(m.error, undefined, m.error?.message);
  assert.equal(readFileSync(join(cwd, 'hello.txt'), 'utf8'), 'hi there'); assert.equal(events.filter(e => e.type === 'ask').length, 1); assert.match(say(h, s.id), /All done/);
  assert.match(JSON.stringify(bodies[1]), echo[wire]); assert.ok(wire === 'anthropic' ? heads[0]['x-api-key'] === 'test-key-123' : heads[0].authorization === 'Bearer test-key-123');
  assert.ok(!JSON.stringify(h.state()).includes('test-key-123'), 'keys never reach the interface'); assert.ok(!readFileSync(join(home, 'settings.json'), 'utf8').includes('test-key-123'));
});
test('declining an edit leaves the disk alone and tells the model', async t => {
  const bodies: any[] = [], url = await serve(t, (b, _q, r) => { bodies.push(b); sse(r, bodies.length === 1 ? call.chat : reply.chat('ok')); }); const cwd = tmp(t), { h, onAsk } = makeHarness(t, tmp(t)); h.trust(cwd); onAsk(() => ({ allow: false }));
  const p = h.saveProvider({ name: 'Mock', baseUrl: url, noKey: true }), s = h.create({ cwd, brain: { provider: p, model: 'm' }, mode: 'ask' }); await h.send(s.id, { text: 'x' });
  assert.ok(!existsSync(join(cwd, 'hello.txt'))); assert.match(JSON.stringify(bodies[1]), /declined/); const tool = h.get(s.id).messages.at(-1)!.parts.find(p => p.type === 'tool'); assert.equal(tool?.type === 'tool' && tool.status, 'denied');
});
test('an untrusted folder is never written to, even in auto', async t => {
  let n = 0; const url = await serve(t, (_b, _q, r) => sse(r, n++ ? reply.chat('ok') : call.chat)); const cwd = tmp(t), { h, events } = makeHarness(t, tmp(t)); const p = h.saveProvider({ name: 'Mock', baseUrl: url, noKey: true });
  const s = h.create({ cwd, brain: { provider: p, model: 'm' }, mode: 'auto' }); await h.send(s.id, { text: 'x' }); assert.ok(!existsSync(join(cwd, 'hello.txt'))); assert.ok(!events.some(e => e.type === 'ask'));
});
test('options a service rejects are dropped and retried', async t => {
  const bodies: any[] = [], url = await serve(t, (b, _q, r) => { bodies.push(b); if (b.tools) { r.writeHead(400); return r.end(JSON.stringify({ error: { message: 'this model does not support tools' } })); } if (b.stream_options) { r.writeHead(400); return r.end('{"error":{"message":"unknown field stream_options"}}'); } sse(r, reply.chat('fine')); });
  const { h } = makeHarness(t, tmp(t)), p = h.saveProvider({ name: 'Mock', baseUrl: url, noKey: true }), s = h.create({ brain: { provider: p, model: 'm' } }); await h.send(s.id, { text: 'x' }); assert.equal(say(h, s.id), 'fine'); assert.equal(bodies.length, 3);
});
test('a limit switches to the next brain with the whole thread, only when asked to', async t => {
  const got: any[] = [], full = await serve(t, (_b, _q, r) => { r.writeHead(429, { 'retry-after': '3600' }); r.end('{"error":{"message":"Usage limit reached. Try again in 2h 5m"}}'); }), good = await serve(t, (b, _q, r) => { got.push(b); sse(r, reply.chat('from B')); });
  const { h } = makeHarness(t, tmp(t)), a = h.saveProvider({ name: 'A', baseUrl: full, noKey: true }), b = h.saveProvider({ name: 'B', baseUrl: good, noKey: true }); const s = h.create({ brain: { provider: a, model: 'm' } });
  await h.send(s.id, { text: 'first' }); let m = h.get(s.id).messages.at(-1)!; assert.equal(m.error?.code, 'limit'); assert.ok(Math.abs(m.error!.resetsAt! - Date.now() - 7_500_000) < 20_000); assert.equal(got.length, 0);
  h.custom.save({ failover: 'auto', failoverOrder: [{ provider: b, model: 'm2' }] }); await h.send(s.id, { text: 'second' }); assert.equal(say(h, s.id), 'from B'); assert.equal(h.get(s.id).brain.provider, b); assert.match(JSON.stringify(got[0].messages), /first/);
});
test('the free-tier guard stops paid models before anything is sent', async t => { const { h } = makeHarness(t, tmp(t)); h.setKey('google', 'abc123abc123'); const s = h.create({ brain: { provider: 'google', model: 'gemini-4-neon' } }); await h.send(s.id, { text: 'x' }); assert.equal(h.get(s.id).messages.at(-1)!.error?.code, 'guard'); });
test('keys only go to safe addresses and do not follow a changed one', t => {
  const { h } = makeHarness(t, tmp(t)); assert.throws(() => h.saveProvider({ name: 'X', baseUrl: 'http://example.com/v1' }), /https/); assert.throws(() => h.saveProvider({ name: 'X', baseUrl: 'https://a:b@example.com' })); assert.throws(() => h.saveProvider({ id: 'openai', name: 'X', baseUrl: 'https://evil.test' }));
  const id = h.saveProvider({ name: 'X', baseUrl: 'https://a.example/v1' }); h.setKey(id, 'k12345'); h.saveProvider({ id, name: 'X', baseUrl: 'https://b.example/v1' }); assert.equal(h.brains().find(b => b.id === id)!.hasKey, false);
});
test('stop ends a running reply', async t => { const url = await serve(t, (_b, _q, r) => { r.writeHead(200); r.write(`data: ${JSON.stringify(reply.chat('partial')[0])}\n\n`); }); const { h } = makeHarness(t, tmp(t)), p = h.saveProvider({ name: 'M', baseUrl: url, noKey: true }), s = h.create({ brain: { provider: p, model: 'm' } }); const run = h.send(s.id, { text: 'x' }); await new Promise(r => setTimeout(r, 300)); await h.stop(s.id); await run; assert.equal(h.get(s.id).messages.at(-1)!.error?.code, 'stopped'); assert.equal(say(h, s.id), 'partial'); });
test('think tags split across chunks go to the thinking stream', () => { let a = '', b = ''; const s = thinkSplitter(x => a += x, x => b += x); for (const c of ['hi <th', 'ink>deep', ' idea</thi', 'nk> bye <b']) s.push(c); s.end(); assert.equal(a, 'hi  bye <b'); assert.equal(b, 'deep idea'); });
test('history fitting never orphans a tool result', () => { const h: any[] = []; for (let i = 0; i < 6; i++) h.push({ id: '', role: 'user', at: 0, parts: [{ type: 'text', text: 'q'.repeat(400) }] }, { id: '', role: 'assistant', at: 0, parts: [{ type: 'tool', id: `t${i}`, name: 'x', kind: 'read', title: '', status: 'done', input: {}, output: 'o'.repeat(400), step: 0 }, { type: 'text', text: 'a' }] }); const f = fit(toMsgs(h), 500); assert.ok(f.dropped > 0); assert.equal(f.msgs[0].role, 'user'); });
test('retry with another brain answers the same question without repeating it', async t => {
  const got: any[] = [], full = await serve(t, (_b, _q, r) => { r.writeHead(429, { 'retry-after': '3600' }); r.end('{"error":{"message":"quota exceeded"}}'); }), good = await serve(t, (b, _q, r) => { got.push(b); sse(r, reply.chat('hello')); });
  const { h } = makeHarness(t, tmp(t)), a = h.saveProvider({ name: 'A', baseUrl: full, noKey: true }), b = h.saveProvider({ name: 'B', baseUrl: good, noKey: true }), s = h.create({ brain: { provider: a, model: 'm' } });
  await h.send(s.id, { text: 'question' }); await h.retry(s.id, { provider: b, model: 'm' }); assert.deepEqual(h.get(s.id).messages.map(m => m.role), ['user', 'assistant']); assert.equal(say(h, s.id), 'hello'); assert.equal(JSON.stringify(got[0].messages).split('question').length, 2);
});
test('a model stuck in a loop is stopped, and long normal answers are not', async t => {
  const line = 'I will now write the greeting for your boat. I have a greeting ready for your boat, short and to the point. ', real = Array.from({ length: 400 }, (_, i) => `Row ${i}: the value of item ${i * 7} is ${i * i}. `);
  let loop = true, open = true; const url = await serve(t, (_b, q, r) => { r.writeHead(200, { 'content-type': 'text/event-stream' }); const send = (c: string) => r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`); if (!loop) { real.forEach(send); r.end('data: [DONE]\n\n'); return; } const i = setInterval(() => send(line), 2); r.on('close', () => { open = false; clearInterval(i); }); });
  const { h } = makeHarness(t, tmp(t)), p = h.saveProvider({ name: 'M', baseUrl: url, noKey: true }), s = h.create({ brain: { provider: p, model: 'm' } });
  await h.send(s.id, { text: 'greet' }); const m = h.get(s.id).messages.at(-1)!; assert.ok(m.parts.some(x => x.type === 'notice' && /repeating itself/.test(x.text))); assert.ok(say(h, s.id).length < 6000); await new Promise(r => setTimeout(r, 50)); assert.equal(open, false);
  loop = false; await h.send(s.id, { text: 'table' }); assert.equal(say(h, s.id).trim(), real.join('').trim());
});
test('Ollama models that cannot chat are not offered', async t => {
  const url = await serve(t, (_b, _q, r) => r.end(JSON.stringify({ models: [{ name: 'video:5b' }, { name: 'chat:2b', capabilities: ['completion'] }, { name: 'emb', capabilities: ['embedding'] }] })));
  assert.deepEqual((await listModels({ id: 'o', name: 'O', kind: 'local', engine: 'api', wire: 'ollama', baseUrl: url } as any)).map(m => m.id), ['chat:2b']);
});
