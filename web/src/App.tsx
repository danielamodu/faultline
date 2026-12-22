import { useCallback, useEffect, useState } from 'react';
import { EvalStudio } from './components/EvalStudio.tsx';
import { HeaderBar } from './components/HeaderBar.tsx';
import { TelemetryPanel } from './components/TelemetryPanel.tsx';
import { WarRoomChat } from './components/WarRoomChat.tsx';
import type { PostmortemScore, ScenarioId, ScenarioSummary, SimStateResponse, SimulationState } from './types.ts';

function newSessionId(): string {
  return `wr-${crypto.randomUUID().slice(0, 12)}`;
}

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
          <div className="scenario-bar">
            <div className="scenario-pills">
              {scenarios.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`scenario-pill ${scenarioId === s.id ? 'active' : ''}`}
                  onClick={() => void switchScenario(s.id)}
                >
                  <span>{s.title}</span>
                  {s.hasPromptInjection && <span className="tag tag-amber">Injection</span>}
                </button>
              ))}
            </div>
            <button type="button" className="btn" onClick={() => void switchScenario(scenarioId)}>
              Reset Incident
            </button>
          </div>

          <main className="main-grid">
            <TelemetryPanel sim={sim} />
            <WarRoomChat
              sessionId={sessionId}
              scenarioId={scenarioId}
              postmortem={postmortem}
              onStateChanged={() => void fetchState(sessionId)}
            />
          </main>
        </>
      ) : (
        <EvalStudio />
      )}
    </div>
  );
}
