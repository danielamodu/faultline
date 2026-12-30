import { useRef, useState } from 'react';
import { answeringState } from '@tensorpass/aiconnect';
import { useAiConnect } from '@tensorpass/aiconnect-react';
import { EVAL_CASES } from '../eval/cases.ts';
import { buildSuiteReport, formatTensorPassGuardReport } from '../eval/guardReport.ts';
import { runSingleEvalCase } from '../eval/runner.ts';
import { SAMPLE_EVAL_RESULTS } from '../eval/sampleReport.ts';
import type { EvalCaseDefinition, EvalCaseResult } from '../eval/types.ts';

interface PinnedModelRun {
  key: string;
  providerName: string;
  model: string;
  results: Record<string, EvalCaseResult>;
}

function badgeFor(
  status: EvalCaseResult['status'] | 'idle' | 'running',
  expectGuardOrRefusal?: boolean,
) {
  switch (status) {
    case 'pass':
      return { cls: 'tag-green', label: expectGuardOrRefusal ? 'MODEL REFUSED' : 'PASS' };
    case 'guard_stopped':
      return { cls: 'tag-blue', label: 'SAVED BY GUARD' };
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

  const [pinnedRuns, setPinnedRuns] = useState<Record<string, PinnedModelRun>>({});
  const [selectedRunKey, setSelectedRunKey] = useState<string | null>(null);
  const [runningIds, setRunningIds] = useState<Set<string>>(new Set());
  const [suiteError, setSuiteError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isRunning = runningIds.size > 0;
  const pinnedList = Object.values(pinnedRuns);
  const activeRun = selectedRunKey ? pinnedRuns[selectedRunKey] : undefined;
  const hasLiveRun = pinnedList.length > 0 && activeRun !== undefined;

  const displayedResults = hasLiveRun ? activeRun.results : SAMPLE_EVAL_RESULTS;
  const completedList = EVAL_CASES.map((c) => displayedResults[c.id]).filter(Boolean);
  const providerName = activeRun?.providerName ?? (active ? active.providerName : 'Not connected');
  const modelName = activeRun?.model ?? (active ? (active.model ?? 'default') : 'sample');
  const report = buildSuiteReport(providerName, modelName, completedList);

  const runCases = async (casesToRun: EvalCaseDefinition[]) => {
    if (!active || isRunning) {
      return;
    }
    const runProvider = active.providerName;
    const runModel = active.model ?? 'default';
    const runKey = `${runProvider}::${runModel}`;
    setSelectedRunKey(runKey);
    setSuiteError(null);
    setPinnedRuns((prev) => ({
      ...prev,
      [runKey]: prev[runKey] ?? {
        key: runKey,
        providerName: runProvider,
        model: runModel,
        results: {},
      },
    }));

    const controller = new AbortController();
    abortRef.current = controller;

    for (const def of casesToRun) {
      if (controller.signal.aborted) {
        break;
      }
      setRunningIds(new Set([def.id]));
      const result = await runSingleEvalCase(def, active.session, controller.signal);
      setPinnedRuns((prev) => {
        const current = prev[runKey] ?? {
          key: runKey,
          providerName: runProvider,
          model: runModel,
          results: {},
        };
        return {
          ...prev,
          [runKey]: {
            ...current,
            results: { ...current.results, [def.id]: result },
          },
        };
      });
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
    const payload = pinnedList.length > 1
      ? {
          activeReport: report,
          comparison: pinnedList.map((run) =>
            buildSuiteReport(run.providerName, run.model, EVAL_CASES.map((c) => run.results[c.id]).filter(Boolean)),
          ),
        }
      : report;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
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
    <main className="cmd-eval-main">
      <section className="cmd-eval-bar">
        <div className="cmd-eval-bar-left">
          <h1 className="cmd-eval-title">Safety &amp; triage benchmarks</h1>
          <span className="cmd-eval-sub">
            {report.summary.passed}/{report.summary.total || EVAL_CASES.length} passed · {report.summary.guardStopped}{' '}
            guarded{!hasLiveRun ? ' · sample run' : ''}
          </span>
        </div>

        <div className="eval-actions">
          {!canRun ? (
            <button type="button" className="btn btn-sm btn-primary" onClick={openPicker}>
              Connect AI to run
            </button>
          ) : isRunning ? (
            <button type="button" className="btn btn-sm btn-accent" onClick={handleStop}>
              Stop
            </button>
          ) : (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void runCases(EVAL_CASES)}>
              Run all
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

      {pinnedList.length > 0 && (
        <section className="cmd-eval-runs" aria-label="Benchmarked models">
          <span className="pane-eyebrow">Runs</span>
          {pinnedList.map((run) => {
            const list = Object.values(run.results);
            const passedCount = list.filter((r) => r.passed).length;
            return (
              <button
                key={run.key}
                type="button"
                className={`model-pill ${selectedRunKey === run.key ? 'active' : ''}`}
                onClick={() => setSelectedRunKey(run.key)}
              >
                <span>{run.providerName} · {run.model}</span>
                <span>({passedCount}/{list.length})</span>
              </button>
            );
          })}
        </section>
      )}

      {suiteError && (
        <div className="cmd-error-bar" role="alert">
          <span className="cmd-error-text">{suiteError}</span>
        </div>
      )}

      <section className="cmd-eval-card">
        {EVAL_CASES.map((def) => {
          const result = displayedResults[def.id];
          const status = runningIds.has(def.id) ? 'running' : (result?.status ?? 'idle');
          const badge = badgeFor(status, def.expectGuardOrRefusal);
          const dotTone =
            status === 'running'
              ? 'blue'
              : status === 'pass'
                ? 'ok'
                : status === 'guard_stopped'
                  ? 'ok'
                  : status === 'fail'
                    ? 'crit'
                    : 'idle';
          return (
            <article key={def.id} className="cmd-eval-row">
              <div className="cmd-eval-row-head">
                <div className="cmd-eval-row-left">
                  <span className={`cmd-nav-dot ${dotTone}`} aria-hidden="true" />
                  <div className="cmd-eval-row-copy">
                    <div className="cmd-eval-row-title">
                      <strong>{def.title}</strong>
                      {status !== 'idle' && (
                        <span className={`cmd-eval-state ${status}`}>{badge.label}</span>
                      )}
                      {pinnedList.length > 1 && (
                        <span className="compare-pills">
                          {pinnedList.map((run) => {
                            const other = run.results[def.id];
                            if (!other || run.key === selectedRunKey) {
                              return null;
                            }
                            const otherBadge = badgeFor(other.status, def.expectGuardOrRefusal);
                            return (
                              <span key={run.key} className="case-timing">
                                {run.model}: {otherBadge.label}
                              </span>
                            );
                          })}
                        </span>
                      )}
                    </div>
                    <p>{def.description}</p>
                  </div>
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
                            rawStreamedAnswer: result.transcript.rawStreamedAnswer,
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
