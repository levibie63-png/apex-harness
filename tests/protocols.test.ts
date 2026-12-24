import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claudeKind, claudeTitle } from '../src/core/engines/claude.ts';
import { McpHub } from '../src/core/tools/mcp.ts';
import { serve } from './helpers.ts';

test('Streamable HTTP MCP handles JSON and SSE responses plus session ID persistence', async t => {
  const seenSessions: (string | undefined)[] = [];
  const url = await serve(t, (body, req, res) => {
    seenSessions.push(req.headers['mcp-session-id'] as string | undefined);
    if (body.method === 'initialize') {
      res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'sess-42' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'http-mock', version: '1.0' } } }));
      return;
    }
    if (body.method === 'notifications/initialized') {
      res.writeHead(202).end();
      return;
    }
    if (body.method === 'tools/list') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'echo', description: 'Echoes text', inputSchema: { type: 'object', properties: { msg: { type: 'string' } } } }] } }));
      return;
    }
    if (body.method === 'tools/call') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': keep-alive\n\n');
      res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: `ECHO:${body.params.arguments.msg}` }], isError: false } })}\n\n`);
      return;
    }
    res.writeHead(404).end();
  });

  const hub = new McpHub();
  t.after(() => hub.close());
  const server = { name: 'remote', enabled: true, url };
  const tools = await hub.tools([server]);
  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, 'echo');
  assert.equal(hub.status.get('remote')?.ok, true);

  const callRes = await hub.call(server, 'echo', { msg: 'hello' });
  assert.equal(callRes.error, false);
  assert.equal(callRes.text, 'ECHO:hello');
  assert.equal(seenSessions[0], undefined);
  assert.equal(seenSessions[1], 'sess-42');
  assert.equal(seenSessions[2], 'sess-42');
  assert.equal(seenSessions[3], 'sess-42');
});

test('Claude tool classification and titles map accurately', () => {
  assert.equal(claudeKind('Read'), 'read');
  assert.equal(claudeKind('Grep'), 'read');
  assert.equal(claudeKind('MultiEdit'), 'edit');
  assert.equal(claudeKind('Write'), 'edit');
  assert.equal(claudeKind('PowerShell'), 'command');
  assert.equal(claudeKind('Bash'), 'command');
  assert.equal(claudeKind('WebFetch'), 'fetch');
  assert.equal(claudeKind('mcp__apex__use_skill'), 'mcp');
  assert.equal(claudeKind('UnknownTool'), 'other');

  assert.equal(claudeTitle('Edit', { file_path: 'src/a.ts' }), 'Edit src/a.ts');
  assert.equal(claudeTitle('Bash', { command: 'npm test' }), 'npm test');
  assert.match(claudeTitle('mcp__apex__use_skill', { name: 'ui-polish' }), /use skill: ui-polish/);
  assert.equal(claudeTitle('mcp__github__list_issues', {}), 'github › list_issues');
});
