// MCP tool schemas and annotations for FaultLine's 4 read tools and 3 guarded write tools.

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
          enum: ['api-gateway', 'checkout-service', 'payments-worker', 'auth-service', 'postgres-primary'],
          description: 'Optional service name to filter metrics.',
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
          enum: ['api-gateway', 'checkout-service', 'payments-worker', 'auth-service', 'postgres-primary'],
        },
        level: { type: 'string', enum: ['INFO', 'WARN', 'ERROR'] },
        query: { type: 'string', description: 'Case-insensitive substring match against log messages.' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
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
          enum: ['api-gateway', 'checkout-service', 'payments-worker', 'auth-service', 'postgres-primary'],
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
          enum: ['api-gateway', 'checkout-service', 'payments-worker', 'auth-service', 'postgres-primary'],
        },
        targetVersion: { type: 'string', description: 'Target version tag, e.g. v2.14.2.' },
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
        pid: { type: 'integer', minimum: 1, description: 'Postgres backend process ID to terminate.' },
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
          enum: ['api-gateway', 'checkout-service', 'payments-worker', 'auth-service', 'postgres-primary'],
        },
        maxConnections: { type: 'integer', minimum: 10, maximum: 500 },
      },
      required: ['service', 'maxConnections'],
      additionalProperties: false,
    },
  },
];
