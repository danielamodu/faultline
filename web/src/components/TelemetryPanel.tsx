import type { MetricPoint, SimulationState } from '../types.ts';

interface TelemetryPanelProps {
  sim: SimulationState | null;
}

function SparkChart({
  points,
  accessor,
  color,
  unit,
}: {
  points: MetricPoint[];
  accessor: (p: MetricPoint) => number;
  color: string;
  unit: string;
}) {
  const values = points.map(accessor);
  const maxVal = Math.max(...values, 1);
  const width = 280;
  const height = 84;
  const padX = 6;
  const padY = 8;
  const stepX = points.length > 1 ? (width - padX * 2) / (points.length - 1) : 0;

  const coords = values.map((v, i) => {
    const x = padX + i * stepX;
    const y = height - padY - (v / maxVal) * (height - padY * 2);
    return { x, y };
  });

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPoints = coords.length > 0
    ? `${coords[0].x.toFixed(1)},${height - padY} ${linePoints} ${coords[coords.length - 1].x.toFixed(1)},${height - padY}`
    : '';
  const latest = values[values.length - 1] ?? 0;

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="84" role="img" aria-label="Metric trend">
        <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="#d3deed" strokeDasharray="2 3" />
        <line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="#d3deed" strokeDasharray="2 3" />
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#c5d3e8" />
        {areaPoints && <polygon points={areaPoints} fill={color} fillOpacity="0.1" />}
        <polyline
          fill="none"
          stroke={color}
          strokeWidth="2.2"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={linePoints}
        />
        {coords.map((c, i) => (
          <circle
            key={i}
            cx={c.x}
            cy={c.y}
            r={i === coords.length - 1 ? 3.8 : 2.2}
            fill={i === coords.length - 1 ? color : '#ffffff'}
            stroke={color}
            strokeWidth="1.6"
          />
        ))}
      </svg>
      <div className="chart-axis">
        <span>{points[0]?.timestamp ?? ''}</span>
        <span>peak {maxVal}{unit} · now {latest}{unit}</span>
        <span>{points[points.length - 1]?.timestamp ?? ''}</span>
      </div>
    </div>
  );
}

export function TelemetryPanel({ sim }: TelemetryPanelProps) {
  if (!sim) {
    return (
      <section className="pane">
        <div className="pane-head">
          <span className="pane-eyebrow">01 / Cluster Telemetry</span>
        </div>
        <div className="pane-body">Loading simulation telemetry...</div>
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
        <span className="pane-eyebrow">01 / Cluster Telemetry</span>
        <span className={`tag ${isHealthy ? 'tag-green' : sim.status === 'mitigated' ? 'tag-amber' : 'tag-accent'}`}>
          {isHealthy ? 'RECOVERED' : sim.status === 'mitigated' ? 'MITIGATED' : `${sim.severity} ACTIVE`}
        </span>
      </div>

      <div className="pane-body">
        <div className={`incident-strip ${sim.status}`}>
          <h1 className="incident-title">{sim.title}</h1>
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
            <SparkChart points={checkout.metrics} accessor={(p) => p.p99Ms} color={chartColor} unit="ms" />
          </div>

          <div className="chart-cell">
            <div className="chart-head">
              <span className="chart-label">5xx Error Rate</span>
              <span className="chart-value" style={{ color: chartColor }}>
                {latestCheckout?.errorRatePct ?? 0}%
              </span>
            </div>
            <SparkChart points={checkout.metrics} accessor={(p) => p.errorRatePct} color={chartColor} unit="%" />
          </div>
        </div>

        <div className="table-wrap">
          <table className="service-table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Version</th>
                <th>State</th>
                <th>P99</th>
                <th>5xx</th>
                <th>Pool</th>
              </tr>
            </thead>
            <tbody>
              {Object.values(sim.services).map((svc) => {
                const m = svc.metrics[svc.metrics.length - 1];
                const badge = svc.status === 'healthy' ? 'tag-green' : svc.status === 'degraded' ? 'tag-amber' : 'tag-red';
                return (
                  <tr key={svc.name}>
                    <td>{svc.name}</td>
                    <td>{svc.version}</td>
                    <td><span className={`tag ${badge}`}>{svc.status}</span></td>
                    <td>{m?.p99Ms ?? 0}ms</td>
                    <td>{m?.errorRatePct ?? 0}%</td>
                    <td>{m?.activeConnections ?? 0}/{svc.poolLimit}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {sim.dbLocks.length > 0 && (
          <div className="tool-box">
            <div className="tool-box-head">
              <strong>Postgres Blocking Locks ({sim.dbLocks.length})</strong>
              <span className="tag tag-red">LOCKED</span>
            </div>
            {sim.dbLocks.map((lock) => (
              <div key={lock.pid} style={{ fontFamily: 'var(--ff-mono)', fontSize: 11.5, color: 'var(--ink-soft)' }}>
                PID {lock.pid} [{lock.lockMode}] on <strong>{lock.table}</strong> ({lock.durationSec}s) — {lock.query}
              </div>
            ))}
          </div>
        )}

        {sim.actions.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="chart-label">Applied Remediations</span>
            {sim.actions.map((action) => (
              <div key={action.id} className="tool-box">
                <div className="tool-box-head">
                  <strong>{action.tool}</strong>
                  <span className={`tag ${action.outcome === 'applied' ? 'tag-green' : action.outcome === 'rejected' ? 'tag-red' : 'tag-amber'}`}>
                    {action.outcome}
                  </span>
                </div>
                <span style={{ color: 'var(--ink-soft)' }}>{action.summary}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
