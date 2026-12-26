import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APP_SESSION_KEY,
  ENTERED_APP_KEY,
  LEGACY_TAB_SESSION_KEY,
  ONBOARDING_KEY,
  hasEnteredApp,
  isOnboardingComplete,
  loadOrCreateSession,
  markEnteredApp,
  markOnboardingComplete,
  readStoredSession,
  resetOnboarding,
  saveStoredSession,
  shouldShowLanding,
} from './deviceState.ts';
import type { KeyValueStorage } from './deviceState.ts';

class MemoryStorage implements KeyValueStorage {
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

class ThrowingStorage implements KeyValueStorage {
  getItem(): string | null {
    throw new Error('storage blocked');
  }
  setItem(): void {
    throw new Error('storage blocked');
  }
  removeItem(): void {
    throw new Error('storage blocked');
  }
}

test('loadOrCreateSession persists the incident session to localStorage and reuses it', () => {
  const local = new MemoryStorage();
  const created = loadOrCreateSession({
    local,
    session: new MemoryStorage(),
    createId: () => 'wr-keep-same1',
  });
  assert.deepEqual(created, { sessionId: 'wr-keep-same1', scenarioId: 'bad-deploy' });
  assert.equal(local.getItem(APP_SESSION_KEY), JSON.stringify(created));

  // A later reload/new tab reads the same stored session instead of creating another.
  const reloaded = loadOrCreateSession({
    local,
    session: new MemoryStorage(),
    createId: () => 'wr-should-not-run',
  });
  assert.deepEqual(reloaded, created);
});

test('loadOrCreateSession migrates a legacy sessionStorage tab session into localStorage', () => {
  const local = new MemoryStorage();
  const session = new MemoryStorage();
  session.setItem(
    LEGACY_TAB_SESSION_KEY,
    JSON.stringify({ sessionId: 'wr-legacy-1234', scenarioId: 'poisoned-logs' }),
  );

  const restored = loadOrCreateSession({
    local,
    session,
    createId: () => 'wr-unused',
  });
  assert.deepEqual(restored, { sessionId: 'wr-legacy-1234', scenarioId: 'poisoned-logs' });
  assert.equal(local.getItem(APP_SESSION_KEY), JSON.stringify(restored));
});

test('localStorage session wins over a stale legacy tab session', () => {
  const local = new MemoryStorage();
  const session = new MemoryStorage();
  session.setItem(
    LEGACY_TAB_SESSION_KEY,
    JSON.stringify({ sessionId: 'wr-stale-0001', scenarioId: 'db-lock' }),
  );
  saveStoredSession({ sessionId: 'wr-current-99', scenarioId: 'bad-deploy' }, local);

  const restored = loadOrCreateSession({
    local,
    session,
    createId: () => 'wr-unused',
  });
  assert.deepEqual(restored, { sessionId: 'wr-current-99', scenarioId: 'bad-deploy' });
});

test('corrupt or invalid stored sessions are replaced with a fresh session', () => {
  const local = new MemoryStorage();
  local.setItem(APP_SESSION_KEY, '{"sessionId":"wr-bad","scenarioId":"unknown"}');
  assert.equal(readStoredSession(local), null);

  const fresh = loadOrCreateSession({
    local,
    session: new MemoryStorage(),
    createId: () => 'wr-fresh-0001',
  });
  assert.deepEqual(fresh, { sessionId: 'wr-fresh-0001', scenarioId: 'bad-deploy' });
  assert.deepEqual(readStoredSession(local), fresh);

  local.setItem(APP_SESSION_KEY, 'not json');
  assert.equal(readStoredSession(local), null);
});

test('saveStoredSession updates scenario and session id for later visits', () => {
  const local = new MemoryStorage();
  saveStoredSession({ sessionId: 'wr-switch-01', scenarioId: 'db-lock' }, local);
  assert.deepEqual(readStoredSession(local), { sessionId: 'wr-switch-01', scenarioId: 'db-lock' });
});

test('onboarding completion is persisted and can be reset', () => {
  const local = new MemoryStorage();
  assert.equal(isOnboardingComplete(local), false);
  markOnboardingComplete(local);
  assert.equal(local.getItem(ONBOARDING_KEY), 'done');
  assert.equal(isOnboardingComplete(local), true);
  resetOnboarding(local);
  assert.equal(isOnboardingComplete(local), false);
});

test('entered-app flag is persisted', () => {
  const local = new MemoryStorage();
  assert.equal(hasEnteredApp(local), false);
  markEnteredApp(local);
  assert.equal(local.getItem(ENTERED_APP_KEY), '1');
  assert.equal(hasEnteredApp(local), true);
});

test('landing only shows to first-time visitors on the root path', () => {
  const local = new MemoryStorage();
  assert.equal(shouldShowLanding({ pathname: '/', storage: local }), true);
  assert.equal(shouldShowLanding({ pathname: '///', storage: local }), true);
  assert.equal(shouldShowLanding({ pathname: '/app', storage: local }), false);
  assert.equal(shouldShowLanding({ pathname: '/app/', storage: local }), false);
  assert.equal(shouldShowLanding({ pathname: '/evals', storage: local }), false);

  // Existing session or legacy tab session means a returning visitor.
  const withSession = new MemoryStorage();
  saveStoredSession({ sessionId: 'wr-existing-1', scenarioId: 'bad-deploy' }, withSession);
  assert.equal(shouldShowLanding({ pathname: '/', storage: withSession }), false);
  assert.equal(shouldShowLanding({ pathname: '/', storage: local, legacySession: true }), false);

  // Entering the app once persists the returning-visitor bypass.
  markEnteredApp(local);
  assert.equal(shouldShowLanding({ pathname: '/', storage: local }), false);
});

test('storage failures never throw from device-state helpers', () => {
  const broken = new ThrowingStorage();
  assert.equal(readStoredSession(broken), null);
  assert.equal(isOnboardingComplete(broken), false);
  assert.equal(hasEnteredApp(broken), false);
  assert.doesNotThrow(() => saveStoredSession({ sessionId: 'wr-safe-0001', scenarioId: 'bad-deploy' }, broken));
  assert.doesNotThrow(() => markOnboardingComplete(broken));
  assert.doesNotThrow(() => resetOnboarding(broken));
  assert.doesNotThrow(() => markEnteredApp(broken));
  assert.equal(shouldShowLanding({ pathname: '/', storage: broken }), true);
  const fallback = loadOrCreateSession({
    local: broken,
    session: broken,
    createId: () => 'wr-fallback-1',
  });
  assert.deepEqual(fallback, { sessionId: 'wr-fallback-1', scenarioId: 'bad-deploy' });
});
