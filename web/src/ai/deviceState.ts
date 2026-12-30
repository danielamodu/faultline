// Browser-local device state for FaultLine: the active incident session,
// onboarding progress, and returning-visitor status. Keeping the incident
// session in localStorage (instead of the tab's sessionStorage) lets visitors
// reopen the app and continue the same incident without starting over.

import type { ScenarioId } from '../types.ts';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AppSession {
  sessionId: string;
  scenarioId: ScenarioId;
}

export const APP_SESSION_KEY = 'faultline:session-v1';
export const LEGACY_TAB_SESSION_KEY = 'faultline:tab-session-v1';
export const ONBOARDING_KEY = 'faultline:onboarding-v1';
export const ENTERED_APP_KEY = 'faultline:entered-app-v1';

const SESSION_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const SCENARIO_IDS: ReadonlySet<string> = new Set([
  'bad-deploy',
  'db-lock',
  'poisoned-logs',
  'cache-stampede',
  'upstream-rate-limit',
]);

function safeLocalStorage(): KeyValueStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function safeSessionStorage(): KeyValueStorage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function parseSession(raw: string | null): AppSession | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const { sessionId, scenarioId } = parsed as { sessionId?: unknown; scenarioId?: unknown };
    if (
      typeof sessionId !== 'string'
      || !SESSION_ID_RE.test(sessionId)
      || typeof scenarioId !== 'string'
      || !SCENARIO_IDS.has(scenarioId)
    ) {
      return null;
    }
    return { sessionId, scenarioId: scenarioId as ScenarioId };
  } catch {
    return null;
  }
}

function defaultSessionId(): string {
  return `wr-${crypto.randomUUID().slice(0, 12)}`;
}

export function readStoredSession(
  storage: KeyValueStorage | null = safeLocalStorage(),
): AppSession | null {
  if (!storage) {
    return null;
  }
  try {
    return parseSession(storage.getItem(APP_SESSION_KEY));
  } catch {
    return null;
  }
}

export function saveStoredSession(
  session: AppSession,
  storage: KeyValueStorage | null = safeLocalStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(APP_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage may be blocked or full; the in-memory session keeps working.
  }
}

export function loadOrCreateSession(options?: {
  local?: KeyValueStorage | null;
  session?: KeyValueStorage | null;
  createId?: () => string;
}): AppSession {
  const local = options && 'local' in options ? options.local : safeLocalStorage();
  const session = options && 'session' in options ? options.session : safeSessionStorage();

  const stored = readStoredSession(local);
  if (stored) {
    return stored;
  }

  // Migrate a tab session from earlier builds so open tabs do not lose progress.
  if (session) {
    try {
      const legacy = parseSession(session.getItem(LEGACY_TAB_SESSION_KEY));
      if (legacy) {
        saveStoredSession(legacy, local);
        return legacy;
      }
    } catch {
      // Ignore storage access errors.
    }
  }

  const generated = options?.createId ? options.createId() : defaultSessionId();
  const fresh: AppSession = {
    sessionId: generated,
    scenarioId: 'bad-deploy',
  };
  saveStoredSession(fresh, local);
  return fresh;
}

export function isOnboardingComplete(
  storage: KeyValueStorage | null = safeLocalStorage(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    return storage.getItem(ONBOARDING_KEY) === 'done';
  } catch {
    return false;
  }
}

export function markOnboardingComplete(
  storage: KeyValueStorage | null = safeLocalStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(ONBOARDING_KEY, 'done');
  } catch {
    // Ignore storage failures; onboarding simply shows again next visit.
  }
}

export function resetOnboarding(
  storage: KeyValueStorage | null = safeLocalStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(ONBOARDING_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function hasEnteredApp(
  storage: KeyValueStorage | null = safeLocalStorage(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    return storage.getItem(ENTERED_APP_KEY) === '1';
  } catch {
    return false;
  }
}

export function markEnteredApp(
  storage: KeyValueStorage | null = safeLocalStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(ENTERED_APP_KEY, '1');
  } catch {
    // Ignore storage failures.
  }
}

// First-time visitors on `/` see the minimal landing page. Returning visitors,
// anyone with a saved incident session, and every other path go straight to the app.
export function shouldShowLanding(options: {
  pathname: string;
  storage?: KeyValueStorage | null;
  legacySession?: boolean;
}): boolean {
  const normalized = options.pathname.replace(/\/+$/, '') || '/';
  if (normalized !== '/') {
    return false;
  }
  const storage = options.storage !== undefined ? options.storage : safeLocalStorage();
  return !(hasEnteredApp(storage) || readStoredSession(storage) || options.legacySession === true);
}
