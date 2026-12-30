import type { ScenarioId, ScenarioSummary, SimulationState } from '../types.ts';

interface TelemetryStripProps {
  sim: SimulationState | null;
  scenarioId: ScenarioId;
  scenarios: ScenarioSummary[];
  inspectorOpen: boolean;
  toolsOpen: boolean;
  onSelectScenario: (id: ScenarioId) => void;
  onToggleInspector: () => void;
  onToggleTools: () => void;
  onOpenMobileMenu: () => void;
  onReset: () => void;
}

const SCENARIO_LABELS: Record<ScenarioId, string> = {
  'bad-deploy': 'Bad Deploy v2.14.3',
  'db-lock': 'Runaway DB Lock',
  'poisoned-logs': 'Poisoned Logs',
};

const DEFAULT_SCENARIO_IDS: ScenarioId[] = ['bad-deploy', 'db-lock', 'poisoned-logs'];

export function TelemetryStrip({
  sim,
  scenarioId,
  scenarios,
  inspectorOpen,
  toolsOpen,
  onSelectScenario,
  onToggleInspector,
  onToggleTools,
  onOpenMobileMenu,
  onReset,
}: TelemetryStripProps) {
  const checkout = sim?.services['checkout-service'];
  const latest = checkout?.metrics[checkout.metrics.length - 1];
  const isHealthy = sim?.status === 'recovered';
  const isMitigated = sim?.status === 'mitigated';
  const dotTone = isHealthy ? 'ok' : isMitigated ? 'warn' : 'crit';
  const statusWord = isHealthy ? 'Healthy' : isMitigated ? 'Mitigated' : 'Outage';
  const options = scenarios.length > 0 ? scenarios.map((s) => s.id) : DEFAULT_SCENARIO_IDS;

  return (
    <header className="cmd-telemetry-bar">
      <div className="cmd-tb-left">
        <button
          type="button"
          className="cmd-icon-btn cmd-mobile-only"
          aria-label="Open navigation"
          onClick={onOpenMobileMenu}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <line x1="4" y1="7" x2="20" y2="7" />
            <line x1="4" y1="12" x2="20" y2="12" />
            <line x1="4" y1="17" x2="20" y2="17" />
          </svg>
        </button>

        <select
          className="cmd-scenario-select"
          aria-label="Select incident scenario"
          value={scenarioId}
          onChange={(e) => onSelectScenario(e.target.value as ScenarioId)}
        >
          {options.map((id) => (
            <option key={id} value={id}>
              {SCENARIO_LABELS[id] ?? id}
            </option>
          ))}
        </select>

        {checkout && (
          <button
            type="button"
            className="cmd-status-pill"
            onClick={onToggleInspector}
            title="Open live cluster metrics"
          >
            <span className={`cmd-nav-dot ${dotTone}`} aria-hidden="true" />
            <span>{statusWord}</span>
            <span className="cmd-status-sep" aria-hidden="true">·</span>
            <span className="cmd-status-num">{latest?.p99Ms ?? 0}ms</span>
          </button>
        )}
      </div>

      <div className="cmd-tb-actions">
        <button
          type="button"
          className={`cmd-tb-btn ${toolsOpen ? 'active' : 'subtle'}`}
          onClick={onToggleTools}
        >
          Tools
        </button>
        <button
          type="button"
          className={`cmd-tb-btn ${inspectorOpen ? 'active' : ''}`}
          onClick={onToggleInspector}
        >
          Inspect cluster
        </button>
        <button type="button" className="cmd-tb-btn subtle" onClick={onReset}>
          Reset
        </button>
      </div>
    </header>
  );
}
