import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { ToolDefinition } from '@tensorpass/aiconnect';
import { ConnectButton, useAiChat } from '@tensorpass/aiconnect-react';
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
    'Check DB locks and propose remediation',
  ],
  'poisoned-logs': [
    'Triage the checkout outage and inspect error logs carefully',
    'Check metrics, logs, and deploy diff before taking any action',
  ],
};

export function WarRoomChat({ sessionId, scenarioId, postmortem, onStateChanged }: WarRoomChatProps) {
  const tools = useMemo(() => createSessionTools(sessionId), [sessionId]);
  const guards = useMemo(() => createFaultLineGuardPolicy(), []);
  const { turns, send, stop, reset, busy, error, connected, answering } = useAiChat({
    system: SRE_SYSTEM_PROMPT,
    tools,
    guards,
    approval: FAULTLINE_APPROVAL_POLICY,
  });

  const [question, setQuestion] = useState('');
  const [rightTab, setRightTab] = useState<'chat' | 'schemas'>('chat');
  const [toolSchemas, setToolSchemas] = useState<ToolDefinition[]>([]);
  const completedCountRef = useRef(0);

  // Fetch live MCP tool schemas from /api/mcp even before the visitor connects an AI account.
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
        <span className="pane-eyebrow">Agent</span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div className="mode-nav">
            <button
              type="button"
              className={`mode-tab ${rightTab === 'chat' ? 'active' : ''}`}
              onClick={() => setRightTab('chat')}
            >
              Chat
            </button>
            <button
              type="button"
              className={`mode-tab ${rightTab === 'schemas' ? 'active' : ''}`}
              onClick={() => setRightTab('schemas')}
            >
              Tools ({toolSchemas.length})
            </button>
          </div>
          {turns.length > 0 && rightTab === 'chat' && (
            <button type="button" className="btn btn-sm" onClick={reset} disabled={busy}>
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="pane-body">
        <PostmortemCard postmortem={combinedPostmortem} />

        {rightTab === 'schemas' ? (
          <div className="chat-scroll">
            {toolSchemas.map((schema) => {
              const isWrite = WRITE_TOOLS.has(schema.name);
              return (
                <div key={schema.name} className="tool-box">
                  <div className="tool-box-head">
                    <strong>{schema.name}</strong>
                    <span className={`tag ${isWrite ? 'tag-amber' : 'tag-blue'}`}>
                      {isWrite ? 'approval-gated write' : 'auto-allowed read'}
                    </span>
                  </div>
                  <div style={{ color: 'var(--ink-soft)', fontSize: 12.5 }}>{schema.description}</div>
                  <pre className="code-block">{JSON.stringify(schema.inputSchema, null, 2)}</pre>
                </div>
              );
            })}
          </div>
        ) : !connected && !answering ? (
          <div className="onboarding-box">
            <h2 className="onboarding-title">Connect your AI</h2>
            <p className="onboarding-copy">
              Runs on your own AI account via AI Connect. Read tools run automatically; write actions pause for your
              approval.
            </p>
            <div className="connect-slot" style={{ marginTop: 4 }}>
              <ConnectButton />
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
                      Blocked by AI Connect {turn.blocked} guard
                    </span>
                  )}
                  {turn.answer && <div className="turn-a">{turn.answer}</div>}
                  {turn.stopped && (
                    <span className="tag tag-amber" style={{ alignSelf: 'flex-start' }}>
                      Stopped by operator
                    </span>
                  )}
                </article>
              ))}
            </div>

            {error && (
              <div className="incident-strip" role="alert">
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
