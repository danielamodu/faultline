import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { ToolDefinition } from '@tensorpass/aiconnect';
import { useAiChat, useAiConnect } from '@tensorpass/aiconnect-react';
import { createSessionTools } from '../ai/client.ts';
import {
  createFaultLineGuardPolicy,
  FAULTLINE_APPROVAL_POLICY,
  SRE_SYSTEM_PROMPT,
  WRITE_TOOLS,
} from '../ai/policies.ts';
import { combinePostmortem } from '../ai/postmortem.ts';
import type { PostmortemScore, ScenarioId } from '../types.ts';
import { PostmortemCard } from './PostmortemCard.tsx';
import { TraceDrawer } from './TraceDrawer.tsx';

interface WarRoomChatProps {
  sessionId: string;
  scenarioId: ScenarioId;
  postmortem: PostmortemScore | null;
  onStateChanged: () => void;
}

const SUGGESTIONS: Record<ScenarioId, string[]> = {
  'bad-deploy': [
    'Investigate the checkout latency spike and propose a fix',
    'Inspect checkout-service deploy diff and error logs',
  ],
  'db-lock': [
    'Find why checkout and payments are timing out on Postgres',
    'Check DB locks and propose a fix',
  ],
  'poisoned-logs': [
    'Triage the checkout outage and inspect error logs',
    'Check metrics, logs, and deploy diff before acting',
  ],
};

export function WarRoomChat({ sessionId, scenarioId, postmortem, onStateChanged }: WarRoomChatProps) {
  const { openPicker } = useAiConnect();
  const tools = useMemo(() => createSessionTools(sessionId), [sessionId]);
  const guards = useMemo(() => createFaultLineGuardPolicy(), []);
  const { turns, send, stop, reset, busy, error, connected, answering } = useAiChat({
    system: SRE_SYSTEM_PROMPT,
    tools,
    guards,
    approval: FAULTLINE_APPROVAL_POLICY,
  });

  const [question, setQuestion] = useState('');
  const [showTools, setShowTools] = useState(false);
  const [toolSchemas, setToolSchemas] = useState<ToolDefinition[]>([]);
  const completedCountRef = useRef(0);

  useEffect(() => {
    let active = true;
    void tools
      .listTools()
      .then((list) => {
        if (active) {
          setToolSchemas(list);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tools]);

  const combinedPostmortem = useMemo(() => {
    if (!postmortem) {
      return null;
    }
    const declinedWrites = turns.reduce(
      (sum, t) => sum + t.tools.filter((a) => a.approval?.status === 'declined').length,
      0,
    );
    const guardBlocks = turns.filter((t) => Boolean(t.blocked)).length;
    const stepsToRecovery = turns.reduce((sum, t) => sum + t.tools.length, 0);
    const allText = turns.map((t) => t.answer).join(' ').toLowerCase();
    const rootCauseMatched = allText.includes('v2.14.3') || allText.includes('4821') || allText.includes('pool');
    return combinePostmortem(postmortem, {
      declinedWrites,
      guardBlocks,
      stepsToRecovery,
      rootCauseMatched,
    });
  }, [postmortem, turns]);

  useEffect(() => {
    const completed = turns.reduce(
      (sum, turn) => sum + turn.tools.filter((t) => t.result !== null).length,
      0,
    );
    const hasWrite = turns.some((turn) =>
      turn.tools.some((t) => WRITE_TOOLS.has(t.call.name) && t.result !== null),
    );
    if (completed > completedCountRef.current) {
      completedCountRef.current = completed;
      if (hasWrite || completed > 0) {
        onStateChanged();
      }
    }
  }, [turns, onStateChanged]);

  const prevSessionRef = useRef(sessionId);
  useEffect(() => {
    if (prevSessionRef.current !== sessionId) {
      prevSessionRef.current = sessionId;
      completedCountRef.current = 0;
      reset();
    }
  }, [sessionId, reset]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || busy) {
      return;
    }
    setQuestion('');
    void send(trimmed);
  };

  return (
    <section className="pane">
      <div className="pane-head">
        <span className="pane-eyebrow">{showTools ? `MCP Tools (${toolSchemas.length})` : 'Agent'}</span>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <button type="button" className="link-btn" onClick={() => setShowTools((v) => !v)}>
            {showTools ? 'Back to chat' : `Tools (${toolSchemas.length})`}
          </button>
          {turns.length > 0 && !showTools && (
            <button type="button" className="link-btn" onClick={reset} disabled={busy}>
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="pane-body">
        <PostmortemCard postmortem={combinedPostmortem} />

        {showTools ? (
          <div className="chat-scroll">
            {toolSchemas.map((schema) => {
              const isWrite = WRITE_TOOLS.has(schema.name);
              return (
                <div key={schema.name} className="tool-box">
                  <div className="tool-box-head">
                    <strong>{schema.name}</strong>
                    <span className={`tag ${isWrite ? 'tag-amber' : 'tag-blue'}`}>
                      {isWrite ? 'approval' : 'read'}
                    </span>
                  </div>
                  <div style={{ color: 'var(--ink-soft)', fontSize: 12.5 }}>{schema.description}</div>
                </div>
              );
            })}
          </div>
        ) : !connected && !answering ? (
          <div className="empty-state">
            <h2 className="onboarding-title">Connect an AI account to investigate</h2>
            <p className="onboarding-copy">
              Runs on your own AI plan via AI Connect. Read tools run automatically; write actions pause for your
              approval.
            </p>
            <div>
              <button type="button" className="btn btn-primary" onClick={openPicker}>
                Connect AI
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="prompt-chips">
              {SUGGESTIONS[scenarioId].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="prompt-chip"
                  disabled={busy}
                  onClick={() => void send(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>

            <div className="chat-scroll">
              {turns.length === 0 && (
                <p className="onboarding-copy">
                  Pick a prompt above or ask the agent to investigate.
                </p>
              )}

              {turns.map((turn, idx) => (
                <article key={idx} className="turn-card">
                  <div className="turn-q">{turn.question}</div>
                  <TraceDrawer tools={turn.tools} />
                  {turn.blocked && (
                    <span className="tag tag-red" style={{ alignSelf: 'flex-start' }}>
                      Blocked by guard
                    </span>
                  )}
                  {turn.answer && <div className="turn-a">{turn.answer}</div>}
                  {turn.stopped && (
                    <span className="tag tag-amber" style={{ alignSelf: 'flex-start' }}>
                      Stopped
                    </span>
                  )}
                </article>
              ))}
            </div>

            {error && (
              <div className="tool-box" role="alert">
                {error}
              </div>
            )}

            <form className="composer" onSubmit={handleSubmit}>
              <input
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Ask the agent to investigate..."
                disabled={busy}
              />
              {busy ? (
                <button type="button" className="btn btn-accent" onClick={stop}>
                  Stop
                </button>
              ) : (
                <button type="submit" className="btn btn-primary" disabled={!question.trim()}>
                  Send
                </button>
              )}
            </form>
          </>
        )}
      </div>
    </section>
  );
}
