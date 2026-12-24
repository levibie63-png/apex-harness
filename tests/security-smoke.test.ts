import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATALOG } from '../src/core/catalog.ts';
import { cleanFlow } from '../src/core/custom.ts';
import { privateHost } from '../src/core/policy.ts';
import { readSkill } from '../src/core/skills.ts';
import { writeJson } from '../src/core/store.ts';
import { searchWeb } from '../src/core/tools/extra.ts';
import { makeHarness, tmp } from './helpers.ts';

const root = join(import.meta.dirname, '..');

test('catalog entries have unique IDs and safe endpoint URLs', () => {
  const ids = new Set<string>();
  for (const p of CATALOG) {
    assert.ok(!ids.has(p.id), `Duplicate provider id: ${p.id}`);
    ids.add(p.id);
    if (p.kind === 'api') {
      const u = new URL(p.baseUrl!);
      assert.equal(u.protocol, 'https:', `API provider ${p.id} must use https`);
      assert.equal(u.username, '', `API provider ${p.id} must not embed credentials`);
      assert.equal(u.password, '', `API provider ${p.id} must not embed credentials`);
    }
    if (p.kind === 'local') {
      const u = new URL(p.baseUrl!);
      assert.ok(privateHost(u.hostname), `Local provider ${p.id} must bind to a local host`);
    }
  }
});

test('image() rejects path traversal and non-image extensions', t => {
  const home = tmp(t), { h } = makeHarness(t, home);
  const s = h.create({});
  const dir = join(home, 'images', s.id);
  mkdirSync(dir, { recursive: true });
  const png = join(dir, 'ok.png'), txt = join(dir, 'note.txt'), outside = join(home, 'secret.png');
  writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(txt, 'plain text');
  writeFileSync(outside, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  assert.match(h.image(s.id, png), /^data:image\/png;base64,/);
  assert.throws(() => h.image(s.id, txt), /Not an attachment/);
  assert.throws(() => h.image(s.id, outside), /Not an attachment/);
  assert.throws(() => h.image(s.id, join(dir, '..', '..', 'secret.png')), /Not an attachment/);
});

test('SearXNG rejects invalid or non-HTTP(S) addresses and embedded credentials', async () => {
  const signal = new AbortController().signal;
  await assert.rejects(() => searchWeb('searxng', undefined, 'not-a-url', 'test', signal), /valid SearXNG/);
  await assert.rejects(() => searchWeb('searxng', undefined, 'file:///etc/passwd', 'test', signal), /http or https/);
  await assert.rejects(() => searchWeb('searxng', undefined, 'https://user:pass@search.example.org', 'test', signal), /credentials/);
});

test('writeJson applies restrictive POSIX permissions when requested', t => {
  const file = join(tmp(t), 'secret.json');
  writeJson(file, { ok: true }, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { ok: true });
  if (process.platform !== 'win32') {
    assert.equal(statSync(file).mode & 0o777, 0o600);
  }
});

test('example skill, flow, and agent templates are valid', () => {
  const skill = readSkill(join(root, 'examples'), 'custom-skill', 'project');
  assert.ok(skill, 'examples/custom-skill/SKILL.md should parse cleanly');
  assert.equal(skill.name, 'changelog-writer');

  const flowRaw = JSON.parse(readFileSync(join(root, 'examples', 'custom-flow.json'), 'utf8'));
  const flow = cleanFlow(flowRaw);
  assert.equal(flow.id, 'security-audit');
  assert.equal(flow.steps.length, 3);

  const agent = JSON.parse(readFileSync(join(root, 'examples', 'custom-agent.json'), 'utf8'));
  assert.equal(agent.id, 'architect');
  assert.equal(agent.mode, 'plan');
  assert.ok(agent.instructions.length > 20);
});
