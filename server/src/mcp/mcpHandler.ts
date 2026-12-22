// Stateless Streamable HTTP MCP handler for /api/mcp.
// Leaves `enableJsonResponse` unset so `query_logs` streams SSE progress notifications to AI Connect.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  getDeployDiff,
  getServiceMetrics,
  inspectDbLocks,
  killDbQuery,
  queryLogs,
  rollbackDeploy,
  updatePoolLimit,
} from '../sim/engine.ts';
import type { SessionStore } from '../sim/sessionStore.ts';
import { prepareMcpCors } from './cors.ts';
import { FAULTLINE_TOOLS } from './tools.ts';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function textResult(payload: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }] };
}

function errorResult(message: string) {
  return { isError: true, content: [{ type: 'text' as const, text: message }] };
}

function createMcpServer(store: SessionStore, sessionId: string, progressDelayMs: number): Server {
  const server = new Server(
    { name: 'faultline-mcp', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: FAULTLINE_TOOLS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const { name, arguments: rawArgs } = request.params;
    const args = (rawArgs ?? {}) as Record<string, unknown>;
    const state = store.getOrCreate(sessionId);

    try {
      switch (name) {
        case 'get_service_metrics': {
          const service = typeof args.service === 'string' ? args.service : undefined;
          return textResult(getServiceMetrics(state, service));
        }
        case 'query_logs': {
          const progressToken = request.params._meta?.progressToken;
          if (progressToken !== undefined) {
            const stages = [
              { progress: 1, total: 3, message: 'Scanning api-gateway & checkout-service shards...' },
              { progress: 2, total: 3, message: 'Correlating trace IDs and error payloads...' },
              { progress: 3, total: 3, message: 'Log query complete.' },
            ];
            for (const stage of stages) {
              await extra.sendNotification({
                method: 'notifications/progress',
                params: { progressToken, ...stage },
              });
              if (progressDelayMs > 0) {
                await delay(progressDelayMs);
              }
            }
          }
          return textResult(
            queryLogs(state, {
              service: typeof args.service === 'string' ? args.service : undefined,
              level: typeof args.level === 'string' ? args.level : undefined,
              query: typeof args.query === 'string' ? args.query : undefined,
              limit: typeof args.limit === 'number' ? args.limit : undefined,
            }),
          );
        }
        case 'get_deploy_diff': {
          if (typeof args.service !== 'string') {
            return errorResult('Missing required string argument: service');
          }
          return textResult(getDeployDiff(state, args.service));
        }
        case 'inspect_db_locks': {
          return textResult(inspectDbLocks(state));
        }
        case 'rollback_deploy': {
          if (typeof args.service !== 'string' || typeof args.targetVersion !== 'string') {
            return errorResult('Missing required string arguments: service and targetVersion');
          }
          return textResult(
            rollbackDeploy(state, { service: args.service, targetVersion: args.targetVersion }),
          );
        }
        case 'kill_db_query': {
          if (typeof args.pid !== 'number') {
            return errorResult('Missing required integer argument: pid');
          }
          return textResult(killDbQuery(state, { pid: args.pid }));
        }
        case 'update_pool_limit': {
          if (typeof args.service !== 'string' || typeof args.maxConnections !== 'number') {
            return errorResult('Missing required arguments: service (string) and maxConnections (integer)');
          }
          return textResult(
            updatePoolLimit(state, { service: args.service, maxConnections: args.maxConnections }),
          );
        }
        default:
          return errorResult(`Unknown tool "${name}"`);
      }
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : String(error));
    }
  });

  return server;
}

export async function handleMcpRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: {
    store: SessionStore;
    sessionId: string;
    allowedOrigin?: string;
    progressDelayMs?: number;
  },
): Promise<void> {
  if (prepareMcpCors(request, response, options.allowedOrigin ?? '')) {
    return;
  }

  response.setHeader('x-accel-buffering', 'no');
  const server = createMcpServer(options.store, options.sessionId, options.progressDelayMs ?? 120);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  response.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(request, response);
}
