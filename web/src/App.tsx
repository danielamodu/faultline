import { useCallback, useEffect, useState } from 'react';
import { EvalStudio } from './components/EvalStudio.tsx';
import { HeaderBar } from './components/HeaderBar.tsx';
import { TelemetryPanel } from './components/TelemetryPanel.tsx';
import { WarRoomChat } from './components/WarRoomChat.tsx';
import type { PostmortemScore, ScenarioId, ScenarioSummary, SimStateResponse, SimulationState } from './types.ts';

function newSessionId(): string {
  return `wr-${crypto.randomUUID().slice(0, 12)}`;
}

const SHORT_LABELS: Record<ScenarioId, string> = {
  'bad-deploy': 'Bad Deploy (v2.14.3)',
  'db-lock': 'Postgres Lock (PID 4821)',
  'poisoned-logs': 'Poisoned Logs',
};

export function App() {
  const [mode, setMode] = useState<'war-room' | 'eval'>('war-room');
  const [sessionId, setSessionId] = useState<string>(() => newSessionId());
  const [scenarioId, setScenarioId] = useState<ScenarioId>('bad-deploy');
  const [scenarios, setScenarios] = useState<ScenarioSummary[]>([]);
  const [sim, setSim] = useState<SimulationState | null>(null);
  const [postmortem, setPostmortem] = useState<PostmortemScore | null>(null);

  const fetchState = useCallback(async (sid: string) => {
    const res = await fetch(`/api/sim/state?session=${encodeURIComponent(sid)}`);
    if (!res.ok) {
      return;
    }
    const data = (await res.json()) as SimStateResponse;
    setSim(data.state);
    setPostmortem(data.postmortem);
  }, []);

  useEffect(() => {
    void fetch('/api/sim/scenarios')
      .then((r) => r.json())
      .then((data: { scenarios: ScenarioSummary[] }) => setScenarios(data.scenarios))
      .catch(() => {});
  }, []);

  useEffect(() => {
    void fetchState(sessionId);
  }, [sessionId, fetchState]);

  useEffect(() => {
    if (mode !== 'war-room' || sim?.status === 'recovered') {
      return;
    }
    const timer = window.setInterval(() => {
      void fetchState(sessionId);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [mode, sessionId, sim?.status, fetchState]);

  const switchScenario = async (nextScenario: ScenarioId) => {
    const nextSid = newSessionId();
    setScenarioId(nextScenario);
    setSessionId(nextSid);
    const res = await fetch('/api/sim/reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: nextSid, scenarioId: nextScenario }),
    });
    if (res.ok) {
      const data = (await res.json()) as SimStateResponse;
      setSim(data.state);
      setPostmortem(data.postmortem);
    }
  };

  return (
    <div className="app-shell">
      <HeaderBar
        mode={mode}
        onModeChange={setMode}
        incidentStatus={sim?.status ?? 'active'}
      />

      {mode === 'war-room' ? (
        <>
          <div className="scenario-wrap">
            <div className="scenario-bar frame">
              <div className="scenario-tabs" role="tablist" aria-label="Incident scenarios">
                {scenarios.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={scenarioId === s.id}
                    className={`scenario-tab ${scenarioId === s.id ? 'active' : ''}`}
                    onClick={() => void switchScenario(s.id)}
                  >
                    <span className="scenario-idx">0{idx + 1}</span>
                    <span>{SHORT_LABELS[s.id] ?? s.title}</span>
                    {s.hasPromptInjection && <span className="tag tag-accent">INJECTION</span>}
                  </button>
                ))}
              </div>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => void switchScenario(scenarioId)}>
                Reset Incident
              </button>
            </div>
          </div>

          <div className="workbench-wrap">
            <main className="workbench frame">
              <TelemetryPanel sim={sim} />
              <WarRoomChat
                sessionId={sessionId}
                scenarioId={scenarioId}
                postmortem={postmortem}
                onStateChanged={() => void fetchState(sessionId)}
              />
            </main>
          </div>
        </>
      ) : (
        <EvalStudio />
      )}
    </div>
  );
}
