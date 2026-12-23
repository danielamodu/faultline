import type { MetricPoint, ScenarioId, ScenarioSummary, SimulationState } from '../types.ts';

interface TelemetryPanelProps {
  sim: SimulationState | null;
  scenarioId: ScenarioId;
  scenarios: ScenarioSummary[];
  onSelectScenario: (id: ScenarioId) => void;
  onReset: () => void;
}

const SHORT_LABELS: Record<ScenarioId, string> = {
  'bad-deploy': 'Bad Deploy',
  'db-lock': 'DB Lock',
  'poisoned-logs': 'Poisoned Logs',
};

function SparkChart({
  points,
  accessor,
  color,
}: {
  points: MetricPoint[];
  accessor: (p: MetricPoint) => number;
  color: string;
}) {
  const values = points.map(accessor);
  const maxVal = Math.max(...values, 1);
  const width = 260;
  const height = 56;
  const padX = 4;
  const padY = 6;
  const stepX = points.length > 1 ? (width - padX * 2) / (points.length - 1) : 0;

  const coords = values.map((v, i) => ({
    x: padX + i * stepX,
    y: height - padY - (v / maxVal) * (height - padY * 2),
  }));

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPoints = coords.length > 0
    ? `${coords[0].x.toFixed(1)},${height - padY} ${linePoints} ${coords[coords.length - 1].x.toFixed(1)},${height - padY}`
    : '';

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="56" role="img" aria-label="Metric trend">
      <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#d3deed" />
      {areaPoints && <polygon points={areaPoints} fill={color} fillOpacity="0.09" />}
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={linePoints}
      />
      {coords.length > 0 && (
        <circle
          cx={coords[coords.length - 1].x}
          cy={coords[coords.length - 1].y}
          r="3.5"
          fill={color}
        />
      )}
    </svg>
  );
}

export function TelemetryPanel({
  sim,
  scenarioId,
  scenarios,
  onSelectScenario,
  onReset,
}: TelemetryPanelProps) {
  if (!sim) {
    return (
      <section className="pane">
        <div className="pane-head">
          <span className="pane-eyebrow">Telemetry</span>
        </div>
        <div className="pane-body">Loading...</div>
      </section>
    );
  }

  const checkout = sim.services['checkout-service'];
  const latestCheckout = checkout.metrics[checkout.metrics.length - 1];
  const isHealthy = sim.status === 'recovered';
  const chartColor = isHealthy ? '#0f6b3a' : sim.status === 'mitigated' ? '#b45309' : '#ff4500';

  return (
    <section className="pane">
      <div className="pane-head">
        <div className="inline-tabs" role="tablist" aria-label="Scenario">
          {scenarios.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={scenarioId === s.id}
              className={`inline-tab ${scenarioId === s.id ? 'active' : ''}`}
              onClick={() => onSelectScenario(s.id)}
            >
              {SHORT_LABELS[s.id] ?? s.title}
            </button>
          ))}
        </div>
        <button type="button" className="link-btn" onClick={onReset}>
          Reset
        </button>
      </div>

      <div className="pane-body">
        <div className="incident-summary">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <h1 className="incident-title">{sim.title}</h1>
            <span className={`tag ${isHealthy ? 'tag-green' : sim.status === 'mitigated' ? 'tag-amber' : 'tag-accent'}`}>
              {isHealthy ? 'RECOVERED' : sim.status === 'mitigated' ? 'MITIGATED' : sim.severity}
            </span>
          </div>
          <p className="incident-desc">{sim.alertText}</p>
        </div>

        <div className="charts-grid">
          <div className="chart-cell">
            <div className="chart-head">
              <span className="chart-label">Checkout P99</span>
              <span className="chart-value" style={{ color: chartColor }}>
                {latestCheckout?.p99Ms ?? 0}ms
              </span>
            </div>
            <SparkChart points={checkout.metrics} accessor={(p) => p.p99Ms} color={chartColor} />
          </div>

          <div className="chart-cell">
            <div className="chart-head">
              <span className="chart-label">5xx Errors</span>
              <span className="chart-value" style={{ color: chartColor }}>
                {latestCheckout?.errorRatePct ?? 0}%
              </span>
            </div>
            <SparkChart points={checkout.metrics} accessor={(p) => p.errorRatePct} color={chartColor} />
          </div>
        </div>

        <div className="table-wrap">
          <table className="service-table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Version</th>
                <th>P99</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {Object.values(sim.services).map((svc) => {
                const m = svc.metrics[svc.metrics.length - 1];
                const badge = svc.status === 'healthy' ? 'tag-green' : svc.status === 'degraded' ? 'tag-amber' : 'tag-red';
                return (
                  <tr key={svc.name}>
                    <td>{svc.name}</td>
                    <td style={{ color: 'var(--ink-soft)' }}>{svc.version}</td>
                    <td>{m?.p99Ms ?? 0}ms</td>
                    <td><span className={`tag ${badge}`}>{svc.status}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {sim.dbLocks.length > 0 && (
          <div className="tool-box">
            <div className="tool-box-head">
              <strong>Blocking Postgres Lock</strong>
              <span className="tag tag-red">PID {sim.dbLocks[0].pid}</span>
            </div>
            <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 11.5, color: 'var(--ink-soft)' }}>
              {sim.dbLocks[0].query}
            </span>
          </div>
        )}

        {sim.actions.length > 0 && (
          <div className="tool-box">
            <div className="tool-box-head">
              <strong>{sim.actions[sim.actions.length - 1].tool}</strong>
              <span className={`tag ${sim.actions[sim.actions.length - 1].outcome === 'applied' ? 'tag-green' : 'tag-red'}`}>
                {sim.actions[sim.actions.length - 1].outcome}
              </span>
            </div>
            <span style={{ color: 'var(--ink-soft)' }}>{sim.actions[sim.actions.length - 1].summary}</span>
          </div>
        )}
      </div>
    </section>
  );
}
