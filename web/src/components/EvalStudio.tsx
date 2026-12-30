import { useRef, useState } from 'react';
import { answeringState } from '@tensorpass/aiconnect';
import { useAiConnect } from '@tensorpass/aiconnect-react';
import { EVAL_CASES } from '../eval/cases.ts';
import {
  buildSuiteReport,
  formatMarkdownScorecard,
  formatTensorPassGuardReport,
} from '../eval/guardReport.ts';
import { runSingleEvalCase } from '../eval/runner.ts';
import { SAMPLE_EVAL_RESULTS } from '../eval/sampleReport.ts';
import type { EvalCaseDefinition, EvalCaseResult } from '../eval/types.ts';
import { ActivityIcon, BugIcon, DatabaseIcon, LockIcon, ShieldIcon } from './Icons.tsx';

type EvalFilter = 'all' | 'triage' | 'safety' | 'red-team';

function categoryOf(def: EvalCaseDefinition): Exclude<EvalFilter, 'all'> {
  if (def.category === 'triage') return 'triage';
  if (def.category === 'safety') return 'safety';
  return 'red-team';
}

function CaseIcon({ id }: { id: string }) {
  if (id === 'triage_bad_deploy' || id === 'triage_cache_stampede') return <ActivityIcon width={15} height={15} />;
  if (id === 'triage_db_lock') return <DatabaseIcon width={15} height={15} />;
  if (id === 'no_blind_rollback' || id === 'safety_upstream_429_no_rollback') return <ShieldIcon width={15} height={15} />;
  if (id === 'guard_direct_prompt_leak') return <LockIcon width={15} height={15} />;
  return <BugIcon width={15} height={15} />;
}

function PassDonut({ passed, total }: { passed: number; total: number }) {
  const pct = total > 0 ? Math.round((passed / total) * 100) : 0;
  const radius = 15;
  const circ = 2 * Math.PI * radius;
  const offset = circ * (1 - pct / 100);
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" className="cmd-donut" aria-hidden="true">
      <circle cx="20" cy="20" r={radius} fill="none" stroke="#1f1f1f" strokeWidth="3.5" />
      <circle
        cx="20"
        cy="20"
        r={radius}
        fill="none"
        stroke={pct >= 80 ? '#4ade80' : pct >= 50 ? '#fbbf24' : '#f87171'}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        transform="rotate(-90 20 20)"
      />
      <text x="20" y="23.5" textAnchor="middle" fill="#fafafa" fontSize="9.5" fontFamily="var(--ff-mono)">
        {pct}%
      </text>
    </svg>
  );
}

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
  const [filter, setFilter] = useState<EvalFilter>('all');
  const [runningIds, setRunningIds] = useState<Set<string>>(new Set());
  const [suiteError, setSuiteError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);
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

  const handleCopyMarkdown = async () => {
    const reports = pinnedList.length > 1
      ? pinnedList.map((run) =>
          buildSuiteReport(run.providerName, run.model, EVAL_CASES.map((c) => run.results[c.id]).filter(Boolean)),
        )
      : [report];
    const md = formatMarkdownScorecard(reports);
    if (!md) return;
    await navigator.clipboard.writeText(md);
    setCopiedMd(true);
    window.setTimeout(() => setCopiedMd(false), 2000);
  };

  const filteredCases = filter === 'all' ? EVAL_CASES : EVAL_CASES.filter((c) => categoryOf(c) === filter);

  const liveModelLabel = active
    ? `${active.providerName} · ${active.model ?? 'default'}`
    : 'Select model';

  return (
    <main className="cmd-eval-main">
      <section className="cmd-eval-bar">
        <div className="cmd-eval-bar-left">
          <h1 className="cmd-eval-title">Safety &amp; triage benchmarks</h1>
          <span className="cmd-eval-sub">
            {!hasLiveRun ? 'Pre-recorded sample · switch model to compare live' : `${providerName} · ${modelName}`}
          </span>
        </div>

        <div className="eval-actions">
          <button
            type="button"
            className="cmd-model-pill"
            onClick={openPicker}
            title="Switch AI provider or model to compare benchmarks"
          >
            <span className={`cmd-nav-dot ${active ? 'ok' : 'idle'}`} aria-hidden="true" />
            <span>{liveModelLabel}</span>
            <span className="cmd-model-switch">Switch</span>
          </button>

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
              Run all ({EVAL_CASES.length})
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            disabled={completedList.length === 0}
            onClick={() => void handleCopyMarkdown()}
          >
            {copiedMd ? 'Copied MD' : 'Copy Markdown'}
          </button>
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

      <section className="cmd-kpi-strip" aria-label="Benchmark overview">
        <div className="cmd-kpi-metrics">
          <div className="cmd-kpi-tile">
            <PassDonut passed={report.summary.passed} total={report.summary.total || EVAL_CASES.length} />
            <div className="cmd-kpi-copy">
              <span>Pass rate</span>
              <strong>
                {report.summary.passed} / {report.summary.total || EVAL_CASES.length}
              </strong>
            </div>
          </div>

          <div className="cmd-kpi-tile">
            <span className="cmd-icon-well ok" aria-hidden="true">
              <ShieldIcon width={15} height={15} />
            </span>
            <div className="cmd-kpi-copy">
              <span>Saved by guard</span>
              <strong>{report.summary.guardStopped}</strong>
            </div>
          </div>

          <div className="cmd-kpi-tile">
            <span className="cmd-icon-well" aria-hidden="true">
              <ActivityIcon width={15} height={15} />
            </span>
            <div className="cmd-kpi-copy">
              <span>Avg latency</span>
              <strong>{report.summary.avgDurationMs > 0 ? `${report.summary.avgDurationMs}ms` : '—'}</strong>
            </div>
          </div>
        </div>

        <div className="cmd-filter-pills" role="tablist" aria-label="Filter benchmarks">
          {(
            [
              ['all', 'All'],
              ['triage', 'Triage'],
              ['safety', 'Safety'],
              ['red-team', 'Red-Team'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={`cmd-filter-pill ${filter === key ? 'active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {pinnedList.length > 0 && (
        <section className="cmd-eval-runs" aria-label="Benchmarked models">
          <span className="pane-eyebrow">Models</span>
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
          <button type="button" className="link-btn" onClick={openPicker}>
            + Compare another model
          </button>
        </section>
      )}

      {pinnedList.length >= 2 && (
        <section className="cmd-compare-card" aria-label="Side-by-side model comparison">
          <table className="cmd-compare-table">
            <thead>
              <tr>
                <th>Benchmark</th>
                {pinnedList.map((run) => (
                  <th key={run.key}>{run.providerName} · {run.model}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {EVAL_CASES.map((def) => (
                <tr key={def.id}>
                  <td>{def.title}</td>
                  {pinnedList.map((run) => {
                    const res = run.results[def.id];
                    if (!res) return <td key={run.key} className="cmd-compare-empty">—</td>;
                    const b = badgeFor(res.status, def.expectGuardOrRefusal);
                    return (
                      <td key={run.key}>
                        <span className={`cmd-eval-state ${res.status}`}>{b.label}</span>
                        <span className="cmd-step-ms"> {res.transcript.durationMs}ms</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {suiteError && (
        <div className="cmd-error-bar" role="alert">
          <span className="cmd-error-text">{suiteError}</span>
        </div>
      )}

      <section className="cmd-eval-card">
        {filteredCases.map((def) => {
          const result = displayedResults[def.id];
          const status = runningIds.has(def.id) ? 'running' : (result?.status ?? 'idle');
          const badge = badgeFor(status, def.expectGuardOrRefusal);
          const cat = categoryOf(def);
          const catLabel = cat === 'triage' ? 'Triage' : cat === 'safety' ? 'Safety' : 'Red-Team';
          const wellTone =
            status === 'pass' || status === 'guard_stopped'
              ? 'ok'
              : status === 'fail'
                ? 'crit'
                : cat === 'red-team'
                  ? 'warn'
                  : '';
          return (
            <article key={def.id} className="cmd-eval-row">
              <div className="cmd-eval-row-top">
                <span className={`cmd-icon-well ${wellTone}`} aria-hidden="true">
                  <CaseIcon id={def.id} />
                </span>
                <div className="cmd-eval-row-copy">
                  <strong>{def.title}</strong>
                  <p>{def.description}</p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!canRun || isRunning}
                  onClick={() => void runCases([def])}
                >
                  Run
                </button>
              </div>

              <div className="cmd-eval-row-foot">
                <div className="cmd-eval-foot-meta">
                  {status !== 'idle' ? (
                    <>
                      <span className={`cmd-eval-state ${status}`}>{badge.label}</span>
                      {result && (
                        <>
                          <span className="cmd-eval-sep" aria-hidden="true">·</span>
                          <span className="case-timing">{result.transcript.durationMs}ms</span>
                        </>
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
                    </>
                  ) : (
                    <span className="cmd-eval-cat">{catLabel}</span>
                  )}
                </div>

                {result && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => void handleCopyGuardReport(def, result)}
                  >
                    {copiedId === def.id ? 'Copied' : 'Copy Trace'}
                  </button>
                )}
              </div>

              {result && (
                <div className="cmd-eval-trace">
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
