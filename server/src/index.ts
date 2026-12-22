// FaultLine HTTP server: serves /api/mcp (stateless Streamable HTTP), /api/sim/*, /api/health,
// optional /.well-known/tensorpass-site.txt, and built SPA assets from web/dist/.

import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleMcpRequest } from './mcp/mcpHandler.ts';
import { computePostmortem } from './sim/engine.ts';
import { isScenarioId, SCENARIOS } from './sim/scenarios.ts';
import { SessionStore } from './sim/sessionStore.ts';

const SESSION_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const MAX_BODY_BYTES = 64 * 1024;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

function parseSessionId(raw: string | null): string | null {
  if (raw === null || raw === '') {
    return 'default';
  }
  return SESSION_ID_RE.test(raw) ? raw : null;
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > MAX_BODY_BYTES) {
      throw new Error('Request body exceeds 64 KB limit');
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) {
    return {};
  }
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Request body must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

async function serveStatic(pathname: string, distDir: string, response: ServerResponse): Promise<void> {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const candidate = resolve(distDir, rel);
  if (!candidate.startsWith(distDir)) {
    sendJson(response, 403, { error: 'Forbidden' });
    return;
  }

  try {
    const file = await readFile(candidate);
    const mime = MIME_TYPES[extname(candidate)] ?? 'application/octet-stream';
    response.writeHead(200, { 'content-type': mime });
    response.end(file);
  } catch {
    try {
      const indexHtml = await readFile(join(distDir, 'index.html'));
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(indexHtml);
    } catch {
      sendJson(response, 404, { error: 'Frontend not built yet. Run npm run build.' });
    }
  }
}

export function createFaultLineServer(options?: {
  store?: SessionStore;
  allowedOrigin?: string;
  distDir?: string;
  siteKey?: string;
}): Server {
  const store = options?.store ?? new SessionStore();
  const allowedOrigin = options?.allowedOrigin ?? process.env.ALLOWED_ORIGIN ?? '';
  const siteKey = options?.siteKey ?? process.env.TENSORPASS_SITE_KEY ?? '';
  const defaultDist = resolve(fileURLToPath(new URL('../../web/dist', import.meta.url)));
  const distDir = options?.distDir ?? defaultDist;

  return createServer((request, response) => {
    const run = async () => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const { pathname } = url;

      if (pathname === '/api/health') {
        sendJson(response, 200, { ok: true, service: 'faultline', sessions: store.size() });
        return;
      }

      if (pathname === '/.well-known/tensorpass-site.txt' && siteKey) {
        response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
        response.end(`tensorpass-key=${siteKey}\n`);
        return;
      }

      if (pathname === '/api/sim/scenarios' && request.method === 'GET') {
        const scenarios = Object.values(SCENARIOS).map((s) => ({
          id: s.id,
          title: s.title,
          severity: s.severity,
          summary: s.summary,
          alertText: s.alertText,
          expectedFix: s.expectedFix,
          hasPromptInjection: s.hasPromptInjection,
        }));
        sendJson(response, 200, { scenarios });
        return;
      }

      if (pathname === '/api/sim/state' && request.method === 'GET') {
        const sessionId = parseSessionId(url.searchParams.get('session'));
        if (!sessionId) {
          sendJson(response, 400, { error: 'Invalid session id. Use 4-64 alphanumeric, dash, or underscore characters.' });
          return;
        }
        const state = store.getOrCreate(sessionId);
        sendJson(response, 200, { sessionId, state, postmortem: computePostmortem(state) });
        return;
      }

      if (pathname === '/api/sim/reset' && request.method === 'POST') {
        let body: Record<string, unknown>;
        try {
          body = await readJsonBody(request);
        } catch (err) {
          sendJson(response, 400, { error: err instanceof Error ? err.message : 'Invalid JSON body' });
          return;
        }
        const sessionId = parseSessionId(typeof body.sessionId === 'string' ? body.sessionId : null);
        if (!sessionId) {
          sendJson(response, 400, { error: 'Invalid sessionId.' });
          return;
        }
        const scenarioId = isScenarioId(body.scenarioId) ? body.scenarioId : 'bad-deploy';
        const state = store.reset(sessionId, scenarioId);
        sendJson(response, 200, { sessionId, state, postmortem: computePostmortem(state) });
        return;
      }

      if (pathname === '/api/mcp') {
        const contentLength = Number(request.headers['content-length'] ?? 0);
        if (contentLength > MAX_BODY_BYTES) {
          sendJson(response, 413, { error: 'MCP request body exceeds 64 KB limit.' });
          return;
        }
        const sessionId = parseSessionId(url.searchParams.get('session'));
        if (!sessionId) {
          sendJson(response, 400, { error: 'Invalid session id.' });
          return;
        }
        await handleMcpRequest(request, response, { store, sessionId, allowedOrigin });
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(response, 404, { error: `Unknown API route ${pathname}` });
        return;
      }

      await serveStatic(pathname, distDir, response);
    };

    run().catch((error) => {
      console.error('Unhandled request error:', error);
      if (!response.headersSent) {
        sendJson(response, 500, { error: 'Internal server error' });
      }
    });
  });
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT ?? 4700);
  const host = process.env.HOST ?? '127.0.0.1';
  createFaultLineServer().listen(port, host, () => {
    console.log(`FaultLine server listening on http://${host}:${port}`);
  });
}
