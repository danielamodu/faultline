// AI Connect client singleton, SEP-2127 MCP discovery, tab session persistence,
// and SSE-teeing McpToolSource factory that observes live wire `notifications/progress` frames & HTTP latencies.

import { AiConnect, discoverMcpServer, McpToolSource } from '@tensorpass/aiconnect';
import type { DiscoveredMcpServer, McpFetch } from '@tensorpass/aiconnect';
import { parseSseProgressEvents } from './policies.ts';
import type { ProgressFrame } from './policies.ts';
import { hydrateSdkFreeState, installFreeGuardFetch } from './freeGuard.ts';

const rawSiteKey = typeof import.meta !== 'undefined' && import.meta.env
  ? (import.meta.env.VITE_TENSORPASS_SITE_KEY as string | undefined)
  : undefined;
const siteKey = rawSiteKey?.trim() ?? '';

// Restore free-answer exhaustion for the full gateway window and observe free
// gateway responses before the SDK client is created, so a refresh cannot make
// the app offer free answers again after they were used.
if (siteKey && typeof window !== 'undefined') {
  hydrateSdkFreeState(siteKey);
  installFreeGuardFetch(siteKey);
}

const signInCallback =
  typeof window !== 'undefined' ? `${window.location.origin}/callback` : undefined;

export const aiConnectClient = new AiConnect(
  siteKey.length > 0
    ? { siteKey, ...(signInCallback ? { signInCallback } : {}) }
    : signInCallback
      ? { signInCallback }
      : undefined,
);

export interface WireToolTrace {
  id: string;
  toolName: string;
  durationMs: number | null;
  progress: ProgressFrame[];
  finished: boolean;
}

function parseToolCallName(body: BodyInit | null | undefined): string | null {
  if (typeof body !== 'string') {
    return null;
  }
  try {
    const parsed = JSON.parse(body) as { method?: string; params?: { name?: string } };
    if (parsed.method === 'tools/call' && typeof parsed.params?.name === 'string') {
      return parsed.params.name;
    }
  } catch {
    // Not a JSON-RPC tools/call request.
  }
  return null;
}

export function createTracingMcpFetch(
  onUpdate: (traces: WireToolTrace[]) => void,
  baseFetch: McpFetch = (input, init) => globalThis.fetch(input, init),
): { fetch: McpFetch; clear: () => void } {
  let traces: WireToolTrace[] = [];
  let seq = 0;

  const emit = () => {
    onUpdate(traces.map((t) => ({ ...t, progress: [...t.progress] })));
  };

  const clear = () => {
    traces = [];
    emit();
  };

  const wrappedFetch: McpFetch = async (input, init) => {
    const toolName = parseToolCallName(init?.body);
    if (!toolName) {
      return baseFetch(input, init);
    }

    const started = performance.now();
    const id = `wire-${++seq}`;
    const entry: WireToolTrace = {
      id,
      toolName,
      durationMs: null,
      progress: [],
      finished: false,
    };
    traces = [...traces, entry];
    emit();

    const response = await baseFetch(input, init);
    const contentType = response.headers.get('content-type') ?? '';
    if (response.body && contentType.includes('text/event-stream')) {
      const [clientStream, traceStream] = response.body.tee();
      void (async () => {
        const reader = traceStream.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) {
              break;
            }
            buffer += decoder.decode(value, { stream: true });
            const parts = buffer.split(/\r?\n\r?\n/);
            buffer = parts.pop() ?? '';
            for (const part of parts) {
              const frames = parseSseProgressEvents(part);
              if (frames.length > 0) {
                entry.progress.push(...frames);
                emit();
              }
            }
          }
          if (buffer.trim()) {
            const frames = parseSseProgressEvents(buffer);
            if (frames.length > 0) {
              entry.progress.push(...frames);
            }
          }
        } catch {
          // Ignore aborted stream errors during operator Stop.
        } finally {
          entry.durationMs = Math.max(1, Math.round(performance.now() - started));
          entry.finished = true;
          emit();
        }
      })();

      return new Response(clientStream, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    }

    entry.durationMs = Math.max(1, Math.round(performance.now() - started));
    entry.finished = true;
    emit();
    return response;
  };

  return { fetch: wrappedFetch, clear };
}

export async function discoverFaultLineMcp(): Promise<DiscoveredMcpServer | null> {
  if (typeof window === 'undefined') {
    return null;
  }
  const links = Array.from(document.querySelectorAll('link[rel="mcp"]'))
    .map((el) => el.getAttribute('href'))
    .filter((href): href is string => Boolean(href));
  return discoverMcpServer({
    origin: window.location.origin,
    links,
  });
}

export function createSessionTools(
  sessionId: string,
  options?: { endpoint?: string; fetch?: McpFetch },
): McpToolSource {
  const base = options?.endpoint ?? `${window.location.origin}/api/mcp`;
  const url = new URL(base);
  url.searchParams.set('session', sessionId);
  return new McpToolSource(url.toString(), 'faultline', options?.fetch ? { fetch: options.fetch } : undefined);
}
