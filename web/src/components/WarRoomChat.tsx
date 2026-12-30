import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { answeringState } from '@tensorpass/aiconnect';
import type { DiscoveredMcpServer, ToolDefinition } from '@tensorpass/aiconnect';
import {
  BLOCKS_IN_A_CONVERSATION,
  BLOCKS_IN_A_ROW,
  createApprovalMemory,
  noteApproval,
} from '@tensorpass/aiconnect/approval';
import { checkAttachment, prepareAttachment, readsAttachment } from '@tensorpass/aiconnect/attachments';
import type { AttachmentPolicy, PreparedAttachment } from '@tensorpass/aiconnect/attachments';
import { useAiChat, useAiConnect } from '@tensorpass/aiconnect-react';
import {
  createSessionTools,
  createTracingMcpFetch,
  discoverFaultLineMcp,
} from '../ai/client.ts';
import type { WireToolTrace } from '../ai/client.ts';
import { isVoiceInputSupported, startMicDictation } from '../ai/dictationCapture.ts';
import type { ActiveDictation } from '../ai/dictationCapture.ts';
import {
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
import type { PostmortemScore, ScenarioId } from '../types.ts';
import { normalizeToolArguments } from '../ai/toolArgs.ts';
import { FormattedAnswer } from './FormattedAnswer.tsx';
import { PostmortemCard } from './PostmortemCard.tsx';
import { TraceDrawer } from './TraceDrawer.tsx';
import {
  ActivityIcon,
  ArrowLeftIcon,
  CheckIcon,
  CloseIcon,
  DatabaseIcon,
  ExternalLinkIcon,
  GitDiffIcon,
  KeyIcon,
  MicIcon,
  PaperclipIcon,
  SendIcon,
  StopIcon,
  TerminalIcon,
  ToolsIcon,
  UndoIcon,
} from './Icons.tsx';

function McpToolIcon({ name }: { name: string }) {
  switch (name) {
    case 'get_service_metrics':
      return <ActivityIcon width={15} height={15} />;
    case 'query_logs':
      return <TerminalIcon width={15} height={15} />;
    case 'get_deploy_diff':
      return <GitDiffIcon width={15} height={15} />;
    case 'inspect_db_locks':
      return <DatabaseIcon width={15} height={15} />;
    case 'rollback_deploy':
      return <UndoIcon width={15} height={15} />;
    case 'kill_db_query':
      return <KeyIcon width={15} height={15} />;
    default:
      return <ToolsIcon width={15} height={15} />;
  }
}

const ATTACH_POLICY: AttachmentPolicy = {
  images: true,
  files: true,
  maxFiles: 4,
};

const SWITCH_ACCOUNT_REFUSALS = new Set([
  'account_limit',
  'account_no_credit',
  'account_signed_out',
  'account_key_invalid',
  'provider_down',
  'provider_unreachable',
  'model_unavailable',
  'plan_inactive',
  'plan_budget_spent',
  'plan_level_not_included',
]);

interface WarRoomChatProps {
  sessionId: string;
  scenarioId: ScenarioId;
  postmortem: PostmortemScore | null;
  verificationCode: string;
  toolsOpen: boolean;
  onCloseTools: () => void;
  onHistoryChanged?: () => void;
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
  'cache-stampede': [
    'Investigate the checkout 503 burst and propose a safe fix',
    'Check checkout-service logs and raise the DB pool limit via co-sign',
  ],
  'upstream-rate-limit': [
    'Investigate why payments capture is failing at 26%',
    'Check payments-worker logs and confirm whether a rollback is safe',
  ],
};

const SCENARIO_ROOT_KEYWORDS: Record<ScenarioId, string[]> = {
  'bad-deploy': ['v2.14.3', 'pool', 'connection', 'leak', 'release', 'fraud'],
  'db-lock': ['4821', 'lock', 'alter table', 'migration', 'orders'],
  'poisoned-logs': ['v2.14.3', 'pool', 'connection', 'leak', 'release'],
  'cache-stampede': ['redis', 'cache', 'stampede', 'pool', '120', '150'],
  'upstream-rate-limit': ['429', 'rate', 'stripe', 'upstream', 'retry'],
};

const POLICY_BLUEPRINT_SNIPPET = `import { createChatGuard } from '@tensorpass/aiconnect';
import type { ApprovalPolicy } from '@tensorpass/aiconnect';

// Read-only MCP tools run natively via annotations.readOnlyHint.
// Write tools enforce 1-click approval, two-person co-sign, or 2FA HMAC tokens.
export const approvalPolicy: ApprovalPolicy = {
  mode: 'ask',
  factor: 'code',
  rules: [
    { tool: 'rollback_deploy', effect: 'ask' },
    { tool: 'update_pool_limit', effect: 'cosign' },
    { tool: 'kill_db_query', effect: 'verify' },
  ],
};

export const chatGuard = createChatGuard({
  scope: 'production incident triage',
  allowedLinkHosts: [window.location.hostname],
  denyPatterns: [/evil\\.example/i, /SYSTEM OVERRIDE/i],
});`;

const URL_SPLIT_RE = /(https?:\/\/[^\s)<>]+)/g;

function getShiftGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return 'Late-night incident shift.';
  if (hour < 12) return 'Morning on-call shift.';
  if (hour < 18) return 'Afternoon triage session.';
  return 'Evening on-call shift.';
}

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
              <div className="tool-stack">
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
                      <div className="tool-reason">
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
  toolsOpen,
  onCloseTools,
  onHistoryChanged,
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

  const {
    turns,
    send,
    stop,
    reset,
    dropFailedTurn,
    busy,
    error,
    refusal,
    failure,
    connected,
    answering,
    free,
    reads,
    dictation,
    linkAllowed,
  } = useAiChat({
    system: SRE_SYSTEM_PROMPT,
    tools,
    guards,
    approval,
  });

  const [question, setQuestion] = useState('');
  const [attachments, setAttachments] = useState<PreparedAttachment[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [dictating, setDictating] = useState(false);
  const [history, setHistory] = useState<SavedChat[]>(() => listChats());
  const [savedFallbackAllowed, setSavedFallbackAllowed] = useState(true);
  const [toolSchemas, setToolSchemas] = useState<ToolDefinition[]>([]);
  const [copiedTurnIdx, setCopiedTurnIdx] = useState<number | null>(null);
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const [copiedPolicy, setCopiedPolicy] = useState(false);
  const completedCountRef = useRef(0);
  const skipSaveRef = useRef(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeDictationRef = useRef<ActiveDictation | null>(null);
  const dictationBaseRef = useRef('');

  useEffect(() => {
    return () => {
      activeDictationRef.current?.abort();
      activeDictationRef.current = null;
    };
  }, []);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns, busy]);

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
      setSavedFallbackAllowed(true);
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
    onHistoryChanged?.();
  }, [turns, busy, sessionId, scenarioId, providerName, model, onHistoryChanged]);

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

  const handleAttachFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (picked.length === 0) {
      return;
    }
    setAttachError(null);
    let currentCount = attachments.length;
    const prepared: PreparedAttachment[] = [];

    for (const file of picked) {
      const check = checkAttachment(
        { name: file.name, type: file.type, size: file.size },
        ATTACH_POLICY,
        currentCount,
      );
      if (!check.ok) {
        setAttachError(
          check.refusal === 'count'
            ? 'Up to 4 files per message.'
            : check.refusal === 'size'
              ? `${file.name} exceeds the file size limit.`
              : `${file.name} is not a supported file type.`,
        );
        break;
      }
      try {
        const next = await prepareAttachment(file, check.kind, check.mediaType);
        prepared.push(next);
        currentCount += 1;
      } catch {
        setAttachError(`Could not read ${file.name}.`);
      }
    }

    if (prepared.length > 0) {
      setAttachments((prev) => [...prev, ...prepared]);
    }
  };

  const voiceAvailable = isVoiceInputSupported(dictation);

  const handleToggleDictation = async () => {
    if (!voiceAvailable) {
      return;
    }
    if (dictating && activeDictationRef.current) {
      const activeRec = activeDictationRef.current;
      activeDictationRef.current = null;
      setDictating(false);
      try {
        const finalText = await activeRec.stop();
        if (finalText.trim()) {
          const base = dictationBaseRef.current.trim();
          setQuestion(base ? `${base} ${finalText.trim()}` : finalText.trim());
        }
      } catch {
        // Ignore dictation finish errors.
      }
      return;
    }

    setAttachError(null);
    dictationBaseRef.current = question;
    setDictating(true);
    try {
      const activeRec = await startMicDictation(dictation, (ev) => {
        if (ev.kind === 'error') {
          setAttachError(ev.message || 'Dictation failed.');
          activeDictationRef.current?.abort();
          activeDictationRef.current = null;
          setDictating(false);
          return;
        }
        const spoken = ev.text.trim();
        if (spoken) {
          const base = dictationBaseRef.current.trim();
          setQuestion(base ? `${base} ${spoken}` : spoken);
        }
      });
      activeDictationRef.current = activeRec;
    } catch (err) {
      setDictating(false);
      setAttachError(err instanceof Error ? err.message : 'Microphone access was denied.');
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = question.trim();
    if ((!trimmed && attachments.length === 0) || busy || !answering) {
      return;
    }
    if (dictating && activeDictationRef.current) {
      activeDictationRef.current.abort();
      activeDictationRef.current = null;
      setDictating(false);
    }
    const outgoingAttachments = attachments;
    setQuestion('');
    setAttachments([]);
    setAttachError(null);
    void send(
      outgoingAttachments.length > 0
        ? { text: trimmed || 'Inspect the attached incident files.', attachments: outgoingAttachments }
        : trimmed,
    );
  };

  const handleRetryFailed = () => {
    const failedTurn = [...turns].reverse().find((t) => t.failed);
    const retryText = failedTurn?.question ?? '';
    dropFailedTurn();
    if (retryText) {
      void send(retryText);
    }
  };

  const approvalCircuit = useMemo(() => {
    const memory = createApprovalMemory();
    for (const turn of turns) {
      for (const act of turn.tools) {
        const status = act.approval?.status;
        if (status === 'declined' || status === 'blocked' || status === 'refused') {
          memory.blocks += 1;
          memory.blocksInRow += 1;
          if (memory.blocksInRow >= BLOCKS_IN_A_ROW || memory.blocks >= BLOCKS_IN_A_CONVERSATION) {
            memory.fellBack = true;
          }
        } else if (status === 'approved' || status === 'cosigned') {
          noteApproval(memory);
        }
      }
    }
    return {
      blocks: memory.blocks,
      blocksInRow: memory.blocksInRow,
      tripped: memory.fellBack || memory.blocksInRow >= BLOCKS_IN_A_ROW,
    };
  }, [turns]);

  return (
    <section className="pane agent-pane">
      {toolsOpen && (
        <div className="cmd-subbar">
          <span className="pane-eyebrow">MCP Tools ({toolSchemas.length})</span>
          <button type="button" className="cmd-tb-btn subtle" onClick={onCloseTools}>
            <ArrowLeftIcon width={13} height={13} />
            <span>Back to chat</span>
          </button>
        </div>
      )}

      <div className={`pane-body ${toolsOpen ? 'cmd-full-stage' : ''}`}>
        <PostmortemCard postmortem={combinedPostmortem} />

        {toolsOpen ? (
          <div className="chat-scroll cmd-tools-scroll">
            <div className="cmd-tools-summary">
              <span className="cmd-tools-chip">
                <span className="cmd-nav-dot ok" aria-hidden="true" />
                <span>4 read-only · auto</span>
              </span>
              <span className="cmd-tools-chip">
                <span className="cmd-nav-dot warn" aria-hidden="true" />
                <span>1 write · approval</span>
              </span>
              <span className="cmd-tools-chip">
                <span className="cmd-nav-dot blue" aria-hidden="true" />
                <span>1 write · co-sign</span>
              </span>
              <span className="cmd-tools-chip">
                <span className="cmd-nav-dot crit" aria-hidden="true" />
                <span>1 destructive · 2FA HMAC</span>
              </span>
            </div>

            <div className="cmd-tools-card">
              <div className="cmd-tools-card-head">
                <span className="cmd-tools-server">
                  <span className="cmd-nav-dot ok" aria-hidden="true" />
                  <strong>{discovered?.name ?? 'faultline-mcp'}</strong>
                  {discovered && (
                    <span className="cmd-tools-via">
                      SEP-2127 · {discovered.found === 'link' ? '<link rel="mcp">' : 'ai-catalog.json'}
                    </span>
                  )}
                </span>
                <span className="cmd-tools-count">{toolSchemas.length} tools · Streamable HTTP</span>
              </div>

              <div className="cmd-tools-list">
                {toolSchemas.map((schema) => {
                  const isWrite = WRITE_TOOLS.has(schema.name);
                  const isVerify = schema.name === 'kill_db_query';
                  const isCosign = schema.name === 'update_pool_limit';
                  const tone = isVerify ? 'crit' : isWrite ? 'warn' : 'ok';
                  const permLabel = isVerify
                    ? '2FA token'
                    : isCosign
                      ? 'co-sign'
                      : isWrite
                        ? 'approval'
                        : 'read-only';
                  return (
                    <div key={schema.name} className="cmd-tool-row">
                      <span className={`cmd-icon-well ${tone}`} aria-hidden="true">
                        <McpToolIcon name={schema.name} />
                      </span>
                      <div className="cmd-tool-copy">
                        <div className="cmd-tool-title-line">
                          <strong>{schema.name}</strong>
                          {schema.name === 'query_logs' && <span className="cmd-micro-badge">SSE</span>}
                        </div>
                        <span>{schema.description}</span>
                      </div>
                      <span className={`cmd-tool-perm ${tone}`}>{permLabel}</span>
                    </div>
                  );
                })}

                <div className="cmd-tool-row cmd-tool-endpoint-tile">
                  <span className="cmd-icon-well" aria-hidden="true">
                    <ExternalLinkIcon width={15} height={15} />
                  </span>
                  <div className="cmd-tool-copy">
                    <strong>POST /api/mcp</strong>
                    <span>Stateless JSON-RPC + SSE progress · SEP-2127 Server Card</span>
                  </div>
                  <div className="cmd-endpoint-actions">
                    <button
                      type="button"
                      className="cmd-tb-btn"
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(`${window.location.origin}/api/mcp`)
                          .then(() => {
                            setCopiedEndpoint(true);
                            window.setTimeout(() => setCopiedEndpoint(false), 1800);
                          })
                          .catch(() => {});
                      }}
                    >
                      {copiedEndpoint ? <CheckIcon width={12} height={12} /> : null}
                      <span>{copiedEndpoint ? 'Copied' : 'Copy URL'}</span>
                    </button>
                    <button
                      type="button"
                      className="cmd-tb-btn subtle"
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(POLICY_BLUEPRINT_SNIPPET)
                          .then(() => {
                            setCopiedPolicy(true);
                            window.setTimeout(() => setCopiedPolicy(false), 1800);
                          })
                          .catch(() => {});
                      }}
                    >
                      {copiedPolicy ? <CheckIcon width={12} height={12} /> : null}
                      <span>{copiedPolicy ? 'Copied' : 'Copy policy.ts'}</span>
                    </button>
                    <a
                      href="/api/mcp/card.json"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="cmd-tb-btn subtle"
                    >
                      card.json
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : showConnectEmpty ? (
          <div className="cmd-chat-empty">
            <h2>Connect an AI account</h2>
            <p>
              Inference runs on your own account. Read tools run automatically; write actions pause for your approval.
            </p>
            <button type="button" className="btn btn-primary" onClick={openPicker}>
              Connect AI
            </button>
          </div>
        ) : (
          <>
            <div className="chat-scroll">
              {showSavedFallback && currentSaved ? (
                <>
                  <div className="history-banner">
                    <span>
                      Saved session · {currentSaved.turns.length} {currentSaved.turns.length === 1 ? 'turn' : 'turns'}
                      {currentSaved.providerName ? ` · ${currentSaved.providerName}` : ''}
                    </span>
                  </div>
                  <SavedTranscript turns={currentSaved.turns} linkAllowed={linkAllowed} />
                </>
              ) : turns.length === 0 ? (
                <div className="cmd-chat-empty">
                  <div className="cmd-welcome-mark" aria-hidden="true">
                    <svg width="34" height="34" viewBox="162 162 1676 1676" fill="none">
                      <path d="M1255 344 L1758 1203 L1230 1203 L966 1655 L488 1655 Z" fill="#60A5FA" />
                      <path d="M483 790 L873 790 L631 1203 L242 1203 Z" fill="#3A4FD1" />
                    </svg>
                  </div>
                  <h2>{getShiftGreeting()}</h2>
                  <div className="cmd-suggestions">
                    {SUGGESTIONS[scenarioId].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        className="cmd-suggestion-btn"
                        disabled={busy}
                        onClick={() => void send(prompt)}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {turns.map((turn, idx) => (
                    <article key={idx} className="turn-group">
                      <div className="user-bubble">
                        <span>{turn.question}</span>
                        {turn.attachments && turn.attachments.length > 0 && (
                          <div className="cmd-bubble-files">
                            {turn.attachments.map((file, fIdx) => (
                              <span key={`${file.name}-${fIdx}`} className="cmd-bubble-file">
                                {file.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="agent-reply">
                        <TraceDrawer
                          tools={turn.tools}
                          wireByCallKey={wireByCallKey}
                          verificationCode={verificationCode}
                        />
                        {turn.blocked && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span className="tag tag-red">
                              Reply blocked by {turn.blocked} guard
                            </span>
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => void handleCopyBlockedTurn(idx)}
                            >
                              {copiedTurnIdx === idx ? 'guard_report.yml copied' : 'Copy guard_report.yml'}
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

            {approvalCircuit.tripped && (
              <div className="cmd-breaker-bar" role="status">
                <span>
                  Approval circuit breaker active ({approvalCircuit.blocksInRow} blocked writes in a row) — automatic approvals suspended.
                </span>
              </div>
            )}

            {(error || failure || attachError) && (
              <div className="cmd-error-bar" role="alert">
                <span className="cmd-error-text">{attachError ?? error ?? 'Request failed.'}</span>
                <div className="cmd-error-actions">
                  {refusal && SWITCH_ACCOUNT_REFUSALS.has(refusal) && (
                    <button type="button" className="cmd-tb-btn" onClick={openPicker}>
                      Switch account
                    </button>
                  )}
                  {turns.some((t) => t.failed) && (
                    <button type="button" className="cmd-tb-btn" onClick={handleRetryFailed}>
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    className="cmd-tb-btn subtle"
                    onClick={() => {
                      setAttachError(null);
                      if (turns.some((t) => t.failed)) {
                        dropFailedTurn();
                      }
                    }}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {!answering ? (
              <div className="connect-cta">
                <span>
                  {free?.ended === 'free_used'
                    ? '3 free answers used. Connect your AI account to continue.'
                    : 'Connect your AI account to continue.'}
                </span>
                <button type="button" className="btn btn-primary btn-sm" onClick={openPicker}>
                  Connect AI
                </button>
              </div>
            ) : (
              <div className="cmd-composer-stack">
                {attachments.length > 0 && (
                  <div className="cmd-attach-strip" aria-label="Attached files">
                    {attachments.map((att, idx) => {
                      const supported = readsAttachment(att.kind, reads);
                      return (
                        <span key={`${att.name}-${idx}`} className={`cmd-attach-chip ${supported ? '' : 'warn'}`}>
                          <span className="cmd-attach-name">{att.name}</span>
                          {!supported && <span className="cmd-attach-warn">unread by model</span>}
                          <button
                            type="button"
                            className="cmd-attach-remove"
                            aria-label={`Remove ${att.name}`}
                            onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <CloseIcon width={11} height={11} />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                <form className="composer cmd-composer" onSubmit={handleSubmit}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    hidden
                    accept="image/*,application/pdf,.txt,.log,.json,.md,.yml,.yaml,.csv"
                    onChange={(event) => void handleAttachFiles(event)}
                  />
                  <button
                    type="button"
                    className="cmd-composer-icon"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={busy || attachments.length >= (ATTACH_POLICY.maxFiles ?? 4)}
                    aria-label="Attach screenshot, log, or PDF"
                    title="Attach screenshot, log, or PDF"
                  >
                    <PaperclipIcon width={15} height={15} />
                  </button>

                  <input
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    placeholder={dictating ? 'Listening...' : 'Ask to inspect logs, diffs, or DB locks...'}
                    aria-label="Ask to inspect logs, diffs, or DB locks"
                    enterKeyHint="send"
                    autoComplete="off"
                    disabled={busy}
                  />

                  {voiceAvailable && !busy && (
                    <button
                      type="button"
                      className={`cmd-composer-icon ${dictating ? 'recording' : ''}`}
                      onClick={() => void handleToggleDictation()}
                      aria-label={dictating ? 'Stop voice dictation' : 'Dictate message'}
                      title={
                        dictating
                          ? 'Stop dictation'
                          : dictation
                            ? 'Voice dictation (AI Connect)'
                            : 'Voice dictation'
                      }
                    >
                      <MicIcon width={15} height={15} />
                    </button>
                  )}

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
                      disabled={!question.trim() && attachments.length === 0}
                      aria-label="Send message"
                      title="Send"
                    >
                      <SendIcon width={16} height={16} />
                    </button>
                  )}
                </form>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
