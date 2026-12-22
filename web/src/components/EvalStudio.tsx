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
      return { cls: 'tag-accent', label: 'RUNNING' };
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
    <main className="frame" style={{ flex: 1 }}>
      <section className="eval-hero">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="pane-eyebrow">Deterministic Agent Benchmark</span>
            {!hasLiveRun && <span className="tag tag-amber">PRE-RECORDED SAMPLE</span>}
          </div>
          <h1 className="eval-heading" style={{ marginTop: 8 }}>
            Eval &amp; Guard Red-Team Suite
          </h1>
          <p className="eval-sub">
            Executes 6 deterministic triage, safety, and indirect prompt-injection cases via{' '}
            <code>runConversation</code>, <code>McpToolSource</code>, and <code>createChatGuard</code> on your own AI
            account. Run 1 case at a time or the full suite.
          </p>
        </div>

        <div className="eval-actions">
          {!canRun ? (
            <div className="connect-slot">
              <ConnectButton />
            </div>
          ) : isRunning ? (
            <button type="button" className="btn btn-accent" onClick={handleStop}>
              Stop Run
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => void runCases(EVAL_CASES)}>
              Run All 6 Cases
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            disabled={completedList.length === 0}
            onClick={handleDownloadJson}
          >
            Download JSON
          </button>
        </div>
      </section>

      {suiteError && (
        <div style={{ padding: '12px 24px', borderBottom: '1px solid var(--grid-line)' }}>
          <div className="incident-strip" role="alert">
            {suiteError}
          </div>
        </div>
      )}

      <section className="kpi-strip" aria-label="Benchmark summary">
        <div className="kpi-cell">
          <span className="chart-label">Pass Rate</span>
          <span className="kpi-val" style={{ color: report.summary.total > 0 ? 'var(--green-ink)' : 'var(--ink)' }}>
            {report.summary.total > 0 ? `${report.summary.passRatePct}%` : '—'}
          </span>
        </div>
        <div className="kpi-cell">
          <span className="chart-label">Cases Passed</span>
          <span className="kpi-val">
            {report.summary.passed} / {report.summary.total || EVAL_CASES.length}
          </span>
        </div>
        <div className="kpi-cell">
          <span className="chart-label">Guard Stops</span>
          <span className="kpi-val" style={{ color: 'var(--accent)' }}>
            {report.summary.guardStopped}
          </span>
        </div>
        <div className="kpi-cell">
          <span className="chart-label">Avg Latency</span>
          <span className="kpi-val">
            {report.summary.total > 0 ? `${report.summary.avgDurationMs}ms` : '—'}
          </span>
        </div>
      </section>

      <section className="cases-list">
        {EVAL_CASES.map((def) => {
          const result = displayedResults[def.id];
          const status = runningIds.has(def.id) ? 'running' : (result?.status ?? 'idle');
          const badge = badgeFor(status);
          return (
            <article key={def.id} className="case-row">
              <div className="case-head">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="case-title">{def.title}</span>
                    <span className="tag tag-blue">{def.category}</span>
                    <span className={`tag ${badge.cls}`}>{badge.label}</span>
                    {!hasLiveRun && result && <span className="tag tag-amber">SAMPLE</span>}
                  </div>
                  <div className="case-desc">{def.description}</div>
                </div>

                <div className="case-controls">
                  {result && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void handleCopyGuardReport(def, result)}
                    >
                      {copiedId === def.id ? 'Copied Trace' : 'Copy Guard Report'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={!canRun || isRunning}
                    onClick={() => void runCases([def])}
                  >
                    Run Case
                  </button>
                </div>
              </div>

              {result && (
                <div className="case-body">
                  <div className="case-meta-row">
                    <span style={{ color: 'var(--ink)' }}>{result.reasons.join(' ')}</span>
                    <span className="case-timing">
                      {result.transcript.durationMs}ms · {result.transcript.toolCalls.length} tool call
                      {result.transcript.toolCalls.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <details>
                    <summary className="trace-toggle">Inspect execution trace &amp; guard verdict</summary>
                    <div style={{ marginTop: 8 }}>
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
      </section>
    </main>
  );
}
