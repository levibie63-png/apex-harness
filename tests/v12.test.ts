import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger, redact, redactString } from '../src/core/logger.ts';
import { describeTool, summarizeChanges } from '../src/core/plain.ts';
import { AUTO_BRAIN, chooseBrain, classifyTask, type RouterCandidate } from '../src/core/router.ts';
import { parseVerification } from '../src/core/verify.ts';
import { makeHarness, say, serve, sse, tmp } from './helpers.ts';

const text = (t: string) => [{ choices: [{ delta: { content: t } }] }];
const call = (name: string, args: object, id = 'c1') => [{ choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }] }];
const until = async (f: () => boolean | Promise<boolean>, tries = 120) => {
  for (let i = 0; i < tries; i++) {
    if (await f()) return;
    await new Promise(k => setTimeout(k, 40));
  }
  throw new Error('Condition timed out');
};

test('Live Bake-Off Arena: isolated parallel builds, secret exclusion, auto-check, adopt with undo, synthesize, and cleanup', async t => {
  let nA = 0, nB = 0;
  const urlA = await serve(t, (_b, _q, r) => sse(r, ++nA === 1 ? call('write_file', { path: 'index.html', content: '<h1>Winner A</h1>' }) : text('Built version A')));
  const urlB = await serve(t, (_b, _q, r) => sse(r, ++nB === 1 ? call('write_file', { path: 'index.html', content: '<h1>Draft B</h1>' }) : text('Built version B')));
  const home = tmp(t), cwd = tmp(t), { h } = makeHarness(t, home);
  writeFileSync(join(cwd, 'index.html'), '<h1>Original</h1>');
  writeFileSync(join(cwd, '.env'), 'SECRET_KEY=do-not-copy');

  const pA = h.saveProvider({ name: 'Alpha', baseUrl: urlA, noKey: true });
  const pB = h.saveProvider({ name: 'Beta', baseUrl: urlB, noKey: true });

  // Untrusted folder must be rejected
  await assert.rejects(() => h.startArena({ text: 'upgrade page', cwd, brains: [{ provider: pA, model: 'a1' }, { provider: pB, model: 'b1' }] }), /Trust this folder/);

  h.trust(cwd);
  const checkCmd = process.platform === 'win32'
    ? "if ((Get-Content index.html -Raw) -match 'Winner A') { $global:LASTEXITCODE = 0 } else { 'missing winner'; exit 2 }"
    : "grep -q 'Winner A' index.html";

  const arena = await h.startArena({
    text: 'Upgrade the landing page',
    cwd,
    mode: 'auto',
    check: checkCmd,
    brains: [{ provider: pA, model: 'a1' }, { provider: pB, model: 'b1' }],
  });

  await until(() => h.getArena(arena.id).slots.every(sl => sl.status !== 'running'));
  const finished = h.getArena(arena.id);

  // Original workspace is untouched before adoption, and secrets were never copied into sandboxes
  assert.equal(readFileSync(join(cwd, 'index.html'), 'utf8'), '<h1>Original</h1>');
  for (const sl of finished.slots) {
    assert.ok(!existsSync(join(sl.sandboxCwd, '.env')), 'secrets must never enter arena sandboxes');
    assert.equal(sl.status, 'done');
    assert.equal(sl.filesChanged, 1);
  }
  assert.equal(finished.slots[0].check?.passed, true);
  assert.equal(finished.slots[1].check?.passed, false);

  const details = h.arenaDetails(arena.id);
  assert.equal(details.slots[0].previewFile, 'index.html');
  assert.equal(details.slots[0].diffs[0].path, 'index.html');

  // Adopt winner A and confirm Undo safety checkpoint reverts cleanly
  const adopted = await h.adoptArena(arena.id, finished.slots[0].sessionId);
  assert.equal(adopted.applied, 1);
  assert.ok(adopted.sessionId);
  assert.equal(readFileSync(join(cwd, 'index.html'), 'utf8'), '<h1>Winner A</h1>');
  assert.equal(h.getArena(arena.id).winnerSessionId, finished.slots[0].sessionId);

  const adoptMsg = h.get(adopted.sessionId!).messages.at(-1)!;
  assert.ok(adoptMsg.snap, 'adopted build should carry an Undo safety snapshot');
  await h.undo(adopted.sessionId!, adoptMsg.id);
  assert.equal(readFileSync(join(cwd, 'index.html'), 'utf8'), '<h1>Original</h1>');

  // Cleanup removes sandbox directories and arena sessions
  const sandboxPath = finished.slots[0].sandboxCwd;
  await h.removeArena(arena.id);
  assert.ok(!existsSync(sandboxPath));
  assert.equal(h.arenasList().length, 0);
});

test('Rival Verification ("Trust, But Verify"): auto-verifies edits with a second brain and sends findings back to fix', async t => {
  let authorTurns = 0, rivalTurns = 0;
  const authorUrl = await serve(t, (_b, _q, r) => {
    authorTurns++;
    if (authorTurns === 1) return sse(r, call('write_file', { path: 'app.js', content: '// TODO: implement\n' }));
    if (authorTurns === 2) return sse(r, text('All done!'));
    if (authorTurns === 3) return sse(r, call('write_file', { path: 'app.js', content: 'export const ready = true;\n' }));
    return sse(r, text('Fixed placeholder and implemented app.js.'));
  });
  const rivalUrl = await serve(t, (_b, _q, r) => {
    rivalTurns++;
    if (rivalTurns === 1) {
      return sse(r, text('VERIFY_STATUS: FAIL\nSUMMARY: Found an unfinished placeholder in app.js.\nISSUES:\n- app.js still contains a TODO placeholder instead of real logic.'));
    }
    return sse(r, text('VERIFY_STATUS: PASS\nSUMMARY: Looks solid — app.js is cleanly implemented.\nISSUES:\n- None'));
  });

  const home = tmp(t), cwd = tmp(t), { h } = makeHarness(t, home);
  h.trust(cwd);
  const author = h.saveProvider({ name: 'AuthorAI', baseUrl: authorUrl, noKey: true });
  const rival = h.saveProvider({ name: 'RivalAI', baseUrl: rivalUrl, noKey: true });
  h.custom.save({ rivalVerify: true, rivalBrain: { provider: rival, model: 'checker-1' } });

  const s = h.create({ cwd, brain: { provider: author, model: 'builder-1' }, mode: 'auto' });
  await h.send(s.id, { text: 'Implement app.js' });

  const firstReply = h.get(s.id).messages.findLast(m => m.role === 'assistant')!;
  assert.equal(firstReply.verification?.status, 'fail');
  assert.equal(firstReply.verification?.brain.provider, rival);
  assert.match(firstReply.verification?.issues[0] ?? '', /TODO placeholder/);

  // 1-click Send back to fix
  await h.fixVerification(s.id, firstReply.id);
  const secondReply = h.get(s.id).messages.findLast(m => m.role === 'assistant')!;
  assert.equal(secondReply.verification?.status, 'pass');
  assert.equal(readFileSync(join(cwd, 'app.js'), 'utf8'), 'export const ready = true;\n');

  // Verify parser edge case: issues without explicit status downgrade to warn
  const parsed = parseVerification('SUMMARY: Needs look.\nISSUES:\n- Missing error check in index.ts', { provider: rival, model: 'm' });
  assert.equal(parsed.status, 'warn');
  assert.equal(parsed.issues.length, 1);
});

test('Auto-Pilot Brain Router classifies tiers, protects near-limit quotas, and logs quota savings', async t => {
  assert.equal(classifyTask({ text: 'Define DNS briefly', mode: 'plan' }), 'simple');
  assert.equal(classifyTask({ text: 'Fix the bug in src/parser.ts' }), 'coding');
  assert.equal(classifyTask({ text: 'Design a full architecture and security audit for concurrency and deadlock prevention' }), 'complex');
  assert.equal(classifyTask({ text: 'Write a short story about a lighthouse keeper' }), 'creative');
  assert.equal(classifyTask({ text: 'What is in this screenshot?', images: 1 }), 'vision');

  const candidates: RouterCandidate[] = [
    { brain: { provider: 'claude-plan', model: 'opus' }, provider: { id: 'claude-plan', name: 'Claude plan', kind: 'plan', engine: 'claude' }, usedPercent: 88 },
    { brain: { provider: 'ollama', model: 'qwen:7b' }, provider: { id: 'ollama', name: 'Ollama', kind: 'local', engine: 'api', noKey: true }, free: true },
  ];
  const quick = chooseBrain({ text: 'What is HTTP 404?', mode: 'plan', policy: 'balanced', quotaGuard: 80, candidates, fallback: candidates[0].brain });
  assert.equal(quick.brain.provider, 'ollama');
  assert.equal(quick.savedQuota, true);

  const hard = chooseBrain({ text: 'Architect a distributed consensus refactor and security audit', policy: 'quality', quotaGuard: 80, candidates, fallback: candidates[0].brain });
  assert.equal(hard.brain.provider, 'claude-plan');

  // End-to-end Auto-Pilot turn + ledger savings count
  const localUrl = await serve(t, (_b, _q, r) => sse(r, [...text('Quick local reply'), { choices: [], usage: { prompt_tokens: 12, completion_tokens: 4 } }]));
  const home = tmp(t), { h } = makeHarness(t, home);
  const loc = h.saveProvider({ name: 'LocalFast', baseUrl: localUrl, noKey: true });
  h.custom.save({ routerPolicy: 'frugal', failoverOrder: [{ provider: loc, model: 'tiny-3b' }, { provider: 'claude-plan', model: 'opus' }] });
  const s = h.create({ brain: AUTO_BRAIN, mode: 'plan' });
  await h.send(s.id, { text: 'Hi!' });

  const reply = h.get(s.id).messages.at(-1)!;
  assert.equal(reply.brain?.provider, loc);
  assert.equal(reply.routed?.savedQuota, true);
  assert.equal(say(h, s.id), 'Quick local reply');
  const [row] = h.ledger.since(7);
  assert.equal(row.routed, 1);
  assert.equal(row.saved, 1);
});

test('Visual Time Machine serves historical checkpoint blobs safely without touching live files', async t => {
  let n = 0;
  const url = await serve(t, (_b, _q, r) => {
    n++;
    if (n === 1) return sse(r, call('write_file', { path: 'index.html', content: '<h1>Version 1</h1>' }));
    if (n === 2) return sse(r, text('Made v1'));
    if (n === 3) return sse(r, call('write_file', { path: 'index.html', content: '<h1>Version 2</h1>' }));
    return sse(r, text('Made v2'));
  });
  const home = tmp(t), cwd = tmp(t), { h } = makeHarness(t, home);
  h.trust(cwd);
  writeFileSync(join(cwd, '.env'), 'SECRET=1');
  const p = h.saveProvider({ name: 'M', baseUrl: url, noKey: true });
  const s = h.create({ cwd, brain: { provider: p, model: 'm' }, mode: 'auto' });

  await h.send(s.id, { text: 'make v1' });
  const m1 = h.get(s.id).messages.at(-1)!;
  assert.ok(m1.snap?.summary);
  assert.match(m1.snap!.summary!, /Created 1 file/i);

  await h.send(s.id, { text: 'make v2' });
  assert.equal(readFileSync(join(cwd, 'index.html'), 'utf8'), '<h1>Version 2</h1>');

  // Historical blob preview returns Version 1 while disk still has Version 2
  const files = h.listCheckpointFiles(s.id, m1.snap!.after);
  assert.deepEqual(files, ['index.html']);
  const hit = h.readCheckpointFile(s.id, m1.snap!.after, '/index.html');
  assert.equal(hit?.data.toString('utf8'), '<h1>Version 1</h1>');
  assert.equal(h.readCheckpointFile(s.id, m1.snap!.after, '../.env'), null);
  assert.equal(h.readCheckpointFile(s.id, m1.snap!.after, '.env'), null);
});

test('Plain-English Builder View translator produces jargon-free summaries', () => {
  assert.match(describeTool({ type: 'tool', id: '1', name: 'write_file', kind: 'edit', title: 'Write game.html', status: 'done', input: { path: 'src/game.html' }, diffs: [{ path: 'src/game.html', diff: '+a', added: 10, removed: 0 }] }).headline, /Created game\.html/);
  assert.match(describeTool({ type: 'tool', id: '2', name: 'run_command', kind: 'command', title: 'npm test', status: 'done', input: { command: 'npm test' } }).headline, /Ran project tests — Passed/);
  assert.match(summarizeChanges([{ path: 'a.html', how: 'added' }, { path: 'b.css', how: 'changed' }]), /Created 1 file, updated 1 file/);
});

test('Blueprints, Starter Packs, Publish Helper, and Redacted Logger work end-to-end', t => {
  const home = tmp(t), projectDir = tmp(t), shareOut = tmp(t), { h } = makeHarness(t, home);

  // Blueprint scaffolding (preserves existing files)
  writeFileSync(join(projectDir, 'custom.txt'), 'keep');
  const bp = h.createFromBlueprint({ blueprintId: 'browser-game', cwd: projectDir });
  assert.ok(bp.created.includes('index.html'));
  assert.equal(readFileSync(join(projectDir, 'custom.txt'), 'utf8'), 'keep');
  assert.equal(h.trusted(projectDir), true);
  assert.equal(bp.previewFile, 'index.html');

  // Starter Pack install & uninstall
  h.installStarterPack('web-designer');
  assert.ok(h.custom.flows().some(f => f.id === 'design-review'));
  assert.ok(h.custom.agents().some(a => a.id === 'designer'));
  assert.ok(h.skills().some(k => k.name === 'ui-polish'));
  h.uninstallStarterPack('web-designer');
  assert.ok(!h.custom.flows().some(f => f.id === 'design-review'));

  // Publish inspection & clean copy export
  writeFileSync(join(projectDir, '.env'), 'API_KEY=supersecret');
  mkdirSync(join(projectDir, 'node_modules', 'pkg'), { recursive: true });
  writeFileSync(join(projectDir, 'node_modules', 'pkg', 'a.js'), '1');
  const report = h.inspectPublish(projectDir);
  assert.equal(report.kind, 'static-site');
  assert.deepEqual(report.secretFiles, ['.env']);
  assert.throws(() => h.exportPublishCopy(projectDir, join(projectDir, 'sub')), /outside the project/);
  const exported = h.exportPublishCopy(projectDir, shareOut);
  assert.equal(exported.skippedSecrets, 1);
  assert.ok(existsSync(join(shareOut, 'index.html')));
  assert.ok(!existsSync(join(shareOut, '.env')));
  assert.ok(!existsSync(join(shareOut, 'node_modules')));

  // Redacted structured logger
  const logDir = join(tmp(t), 'logs');
  const logger = new Logger(logDir, true);
  logger.log('info', 'test.event', { apiKey: 'sk-1234567890abcdef1234', authorization: 'Bearer abcdefghijklmnop', note: 'Token ghp_1234567890abcdefghij leaked' });
  const raw = readFileSync(logger.file, 'utf8');
  assert.doesNotMatch(raw, /sk-123456|abcdefghijkl|ghp_123456/);
  assert.match(raw, /\[REDACTED\]/);
  assert.equal(redactString('Bearer secret_token_value_123'), '[REDACTED]');
  assert.deepEqual(redact({ password: 'abc', ok: 'fine' }), { password: '[REDACTED]', ok: 'fine' });
});
