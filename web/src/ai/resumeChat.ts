// Restores a saved War Room chat into the AI Connect conversation store so
// the visitor can continue the same conversation after reopening it from
// History. The SDK keeps its active conversation in tab sessionStorage as a
// format-2 record under `aiconnect:chat:hook:<hash>`; seeding that record and
// remounting the chat lets `useAiChat` take it back with its full transcript
// (questions, assistant answers, tool calls and results) and keep going.

import { answeringState } from '@tensorpass/aiconnect';
import type { ChatMessage, ConnectionState, ToolMessage, WebAccountId } from '@tensorpass/aiconnect';
import type { ApprovalStatus, ChatTurn, ToolActivity } from '@tensorpass/aiconnect-react';
import type { SavedChat, SavedToolCall, SavedTurn } from './chatHistory.ts';
import { SRE_SYSTEM_PROMPT } from './policies.ts';

export const CONVERSATION_FORMAT = 2;
export const RESUME_STORAGE_PREFIX = 'aiconnect:chat:';
export const INTERRUPTED_TOOL_RESULT =
  'Tool error: This action was interrupted. Its outcome is unknown; check before doing it again.';
export const DECLINED_TOOL_RESULT =
  'Tool error: the visitor declined this action, so it did not run. Call it again only if the visitor asks you to.';
export const EXPIRED_TOOL_RESULT =
  'Tool error: the visitor did not answer the approval card in time, so the action did not run. Call it again only if the visitor asks you to.';
export const DENIED_TOOL_RESULT =
  'Tool error: this site does not allow this action, so it did not run';

export function blockedToolResult(reason?: string): string {
  const detail = reason ? ` ${reason}` : '';
  return `Tool error: a safety check blocked this action, so it did not run.${detail} Take another way, or ask the visitor to confirm exactly this action.`;
}

const APPROVAL_STATUSES: ReadonlySet<string> = new Set([
  'pending',
  'approved',
  'declined',
  'blocked',
  'expired',
  'cosigning',
  'cosigned',
  'refused',
  'withdrawn',
]);

export interface ResumeAnswerer {
  account: WebAccountId | null;
  signInId: string | null;
  free: boolean;
}

export interface KeptConversationRecord {
  format: typeof CONVERSATION_FORMAT;
  account: WebAccountId | null;
  signInId?: string;
  free?: boolean;
  open: boolean;
  turns: ChatTurn[];
  exchanges: ChatMessage[][];
}

export interface ConversationStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

// cyrb53, matching the SDK's conversation key hash so the seeded record lands
// under the exact key `useAiChat` reads for the same system instructions.
function textHash(text: string): string {
  let first = 0xdeadbeef;
  let second = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 2654435761);
    second = Math.imul(second ^ code, 1597334677);
  }
  first = Math.imul(first ^ (first >>> 16), 2246822507) ^ Math.imul(second ^ (second >>> 13), 3266489909);
  second = Math.imul(second ^ (second >>> 16), 2246822507) ^ Math.imul(first ^ (first >>> 13), 3266489909);
  return (4294967296 * (2097151 & second) + (first >>> 0)).toString(36);
}

export function conversationStorageKey(system: string = SRE_SYSTEM_PROMPT): string {
  return `${RESUME_STORAGE_PREFIX}hook:${textHash(system)}`;
}

// Mirrors the SDK's answerer fields (useKeptConversation.ts answererOf) so the
// restored record belongs to whoever answers the page now.
export function resumeAnswererFromState(state: ConnectionState): ResumeAnswerer | null {
  const answering = answeringState(state);
  if (!answering) {
    return null;
  }
  return {
    account: (answering.account ?? null) as WebAccountId | null,
    signInId: answering.signInId ?? null,
    free: state.status !== 'connected',
  };
}

function approvalOf(tool: SavedToolCall): ToolActivity['approval'] | undefined {
  if (!tool.approvalStatus) {
    return undefined;
  }
  // A request that waited for approval when the chat was saved can no longer
  // be answered after restore; its synthesized result reports it interrupted.
  const status: ApprovalStatus = tool.approvalStatus === 'pending'
    ? 'expired'
    : APPROVAL_STATUSES.has(tool.approvalStatus)
      ? (tool.approvalStatus as ApprovalStatus)
      : 'approved';
  return {
    status,
    ...(tool.approvalReason ? { reason: tool.approvalReason } : {}),
  };
}

// The model's record of a call whose saved result is gone. Refusals keep the
// SDK's wording so the continued conversation knows the action did not run,
// instead of reading it as an interrupted call that may have acted.
function fallbackToolResult(tool: SavedToolCall): string {
  switch (tool.approvalStatus) {
    case 'declined':
      return DECLINED_TOOL_RESULT;
    case 'expired':
      return EXPIRED_TOOL_RESULT;
    case 'blocked':
      return blockedToolResult(tool.approvalReason);
    case 'refused':
      return DENIED_TOOL_RESULT;
    default:
      return INTERRUPTED_TOOL_RESULT;
  }
}

function convertTool(turnIndex: number, tool: SavedToolCall, toolIndex: number): ToolActivity {
  const approval = approvalOf(tool);
  return {
    call: {
      id: `restored-${turnIndex}-${toolIndex}`,
      name: tool.name,
      arguments: { ...tool.arguments },
    },
    result: tool.result,
    ...(approval ? { approval } : {}),
  };
}

export function savedTurnToRestored(
  saved: SavedTurn,
  turnIndex: number,
): { turn: ChatTurn; exchange: ChatMessage[] } {
  const tools = saved.tools.map((tool, toolIndex) => convertTool(turnIndex, tool, toolIndex));
  const turn: ChatTurn = {
    question: saved.question,
    answer: saved.answer,
    tools,
    ...(saved.blocked === 'question' || saved.blocked === 'answer' ? { blocked: saved.blocked } : {}),
    ...(saved.stopped ? { stopped: true } : {}),
    ...(saved.failed ? { failed: true } : {}),
  };
  const exchange: ChatMessage[] = [];
  // A question stopped by the guard never reached the model transcript.
  if (saved.blocked === 'question') {
    return { turn, exchange };
  }
  if (saved.question) {
    exchange.push({ role: 'user', content: saved.question });
  }
  if (tools.length > 0) {
    exchange.push({
      role: 'assistant',
      content: '',
      toolCalls: tools.map(({ call }) => ({
        id: call.id,
        name: call.name,
        arguments: call.arguments,
      })),
    });
    tools.forEach((tool, index) => {
      const raw = saved.tools[index];
      const message: ToolMessage = {
        role: 'tool',
        toolCallId: tool.call.id,
        name: tool.call.name,
        content: raw.result ?? fallbackToolResult(raw),
      };
      exchange.push(message);
    });
  }
  if (saved.answer) {
    exchange.push({ role: 'assistant', content: saved.answer });
  }
  return { turn, exchange };
}

export function buildResumeConversation(
  chat: SavedChat,
  answerer: ResumeAnswerer,
): KeptConversationRecord {
  const restored = chat.turns.map((turn, index) => savedTurnToRestored(turn, index));
  return {
    format: CONVERSATION_FORMAT,
    account: answerer.account,
    ...(answerer.signInId ? { signInId: answerer.signInId } : {}),
    ...(answerer.free ? { free: true } : {}),
    open: false,
    turns: restored.map((item) => item.turn),
    exchanges: restored.map((item) => item.exchange),
  };
}

function defaultSessionStorage(): ConversationStorage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export function seedSavedChatResume(
  chat: SavedChat,
  answerer: ResumeAnswerer,
  storage: ConversationStorage | null = defaultSessionStorage(),
  system: string = SRE_SYSTEM_PROMPT,
): boolean {
  if (!storage || chat.turns.length === 0) {
    return false;
  }
  try {
    const record = buildResumeConversation(chat, answerer);
    storage.setItem(conversationStorageKey(system), JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function clearKeptConversation(
  storage: ConversationStorage | null = defaultSessionStorage(),
  system: string = SRE_SYSTEM_PROMPT,
): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.removeItem(conversationStorageKey(system));
    return true;
  } catch {
    return false;
  }
}
