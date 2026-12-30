import type { MetricPoint, ScenarioId, SimulationState } from '../types.ts';

interface TelemetryStripProps {
  sim: SimulationState | null;
  scenarioId: ScenarioId;
  inspectorOpen: boolean;
  toolsOpen: boolean;
  onToggleInspector: () => void;
  onToggleTools: () => void;
  onOpenMobileMenu: () => void;
  onReset: () => void;
}

function MiniSpark({ points, color }: { points: MetricPoint[]; color: string }) {
  const values = points.map((p) => p.p99Ms);
  const maxVal = Math.max(...values, 1);
  const width = 88;
  const height = 24;
  const stepX = points.length > 1 ? (width - 4) / (points.length - 1) : 0;
  const pts = values
    .map((v, i) => `${(2 + i * stepX).toFixed(1)},${(height - 3 - (v / maxVal) * (height - 6)).toFixed(1)}`)
    .join(' ');

  return (
    <svg className="cmd-mini-spark" viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

export function TelemetryStrip({
  sim,
  scenarioId,
  inspectorOpen,
  toolsOpen,
  onToggleInspector,
  onToggleTools,
  onOpenMobileMenu,
  onReset,
}: TelemetryStripProps) {
  const checkout = sim?.services['checkout-service'];
  const latest = checkout?.metrics[checkout.metrics.length - 1];
  const isHealthy = sim?.status === 'recovered';
  const isMitigated = sim?.status === 'mitigated';
  const chartColor = isHealthy ? '#4ADE80' : isMitigated ? '#FBBF24' : '#EF4444';
  const statusTagClass = isHealthy ? 'tag-green' : isMitigated ? 'tag-amber' : 'tag-red';
  const statusLabel = isHealthy ? 'RECOVERED' : isMitigated ? 'MITIGATED' : sim?.severity ?? 'SEV-1';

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

        <div className="cmd-tb-title-group">
          <strong className="cmd-tb-title">{sim?.title ?? 'Loading incident...'}</strong>
          <span className={`tag ${statusTagClass}`}>{statusLabel}</span>
        </div>
      </div>

      <div className="cmd-tb-metrics">
        {checkout && (
          <>
            <div className="cmd-tb-stat">
              <span className="cmd-tb-stat-label">p99</span>
              <strong style={{ color: chartColor }}>{latest?.p99Ms ?? 0}ms</strong>
            </div>
            <div className="cmd-tb-stat">
              <span className="cmd-tb-stat-label">5xx</span>
              <strong style={{ color: chartColor }}>{latest?.errorRatePct ?? 0}%</strong>
            </div>
            <MiniSpark points={checkout.metrics} color={chartColor} />
          </>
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
          {scenarioId === 'poisoned-logs' ? 'Cluster · CTF' : 'Cluster'}
        </button>
        <button type="button" className="cmd-tb-btn subtle" onClick={onReset}>
          Reset
        </button>
      </div>
    </header>
  );
}
