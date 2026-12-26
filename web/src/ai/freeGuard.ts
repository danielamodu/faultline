// Persistent guard for TensorPass's 3 free answers.
//
// The SDK keeps its own "free answers ended" state in localStorage, but only for
// one hour after the last free answer (or for the `retry-after` of a gateway
// refusal). TensorPass's gateway actually counts free answers per visitor for
// 24 hours, so refreshing the page after that first hour made the app offer
// free answers again until the next request failed. This module records the
// used window (from the first answered question / the gateway's `retry-after`)
// and hydrates the SDK's kept state before the AI Connect client is created, so
// a refresh keeps the Connect AI prompt for the whole gateway window.
//
// It observes the gateway's free-answer responses through a thin `fetch`
// wrapper and treats the three exhaustion signals as authoritative:
// `x-tensorpass-free-left: 0`, a 429 `plan_free_used`-family refusal (with its
// `retry-after`), and the first-answer count below 3.

export const FREE_GUARD_KEY = 'faultline:free-answers-v1';
export const SDK_FREE_KEY = 'aiconnect:free-answers';
export const FREE_WINDOW_MS = 24 * 60 * 60 * 1000;
const PLAN_FREE_PREFIX = 'https://plan.tensorpass.app/_plan/free/';
const ENDING_CODES = new Set([
  'plan_free_used',
  'plan_free_busy',
  'plan_free_refused',
  'plan_free_week_used',
]);

export interface GuardStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface FreeGuardRecord {
  siteKey: string;
  firstUsedAt: number;
  exhaustedUntil: number;
}

function defaultStorage(): GuardStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function readFreeGuard(storage: GuardStorage | null = defaultStorage()): FreeGuardRecord | null {
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(FREE_GUARD_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed)
      || typeof parsed.siteKey !== 'string'
      || parsed.siteKey.length === 0
      || !isFiniteNumber(parsed.firstUsedAt)
      || !isFiniteNumber(parsed.exhaustedUntil)
    ) {
      return null;
    }
    return {
      siteKey: parsed.siteKey,
      firstUsedAt: parsed.firstUsedAt,
      exhaustedUntil: parsed.exhaustedUntil,
    };
  } catch {
    return null;
  }
}

function writeGuard(record: FreeGuardRecord, storage: GuardStorage | null): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(FREE_GUARD_KEY, JSON.stringify(record));
  } catch {
    // Storage may be blocked or full; the SDK's own in-memory state still applies.
  }
}

function removeGuard(storage: GuardStorage | null): void {
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(FREE_GUARD_KEY);
  } catch {
    // Ignore storage failures.
  }
}

function firstUsedAtOf(
  record: FreeGuardRecord | null,
  siteKey: string,
  now: number,
): number {
  if (
    record
    && record.siteKey === siteKey
    && record.firstUsedAt <= now
    && now - record.firstUsedAt < FREE_WINDOW_MS
  ) {
    return record.firstUsedAt;
  }
  return now;
}

export function isFreeExhausted(
  siteKey: string,
  now = Date.now(),
  storage: GuardStorage | null = defaultStorage(),
): boolean {
  const record = readFreeGuard(storage);
  return Boolean(record && record.siteKey === siteKey && record.exhaustedUntil > now);
}

/** Records that the visitor has started using this site's 24h free window. */
export function noteFreeAnswerUsed(
  siteKey: string,
  now = Date.now(),
  storage: GuardStorage | null = defaultStorage(),
): void {
  if (!siteKey) {
    return;
  }
  const record = readFreeGuard(storage);
  if (record && record.siteKey === siteKey) {
    if (record.exhaustedUntil > now) {
      return;
    }
    if (record.firstUsedAt <= now && now - record.firstUsedAt < FREE_WINDOW_MS) {
      return;
    }
  }
  writeGuard({ siteKey, firstUsedAt: now, exhaustedUntil: 0 }, storage);
}

/** Ends the free answers until `until` (gateway retry time or first use + 24h). */
export function markFreeExhausted(
  siteKey: string,
  until: number,
  now = Date.now(),
  storage: GuardStorage | null = defaultStorage(),
): void {
  if (!siteKey) {
    return;
  }
  const record = readFreeGuard(storage);
  const firstUsedAt = firstUsedAtOf(record, siteKey, now);
  const exhaustedUntil = Math.max(until, now + 1_000);
  writeGuard({ siteKey, firstUsedAt, exhaustedUntil }, storage);
}

/**
 * Restores the SDK's kept refusal from our longer-lived guard before the client
 * is constructed. Returns whether the visitor is currently exhausted.
 */
export function hydrateSdkFreeState(
  siteKey: string,
  now = Date.now(),
  storage: GuardStorage | null = defaultStorage(),
): boolean {
  if (!siteKey || !storage) {
    return false;
  }
  const record = readFreeGuard(storage);
  if (!record || record.siteKey !== siteKey) {
    return false;
  }
  if (record.exhaustedUntil <= now) {
    if (record.exhaustedUntil > 0) {
      removeGuard(storage);
    }
    return false;
  }
  const kept = { siteKey, left: 0, ended: 'free_used', until: record.exhaustedUntil };
  try {
    const current: unknown = JSON.parse(storage.getItem(SDK_FREE_KEY) ?? 'null');
    const currentUntil = isRecord(current) && isFiniteNumber(current.until) ? current.until : 0;
    const alreadyKept = isRecord(current)
      && current.siteKey === siteKey
      && current.left === 0
      && current.ended === 'free_used'
      && currentUntil >= record.exhaustedUntil;
    if (!alreadyKept) {
      storage.setItem(SDK_FREE_KEY, JSON.stringify(kept));
    }
  } catch {
    try {
      storage.setItem(SDK_FREE_KEY, JSON.stringify(kept));
    } catch {
      // Ignore storage failures.
    }
  }
  return true;
}

/**
 * Reads a free-answer gateway response and updates the guard. The clone keeps
 * the original response body readable for the SDK.
 */
export async function observeFreeResponse(
  siteKey: string,
  response: Response,
  now = Date.now(),
  storage: GuardStorage | null = defaultStorage(),
): Promise<void> {
  if (!siteKey) {
    return;
  }
  const leftHeader = response.headers.get('x-tensorpass-free-left');
  if (leftHeader !== null) {
    const left = Number(leftHeader);
    if (Number.isFinite(left)) {
      if (left <= 0) {
        const record = readFreeGuard(storage);
        const firstUsedAt = firstUsedAtOf(record, siteKey, now);
        markFreeExhausted(siteKey, firstUsedAt + FREE_WINDOW_MS, now, storage);
      } else if (left < 3) {
        noteFreeAnswerUsed(siteKey, now, storage);
      }
    }
    return;
  }
  if (response.ok) {
    return;
  }
  if (response.status !== 429 && response.status !== 403 && response.status !== 401) {
    return;
  }
  try {
    const body: unknown = await response.clone().json();
    const code = isRecord(body) && isRecord(body.error) && typeof body.error.code === 'string'
      ? body.error.code
      : '';
    if (!ENDING_CODES.has(code)) {
      return;
    }
    const seconds = Number(response.headers.get('retry-after'));
    const until = now + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1_000 : FREE_WINDOW_MS);
    markFreeExhausted(siteKey, until, now, storage);
  } catch {
    // A malformed error body is not proof the free answers ended.
  }
}

interface GuardedGlobal {
  __faultlineFreeGuardInstalled?: string;
}

/**
 * Wraps `globalThis.fetch` so every TensorPass free-answer response updates the
 * guard. Only the gateway's `/_plan/free/*` endpoints are inspected; all other
 * requests pass through untouched. Returns an uninstall function.
 */
export function installFreeGuardFetch(
  siteKey: string,
  options?: {
    baseFetch?: typeof fetch;
    storage?: GuardStorage | null;
    now?: () => number;
  },
): () => void {
  if (!siteKey || typeof globalThis === 'undefined') {
    return () => undefined;
  }
  const scope = globalThis as typeof globalThis & GuardedGlobal;
  if (scope.__faultlineFreeGuardInstalled === siteKey) {
    return () => undefined;
  }
  const previous = globalThis.fetch;
  const original = options?.baseFetch ?? previous;
  if (typeof original !== 'function') {
    return () => undefined;
  }
  const bound = original.bind(globalThis);
  const wrapped = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    const response = await bound(input, init);
    if (url.startsWith(PLAN_FREE_PREFIX)) {
      try {
        await observeFreeResponse(
          siteKey,
          response,
          options?.now ? options.now() : Date.now(),
          options?.storage ?? defaultStorage(),
        );
      } catch {
        // Never interfere with a gateway response.
      }
    }
    return response;
  }) as typeof fetch;
  scope.__faultlineFreeGuardInstalled = siteKey;
  globalThis.fetch = wrapped;
  return () => {
    if (globalThis.fetch === wrapped) {
      globalThis.fetch = previous;
    }
    delete scope.__faultlineFreeGuardInstalled;
  };
}
