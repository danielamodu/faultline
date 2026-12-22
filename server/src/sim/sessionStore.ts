// Per-session in-memory simulation store with 30-minute idle TTL and bounded capacity.

import { SCENARIOS } from './scenarios.ts';
import type { ScenarioId, SimulationState } from './types.ts';

interface SessionEntry {
  state: SimulationState;
  lastAccessMs: number;
}

const DEFAULT_TTL_MS = 30 * 60 * 1000;
const DEFAULT_MAX_SESSIONS = 500;

export class SessionStore {
  private readonly entries = new Map<string, SessionEntry>();
  private readonly ttlMs: number;
  private readonly maxSessions: number;

  constructor(options?: { ttlMs?: number; maxSessions?: number }) {
    this.ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
    this.maxSessions = options?.maxSessions ?? DEFAULT_MAX_SESSIONS;
  }

  getOrCreate(sessionId: string, defaultScenario: ScenarioId = 'bad-deploy', now = Date.now()): SimulationState {
    this.prune(now);
    const existing = this.entries.get(sessionId);
    if (existing) {
      existing.lastAccessMs = now;
      return existing.state;
    }
    return this.reset(sessionId, defaultScenario, now);
  }

  reset(sessionId: string, scenarioId: ScenarioId, now = Date.now()): SimulationState {
    this.prune(now);
    if (!this.entries.has(sessionId) && this.entries.size >= this.maxSessions) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    const state = SCENARIOS[scenarioId].createInitialState();
    this.entries.set(sessionId, { state, lastAccessMs: now });
    return state;
  }

  prune(now = Date.now()): void {
    for (const [key, entry] of this.entries.entries()) {
      if (now - entry.lastAccessMs > this.ttlMs) {
        this.entries.delete(key);
      }
    }
  }

  size(): number {
    return this.entries.size;
  }
}
