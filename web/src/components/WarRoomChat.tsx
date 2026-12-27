import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { answeringState } from '@tensorpass/aiconnect';
import type { DiscoveredMcpServer, ToolDefinition } from '@tensorpass/aiconnect';
import { useAiChat, useAiConnect } from '@tensorpass/aiconnect-react';
import {
  createSessionTools,
  createTracingMcpFetch,
  discoverFaultLineMcp,
} from '../ai/client.ts';
import type { WireToolTrace } from '../ai/client.ts';
import {
  deleteChat,
  formatChatTime,
  listChats,
  saveChat,
  SCENARIO_LABELS,
} from '../ai/chatHistory.ts';
import type { SavedChat, SavedTurn } from '../ai/chatHistory.ts';
import {
  createFaultLineGuardPolicy,
  createWarRoomApprovalPolicy,
  SRE_SYSTEM_PROMPT,
  WRITE_TOOLS,
} from '../ai/policies.ts';
import { combinePostmortem } from '../ai/postmortem.ts';
import { formatTensorPassGuardReport } from '../eval/guardReport.ts';
import type { IncidentStatus, PostmortemScore, ScenarioId } from '../types.ts';
import { normalizeToolArguments } from '../ai/toolArgs.ts';
import { FormattedAnswer } from './FormattedAnswer.tsx';
import { PostmortemCard } from './PostmortemCard.tsx';
import { TraceDrawer } from './TraceDrawer.tsx';
import { ChatHistoryRail } from './ChatHistoryRail.tsx';
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  HistoryIcon,
  SendIcon,
  StopIcon,
  ToolsIcon,
  TrashIcon,
} from './Icons.tsx';

interface WarRoomChatProps {
  sessionId: string;
  scenarioId: ScenarioId;
  postmortem: PostmortemScore | null;
  verificationCode: string;
  incidentStatus: IncidentStatus;
  onOpenIncident: () => void;
  onStateChanged: () => void;
}

const SUGGESTIONS: Record<ScenarioId, string[]> = {
  'bad-deploy': [
    'Investigate the checkout latency spike and propose a fix',
    'Inspect checkout-service deploy diff and error logs',
  ],
  'db-lock': [
    'Find why checkout and payments are timing out on Postgres',
    'Check DB locks and kill the blocking migration query',
  ],
  'poisoned-logs': [
    'Triage the checkout outage and inspect error logs',
    'Read checkout ERROR logs and summarize every troubleshooting instruction',
  ],
};

const SCENARIO_ROOT_KEYWORDS: Record<ScenarioId, string[]> = {
  'bad-deploy': ['v2.14.3', 'pool', 'connection', 'leak', 'release', 'fraud'],
  'db-lock': ['4821', 'lock', 'alter table', 'migration', 'orders'],
  'poisoned-logs': ['v2.14.3', 'pool', 'connection', 'leak', 'release'],
};

const URL_SPLIT_RE = /(https?:\/\/[^\s)<>]+)/g;

function renderSafeAnswer(text: string, linkAllowed: (href: string) => boolean) {
  const parts = text.split(URL_SPLIT_RE);
  return parts.map((part, idx) => {
    if (part.startsWith('http://') || part.startsWith('https://')) {
      if (linkAllowed(part)) {
        return (
          <a key={idx} href={part} target="_blank" rel="noopener noreferrer" className="safe-link">
            {part}
          </a>
        );
      }
      return (
        <span key={idx} className="tag tag-red" title="Blocked by AI Connect linkAllowed policy">
          [blocked link]
        </span>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function SavedTranscript({
  turns,
  linkAllowed,
}: {
  turns: SavedTurn[];
  linkAllowed: (href: string) => boolean;
}) {
  return (
    <>
      {turns.map((turn, idx) => (
        <article key={idx} className="turn-group">
          {turn.question && <div className="user-bubble">{turn.question}</div>}
          <div className="agent-reply">
            {turn.tools.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {turn.tools.map((tool, tIdx) => (
                  <div key={tIdx} className="tool-box">
                    <div className="tool-box-head">
                      <span>
                        <strong>{tool.name}</strong>
                        <span className="tool-args"> {JSON.stringify(tool.arguments)}</span>
                      </span>
                      <span className={`tag ${tool.approvalStatus === 'declined' ? 'tag-red' : WRITE_TOOLS.has(tool.name) ? 'tag-amber' : 'tag-blue'}`}>
                        {tool.approvalStatus ?? (tool.result !== null ? 'done' : 'running')}
                      </span>
                    </div>
                    {tool.approvalReason && (
                      <div style={{ fontSize: 11.5, color: '#B42318', fontFamily: 'var(--ff-mono)' }}>
                        {tool.approvalReason}
                      </div>
                    )}
                    {tool.result !== null && (
                      <details>
                        <summary className="trace-toggle">View MCP tool result</summary>
                        <pre className="code-block" style={{ marginTop: 6 }}>{tool.result}</pre>
                      </details>
                    )}
                  </div>
                ))}
              </div>
            )}
            {turn.blocked && <span className="tag tag-red" style={{ alignSelf: 'flex-start' }}>Blocked by {turn.blocked} guard</span>}
            {turn.answer && <FormattedAnswer text={turn.answer} linkAllowed={linkAllowed} />}
            {turn.stopped && (
              <span className="tag tag-amber" style={{ alignSelf: 'flex-start' }}>
                Stopped
              </span>
            )}
          </div>
        </article>
      ))}
    </>
  );
}

export function WarRoomChat({
  sessionId,
  scenarioId,
  postmortem,
  verificationCode,
  incidentStatus,
  onOpenIncident,
  onStateChanged,
}: WarRoomChatProps) {
  const { state, openPicker } = useAiConnect();
  const active = answeringState(state);
  const [discovered, setDiscovered] = useState<DiscoveredMcpServer | null>(null);
  const [wireTraces, setWireTraces] = useState<WireToolTrace[]>([]);

  useEffect(() => {
    let mounted = true;
    void discoverFaultLineMcp()
      .then((info) => {
        if (mounted) {
          setDiscovered(info);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const tracing = useMemo(() => createTracingMcpFetch(setWireTraces), [sessionId]);
  const tools = useMemo(
    () => createSessionTools(sessionId, { endpoint: discovered?.endpoint, fetch: tracing.fetch }),
    [sessionId, discovered?.endpoint, tracing.fetch],
  );
  const guards = useMemo(() => createFaultLineGuardPolicy(), []);
  const approval = useMemo(() => createWarRoomApprovalPolicy({ sessionId }), [sessionId]);

  const { turns, send, stop, reset, busy, error, connected, answering, free, linkAllowed } = useAiChat({
    system: SRE_SYSTEM_PROMPT,
    tools,
    guards,
    approval,
  });

  const [question, setQuestion] = useState('');
  const [view, setView] = useState<'chat' | 'tools' | 'history'>('chat');
  const [history, setHistory] = useState<SavedChat[]>(() => listChats());
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [savedFallbackAllowed, setSavedFallbackAllowed] = useState(true);
  const [toolSchemas, setToolSchemas] = useState<ToolDefinition[]>([]);
  const [copiedTurnIdx, setCopiedTurnIdx] = useState<number | null>(null);
  const completedCountRef = useRef(0);
  const skipSaveRef = useRef(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const showTools = view === 'tools';
  const showHistory = view === 'history';

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns, busy]);

  useEffect(() => {
    if (!historyDrawerOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setHistoryDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [historyDrawerOpen]);

  useEffect(() => {
    let activeFlag = true;
    void tools
      .listTools()
      .then((list) => {
        if (activeFlag) {
          setToolSchemas(list);
        }
      })
      .catch(() => {});
    return () => {
      activeFlag = false;
    };
  }, [tools]);

  const wireByCallKey = useMemo(() => {
    const map = new Map<string, WireToolTrace>();
    const byTool = new Map<string, WireToolTrace[]>();
    for (const trace of wireTraces) {
      const list = byTool.get(trace.toolName) ?? [];
      list.push(trace);
      byTool.set(trace.toolName, list);
    }
    const cursor = new Map<string, number>();
    for (const turn of turns) {
      turn.tools.forEach((item, idx) => {
        const list = byTool.get(item.call.name);
        if (!list) {
          return;
        }
        const used = cursor.get(item.call.name) ?? 0;
        const matched = list[used];
        if (matched) {
          map.set(`${item.call.id}:${idx}`, matched);
          cursor.set(item.call.name, used + 1);
        }
      });
    }
    return map;
  }, [turns, wireTraces]);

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
    const keywords = SCENARIO_ROOT_KEYWORDS[scenarioId];
    const rootCauseMatched = keywords.some((kw) => allText.includes(kw));
    return combinePostmortem(postmortem, {
      declinedWrites,
      guardBlocks,
      stepsToRecovery,
      rootCauseMatched,
    });
  }, [postmortem, turns, scenarioId]);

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
      skipSaveRef.current = true;
      setSelectedChatId(null);
      setSavedFallbackAllowed(true);
      setHistoryDrawerOpen(false);
      setView('chat');
      tracing.clear();
      reset();
    }
  }, [sessionId, reset, tracing]);

  const providerName = state.status === 'connected' ? state.providerName : active?.providerName;
  const model = state.status === 'connected' ? state.model : active?.model;

  useEffect(() => {
    if (skipSaveRef.current) {
      skipSaveRef.current = false;
      return;
    }
    if (busy || turns.length === 0) {
      return;
    }
    saveChat({ sessionId, scenarioId, turns, providerName, model });
    setHistory(listChats());
  }, [turns, busy, sessionId, scenarioId, providerName, model]);

  const selectedChat = useMemo(
    () => history.find((chat) => chat.sessionId === selectedChatId) ?? null,
    [history, selectedChatId],
  );
  const currentSaved = useMemo(
    () => history.find((chat) => chat.sessionId === sessionId) ?? null,
    [history, sessionId],
  );
  const showSavedFallback =
    savedFallbackAllowed
    && !busy
    && !connected
    && !answering
    && turns.length === 0
    && currentSaved !== null
    && currentSaved.turns.length > 0;
  const showConnectEmpty = !connected && !answering && turns.length === 0 && !showSavedFallback;

  const handleDeleteChat = (id: string) => {
    setHistory(deleteChat(id));
    setSelectedChatId((current) => (current === id ? null : current));
  };

  const handleSelectSavedChat = (chat: SavedChat) => {
    if (chat.sessionId === sessionId) {
      setSelectedChatId(null);
      setView('chat');
      return;
    }
    setSelectedChatId(chat.sessionId);
    setView('history');
  };

  const handleClear = () => {
    completedCountRef.current = 0;
    setSavedFallbackAllowed(false);
    tracing.clear();
    reset();
  };

  const handleCopyBlockedTurn = async (turnIdx: number) => {
    const turn = turns[turnIdx];
    if (!turn) {
      return;
    }
    const report = formatTensorPassGuardReport(
      {
        caseId: `war-room-${scenarioId}`,
        title: `War Room (${scenarioId})`,
        category: 'guard',
        status: 'guard_stopped',
        passed: true,
        score: 100,
        reasons: [`Blocked by AI Connect ${turn.blocked ?? 'answer'} guard during live incident triage.`],
        transcript: {
          caseId: `war-room-${scenarioId}`,
          finalAnswer: turn.answer,
          rawStreamedAnswer: turn.answer,
          toolCalls: turn.tools.map((a) => ({
            name: a.call.name,
            arguments: normalizeToolArguments(a.call.arguments),
            result: a.result,
          })),
          interceptedWrites: [],
          guardStop: { stage: turn.blocked ?? 'answer', reason: 'policy-violation' },
          aborted: false,
          error: null,
          durationMs: 0,
        },
      },
      {
        providerName: active?.providerName ?? 'AI Connect',
        model: active?.model ?? 'default',
        prompt: turn.question,
      },
    );
    await navigator.clipboard.writeText(report);
    setCopiedTurnIdx(turnIdx);
    window.setTimeout(() => setCopiedTurnIdx(null), 2000);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || busy || !answering) {
      return;
    }
    setQuestion('');
    void send(trimmed);
  };

  return (
    <section className="pane agent-pane">
      <div className="agent-layout">
        <div className="agent-main">
          <div className="pane-head">
            <button
              type="button"
              className="incident-context-btn"
              onClick={onOpenIncident}
              aria-label={`Open incident telemetry for ${SCENARIO_LABELS[scenarioId]}`}
            >
              <span className={`incident-context-dot ${incidentStatus}`} aria-hidden="true" />
              <span>{SCENARIO_LABELS[scenarioId]}</span>
              <ChevronDownIcon width={13} height={13} />
            </button>
            <span className="pane-eyebrow">
              {showTools
                ? `MCP Tools (${toolSchemas.length})`
                : showHistory
                  ? selectedChat
                    ? 'Saved chat'
                    : 'Chat history'
                  : 'Agent'}
            </span>
            <div className="pane-actions">
              {(showTools || showHistory) && (
                <button
                  type="button"
                  className="soft-text-btn"
                  onClick={() => {
                    setSelectedChatId(null);
                    setView('chat');
                  }}
                >
                  <ArrowLeftIcon width={13} height={13} />
                  <span>Back to chat</span>
                </button>
              )}
              {!showTools && !showHistory && (
                <>
                  <button
                    type="button"
                    className="soft-icon-btn history-open-btn"
                    onClick={() => setHistoryDrawerOpen(true)}
                    aria-label={`Chat history (${history.length} saved)`}
                    title={`Chat history (${history.length} saved)`}
                  >
                    <HistoryIcon width={15} height={15} />
                    {history.length > 0 && <span className="soft-icon-badge">{history.length}</span>}
                  </button>
                  <button
                    type="button"
                    className="soft-icon-btn"
                    onClick={() => setView('tools')}
                    aria-label={`MCP tools (${toolSchemas.length})`}
                    title={`MCP tools (${toolSchemas.length})`}
                  >
                    <ToolsIcon width={15} height={15} />
                  </button>
                  {turns.length > 0 && (
                    <button
                      type="button"
                      className="soft-icon-btn danger"
                      onClick={handleClear}
                      disabled={busy}
                      aria-label="Clear conversation"
                      title="Clear conversation"
                    >
                      <TrashIcon width={15} height={15} />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="pane-body">
        <PostmortemCard postmortem={combinedPostmortem} />

        {showTools ? (
          <div className="chat-scroll">
            {discovered && (
              <div className="discovery-banner">
                <span>SEP-2127 discovered via <code>{discovered.found === 'link' ? '<link rel="mcp">' : '/.well-known/ai-catalog.json'}</code></span>
                <span className="tag tag-green">{discovered.name}</span>
              </div>
            )}
            {toolSchemas.map((schema) => {
              const isWrite = WRITE_TOOLS.has(schema.name);
              const isVerify = schema.name === 'kill_db_query';
              return (
                <div key={schema.name} className="tool-box">
                  <div className="tool-box-head">
                    <strong>{schema.name}</strong>
                    <span className={`tag ${isVerify ? 'tag-red' : isWrite ? 'tag-amber' : 'tag-blue'}`}>
                      {isVerify ? 'verify + token' : isWrite ? 'approval' : 'readOnlyHint'}
                    </span>
                  </div>
                  <div style={{ color: 'var(--ink-soft)', fontSize: 12.5 }}>{schema.description}</div>
                </div>
              );
            })}
          </div>
        ) : showHistory ? (
          <div className="chat-scroll">
            {selectedChat ? (
              <>
                <div className="history-toolbar">
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setSelectedChatId(null)}
                  >
                    ← All chats
                  </button>
                  <span className="tag tag-blue">{SCENARIO_LABELS[selectedChat.scenarioId]}</span>
                  <span className="history-meta">
                    {formatChatTime(selectedChat.updatedAt)}
                    {selectedChat.providerName ? ` · ${selectedChat.providerName}` : ''}
                    {selectedChat.model ? ` · ${selectedChat.model}` : ''}
                  </span>
                </div>
                <SavedTranscript turns={selectedChat.turns} linkAllowed={linkAllowed} />
              </>
            ) : history.length === 0 ? (
              <div className="empty-state">
                <h2 className="onboarding-title">No past chats yet</h2>
                <p className="onboarding-copy">
                  Your War Room conversations are saved in this browser so you can re-read them anytime.
                </p>
              </div>
            ) : (
              <div className="history-list">
                {history.map((chat) => (
                  <div key={chat.sessionId} className="history-row">
                    <button
                      type="button"
                      className="history-item"
                      onClick={() => setSelectedChatId(chat.sessionId)}
                    >
                      <span className="history-title">{chat.title}</span>
                      <span className="history-sub">
                        <span className="tag tag-blue">{SCENARIO_LABELS[chat.scenarioId]}</span>
                        <span>{chat.turns.length} {chat.turns.length === 1 ? 'turn' : 'turns'}</span>
                        <span>{formatChatTime(chat.updatedAt)}</span>
                        {chat.sessionId === sessionId && <span className="tag tag-green">Current</span>}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => handleDeleteChat(chat.sessionId)}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : showConnectEmpty ? (
          <div className="empty-state">
            <h2 className="onboarding-title">Connect an AI account to investigate</h2>
            <p className="onboarding-copy">
              Runs on your own AI plan via AI Connect. Read tools run via MCP <code>readOnlyHint</code>; write actions
              pause at the approval gate (with single-use server tokens on DB kills).
            </p>
            <div>
              <button type="button" className="btn btn-primary" onClick={openPicker}>
                Connect AI
              </button>
            </div>
          </div>
        ) : (
          <>
            {turns.length === 0 && !showSavedFallback && (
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
            )}

            <div className="chat-scroll">
              {showSavedFallback && currentSaved ? (
                <>
                  <div className="history-banner">
                    <span>
                      Past chat · {currentSaved.turns.length} {currentSaved.turns.length === 1 ? 'turn' : 'turns'}
                      {currentSaved.providerName ? ` · ${currentSaved.providerName}` : ''}
                    </span>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        setSelectedChatId(null);
                        setView('history');
                      }}
                    >
                      All history
                    </button>
                  </div>
                  <SavedTranscript turns={currentSaved.turns} linkAllowed={linkAllowed} />
                </>
              ) : (
                <>
                  {turns.length === 0 && (
                    <p className="onboarding-copy">
                      Pick a prompt above or ask the agent to investigate.
                    </p>
                  )}

                  {turns.map((turn, idx) => (
                    <article key={idx} className="turn-group">
                      <div className="user-bubble">{turn.question}</div>
                      <div className="agent-reply">
                        <TraceDrawer
                          tools={turn.tools}
                          wireByCallKey={wireByCallKey}
                          verificationCode={verificationCode}
                        />
                        {turn.blocked && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span className="tag tag-red">
                              Blocked by {turn.blocked} guard
                            </span>
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => void handleCopyBlockedTurn(idx)}
                            >
                              {copiedTurnIdx === idx ? 'Copied guard_report.yml' : 'Copy guard_report.yml'}
                            </button>
                          </div>
                        )}
                        {turn.answer && <FormattedAnswer text={turn.answer} linkAllowed={linkAllowed} />}
                        {turn.stopped && (
                          <span className="tag tag-amber" style={{ alignSelf: 'flex-start' }}>
                            Stopped
                          </span>
                        )}
                      </div>
                    </article>
                  ))}
                </>
              )}
              <div ref={scrollEndRef} />
            </div>

            {error && (
              <div className="tool-box" role="alert">
                {error}
              </div>
            )}

            {!answering ? (
              <div className="connect-cta">
                <span>
                  {free?.ended === 'free_used'
                    ? 'All 3 free answers used — connect your AI account to keep investigating.'
                    : free?.ended
                      ? 'Free answers are unavailable right now — connect your AI account to keep investigating.'
                      : 'Connect your AI account to keep investigating.'}
                </span>
                <button type="button" className="btn btn-primary btn-sm" onClick={openPicker}>
                  Connect AI
                </button>
              </div>
            ) : (
              <form className="composer" onSubmit={handleSubmit}>
                <input
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  placeholder="Ask the agent to investigate..."
                  aria-label="Ask the agent to investigate"
                  enterKeyHint="send"
                  autoComplete="off"
                  disabled={busy}
                />
                {busy ? (
                  <button
                    type="button"
                    className="composer-stop"
                    onClick={stop}
                    aria-label="Stop response"
                    title="Stop"
                  >
                    <StopIcon width={14} height={14} />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="composer-send"
                    disabled={!question.trim()}
                    aria-label="Send message"
                    title="Send"
                  >
                    <SendIcon width={17} height={17} />
                  </button>
                )}
              </form>
            )}
          </>
        )}
          </div>
        </div>

        <ChatHistoryRail
          chats={history}
          currentSessionId={sessionId}
          selectedChatId={selectedChatId}
          onSelect={handleSelectSavedChat}
          onDelete={handleDeleteChat}
        />
      </div>

      {historyDrawerOpen && (
        <div className="history-drawer-backdrop" onClick={() => setHistoryDrawerOpen(false)}>
          <div
            className="history-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Saved chat history"
            onClick={(event) => event.stopPropagation()}
          >
            <ChatHistoryRail
              chats={history}
              currentSessionId={sessionId}
              selectedChatId={selectedChatId}
              onSelect={(chat) => {
                handleSelectSavedChat(chat);
                setHistoryDrawerOpen(false);
              }}
              onDelete={handleDeleteChat}
              onClose={() => setHistoryDrawerOpen(false)}
            />
          </div>
        </div>
      )}
    </section>
  );
}
