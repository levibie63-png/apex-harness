// Verifies built desktop artifacts and exercises headless Harness boot + Local Link health.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Harness } from '../src/core/harness.ts';

const requiredArtifacts = [
  'dist/main/main.mjs',
  'dist/main/preload.cjs',
  'dist/ui/index.html',
  'dist/main/icon.png',
];

for (const file of requiredArtifacts) {
  assert.ok(existsSync(file), `Missing build artifact: ${file}`);
  assert.ok(statSync(file).size > 0, `Empty build artifact: ${file}`);
}

const home = mkdtempSync(join(tmpdir(), 'apex-smoke-'));
const vaultMap = new Map<string, string>();
const h = new Harness({
  home,
  vault: {
    has: id => vaultMap.has(id),
    get: id => vaultMap.get(id),
    set: (id, key) => { vaultMap.set(id, key); },
    clear: id => { vaultMap.delete(id); },
  },
  emit() {},
});

try {
  const s = h.create({ title: 'Smoke Check' });
  assert.equal(h.list().length, 1);
  assert.equal(h.get(s.id).title, 'Smoke Check');
  assert.ok(h.providers().length >= 50, 'Expected built-in provider catalog');

  await h.openLink();
  const linkPath = join(home, 'link.json');
  assert.ok(existsSync(linkPath), 'Expected link.json after openLink()');
  const { url, token } = JSON.parse(readFileSync(linkPath, 'utf8')) as { url: string; token: string };
  const res = await fetch(`${url}/v1/health`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(res.status, 200);
  const health = (await res.json()) as { app: string; version: string };
  assert.equal(health.app, 'apex-harness');

  await h.close();
  assert.ok(!existsSync(linkPath), 'Expected link.json to be removed on close()');
  console.log(`smoke ok (version ${health.version}, ${h.providers().length} built-in providers)`);
} finally {
  await h.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
