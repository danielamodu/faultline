import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FREE_GUARD_KEY,
  FREE_WINDOW_MS,
  SDK_FREE_KEY,
  hydrateSdkFreeState,
  installFreeGuardFetch,
  isFreeExhausted,
  markFreeExhausted,
  noteFreeAnswerUsed,
  observeFreeResponse,
  readFreeGuard,
} from './freeGuard.ts';
import type { GuardStorage } from './freeGuard.ts';

class MemoryStorage implements GuardStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

const SITE_KEY = 'tpk_test_key';

function freeResponse(status: number, headers: Record<string, string>, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

test('free guard records the first use and keeps it within the 24h window', () => {
  const storage = new MemoryStorage();
  const t0 = 1_000_000;
  noteFreeAnswerUsed(SITE_KEY, t0, storage);
  assert.deepEqual(readFreeGuard(storage), {
    siteKey: SITE_KEY,
    firstUsedAt: t0,
    exhaustedUntil: 0,
  });
  noteFreeAnswerUsed(SITE_KEY, t0 + 5_000, storage);
  assert.equal(readFreeGuard(storage)?.firstUsedAt, t0);
  assert.equal(isFreeExhausted(SITE_KEY, t0 + 5_000, storage), false);

  markFreeExhausted(SITE_KEY, t0 + FREE_WINDOW_MS, t0 + 10_000, storage);
  assert.equal(isFreeExhausted(SITE_KEY, t0 + 10_000, storage), true);
  assert.equal(isFreeExhausted(SITE_KEY, t0 + FREE_WINDOW_MS + 1, storage), false);
  assert.equal(isFreeExhausted('tpk_other', t0 + 10_000, storage), false);

  // A new use after the window starts a new window.
  const later = t0 + FREE_WINDOW_MS + 60_000;
  noteFreeAnswerUsed(SITE_KEY, later, storage);
  assert.equal(readFreeGuard(storage)?.firstUsedAt, later);
  assert.equal(readFreeGuard(storage)?.exhaustedUntil, 0);
});

test('observeFreeResponse tracks left counts and ends the window at zero', () => {
  const storage = new MemoryStorage();
  const t0 = 5_000_000;

  void observeFreeResponse(SITE_KEY, freeResponse(200, { 'x-tensorpass-free-left': '3' }), t0, storage);
  assert.equal(readFreeGuard(storage), null);

  void observeFreeResponse(SITE_KEY, freeResponse(200, { 'x-tensorpass-free-left': '2' }), t0 + 1_000, storage);
  assert.equal(readFreeGuard(storage)?.firstUsedAt, t0 + 1_000);

  void observeFreeResponse(SITE_KEY, freeResponse(200, { 'x-tensorpass-free-left': '0' }), t0 + 30_000, storage);
  const record = readFreeGuard(storage);
  assert.ok(record);
  assert.equal(record.firstUsedAt, t0 + 1_000);
  assert.equal(record.exhaustedUntil, t0 + 1_000 + FREE_WINDOW_MS);
  assert.equal(isFreeExhausted(SITE_KEY, t0 + 30_000, storage), true);
});

test('gateway refusals with retry-after set the exact exhaustion time', async () => {
  const storage = new MemoryStorage();
  const now = 9_000_000;
  await observeFreeResponse(
    SITE_KEY,
    freeResponse(429, { 'retry-after': '86384' }, { error: { code: 'plan_free_used' } }),
    now,
    storage,
  );
  assert.equal(readFreeGuard(storage)?.exhaustedUntil, now + 86_384 * 1_000);
  assert.equal(isFreeExhausted(SITE_KEY, now + 86_000 * 1_000, storage), true);

  const storage2 = new MemoryStorage();
  await observeFreeResponse(
    SITE_KEY,
    freeResponse(429, { 'retry-after': '10' }, { error: { code: 'plan_rate_limited' } }),
    now,
    storage2,
  );
  assert.equal(readFreeGuard(storage2), null);

  await observeFreeResponse(
    SITE_KEY,
    freeResponse(403, {}, { error: { code: 'plan_free_refused' } }),
    now,
    storage2,
  );
  assert.equal(readFreeGuard(storage2)?.exhaustedUntil, now + FREE_WINDOW_MS);
});

test('hydrateSdkFreeState restores the SDK refusal for the full guard window', () => {
  const storage = new MemoryStorage();
  const now = 2_000_000;
  markFreeExhausted(SITE_KEY, now + 10 * 60 * 60_000, now, storage);

  // Simulate the SDK having expired its own 1h refusal (or storage cleared).
  storage.setItem(
    SDK_FREE_KEY,
    JSON.stringify({ siteKey: SITE_KEY, left: 0, ended: 'free_used', until: now - 1 }),
  );
  assert.equal(hydrateSdkFreeState(SITE_KEY, now, storage), true);
  assert.deepEqual(JSON.parse(storage.getItem(SDK_FREE_KEY) ?? 'null'), {
    siteKey: SITE_KEY,
    left: 0,
    ended: 'free_used',
    until: now + 10 * 60 * 60_000,
  });

  // Even with no SDK entry at all, the guard rehydrates it.
  const cleared = new MemoryStorage();
  markFreeExhausted(SITE_KEY, now + 10 * 60 * 60_000, now, cleared);
  assert.equal(hydrateSdkFreeState(SITE_KEY, now, cleared), true);
  assert.equal(JSON.parse(cleared.getItem(SDK_FREE_KEY) ?? 'null').until, now + 10 * 60 * 60_000);

  // A later SDK expiry is kept.
  storage.setItem(
    SDK_FREE_KEY,
    JSON.stringify({ siteKey: SITE_KEY, left: 0, ended: 'free_used', until: now + 20 * 60 * 60_000 }),
  );
  assert.equal(hydrateSdkFreeState(SITE_KEY, now, storage), true);
  assert.equal(JSON.parse(storage.getItem(SDK_FREE_KEY) ?? 'null').until, now + 20 * 60 * 60_000);

  // Expired guard is removed and does not block the next window.
  const expired = new MemoryStorage();
  markFreeExhausted(SITE_KEY, now - 1, now - FREE_WINDOW_MS, expired);
  assert.equal(hydrateSdkFreeState(SITE_KEY, now, expired), false);
  assert.equal(readFreeGuard(expired), null);
  assert.equal(hydrateSdkFreeState('tpk_other', now, storage), false);
});

test('corrupt or foreign guard data is ignored safely', () => {
  const storage = new MemoryStorage();
  storage.setItem(FREE_GUARD_KEY, '{not json');
  assert.equal(readFreeGuard(storage), null);
  storage.setItem(FREE_GUARD_KEY, JSON.stringify({ siteKey: '', firstUsedAt: 'x', exhaustedUntil: null }));
  assert.equal(readFreeGuard(storage), null);
  storage.setItem(FREE_GUARD_KEY, JSON.stringify({ siteKey: SITE_KEY, firstUsedAt: 1, exhaustedUntil: Number.NaN }));
  assert.equal(readFreeGuard(storage), null);
  assert.equal(isFreeExhausted(SITE_KEY, 100, storage), false);
  assert.equal(hydrateSdkFreeState(SITE_KEY, 100, storage), false);
});

test('installFreeGuardFetch observes only TensorPass free endpoints and restores fetch', async () => {
  const storage = new MemoryStorage();
  const calls: string[] = [];
  const baseFetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    if (url.startsWith('https://plan.tensorpass.app/_plan/free/')) {
      return new Response('data: {"ok":true}\n\n', {
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'x-tensorpass-free-left': '0' },
      });
    }
    return new Response('ok', { status: 200 });
  }) as typeof fetch;

  const before = globalThis.fetch;
  const now = 7_000_000;
  const uninstall = installFreeGuardFetch(SITE_KEY, {
    baseFetch,
    storage,
    now: () => now,
  });
  try {
    const other = await globalThis.fetch('https://faultline.amodu.dev/api/health');
    assert.equal(await other.text(), 'ok');
    assert.equal(readFreeGuard(storage), null);

    const freeRes = await globalThis.fetch('https://plan.tensorpass.app/_plan/free/chat', { method: 'POST' });
    assert.equal(freeRes.status, 200);
    assert.equal(await freeRes.text(), 'data: {"ok":true}\n\n');
    assert.equal(readFreeGuard(storage)?.exhaustedUntil, now + FREE_WINDOW_MS);
    assert.deepEqual(calls, [
      'https://faultline.amodu.dev/api/health',
      'https://plan.tensorpass.app/_plan/free/chat',
    ]);
  } finally {
    uninstall();
  }
  assert.equal(globalThis.fetch, before);
});
