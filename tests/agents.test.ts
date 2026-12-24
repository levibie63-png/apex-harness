import { test } from 'node:test'; import assert from 'node:assert/strict'; import { join } from 'node:path';
import { Codex } from '../src/core/engines/codex.ts'; import { pickMode } from '../src/core/engines/acp.ts'; import { limitFrom, resetFrom } from '../src/core/engines/shared.ts'; import { findProgram } from '../src/core/proc.ts';
import { makeHarness, say, serve, sse, tmp } from './helpers.ts'; const fake = join(import.meta.dirname, 'fakes.mjs'), node = findProgram('node')![0];

test('Codex protocol: models, approvals, questions, diffs, limits', async t => {
  const cwd = tmp(t), { h, onAsk } = makeHarness(t, tmp(t), new Codex([node, fake, 'codex'])); h.trust(cwd); const asked: any[] = []; onAsk(a => { asked.push(a); return a.questions ? { allow: true, answers: { q: ['A'] } } : { allow: true }; });
  assert.deepEqual(await h.models('chatgpt-plan'), [{ id: 'gpt-x', name: 'GPT X', isDefault: true, efforts: ['low'] }]);
  const s = h.create({ cwd, brain: { provider: 'chatgpt-plan', model: 'gpt-x' }, mode: 'ask' }); await h.send(s.id, { text: 'go' });
  assert.equal(say(h, s.id), 'accept A policy=on-request/readOnly prompt=go'); assert.equal(asked[0].diffs[0].added, 1); assert.equal((await h.changes(s.id)).session[0].path, 'a.txt');
  await h.send(s.id, { text: 'LIMIT' }); const e = h.get(s.id).messages.at(-1)!.error!; assert.equal(e.code, 'limit'); assert.equal(new Date(e.resetsAt!).getFullYear(), 2099); assert.ok(h.brains().find(b => b.id === 'chatgpt-plan')!.limit);
});
test('ACP protocol: model, mode, one-time approval only, quota text becomes a limit', async t => {
  const cwd = tmp(t), { h } = makeHarness(t, tmp(t)); h.trust(cwd); const p = h.saveProvider({ name: 'Agent', engine: 'acp', command: [node, fake, 'acp'] }), s = h.create({ cwd, brain: { provider: p, model: 'g2' }, mode: 'ask' });
  await h.send(s.id, { text: 'go' }); assert.match(say(h, s.id), /^picked once;set g2;turn 1;/); assert.match(say(h, s.id), /careful software builder[\s\S]*go$/);
  h.update(s.id, { mode: 'plan' }); await h.send(s.id, { text: 'again' }); assert.match(say(h, s.id), /^picked no;set g2 plan;turn 2;again$/, 'plan mode refuses the command; the agent already knows the thread');
  await h.send(s.id, { text: 'QUOTA' }); assert.equal(h.get(s.id).messages.at(-1)!.error?.code, 'limit');
});
test('switching brains mid-thread carries what the new one missed, once', async t => {
  const bodies: any[] = [], url = await serve(t, (b, _q, r) => { bodies.push(b); sse(r, [{ choices: [{ delta: { content: 'the code word is maple' } }] }]); }); const cwd = tmp(t), { h } = makeHarness(t, tmp(t)); h.trust(cwd);
  const api = h.saveProvider({ name: 'Api', baseUrl: url, noKey: true }), acp = h.saveProvider({ name: 'Agent', engine: 'acp', command: [node, fake, 'acp'] }), s = h.create({ cwd, brain: { provider: acp, model: 'g1' }, mode: 'ask' });
  await h.send(s.id, { text: 'one' }); await h.send(s.id, { text: 'two', brain: { provider: api, model: 'm' } }); assert.match(JSON.stringify(bodies[0].messages), /picked once/); assert.equal(h.get(s.id).brain.provider, acp, 'a second opinion does not change the main brain');
  await h.send(s.id, { text: 'three' }); const third = say(h, s.id); assert.match(third, /maple/); assert.doesNotMatch(third.split('turn 2;')[1], /User: one/); await h.send(s.id, { text: 'four' }); assert.doesNotMatch(say(h, s.id), /maple/);
});
test('an agent\'s own approve-everything mode is never chosen', () => { const m = [{ id: 'yolo', name: 'Auto' }, { id: 'default', name: 'Default' }, { id: 'plan', name: 'Plan' }]; assert.equal(pickMode(m, 'auto'), 'default'); assert.equal(pickMode(m, 'plan'), 'plan'); assert.equal(pickMode([{ id: 'yolo', name: 'Auto' }], 'plan'), undefined); });
test('limit messages', () => {
  const now = Date.parse('2026-12-22T21:00:00'); assert.equal(resetFrom('Resets in 30h39m41s.', now), now + (30 * 3600 + 39 * 60 + 41) * 1000); assert.equal(new Date(resetFrom('try again at Dec 26th, 2026 6:08 PM.', now)!).getDate(), 26);
  assert.ok(limitFrom('Claude AI usage limit reached')); assert.equal(limitFrom('I set the speed limit variable to 50'), null); assert.equal(limitFrom('done'), null);
});
