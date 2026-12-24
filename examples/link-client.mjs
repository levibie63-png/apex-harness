// Minimal client for the Apex Harness Local Link API.
// Usage: node examples/link-client.mjs
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const home = process.env.APEX_HOME || join(homedir(), '.apex-harness');
const linkFile = join(home, 'link.json');

if (!existsSync(linkFile)) {
  console.error(`No active Apex Harness Local Link found at ${linkFile}.`);
  console.error('Start Apex Harness and ensure "Open the local link" is enabled in Settings -> Connections.');
  process.exit(1);
}

const { url, token } = JSON.parse(readFileSync(linkFile, 'utf8'));
const headers = { Authorization: `Bearer ${token}` };

const health = await fetch(`${url}/v1/health`, { headers }).then(r => r.json());
const state = await fetch(`${url}/v1/state?since=0`, { headers }).then(r => r.json());

console.log('Health:', JSON.stringify(health, null, 2));
console.log(`Ready brains (${state.brains.length}):`, state.brains.map(b => b.name).join(', ') || 'none');
console.log(`Available flows (${state.flows.length}):`, state.flows.map(f => `/${f.id}`).join(', '));
console.log(`Active sessions (${state.sessions.length}):`, state.sessions.slice(0, 5).map(s => s.title));
