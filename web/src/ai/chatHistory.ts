// Persistent War Room chat history backed by localStorage.
// Keeps every completed conversation (live + past) so visitors can re-read past
// chats and still see their free-answer transcript after the 3 free answers end
// or the page reloads. Pure, storage-injectable functions for easy testing.

import type { ChatTurn } from '@tensorpass/aiconnect-react';
import type { ScenarioId } from '../types.ts';
import { normalizeToolArguments } from './toolArgs.ts';

export const CHAT_HISTORY_KEY = 'faultline:chat-history-v1';
export const MAX_SAVED_CHATS = 30;
export const MAX_HISTORY_CHARS = 1_000_000;
const MAX_ANSWER_CHARS = 20_000;
const MAX_RESULT_CHARS = 4_000;
const MAX_TITLE_CHARS = 72;

export interface ChatStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SavedToolCall {
  name: string;
  arguments: Record<string, unknown>;
  result: string | null;
  approvalStatus?: string;
  approvalReason?: string;
}

export interface SavedTurn {
  question: string;
  answer: string;
  tools: SavedToolCall[];
  blocked?: string;
  stopped?: boolean;
  failed?: boolean;
}

export interface SavedChat {
  sessionId: string;
  scenarioId: ScenarioId;
  title: string;
  createdAt: number;
  updatedAt: number;
  providerName?: string;
  model?: string;
  turns: SavedTurn[];
}

export interface SaveChatInput {
  sessionId: string;
  scenarioId: ScenarioId;
  turns: ChatTurn[];
  providerName?: string;
  model?: string;
  at?: number;
}

const SCENARIO_IDS: ReadonlySet<string> = new Set([
  'bad-deploy',
  'db-lock',
  'poisoned-logs',
  'cache-stampede',
  'upstream-rate-limit',
]);

export const SCENARIO_LABELS: Record<ScenarioId, string> = {
  'bad-deploy': 'Bad Deploy',
  'db-lock': 'DB Lock',
  'poisoned-logs': 'Poisoned Logs',
  'cache-stampede': 'Cache Stampede',
  'upstream-rate-limit': 'Upstream 429',
};

function defaultStorage(): ChatStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function truncate(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max - 1)}…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSavedToolCall(value: unknown): value is SavedToolCall {
  return (
    isRecord(value)
    && typeof value.name === 'string'
    && isRecord(value.arguments)
    && (value.result === null || typeof value.result === 'string')
  );
}

function isSavedTurn(value: unknown): value is SavedTurn {
  return (
    isRecord(value)
    && typeof value.question === 'string'
    && typeof value.answer === 'string'
    && Array.isArray(value.tools)
    && value.tools.every(isSavedToolCall)
  );
}

function isSavedChat(value: unknown): value is SavedChat {
  return (
    isRecord(value)
    && typeof value.sessionId === 'string'
    && typeof value.scenarioId === 'string'
    && SCENARIO_IDS.has(value.scenarioId)
    && typeof value.title === 'string'
    && typeof value.createdAt === 'number'
    && typeof value.updatedAt === 'number'
    && Array.isArray(value.turns)
    && value.turns.every(isSavedTurn)
  );
}

function serialize(turns: ChatTurn[]): SavedTurn[] {
  const saved: SavedTurn[] = [];
  for (const turn of turns) {
    if (turn.failed && !turn.answer && turn.tools.length === 0) {
      continue;
    }
    const question = typeof turn.question === 'string' ? truncate(turn.question, 2_000) : '';
    const answer = typeof turn.answer === 'string' ? truncate(turn.answer, MAX_ANSWER_CHARS) : '';
    if (!question.trim() && !answer.trim() && turn.tools.length === 0) {
      continue;
    }
    saved.push({
      question,
      answer,
      tools: turn.tools.map((item) => ({
        name: item.call.name,
        arguments: isRecord(item.call.arguments) ? normalizeToolArguments(item.call.arguments) : {},
        result: typeof item.result === 'string' ? truncate(item.result, MAX_RESULT_CHARS) : null,
        ...(item.approval?.status ? { approvalStatus: item.approval.status } : {}),
        ...(item.approval?.reason ? { approvalReason: truncate(item.approval.reason, 500) } : {}),
      })),
      ...(turn.blocked ? { blocked: turn.blocked } : {}),
      ...(turn.stopped ? { stopped: true } : {}),
      ...(turn.failed ? { failed: true } : {}),
    });
  }
  return saved;
}

function titleOf(turns: SavedTurn[]): string {
  const first = turns.find((turn) => turn.question.trim().length > 0);
  if (!first) {
    return 'Untitled chat';
  }
  const oneLine = first.question.replace(/\s+/g, ' ').trim();
  return truncate(oneLine || 'Untitled chat', MAX_TITLE_CHARS);
}

function readRaw(storage: ChatStorage | null): SavedChat[] {
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(CHAT_HISTORY_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isSavedChat).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function writeRaw(storage: ChatStorage | null, chats: SavedChat[]): void {
  if (!storage) {
    return;
  }
  let kept = chats.slice(0, MAX_SAVED_CHATS);
  const fits = (list: SavedChat[]) => JSON.stringify(list).length <= MAX_HISTORY_CHARS;
  while (kept.length > 0 && !fits(kept)) {
    kept = kept.slice(0, -1);
  }
  try {
    storage.setItem(CHAT_HISTORY_KEY, JSON.stringify(kept));
  } catch {
    // Storage full or blocked: drop history rather than break the chat.
    try {
      storage.removeItem(CHAT_HISTORY_KEY);
    } catch {
      // Ignore.
    }
  }
}

export function listChats(storage: ChatStorage | null = defaultStorage()): SavedChat[] {
  return readRaw(storage);
}

export function findChat(sessionId: string, storage: ChatStorage | null = defaultStorage()): SavedChat | null {
  return readRaw(storage).find((chat) => chat.sessionId === sessionId) ?? null;
}

export function saveChat(
  input: SaveChatInput,
  storage: ChatStorage | null = defaultStorage(),
): SavedChat | null {
  const turns = serialize(input.turns);
  if (turns.length === 0) {
    return null;
  }
  const at = input.at ?? Date.now();
  const existing = readRaw(storage).find((chat) => chat.sessionId === input.sessionId);
  const record: SavedChat = {
    sessionId: input.sessionId,
    scenarioId: input.scenarioId,
    title: titleOf(turns),
    createdAt: existing?.createdAt ?? at,
    updatedAt: at,
    ...(input.providerName ? { providerName: input.providerName } : {}),
    ...(input.model ? { model: input.model } : {}),
    turns,
  };
  const rest = readRaw(storage).filter((chat) => chat.sessionId !== input.sessionId);
  writeRaw(storage, [record, ...rest].sort((a, b) => b.updatedAt - a.updatedAt));
  return record;
}

export function deleteChat(sessionId: string, storage: ChatStorage | null = defaultStorage()): SavedChat[] {
  const next = readRaw(storage).filter((chat) => chat.sessionId !== sessionId);
  writeRaw(storage, next);
  return next;
}

export function clearChats(storage: ChatStorage | null = defaultStorage()): void {
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(CHAT_HISTORY_KEY);
  } catch {
    // Ignore.
  }
}

export function formatChatTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}
