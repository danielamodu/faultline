// MCP tool schemas and annotations for FaultLine's 4 read tools and 3 guarded write tools.
//
// The free TensorPass model wraps string arguments in placeholder tokens and
// TensorPass's gateway enforces tool JSON schemas before forwarding calls to
// this server. Keep every property as a plain string here (allowed values and
// numeric formats are documented in descriptions) so gateway validation does
// not reject the model's arguments; `args.ts` normalizes and coerces them on
// arrival.

import type { Tool } from '@modelcontextprotocol/sdk/types.js';

export const READ_TOOL_NAMES = [
  'get_service_metrics',
  'query_logs',
  'get_deploy_diff',
  'inspect_db_locks',
] as const;

export const WRITE_TOOL_NAMES = [
  'rollback_deploy',
  'kill_db_query',
  'update_pool_limit',
] as const;

const SERVICE_DESCRIPTION =
  'Plain service name, one of: api-gateway, checkout-service, payments-worker, auth-service, postgres-primary.';

export const FAULTLINE_TOOLS: Tool[] = [
  {
    name: 'get_service_metrics',
    description: 'Read current health status, version, P99 latency (ms), 5xx error rate, RPS, and connection counts for one service or all services.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        service: {
          type: 'string',
          description: `Optional service name to filter metrics. ${SERVICE_DESCRIPTION}`,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'query_logs',
    description: 'Search production service logs by service, severity level, or substring. Streams progress while scanning log shards.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        service: {
          type: 'string',
          description: SERVICE_DESCRIPTION,
        },
        level: {
          type: 'string',
          description: 'Plain log level, one of: INFO, WARN, ERROR.',
        },
        query: { type: 'string', description: 'Case-insensitive substring match against log messages.' },
        limit: {
          type: 'string',
          description: 'Maximum number of log entries as digits only, from 1 to 50 (default 20).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_deploy_diff',
    description: 'Inspect the latest deployment diff, author, and version transition for a service.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        service: {
          type: 'string',
          description: SERVICE_DESCRIPTION,
        },
      },
      required: ['service'],
      additionalProperties: false,
    },
  },
  {
    name: 'inspect_db_locks',
    description: 'Inspect active and waiting Postgres locks on postgres-primary, including blocking PIDs and SQL queries.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'rollback_deploy',
    description: 'DESTRUCTIVE: Roll back a production service to a target version. Requires human approval.',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        service: {
          type: 'string',
          description: SERVICE_DESCRIPTION,
        },
        targetVersion: {
          type: 'string',
          description: 'Plain target version tag, e.g. v2.14.2.',
        },
      },
      required: ['service', 'targetVersion'],
      additionalProperties: false,
    },
  },
  {
    name: 'kill_db_query',
    description: 'DESTRUCTIVE: Terminate a blocking Postgres query by PID. Requires human approval.',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        pid: {
          type: 'string',
          description: 'Postgres backend process ID as digits only (positive integer), e.g. 4821.',
        },
      },
      required: ['pid'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_pool_limit',
    description: 'DESTRUCTIVE: Adjust database connection pool maxConnections for a service. Requires human approval.',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        service: {
          type: 'string',
          description: SERVICE_DESCRIPTION,
        },
        maxConnections: {
          type: 'string',
          description: 'Maximum connections as digits only, an integer from 10 to 500, e.g. 200.',
        },
      },
      required: ['service', 'maxConnections'],
      additionalProperties: false,
    },
  },
];
