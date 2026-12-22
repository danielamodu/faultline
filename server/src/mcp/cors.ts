// CORS & method guard for /api/mcp following AI Connect's stateless Streamable HTTP conventions.

import type { IncomingMessage, ServerResponse } from 'node:http';

const ALLOWED_HEADERS = 'content-type, accept, mcp-session-id, mcp-protocol-version, last-event-id';

function isOriginAllowed(origin: string, host: string | undefined, allowList: string): boolean {
  if (allowList.trim() === '*') {
    return true;
  }
  if (host) {
    try {
      const parsed = new URL(origin);
      if (parsed.host === host) {
        return true;
      }
    } catch {
      return false;
    }
  }
  const allowed = allowList
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return allowed.includes(origin);
}

export function prepareMcpCors(
  request: IncomingMessage,
  response: ServerResponse,
  allowList = '',
): boolean {
  const origin = request.headers.origin;
  if (origin) {
    if (!isOriginAllowed(origin, request.headers.host, allowList)) {
      response.writeHead(403, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'Origin not allowed' }));
      return true;
    }
    response.setHeader('access-control-allow-origin', allowList.trim() === '*' ? '*' : origin);
    response.setHeader('vary', 'Origin');
    response.setHeader('access-control-allow-methods', 'POST, OPTIONS');
    response.setHeader('access-control-allow-headers', ALLOWED_HEADERS);
  }

  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return true;
  }

  if (request.method !== 'POST') {
    response.writeHead(405, { 'content-type': 'application/json', allow: 'POST, OPTIONS' });
    response.end(JSON.stringify({ error: 'Method not allowed; use POST for stateless MCP.' }));
    return true;
  }

  return false;
}
