// Asks every built-in service address whether it exists. Sends no key and no personal data.
import { CATALOG } from '../src/core/catalog.ts';
const rows = await Promise.all(CATALOG.filter(p => p.kind === 'api').map(async p => {
  const get = async (method: string, path: string) => { try { return (await fetch(p.baseUrl + path, { method, redirect: 'manual', signal: AbortSignal.timeout(12_000), headers: { 'content-type': 'application/json' }, ...(method === 'POST' && { body: '{}' }) })).status; } catch (e: any) { return e.cause?.code ?? e.name; } };
  const chat = { chat: '/chat/completions', responses: '/responses', anthropic: '/messages', ollama: '/api/chat' }[p.wire!];
  const [models, talk] = await Promise.all([get('GET', p.wire === 'ollama' ? '/api/tags' : '/models'), get('POST', chat)]);
  return { id: p.id, models, talk, ok: [400, 401, 402, 403, 422, 429].includes(talk as number) };
}));
for (const r of rows.sort((a, b) => +a.ok - +b.ok)) console.log(r.ok ? 'ok ' : 'BAD', r.id.padEnd(14), 'models', r.models, ' chat', r.talk);
