import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { McpToolSource } from '@tensorpass/aiconnect';
import { SessionStore } from '../sim/sessionStore.ts';
import { handleMcpRequest } from './mcpHandler.ts';

async function startTestMcpServer(store: SessionStore) {
  const httpServer = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const sessionId = url.searchParams.get('session') ?? 'test-session';
    void handleMcpRequest(req, res, { store, sessionId, progressDelayMs: 5 }).catch((err) => {
      res.writeHead(500).end(String(err));
    });
  });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const port = (httpServer.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/api/mcp`,
    close: () => new Promise<void>((resolve) => httpServer.close(() => resolve())),
  };
}

test('McpToolSource lists all 7 FaultLine tools and executes read/write tools over Streamable HTTP', async (t) => {
  const store = new SessionStore();
  const srv = await startTestMcpServer(store);
  t.after(() => srv.close());

  const source = new McpToolSource(`${srv.url}?session=mcp-smoke-1`);
  const tools = await source.listTools();
  const names = tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, [
    'get_deploy_diff',
    'get_service_metrics',
    'inspect_db_locks',
    'kill_db_query',
    'query_logs',
    'rollback_deploy',
    'update_pool_limit',
  ]);

  const logResult = await source.callTool('query_logs', { service: 'checkout-service', level: 'ERROR' });
  assert.ok(typeof logResult === 'string');
  assert.ok(logResult.includes('PoolAcquireTimeoutError'));

  const badDiff = await source.callTool('get_deploy_diff', { service: 'nonexistent-service' });
  assert.ok(typeof badDiff === 'string');
  assert.ok(badDiff.includes('Unknown service'));

  const rollbackResult = await source.callTool('rollback_deploy', {
    service: 'checkout-service',
    targetVersion: 'v2.14.2',
  });
  assert.ok(typeof rollbackResult === 'string');
  assert.ok(rollbackResult.includes('recovered'));
  assert.equal(store.getOrCreate('mcp-smoke-1').status, 'recovered');
});

test('query_logs streams wire-level SSE notifications/progress frames when _meta.progressToken is supplied', async (t) => {
  const store = new SessionStore();
  const srv = await startTestMcpServer(store);
  t.after(() => srv.close());

  const res = await fetch(`${srv.url}?session=mcp-sse-1`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'query_logs',
        arguments: { service: 'checkout-service', level: 'ERROR' },
        _meta: { progressToken: 'tok-1' },
      },
    }),
  });
  assert.equal(res.status, 200);
  assert.ok((res.headers.get('content-type') ?? '').includes('text/event-stream'));
  const body = await res.text();
  const progressMatches = body.match(/"method":"notifications\/progress"/g) ?? [];
  assert.equal(progressMatches.length, 3);
  assert.ok(body.includes('Scanning api-gateway & checkout-service shards'));
});
