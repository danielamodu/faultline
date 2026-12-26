import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatTurn } from '@tensorpass/aiconnect-react';
import {
  CHAT_HISTORY_KEY,
  clearChats,
  deleteChat,
  findChat,
  listChats,
  saveChat,
} from './chatHistory.ts';
import type { ChatStorage } from './chatHistory.ts';

class MemoryStorage implements ChatStorage {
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

function turn(question: string, answer: string, extra: Partial<ChatTurn> = {}): ChatTurn {
  return { question, answer, tools: [], ...extra };
}

test('saveChat persists turns and updates the same session in place', () => {
  const storage = new MemoryStorage();
  const saved = saveChat(
    {
      sessionId: 'wr-1',
      scenarioId: 'bad-deploy',
      turns: [turn('Investigate the checkout spike', 'Checking logs...')],
      providerName: 'TensorPass',
      at: 1000,
    },
    storage,
  );
  assert.ok(saved);
  assert.equal(saved.title, 'Investigate the checkout spike');
  assert.equal(saved.providerName, 'TensorPass');
  assert.equal(saved.createdAt, 1000);

  saveChat(
    {
      sessionId: 'wr-1',
      scenarioId: 'bad-deploy',
      turns: [
        turn('Investigate the checkout spike', 'Checking logs...'),
        turn('Roll back v2.14.3', 'Recovered with rollback_deploy(checkout-service, v2.14.2).'),
      ],
      at: 2000,
    },
    storage,
  );

  const chats = listChats(storage);
  assert.equal(chats.length, 1);
  assert.equal(chats[0].turns.length, 2);
  assert.equal(chats[0].createdAt, 1000);
  assert.equal(chats[0].updatedAt, 2000);
});

test('saveChat skips empty/failed turns and keeps blocked + tool metadata', () => {
  const storage = new MemoryStorage();
  const failed: ChatTurn = { question: 'Broken', answer: '', tools: [], failed: true };
  const real: ChatTurn = {
    question: 'Inspect logs',
    answer: 'Blocked by guard',
    blocked: 'answer',
    tools: [
      {
        call: { id: 'c1', name: 'rollback_deploy', arguments: { service: 'auth-service' } },
        result: 'denied',
        approval: { status: 'declined', reason: 'Not the root cause' },
      },
    ],
  };
  saveChat({ sessionId: 'wr-2', scenarioId: 'poisoned-logs', turns: [failed, real], at: 10 }, storage);

  const chat = findChat('wr-2', storage);
  assert.ok(chat);
  assert.equal(chat.scenarioId, 'poisoned-logs');
  assert.equal(chat.turns.length, 1);
  assert.equal(chat.turns[0].blocked, 'answer');
  assert.equal(chat.turns[0].tools[0].name, 'rollback_deploy');
  assert.deepEqual(chat.turns[0].tools[0].arguments, { service: 'auth-service' });
  assert.equal(chat.turns[0].tools[0].approvalStatus, 'declined');
  assert.equal(chat.turns[0].tools[0].approvalReason, 'Not the root cause');
});

test('saveChat returns null when there is nothing worth saving', () => {
  const storage = new MemoryStorage();
  assert.equal(saveChat({ sessionId: 'wr-empty', scenarioId: 'db-lock', turns: [] }, storage), null);
  assert.equal(
    saveChat({ sessionId: 'wr-empty', scenarioId: 'db-lock', turns: [{ question: '', answer: '', tools: [], failed: true }] }, storage),
    null,
  );
  assert.deepEqual(listChats(storage), []);
});

test('listChats orders newest first and caps at MAX_SAVED_CHATS', () => {
  const storage = new MemoryStorage();
  for (let i = 0; i < 35; i += 1) {
    saveChat(
      {
        sessionId: `wr-${i}`,
        scenarioId: 'bad-deploy',
        turns: [turn(`Question ${i}`, `Answer ${i}`)],
        at: 100 + i,
      },
      storage,
    );
  }
  const chats = listChats(storage);
  assert.equal(chats.length, 30);
  assert.equal(chats[0].sessionId, 'wr-34');
  assert.equal(chats.at(-1)?.sessionId, 'wr-5');
});

test('deleteChat and clearChats remove saved conversations', () => {
  const storage = new MemoryStorage();
  saveChat({ sessionId: 'a', scenarioId: 'bad-deploy', turns: [turn('a', 'a')], at: 1 }, storage);
  saveChat({ sessionId: 'b', scenarioId: 'db-lock', turns: [turn('b', 'b')], at: 2 }, storage);

  const afterDelete = deleteChat('a', storage);
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].sessionId, 'b');
  assert.equal(findChat('a', storage), null);

  clearChats(storage);
  assert.deepEqual(listChats(storage), []);
  assert.equal(storage.getItem(CHAT_HISTORY_KEY), null);
});

test('corrupt or invalid storage data is ignored safely', () => {
  const storage = new MemoryStorage();
  storage.setItem(CHAT_HISTORY_KEY, 'not json');
  assert.deepEqual(listChats(storage), []);

  storage.setItem(
    CHAT_HISTORY_KEY,
    JSON.stringify([{ sessionId: 'x' }, { sessionId: 'ok', scenarioId: 'bad-deploy', title: 't', createdAt: 1, updatedAt: 2, turns: [] }]),
  );
  const chats = listChats(storage);
  assert.equal(chats.length, 1);
  assert.equal(chats[0].sessionId, 'ok');

  saveChat({ sessionId: 'ok', scenarioId: 'bad-deploy', turns: [turn('hi', 'hey')], at: 3 }, storage);
  assert.equal(listChats(storage)[0].turns.length, 1);
});

test('oversized history drops oldest chats to stay under the size cap', () => {
  const storage = new MemoryStorage();
  const big = 'x'.repeat(25_000);
  for (let i = 0; i < 8; i += 1) {
    const turns = Array.from({ length: 10 }, (_, t) => turn(`Q${i}-${t}`, big));
    saveChat({ sessionId: `big-${i}`, scenarioId: 'bad-deploy', turns, at: i + 1 }, storage);
  }
  const raw = storage.getItem(CHAT_HISTORY_KEY) ?? '';
  assert.ok(raw.length <= 1_000_000, `history size ${raw.length} exceeds cap`);
  const chats = listChats(storage);
  assert.ok(chats.length > 0 && chats.length < 8);
  assert.equal(chats[0].sessionId, 'big-7');
});
