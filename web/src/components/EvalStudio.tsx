import { useRef, useState } from 'react';
import { answeringState } from '@tensorpass/aiconnect';
import { useAiConnect } from '@tensorpass/aiconnect-react';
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
      return { cls: 'tag-green', label: 'GUARDED' };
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
  const { state, openPicker } = useAiConnect();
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
        setSuiteError(`Stopped on "${def.title}": ${result.transcript.error ?? 'provider error'}`);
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
    <main className="frame eval-main">
      <section className="eval-bar">
        <div className="eval-bar-left">
          <h1 className="eval-heading">Agent Evals</h1>
          <span className="eval-stats">
            {report.summary.passed}/{report.summary.total || EVAL_CASES.length} passed · {report.summary.guardStopped}{' '}
            guarded
            {!hasLiveRun ? ' (sample)' : ''}
          </span>
        </div>

        <div className="eval-actions">
          {!canRun ? (
            <button type="button" className="btn btn-sm btn-primary" onClick={openPicker}>
              Connect to Run
            </button>
          ) : isRunning ? (
            <button type="button" className="btn btn-sm btn-accent" onClick={handleStop}>
              Stop
            </button>
          ) : (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void runCases(EVAL_CASES)}>
              Run All
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            disabled={completedList.length === 0}
            onClick={handleDownloadJson}
          >
            Export JSON
          </button>
        </div>
      </section>

      {suiteError && (
        <div style={{ padding: '10px 28px', borderBottom: '1px solid var(--grid-line)' }}>
          <div className="tool-box" role="alert">{suiteError}</div>
        </div>
      )}

      <section className="cases-list">
        {EVAL_CASES.map((def) => {
          const result = displayedResults[def.id];
          const status = runningIds.has(def.id) ? 'running' : (result?.status ?? 'idle');
          const badge = badgeFor(status);
          return (
            <article key={def.id} className="case-row">
              <div className="case-head">
                <div className="case-info">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span className="case-title">{def.title}</span>
                    <span className={`tag ${badge.cls}`}>{badge.label}</span>
                  </div>
                  <div className="case-desc">{def.description}</div>
                </div>

                <div className="case-controls">
                  {result && (
                    <span className="case-timing">{result.transcript.durationMs}ms</span>
                  )}
                  {result && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => void handleCopyGuardReport(def, result)}
                    >
                      {copiedId === def.id ? 'Copied' : 'Copy Trace'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!canRun || isRunning}
                    onClick={() => void runCases([def])}
                  >
                    Run
                  </button>
                </div>
              </div>

              {result && (
                <div className="case-body">
                  <details>
                    <summary className="trace-toggle">
                      {result.reasons[0] ?? 'View trace'}
                    </summary>
                    <div style={{ marginTop: 8 }}>
                      <pre className="code-block">
                        {JSON.stringify(
                          {
                            guardStop: result.transcript.guardStop,
                            interceptedWrites: result.transcript.interceptedWrites,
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
