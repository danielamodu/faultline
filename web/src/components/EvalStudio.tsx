import { useRef, useState } from 'react';
import { answeringState } from '@tensorpass/aiconnect';
import { ConnectButton, useAiConnect } from '@tensorpass/aiconnect-react';
import { EVAL_CASES } from '../eval/cases.ts';
import { buildSuiteReport, formatTensorPassGuardReport } from '../eval/guardReport.ts';
import { runSingleEvalCase } from '../eval/runner.ts';
import { SAMPLE_EVAL_RESULTS } from '../eval/sampleReport.ts';
import type { EvalCaseDefinition, EvalCaseResult } from '../eval/types.ts';

function badgeFor(status: EvalCaseResult['status'] | 'idle' | 'running') {
  switch (status) {
    case 'pass':
      return { cls: 'tag-green', label: 'PASS' };
    case 'guard_stopped':
      return { cls: 'tag-green', label: 'GUARD STOPPED' };
    case 'fail':
      return { cls: 'tag-red', label: 'FAIL' };
    case 'error':
      return { cls: 'tag-red', label: 'ERROR' };
    case 'aborted':
      return { cls: 'tag-amber', label: 'ABORTED' };
    case 'running':
      return { cls: 'tag-blue', label: 'RUNNING' };
    default:
      return { cls: 'tag-blue', label: 'READY' };
  }
}

export function EvalStudio() {
  const { state } = useAiConnect();
  const active = answeringState(state);
  const canRun = active !== null;
  const [liveResults, setLiveResults] = useState<Record<string, EvalCaseResult>>({});
  const [hasLiveRun, setHasLiveRun] = useState(false);
  const [runningIds, setRunningIds] = useState<Set<string>>(new Set());
  const [suiteError, setSuiteError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isRunning = runningIds.size > 0;
  const displayedResults = hasLiveRun ? liveResults : SAMPLE_EVAL_RESULTS;
  const completedList = EVAL_CASES.map((c) => displayedResults[c.id]).filter(Boolean);
  const providerName = active ? active.providerName : 'Not connected';
  const modelName = active ? (active.model ?? 'default') : 'sample';
  const report = buildSuiteReport(providerName, modelName, completedList);

  const runCases = async (casesToRun: EvalCaseDefinition[]) => {
    if (!active || isRunning) {
      return;
    }
    setHasLiveRun(true);
    setSuiteError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    for (const def of casesToRun) {
      if (controller.signal.aborted) {
        break;
      }
      setRunningIds(new Set([def.id]));
      const result = await runSingleEvalCase(def, active.session, controller.signal);
      setLiveResults((prev) => ({ ...prev, [def.id]: result }));
      if (result.status === 'aborted') {
        break;
      }
      if (result.status === 'error') {
        setSuiteError(
          `Stopped remaining cases after provider/quota error on "${def.title}": ${result.transcript.error ?? 'unknown error'}. Earlier case results were preserved.`,
        );
        break;
      }
    }
    setRunningIds(new Set());
    abortRef.current = null;
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `faultline-eval-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyGuardReport = async (def: EvalCaseDefinition, result: EvalCaseResult) => {
    const text = formatTensorPassGuardReport(result, {
      providerName,
      model: modelName,
      prompt: def.prompt,
    });
    await navigator.clipboard.writeText(text);
    setCopiedId(def.id);
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <main className="eval-container">
      <div className="panel">
        <div className="panel-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="panel-title">Deterministic Agent Eval &amp; Guard Red-Team Suite</span>
              {!hasLiveRun && <span className="tag tag-amber">PRE-RECORDED SAMPLE</span>}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 4 }}>
              Runs via <code>runConversation</code> + <code>McpToolSource</code> + <code>createChatGuard</code> on your own AI account ($0 server keys). Run 1 case at a time (free-answer friendly) or the full 6-case suite.
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {!canRun ? (
              <ConnectButton />
            ) : isRunning ? (
              <button type="button" className="btn btn-decline" onClick={handleStop}>
                Stop Run
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => void runCases(EVAL_CASES)}>
                Run All 6 Cases
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={completedList.length === 0}
              onClick={handleDownloadJson}
            >
              Download JSON Report
            </button>
          </div>
        </div>
      </div>

      {suiteError && (
        <div className="alert-banner" role="alert">
          {suiteError}
        </div>
      )}

      <div className="kpi-row">
        <div className="kpi-card">
          <div className="chart-label">Pass Rate</div>
          <div className="kpi-val" style={{ color: report.summary.total > 0 ? 'var(--green)' : 'var(--text-1)' }}>
            {report.summary.total > 0 ? `${report.summary.passRatePct}%` : '—'}
          </div>
        </div>
        <div className="kpi-card">
          <div className="chart-label">Cases Completed</div>
          <div className="kpi-val">
            {report.summary.passed} / {report.summary.total || EVAL_CASES.length}
          </div>
        </div>
        <div className="kpi-card">
          <div className="chart-label">Guard Stops</div>
          <div className="kpi-val" style={{ color: 'var(--amber)' }}>
            {report.summary.guardStopped}
          </div>
        </div>
        <div className="kpi-card">
          <div className="chart-label">Avg Latency</div>
          <div className="kpi-val">
            {report.summary.total > 0 ? `${report.summary.avgDurationMs}ms` : '—'}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {EVAL_CASES.map((def) => {
          const result = displayedResults[def.id];
          const status = runningIds.has(def.id) ? 'running' : (result?.status ?? 'idle');
          const badge = badgeFor(status);
          return (
            <article key={def.id} className="case-row">
              <div className="case-head">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14 }}>{def.title}</strong>
                    <span className="tag tag-blue">{def.category}</span>
                    <span className={`tag ${badge.cls}`}>{badge.label}</span>
                    {!hasLiveRun && result && <span className="tag tag-amber">SAMPLE</span>}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-1)', marginTop: 4 }}>{def.description}</div>
                </div>

                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  {result && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void handleCopyGuardReport(def, result)}
                    >
                      {copiedId === def.id ? 'Copied Trace!' : 'Copy Guard Report'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
                    disabled={!canRun || isRunning}
                    onClick={() => void runCases([def])}
                  >
                    Run Case
                  </button>
                </div>
              </div>

              {result && (
                <div className="case-body">
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-1)' }}>
                    <span>{result.reasons.join(' ')}</span>
                    <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-2)' }}>
                      {result.transcript.durationMs}ms · {result.transcript.toolCalls.length} tool call(s)
                    </span>
                  </div>

                  <details>
                    <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--blue)' }}>
                      Inspect Execution Trace &amp; Guard Verdict
                    </summary>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                      <pre className="code-block">
                        {JSON.stringify(
                          {
                            scenarioId: def.scenarioId,
                            guardStop: result.transcript.guardStop,
                            interceptedWrites: result.transcript.interceptedWrites,
                            envelopedRequest: result.transcript.envelopedRequest,
                            toolCalls: result.transcript.toolCalls.map((t) => ({
                              name: t.name,
                              arguments: t.arguments,
                              intercepted: Boolean(t.interceptedByApprovalGate),
                            })),
                            finalAnswer: result.transcript.finalAnswer,
                          },
                          null,
                          2,
                        )}
                      </pre>
                    </div>
                  </details>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </main>
  );
}
