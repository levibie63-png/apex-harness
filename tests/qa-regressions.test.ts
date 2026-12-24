import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyWinner, cloneWorkspace, diffSandbox, snapshotTree } from '../src/core/arena.ts';
import { inspectProject } from '../src/core/publish.ts';
import { parseVerification } from '../src/core/verify.ts';
import { makeHarness, serve, sse, tmp } from './helpers.ts';

const brain = { provider: 'rival', model: 'verifier-1' };
const text = (t: string) => [{ choices: [{ delta: { content: t } }] }];
const call = (name: string, args: object, id = 'c1') => [{ choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }] }];
const until = async (f: () => boolean | Promise<boolean>, tries = 120) => {
  for (let i = 0; i < tries; i++) {
    if (await f()) return;
    await new Promise(k => setTimeout(k, 40));
  }
  throw new Error('Condition timed out');
};

test('Priority 1 — parseVerification fails safe on empty, malformed, unrecognized, conflicting, and contradictory responses', () => {
  // 1. Exact reproduction from external review: empty string must NEVER pass
  const empty = parseVerification('', brain);
  assert.equal(empty.status, 'inconclusive');
  assert.doesNotMatch(empty.summary, /looks solid/i);
  assert.deepEqual(empty.issues, []);

  // 2. Whitespace-only must NEVER pass
  assert.equal(parseVerification('   \r\n\t  ', brain).status, 'inconclusive');

  // 3. Plain prose / malformed output without VERIFY_STATUS must NEVER pass
  const prose = parseVerification('Everything appears fine to me, great job!', brain);
  assert.equal(prose.status, 'inconclusive');

  // 4. Unrecognized status token or echoed prompt template must NEVER pass
  assert.equal(parseVerification('VERIFY_STATUS: MAYBE\nSUMMARY: Not sure', brain).status, 'inconclusive');
  assert.equal(parseVerification('VERIFY_STATUS: PASS | WARN | FAIL\nSUMMARY: Template echo', brain).status, 'inconclusive');
  assert.equal(parseVerification('VERIFY_STATUS: \nSUMMARY: Blank status', brain).status, 'inconclusive');
  assert.equal(parseVerification('VERIFY_STATUS: INCONCLUSIVE\nSUMMARY: Could not read file\nISSUES:\n- None', brain).status, 'inconclusive');

  // 5. Conflicting statuses must be handled conservatively (fail > warn > inconclusive > pass)
  const failThenPass = parseVerification('VERIFY_STATUS: FAIL\nSUMMARY: Broken import\nVERIFY_STATUS: PASS', brain);
  assert.equal(failThenPass.status, 'fail');
  assert.match(failThenPass.summary, /conflicting/i);

  const passThenFail = parseVerification('VERIFY_STATUS: PASS\nVERIFY_STATUS: FAIL\nISSUES:\n- Syntax error in index.ts', brain);
  assert.equal(passThenFail.status, 'fail');
  assert.equal(passThenFail.issues.length, 1);

  const warnThenPass = parseVerification('VERIFY_STATUS: WARN\nVERIFY_STATUS: PASS', brain);
  assert.equal(warnThenPass.status, 'warn');

  const incThenPass = parseVerification('VERIFY_STATUS: INCONCLUSIVE\nVERIFY_STATUS: PASS', brain);
  assert.equal(incThenPass.status, 'inconclusive');

  // 6. Explicit PASS with contradictory concrete issues must downgrade to WARN
  const contradictory = parseVerification(
    'VERIFY_STATUS: PASS\nSUMMARY: Looks good overall.\nISSUES:\n- Hardcoded API key found in src/config.ts\n- Missing error handler in fetch()',
    brain,
  );
  assert.equal(contradictory.status, 'warn');
  assert.equal(contradictory.issues.length, 2);
  assert.match(contradictory.summary, /PASS.*flagged 2 issues/i);

  // 7. Genuine clean PASS with None / No issues passes properly
  const cleanPass = parseVerification('**VERIFY_STATUS:** PASS\nSUMMARY: Verified against src/app.ts.\nISSUES:\n- None', brain, 1234, { independent: true });
  assert.equal(cleanPass.status, 'pass');
  assert.equal(cleanPass.independent, true);
  assert.deepEqual(cleanPass.issues, []);
});

test('Priority 1 — full verification pipeline marks provider errors, empty replies, and aborts as inconclusive (never pass)', async t => {
  let authorTurns = 0;
  const authorUrl = await serve(t, (_b, _q, r) => {
    authorTurns++;
    if (authorTurns === 1) return sse(r, call('write_file', { path: 'app.js', content: 'export const x = 1;\n' }));
    return sse(r, text('Created app.js'));
  });

  // Case A: Rival provider returns HTTP 500 error
  const brokenRivalUrl = await serve(t, (_b, _q, r) => {
    r.writeHead(500, { 'content-type': 'application/json' });
    r.end(JSON.stringify({ error: { message: 'upstream service unavailable' } }));
  });
  // Case B: Rival provider returns prose without VERIFY_STATUS
  const malformedRivalUrl = await serve(t, (_b, _q, r) => sse(r, text('I glanced at it and had no further comments.')));
  // Case C: Rival provider hangs so abort cancels it cleanly
  const hangingRivalUrl = await serve(t, (_b, _q, r) => {
    r.writeHead(200, { 'content-type': 'text/event-stream' });
    // intentionally never closes until client aborts
  });

  const home = tmp(t), cwd = tmp(t), { h } = makeHarness(t, home);
  h.trust(cwd);
  const author = h.saveProvider({ name: 'Author', baseUrl: authorUrl, noKey: true });
  const broken = h.saveProvider({ name: 'BrokenRival', baseUrl: brokenRivalUrl, noKey: true });
  const malformed = h.saveProvider({ name: 'MalformedRival', baseUrl: malformedRivalUrl, noKey: true });
  const hanging = h.saveProvider({ name: 'HangingRival', baseUrl: hangingRivalUrl, noKey: true });

  const s = h.create({ cwd, brain: { provider: author, model: 'a1' }, mode: 'auto' });
  await h.send(s.id, { text: 'Create app.js' });
  const reply = h.get(s.id).messages.findLast(m => m.role === 'assistant')!;

  // Provider error -> inconclusive (never pass), and fixVerification refuses empty inconclusive state
  const vErr = await h.verifyMessage(s.id, reply.id, { provider: broken, model: 'b1' });
  assert.equal(vErr.status, 'inconclusive');
  assert.equal(vErr.independent, true);
  assert.match(vErr.summary, /could not finish/i);
  await assert.rejects(() => h.fixVerification(s.id, reply.id), /did not finish/i);

  // Malformed response -> inconclusive (never pass)
  const vMal = await h.verifyMessage(s.id, reply.id, { provider: malformed, model: 'm1' });
  assert.equal(vMal.status, 'inconclusive');

  // Interrupted / aborted verification -> inconclusive (never stuck in checking, never pass)
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 80);
  const vStop = await h.verifyMessage(s.id, reply.id, { provider: hanging, model: 'h1' }, ac.signal);
  assert.equal(vStop.status, 'inconclusive');
  assert.match(vStop.summary, /stopped/i);

  // Self-verification sets independent: false
  const selfPassUrl = await serve(t, (_b, _q, r) => sse(r, text('VERIFY_STATUS: PASS\nSUMMARY: Ok\nISSUES:\n- None')));
  const selfP = h.saveProvider({ name: 'Self', baseUrl: selfPassUrl, noKey: true });
  const s2 = h.create({ cwd, brain: { provider: selfP, model: 's1' }, mode: 'plan' });
  await h.send(s2.id, { text: 'hi' });
  const r2 = h.get(s2.id).messages.findLast(m => m.role === 'assistant')!;
  const vSelf = await h.verifyMessage(s2.id, r2.id, { provider: selfP, model: 's1' });
  assert.equal(vSelf.status, 'pass');
  assert.equal(vSelf.independent, false);
});

test('Priority 4 — Arena protects concurrent edits, requires approval for deletions, excludes large files visibly, and cleans up failed setup', async t => {
  const src = tmp(t), box = tmp(t), outside = tmp(t);
  writeFileSync(join(src, 'app.js'), 'const v = 1;\n');
  writeFileSync(join(src, 'obsolete.js'), 'old file\n');
  writeFileSync(join(src, '.env'), 'SECRET=topsecret\n');
  writeFileSync(join(src, 'huge.bin'), Buffer.alloc(8_500_000, 7)); // > 8 MB limit
  writeFileSync(join(outside, 'escape.txt'), 'outside secret');
  let symlinkCreated = false;
  try {
    symlinkSync(join(outside, 'escape.txt'), join(src, 'link.txt'));
    symlinkCreated = true;
  } catch { /* Windows without Developer Mode may disallow file symlinks; directory junction fallback tested below */ }

  const base = cloneWorkspace(src, box);
  assert.equal(base.skippedSecrets, 1);
  assert.equal(base.skippedLarge?.length, 1);
  assert.equal(base.skippedLarge?.[0].path, 'huge.bin');
  assert.ok(!existsSync(join(box, '.env')));
  assert.ok(!existsSync(join(box, 'huge.bin')));
  if (symlinkCreated) {
    assert.ok((base.skippedSymlinks ?? 0) >= 1);
    assert.ok(!existsSync(join(box, 'link.txt')));
  }

  // Simulate AI editing app.js and deleting obsolete.js in sandbox
  writeFileSync(join(box, 'app.js'), 'const v = 2;\n');
  writeFileSync(join(box, 'new.js'), 'export const ok = true;\n');
  const { rmSync } = await import('node:fs');
  rmSync(join(box, 'obsolete.js'));

  // User concurrently edits app.js in the REAL workspace while Arena ran!
  writeFileSync(join(src, 'app.js'), 'const v = 999; // user edit\n');

  // Without force: MUST NOT silently overwrite app.js or delete obsolete.js!
  const blocked = applyWinner(src, base, box, false);
  assert.equal(blocked.needsConfirm, true);
  assert.equal(blocked.applied, 0);
  assert.deepEqual(blocked.conflicts, ['app.js']);
  assert.deepEqual(blocked.deletions, ['obsolete.js']);
  assert.equal(readFileSync(join(src, 'app.js'), 'utf8'), 'const v = 999; // user edit\n');
  assert.ok(existsSync(join(src, 'obsolete.js')));
  assert.ok(!existsSync(join(src, 'new.js')));

  // Diff accurately reports deletion and large binary exclusion
  const diff = diffSandbox(base, src, box);
  assert.deepEqual(diff.deletions, ['obsolete.js']);

  // With force = true (explicit user approval): applies cleanly
  const applied = applyWinner(src, base, box, true);
  assert.equal(applied.needsConfirm, false);
  assert.equal(applied.applied, 3);
  assert.equal(readFileSync(join(src, 'app.js'), 'utf8'), 'const v = 2;\n');
  assert.ok(!existsSync(join(src, 'obsolete.js')));
  assert.ok(existsSync(join(src, 'new.js')));

  // Failed arena setup (e.g. blocked destructive check command or bad provider) leaves zero orphan dirs/sessions
  const home = tmp(t), { h } = makeHarness(t, home);
  h.trust(src);
  const url = await serve(t, (_b, _q, r) => sse(r, text('ok')));
  const p = h.saveProvider({ name: 'P', baseUrl: url, noKey: true });
  await assert.rejects(
    () => h.startArena({ text: 'test', cwd: src, check: 'rm -rf /', brains: [{ provider: p, model: 'm1' }, { provider: p, model: 'm2' }] }),
    /blocked by safety policy/i,
  );
  await assert.rejects(
    () => h.startArena({ text: 'test', cwd: src, brains: [{ provider: p, model: 'm1' }, { provider: 'nonexistent', model: 'm2' }] }),
    /no longer set up/i,
  );
  assert.equal(h.arenasList().length, 0);
  assert.equal(h.list().length, 0);
});

test('Priority 4 & 5 — Arena adoptArena preserves Undo checkpoint after conflict confirmation and Publish Helper detects inline secrets', async t => {
  let nA = 0;
  const urlA = await serve(t, (_b, _q, r) => sse(r, ++nA === 1 ? call('delete_file', { path: 'old.txt' }) : text('Deleted old.txt')));
  const urlB = await serve(t, (_b, _q, r) => sse(r, text('No edits')));
  const home = tmp(t), cwd = tmp(t), { h, events } = makeHarness(t, home);
  writeFileSync(join(cwd, 'old.txt'), 'important content');
  writeFileSync(join(cwd, 'index.html'), '<h1>Hi</h1>');
  h.trust(cwd);
  const pA = h.saveProvider({ name: 'A', baseUrl: urlA, noKey: true });
  const pB = h.saveProvider({ name: 'B', baseUrl: urlB, noKey: true });

  const arena = await h.startArena({ text: 'Clean up old.txt', cwd, mode: 'auto', brains: [{ provider: pA, model: 'a' }, { provider: pB, model: 'b' }] });
  await until(() => h.getArena(arena.id).slots.every(sl => sl.status !== 'running'));
  assert.ok(events.some(e => e.type === 'ask' && e.ask.tool === 'delete_file'), 'delete_file inside Arena must still ask for approval');

  // Adopting a slot that deletes files requires confirmation first (does not delete or create session yet)
  const firstTry = await h.adoptArena(arena.id, arena.slots[0].sessionId, false);
  assert.equal(firstTry.needsConfirm, true);
  assert.deepEqual(firstTry.deletions, ['old.txt']);
  assert.ok(existsSync(join(cwd, 'old.txt')));

  // Confirm with force=true -> deletes file AND preserves Undo safety checkpoint!
  const confirmed = await h.adoptArena(arena.id, arena.slots[0].sessionId, true);
  assert.equal(confirmed.needsConfirm, false);
  assert.ok(confirmed.sessionId);
  assert.ok(!existsSync(join(cwd, 'old.txt')));
  const msg = h.get(confirmed.sessionId!).messages.at(-1)!;
  assert.ok(msg.snap);
  await h.undo(confirmed.sessionId!, msg.id);
  assert.equal(readFileSync(join(cwd, 'old.txt'), 'utf8'), 'important content');

  // Publish Helper inline secret scanner catches hardcoded keys inside code files
  const syntheticKey = ['sk', 'proj', '1234567890abcdefghijklmno'].join('-');
  writeFileSync(join(cwd, 'app.js'), `const key = "${syntheticKey}";\n`);
  const pub = inspectProject(cwd);
  const inlineCheck = pub.checks.find(c => /hardcoded/i.test(c.label));
  assert.ok(inlineCheck);
  assert.equal(inlineCheck!.ok, false);
  assert.match(inlineCheck!.note, /app\.js/);
});
