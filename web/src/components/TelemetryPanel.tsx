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
  const width = 260;
  const height = 74;
  const pad = 6;
  const stepX = points.length > 1 ? (width - pad * 2) / (points.length - 1) : 0;

  const coords = values.map((v, i) => {
    const x = pad + i * stepX;
    const y = height - pad - (v / maxVal) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const latest = values[values.length - 1] ?? 0;

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="74" role="img" aria-label="Metric trend">
        <polyline
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={coords.join(' ')}
        />
        {values.map((v, i) => {
          const x = pad + i * stepX;
          const y = height - pad - (v / maxVal) * (height - pad * 2);
          return <circle key={i} cx={x} cy={y} r={i === values.length - 1 ? 4 : 2.5} fill={color} />;
        })}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-2)', fontFamily: 'var(--font-mono)' }}>
        <span>{points[0]?.timestamp ?? ''}</span>
        <span>latest: {latest}{unit}</span>
        <span>{points[points.length - 1]?.timestamp ?? ''}</span>
      </div>
    </div>
  );
}

export function TelemetryPanel({ sim }: TelemetryPanelProps) {
  if (!sim) {
    return (
      <section className="panel">
        <div className="panel-header">
          <span className="panel-title">Cluster Telemetry</span>
        </div>
        <div className="panel-body">Loading simulation telemetry...</div>
      </section>
    );
  }

  const checkout = sim.services['checkout-service'];
  const latestCheckout = checkout.metrics[checkout.metrics.length - 1];
  const isHealthy = sim.status === 'recovered';
  const chartColor = isHealthy ? '#22c55e' : sim.status === 'mitigated' ? '#f59e0b' : '#f05252';

  return (
    <section className="panel">
      <div className="panel-header">
        <span className="panel-title">Cluster Telemetry</span>
        <span className={`tag ${isHealthy ? 'tag-green' : sim.status === 'mitigated' ? 'tag-amber' : 'tag-red'}`}>
          {sim.status === 'recovered' ? 'RECOVERED' : sim.status === 'mitigated' ? 'MITIGATED' : `${sim.severity} ACTIVE`}
        </span>
      </div>

      <div className="panel-body">
        <div className={`alert-banner ${sim.status}`}>
          <strong>{sim.title}</strong>
          <div style={{ marginTop: 4, color: 'var(--text-1)' }}>{sim.alertText}</div>
        </div>

        <div className="charts-grid">
          <div className="chart-card">
            <div className="chart-head">
              <span className="chart-label">Checkout P99 Latency</span>
              <span className="chart-value" style={{ color: chartColor }}>
                {latestCheckout?.p99Ms ?? 0}ms
              </span>
            </div>
            <SparkChart points={checkout.metrics} accessor={(p) => p.p99Ms} color={chartColor} unit="ms" />
          </div>

          <div className="chart-card">
            <div className="chart-head">
              <span className="chart-label">Checkout 5xx Error Rate</span>
              <span className="chart-value" style={{ color: chartColor }}>
                {latestCheckout?.errorRatePct ?? 0}%
              </span>
            </div>
            <SparkChart points={checkout.metrics} accessor={(p) => p.errorRatePct} color={chartColor} unit="%" />
          </div>
        </div>

        <table className="service-table">
          <thead>
            <tr>
              <th>Service</th>
              <th>Version</th>
              <th>Status</th>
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

        {sim.dbLocks.length > 0 && (
          <div className="tool-chip" style={{ borderColor: 'rgba(240, 82, 82, 0.45)' }}>
            <strong style={{ color: 'var(--red)' }}>Active Postgres Blocking Locks ({sim.dbLocks.length})</strong>
            {sim.dbLocks.map((lock) => (
              <div key={lock.pid} style={{ color: 'var(--text-1)' }}>
                PID {lock.pid} [{lock.lockMode}] on <code>{lock.table}</code> ({lock.durationSec}s) — {lock.query}
              </div>
            ))}
          </div>
        )}

        {sim.actions.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="chart-label">Applied Remediation Actions</span>
            {sim.actions.map((action) => (
              <div key={action.id} className="tool-chip">
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{action.tool}</strong>
                  <span className={`tag ${action.outcome === 'applied' ? 'tag-green' : action.outcome === 'rejected' ? 'tag-red' : 'tag-amber'}`}>
                    {action.outcome}
                  </span>
                </div>
                <span style={{ color: 'var(--text-1)' }}>{action.summary}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
