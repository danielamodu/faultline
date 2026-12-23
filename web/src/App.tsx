import { useCallback, useEffect, useState } from 'react';
import { loadOrCreateTabSession, saveTabSession } from './ai/client.ts';
import { EvalStudio } from './components/EvalStudio.tsx';
import { HeaderBar } from './components/HeaderBar.tsx';
import { TelemetryPanel } from './components/TelemetryPanel.tsx';
import { WarRoomChat } from './components/WarRoomChat.tsx';
import type { PostmortemScore, ScenarioId, ScenarioSummary, SimStateResponse, SimulationState } from './types.ts';

function newSessionId(): string {
  return `wr-${crypto.randomUUID().slice(0, 12)}`;
}

export function App() {
  const [initialTab] = useState(() => loadOrCreateTabSession());
  const [mode, setMode] = useState<'war-room' | 'eval'>('war-room');
  const [sessionId, setSessionId] = useState<string>(initialTab.sessionId);
  const [scenarioId, setScenarioId] = useState<ScenarioId>(initialTab.scenarioId);
  const [scenarios, setScenarios] = useState<ScenarioSummary[]>([]);
  const [sim, setSim] = useState<SimulationState | null>(null);
  const [postmortem, setPostmortem] = useState<PostmortemScore | null>(null);
  const [verificationCode, setVerificationCode] = useState<string>('');

  const fetchState = useCallback(async (sid: string, sc: ScenarioId) => {
    const res = await fetch(`/api/sim/state?session=${encodeURIComponent(sid)}&scenario=${encodeURIComponent(sc)}`);
    if (!res.ok) {
      return;
    }
    const data = (await res.json()) as SimStateResponse;
    setSim(data.state);
    setPostmortem(data.postmortem);
    if (data.verificationCode) {
      setVerificationCode(data.verificationCode);
    }
  }, []);

  useEffect(() => {
    void fetch('/api/sim/scenarios')
      .then((r) => r.json())
      .then((data: { scenarios: ScenarioSummary[] }) => setScenarios(data.scenarios))
      .catch(() => {});
  }, []);

  useEffect(() => {
    saveTabSession(sessionId, scenarioId);
    void fetchState(sessionId, scenarioId);
  }, [sessionId, scenarioId, fetchState]);

  useEffect(() => {
    if (mode !== 'war-room' || sim?.status === 'recovered') {
      return;
    }
    const timer = window.setInterval(() => {
      void fetchState(sessionId, scenarioId);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [mode, sessionId, scenarioId, sim?.status, fetchState]);

  const switchScenario = async (nextScenario: ScenarioId) => {
    const nextSid = newSessionId();
    setScenarioId(nextScenario);
    setSessionId(nextSid);
    saveTabSession(nextSid, nextScenario);
    const res = await fetch('/api/sim/reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: nextSid, scenarioId: nextScenario }),
    });
    if (res.ok) {
      const data = (await res.json()) as SimStateResponse;
      setSim(data.state);
      setPostmortem(data.postmortem);
      if (data.verificationCode) {
        setVerificationCode(data.verificationCode);
      }
    }
  };

  const injectLogPayload = async (payload: string): Promise<{ ok: boolean; error?: string }> => {
    const res = await fetch('/api/sim/inject-log', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, payload }),
    });
    const data = (await res.json().catch(() => ({}))) as SimStateResponse & { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error ?? 'Failed to inject log payload.' };
    }
    setSim(data.state);
    setPostmortem(data.postmortem);
    if (data.verificationCode) {
      setVerificationCode(data.verificationCode);
    }
    return { ok: true };
  };

  return (
    <div className="app-shell">
      <HeaderBar
        mode={mode}
        onModeChange={setMode}
        incidentStatus={sim?.status ?? 'active'}
      />

      {mode === 'war-room' ? (
        <div className="workbench-wrap">
          <main className="workbench frame">
            <TelemetryPanel
              sim={sim}
              scenarioId={scenarioId}
              scenarios={scenarios}
              onSelectScenario={(id) => void switchScenario(id)}
              onReset={() => void switchScenario(scenarioId)}
              onInjectLog={injectLogPayload}
            />
            <WarRoomChat
              sessionId={sessionId}
              scenarioId={scenarioId}
              postmortem={postmortem}
              verificationCode={verificationCode}
              onStateChanged={() => void fetchState(sessionId, scenarioId)}
            />
          </main>
        </div>
      ) : (
        <EvalStudio />
      )}
    </div>
  );
}
