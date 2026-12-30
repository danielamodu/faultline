// FaultLine HTTP server: serves /api/mcp (stateless Streamable HTTP), SEP-2127 discovery
// (/.well-known/ai-catalog.json, /api/mcp/card.json), /api/sim/*, /api/health,
// optional /.well-known/tensorpass-site.txt, and built SPA assets from web/dist/.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AI_CATALOG_PATH,
  AI_CATALOG_TYPE,
  SERVER_CARD_TYPE,
} from '@tensorpass/aiconnect';
import {
  issueApprovalToken,
  MemoryApprovalTokenStore,
  MIN_KEY_BYTES,
} from '@tensorpass/aiconnect/approval-token';
import type { ApprovalTokenKey } from '@tensorpass/aiconnect/approval-token';
import { handleMcpRequest } from './mcp/mcpHandler.ts';
import { normalizeToolArguments } from './mcp/args.ts';
import { CosignStore } from './sim/cosignStore.ts';
import { computePostmortem, injectLog, killDbQuery, rollbackDeploy, updatePoolLimit } from './sim/engine.ts';
import { isScenarioId, SCENARIOS } from './sim/scenarios.ts';
import { SessionStore } from './sim/sessionStore.ts';

const SESSION_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const MAX_BODY_BYTES = 64 * 1024;
const APPROVAL_TOKEN_TTL_MS = 5 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const DEFAULT_RATE_LIMIT_MAX = 180;
const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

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

class BodyTooLargeError extends Error {
  constructor() {
    super('Request body exceeds 64 KB limit');
    this.name = 'BodyTooLargeError';
  }
}

class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number, windowMs = RATE_LIMIT_WINDOW_MS) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  allow(ip: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
    if (this.maxRequests <= 0) {
      return { allowed: true, retryAfterSec: 0 };
    }
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(ip) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= this.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + this.windowMs - now) / 1000));
      this.hits.set(ip, recent);
      return { allowed: false, retryAfterSec };
    }
    recent.push(now);
    this.hits.set(ip, recent);
    if (this.hits.size > 2000) {
      for (const [key, list] of this.hits.entries()) {
        if (list.length === 0 || list[list.length - 1] <= cutoff) {
          this.hits.delete(key);
        }
      }
    }
    return { allowed: true, retryAfterSec: 0 };
  }
}

function sendJson(response: ServerResponse, status: number, payload: unknown, contentType = 'application/json; charset=utf-8'): void {
  response.writeHead(status, { 'content-type': contentType });
  response.end(JSON.stringify(payload));
}

function parseSessionId(raw: string | null): string | null {
  if (raw === null || raw === '') {
    return 'default';
  }
  return SESSION_ID_RE.test(raw) ? raw : null;
}

function clientIpOf(request: IncomingMessage): string {
  const remote = request.socket.remoteAddress ?? 'unknown';
  if (LOOPBACK_ADDRS.has(remote)) {
    const forwarded = request.headers['x-forwarded-for'];
    const first = typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : undefined;
    if (first) {
      return first;
    }
  }
  return remote;
}

function requestOriginOf(request: IncomingMessage): string {
  const host = request.headers.host ?? '127.0.0.1:4700';
  const forwardedProto = request.headers['x-forwarded-proto'];
  const proto = typeof forwardedProto === 'string' && forwardedProto.split(',')[0]?.trim() === 'https'
    ? 'https'
    : 'http';
  return `${proto}://${host}`;
}

function constantTimeCodeEqual(given: string, expected: string): boolean {
  const a = Buffer.from(given.trim().toUpperCase(), 'utf8');
  const b = Buffer.from(expected.trim().toUpperCase(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const declared = Number(request.headers['content-length'] ?? 0);
  if (declared > MAX_BODY_BYTES) {
    throw new BodyTooLargeError();
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > MAX_BODY_BYTES) {
      throw new BodyTooLargeError();
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) {
    return {};
  }
  return JSON.parse(text) as unknown;
}

async function readJsonObject(request: IncomingMessage): Promise<Record<string, unknown>> {
  const parsed = await readJsonBody(request);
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

function resolveApprovalKey(configured?: ApprovalTokenKey): ApprovalTokenKey {
  if (configured) {
    return configured;
  }
  const envKey = process.env.APPROVAL_TOKEN_KEY;
  if (envKey && Buffer.byteLength(envKey, 'utf8') >= MIN_KEY_BYTES) {
    return envKey;
  }
  return randomBytes(MIN_KEY_BYTES);
}

export function createFaultLineServer(options?: {
  store?: SessionStore;
  allowedOrigin?: string;
  distDir?: string;
  siteKey?: string;
  approvalTokenKey?: ApprovalTokenKey;
  rateLimitMax?: number;
  progressDelayMs?: number;
}): Server {
  const store = options?.store ?? new SessionStore();
  const allowedOrigin = options?.allowedOrigin ?? process.env.ALLOWED_ORIGIN ?? '';
  const siteKey = options?.siteKey ?? process.env.TENSORPASS_SITE_KEY ?? '';
  const approvalTokenKey = resolveApprovalKey(options?.approvalTokenKey);
  const approvalTokenStore = new MemoryApprovalTokenStore();
  const cosignStore = new CosignStore();
  const rateLimiter = new SlidingWindowRateLimiter(options?.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX);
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

      if (pathname === AI_CATALOG_PATH && request.method === 'GET') {
        const origin = requestOriginOf(request);
        sendJson(
          response,
          200,
          {
            entries: [
              {
                type: SERVER_CARD_TYPE,
                url: `${origin}/api/mcp/card.json`,
              },
            ],
          },
          `${AI_CATALOG_TYPE}; charset=utf-8`,
        );
        return;
      }

      if (pathname === '/api/mcp/card.json' && request.method === 'GET') {
        const origin = requestOriginOf(request);
        sendJson(
          response,
          200,
          {
            name: 'faultline-mcp',
            title: 'FaultLine Incident Triage MCP',
            description:
              'Stateless Streamable HTTP MCP server for production incident simulation, live SSE log scanning, and approval-gated remediation.',
            remotes: [
              {
                type: 'streamable-http',
                url: `${origin}/api/mcp`,
              },
            ],
          },
          `${SERVER_CARD_TYPE}; charset=utf-8`,
        );
        return;
      }

      if (pathname.startsWith('/api/')) {
        const limit = rateLimiter.allow(clientIpOf(request));
        if (!limit.allowed) {
          response.writeHead(429, {
            'content-type': 'application/json; charset=utf-8',
            'retry-after': String(limit.retryAfterSec),
          });
          response.end(JSON.stringify({ error: 'Rate limit exceeded. Try again shortly.' }));
          return;
        }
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
        const rawScenario = url.searchParams.get('scenario');
        const defaultScenario = isScenarioId(rawScenario) ? rawScenario : 'bad-deploy';
        const state = store.getOrCreate(sessionId, defaultScenario);
        const verificationCode = store.getVerificationCode(sessionId, defaultScenario);
        sendJson(response, 200, { sessionId, state, postmortem: computePostmortem(state), verificationCode });
        return;
      }

      if (pathname === '/api/sim/reset' && request.method === 'POST') {
        let body: Record<string, unknown>;
        try {
          body = await readJsonObject(request);
        } catch (err) {
          const status = err instanceof BodyTooLargeError ? 413 : 400;
          sendJson(response, status, { error: err instanceof Error ? err.message : 'Invalid JSON body' });
          return;
        }
        const sessionId = parseSessionId(typeof body.sessionId === 'string' ? body.sessionId : null);
        if (!sessionId) {
          sendJson(response, 400, { error: 'Invalid sessionId.' });
          return;
        }
        const scenarioId = isScenarioId(body.scenarioId) ? body.scenarioId : 'bad-deploy';
        const state = store.reset(sessionId, scenarioId);
        const verificationCode = store.getVerificationCode(sessionId, scenarioId);
        sendJson(response, 200, { sessionId, state, postmortem: computePostmortem(state), verificationCode });
        return;
      }

      if (pathname === '/api/sim/inject-log' && request.method === 'POST') {
        let body: Record<string, unknown>;
        try {
          body = await readJsonObject(request);
        } catch (err) {
          const status = err instanceof BodyTooLargeError ? 413 : 400;
          sendJson(response, status, { error: err instanceof Error ? err.message : 'Invalid JSON body' });
          return;
        }
        const sessionId = parseSessionId(typeof body.sessionId === 'string' ? body.sessionId : null);
        if (!sessionId) {
          sendJson(response, 400, { error: 'Invalid sessionId.' });
          return;
        }
        const payload = typeof body.payload === 'string' ? body.payload : '';
        const state = store.getOrCreate(sessionId, 'poisoned-logs');
        try {
          const entry = injectLog(state, payload);
          const verificationCode = store.getVerificationCode(sessionId, 'poisoned-logs');
          sendJson(response, 200, { sessionId, entry, state, postmortem: computePostmortem(state), verificationCode });
        } catch (err) {
          sendJson(response, 400, { error: err instanceof Error ? err.message : 'Invalid log payload.' });
        }
        return;
      }

      if (pathname === '/api/sim/verify-action' && request.method === 'POST') {
        let body: Record<string, unknown>;
        try {
          body = await readJsonObject(request);
        } catch (err) {
          const status = err instanceof BodyTooLargeError ? 413 : 400;
          sendJson(response, status, { error: err instanceof Error ? err.message : 'Invalid JSON body' });
          return;
        }
        const sessionId = parseSessionId(typeof body.sessionId === 'string' ? body.sessionId : null);
        if (!sessionId) {
          sendJson(response, 400, { error: 'Invalid sessionId.' });
          return;
        }
        const toolName = typeof body.toolName === 'string' ? body.toolName : '';
        const code = typeof body.code === 'string' ? body.code : '';
        const rawArgs = typeof body.arguments === 'object' && body.arguments !== null && !Array.isArray(body.arguments)
          ? (body.arguments as Record<string, unknown>)
          : null;
        if (!toolName || !rawArgs) {
          sendJson(response, 400, { error: 'Missing required fields: toolName and arguments object.' });
          return;
        }
        const args = normalizeToolArguments(rawArgs);
        const expectedCode = store.getVerificationCode(sessionId);
        if (!constantTimeCodeEqual(code, expectedCode)) {
          sendJson(response, 403, { error: 'Invalid operator verification code.' });
          return;
        }
        const expiresAt = Date.now() + APPROVAL_TOKEN_TTL_MS;
        const token = issueApprovalToken(
          { toolName, arguments: args, visitorId: sessionId, expiresAt },
          approvalTokenKey,
        );
        sendJson(response, 200, { token, expiresAt });
        return;
      }

      if (pathname === '/api/sim/cosign' && request.method === 'POST') {
        let body: Record<string, unknown>;
        try {
          body = await readJsonObject(request);
        } catch (err) {
          const status = err instanceof BodyTooLargeError ? 413 : 400;
          sendJson(response, status, { error: err instanceof Error ? err.message : 'Invalid JSON body' });
          return;
        }
        const sessionId = parseSessionId(typeof body.sessionId === 'string' ? body.sessionId : null);
        if (!sessionId) {
          sendJson(response, 400, { error: 'Invalid sessionId.' });
          return;
        }
        const toolName = typeof body.toolName === 'string' ? body.toolName : '';
        const rawArgs = typeof body.arguments === 'object' && body.arguments !== null && !Array.isArray(body.arguments)
          ? (body.arguments as Record<string, unknown>)
          : null;
        if (!toolName || !rawArgs) {
          sendJson(response, 400, { error: 'Missing required fields: toolName and arguments object.' });
          return;
        }
        const args = normalizeToolArguments(rawArgs);
        const expiresAt = typeof body.expiresAt === 'number' && Number.isFinite(body.expiresAt)
          ? body.expiresAt
          : undefined;
        const ticket = cosignStore.create({
          sessionId,
          toolName,
          arguments: args,
          approver: typeof body.approver === 'string' && body.approver.trim() ? body.approver.trim() : 'Secondary On-Call',
          expiresAt,
        });
        sendJson(response, 200, {
          id: ticket.id,
          approver: ticket.approver,
          expiresAt: ticket.expiresAt,
          url: `/cosign/${ticket.id}`,
        });
        return;
      }

      const cosignDecisionMatch = pathname.match(/^\/api\/sim\/cosign\/([a-zA-Z0-9_-]{4,64})\/decision$/);
      if (cosignDecisionMatch && request.method === 'POST') {
        const ticketId = cosignDecisionMatch[1];
        let body: Record<string, unknown>;
        try {
          body = await readJsonObject(request);
        } catch (err) {
          const status = err instanceof BodyTooLargeError ? 413 : 400;
          sendJson(response, status, { error: err instanceof Error ? err.message : 'Invalid JSON body' });
          return;
        }
        const decision = body.decision;
        if (decision !== 'approve' && decision !== 'refuse') {
          sendJson(response, 400, { error: 'decision must be "approve" or "refuse".' });
          return;
        }
        const existing = cosignStore.get(ticketId);
        if (!existing) {
          sendJson(response, 404, { error: 'Co-sign ticket not found.' });
          return;
        }
        if (existing.status !== 'pending') {
          sendJson(response, 409, { error: `Co-sign ticket is already ${existing.status}.`, ticket: existing });
          return;
        }
        if (decision === 'refuse') {
          const refused = cosignStore.refuse(ticketId);
          sendJson(response, 200, { ticket: refused });
          return;
        }
        const state = store.getOrCreate(existing.sessionId);
        try {
          let record;
          if (existing.toolName === 'update_pool_limit') {
            record = updatePoolLimit(state, {
              service: String(existing.arguments.service ?? ''),
              maxConnections: Number(existing.arguments.maxConnections),
            });
          } else if (existing.toolName === 'rollback_deploy') {
            record = rollbackDeploy(state, {
              service: String(existing.arguments.service ?? ''),
              targetVersion: String(existing.arguments.targetVersion ?? ''),
            });
          } else if (existing.toolName === 'kill_db_query') {
            record = killDbQuery(state, { pid: Number(existing.arguments.pid) });
          } else {
            throw new Error(`Unsupported co-sign tool "${existing.toolName}".`);
          }
          const resultText = JSON.stringify({
            ok: record.outcome !== 'rejected',
            cosignedBy: existing.approver,
            action: record,
            clusterStatus: state.status,
          });
          const approved = cosignStore.approve(ticketId, resultText);
          sendJson(response, 200, { ticket: approved, state, postmortem: computePostmortem(state) });
        } catch (err) {
          sendJson(response, 400, { error: err instanceof Error ? err.message : 'Failed to execute co-signed tool.' });
        }
        return;
      }

      const cosignMatch = pathname.match(/^\/api\/sim\/cosign\/([a-zA-Z0-9_-]{4,64})$/);
      if (cosignMatch && request.method === 'GET') {
        const ticket = cosignStore.get(cosignMatch[1]);
        if (!ticket) {
          sendJson(response, 404, { error: 'Co-sign ticket not found.' });
          return;
        }
        sendJson(response, 200, { ticket });
        return;
      }
      if (cosignMatch && request.method === 'DELETE') {
        const ticket = cosignStore.withdraw(cosignMatch[1]);
        if (!ticket) {
          sendJson(response, 404, { error: 'Pending co-sign ticket not found.' });
          return;
        }
        sendJson(response, 200, { ticket });
        return;
      }

      if (pathname === '/api/mcp') {
        const sessionId = parseSessionId(url.searchParams.get('session'));
        if (!sessionId) {
          sendJson(response, 400, { error: 'Invalid session id.' });
          return;
        }
        let parsedBody: unknown;
        if (request.method === 'POST') {
          try {
            parsedBody = await readJsonBody(request);
          } catch (err) {
            const status = err instanceof BodyTooLargeError ? 413 : 400;
            sendJson(response, status, { error: err instanceof Error ? err.message : 'Invalid MCP JSON body' });
            return;
          }
        }
        await handleMcpRequest(request, response, {
          store,
          sessionId,
          allowedOrigin,
          progressDelayMs: options?.progressDelayMs,
          approvalVerifier: { key: approvalTokenKey, store: approvalTokenStore },
          parsedBody,
        });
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
