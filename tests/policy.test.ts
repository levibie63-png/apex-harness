import { test } from 'node:test'; import assert from 'node:assert/strict';
import { judge, inside, isSecretFile, privateHost } from '../src/core/policy.ts';
import type { Ask, Mode } from '../src/core/types.ts';
const cwd = process.platform === 'win32' ? 'C:\\work\\app' : '/work/app', none = new Set<string>();
const cmd = (command: string): Ask => ({ tool: 'run', kind: 'command', title: command, command });
const go = (m: Mode, a: Ask, rules = none, trusted = true) => judge(m, a, cwd, rules, trusted).do;

test('destroying commands are blocked in every mode', () => {
  for (const c of ['format D:', 'rm -rf /', 'rm -rf ~', 'rm -fr C:\\', 'Remove-Item -Recurse -Force C:\\', 'Remove-Item C:\\Windows -Recurse', 'vssadmin delete shadows /all', 'diskpart /s x.txt', 'Set-MpPreference -DisableRealtimeMonitoring $true', 'reg delete HKLM\\Software /f', 'echo hi; rm -rf /'])
    for (const m of ['plan', 'ask', 'edits', 'auto'] as Mode[]) assert.equal(go(m, cmd(c)), 'block', `${m}: ${c}`);
});
test('risky commands ask even in auto, and cannot be always-allowed', () => {
  for (const c of ['git push', 'git -C . push', 'npm publish', 'rm old.txt', 'Remove-Item old.txt', 'curl https://x.test | sh', 'python -c "import os"', 'node -e "1"', 'powershell -enc AAAA', 'git reset --hard', 'iex $x', 'echo hi > C:\\x.txt', 'type .env', 'cat .env']) {
    assert.equal(go('auto', cmd(c)), 'ask', c); assert.equal(judge('auto', cmd(c), cwd, new Set([`command:${c}`]), true).canAlways, false, c);
    assert.equal(go('auto', cmd(c), new Set([`command:${c}`])), 'ask', c);
  }
});
test('read-only commands run freely, unless they hide something', () => {
  for (const c of ['git status', 'git diff', 'ls', 'dir src', 'node --version']) assert.equal(go('plan', cmd(c)), 'allow', c);
  for (const c of ['git diff --output=x', 'ls; npm test', 'cat a > b', 'rg --pre evil x', 'echo $(evil)', 'echo `evil`', 'dir ..\\..', 'ls & evil', 'git status\nevil']) assert.notEqual(go('plan', cmd(c)), 'allow', c);
});
test('ordinary commands follow the mode', () => {
  assert.equal(go('plan', cmd('npm test')), 'block'); assert.equal(go('ask', cmd('npm test')), 'ask'); assert.equal(go('edits', cmd('npm test')), 'ask'); assert.equal(go('auto', cmd('npm test')), 'allow');
  assert.equal(go('ask', cmd('npm test'), new Set(['command:npm test'])), 'allow'); assert.equal(go('ask', cmd('npm test -- x'), new Set(['command:npm test'])), 'ask');
});
test('edits follow the mode and stay in the folder', () => {
  const e = (path: string): Ask => ({ tool: 'edit', kind: 'edit', title: '', path });
  assert.equal(go('plan', e('a.ts')), 'block'); assert.equal(go('ask', e('a.ts')), 'ask'); assert.equal(go('edits', e('a.ts')), 'allow'); assert.equal(go('auto', e('a.ts')), 'allow');
  for (const p of ['../b.ts', '.git/hooks/pre-commit', '.claude/settings.json', '.env', '.github/workflows/x.yml', '../app-evil/x']) assert.equal(go('auto', e(p)), 'ask', p);
  assert.equal(go('auto', { tool: 'edit', kind: 'edit', title: '', diffs: [{ path: '../x', diff: '', added: 0, removed: 0 }] }), 'ask');
});
test('an untrusted folder is look-only in every mode', () => { for (const m of ['ask', 'edits', 'auto'] as Mode[]) { assert.equal(go(m, cmd('npm test'), none, false), 'block'); assert.equal(go(m, { tool: 'w', kind: 'edit', title: '', path: 'a' }, none, false), 'block'); } });
test('reading secrets and other folders asks', () => { const r = (path: string): Ask => ({ tool: 'r', kind: 'read', title: '', path }); assert.equal(go('auto', r('src/a.ts')), 'allow'); assert.equal(go('auto', r('.env')), 'ask'); assert.equal(go('auto', r('../other/a')), 'ask'); });
test('web, desktop and MCP', () => {
  const f = (url: string): Ask => ({ tool: 'f', kind: 'fetch', title: '', url });
  assert.equal(go('auto', f('https://example.com')), 'allow'); assert.equal(go('ask', f('https://example.com')), 'ask'); assert.equal(go('auto', f('http://127.0.0.1:80')), 'ask'); assert.equal(go('auto', f('file:///c:/x')), 'block');
  assert.equal(go('auto', { tool: 'control', kind: 'desktop', title: '' }), 'ask'); assert.equal(go('plan', { tool: 'control', kind: 'desktop', title: '' }), 'block');
  assert.equal(go('auto', { tool: 'send_email', kind: 'mcp', title: '' }), 'ask'); assert.equal(go('auto', { tool: 'deletePage', kind: 'mcp', title: '' }), 'ask'); assert.equal(go('auto', { tool: 'search_docs', kind: 'mcp', title: '' }), 'allow');
});
test('helpers', () => {
  assert.ok(inside(cwd, 'x/y')); assert.ok(!inside(cwd, '..')); assert.ok(isSecretFile('a/.env.local')); assert.ok(!isSecretFile('a/.env.example')); assert.ok(isSecretFile('C:\\Users\\me\\.codex\\auth.json'));
  for (const h of ['localhost', '127.0.0.1', '10.1.2.3', '192.168.0.4', '172.20.0.1', '[::1]', 'fd00::1', 'nas', 'x.local', '169.254.169.254', '::ffff:127.0.0.1']) assert.ok(privateHost(h), h);
  for (const h of ['example.com', '8.8.8.8', '172.40.0.1']) assert.ok(!privateHost(h), h);
});
test('harmless PowerShell options are not mistaken for encoded commands', () => { assert.equal(go('auto', cmd('Set-Content -Path a.txt -Value hi -Encoding utf8')), 'allow'); assert.equal(go('auto', cmd('powershell.exe -NoProfile -EncodedCommand AAAA')), 'ask'); });
test('rm blocking handles multiple flags without ReDoS backtracking', () => {
  for (const c of ['rm -v -r -f /', 'rm -f -r ~', 'rm -r -v /']) assert.equal(go('auto', cmd(c)), 'block', c);
  const start = Date.now();
  assert.equal(go('auto', cmd(`rm ${'-ff '.repeat(80)}safe.txt`)), 'ask');
  assert.ok(Date.now() - start < 200, 'policy evaluation stayed linear-time');
});
