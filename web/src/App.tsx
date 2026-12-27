import { useCallback, useEffect, useState } from 'react';
import {
  isOnboardingComplete,
  LEGACY_TAB_SESSION_KEY,
  loadOrCreateSession,
  markEnteredApp,
  markOnboardingComplete,
  saveStoredSession,
  shouldShowLanding,
} from './ai/deviceState.ts';
import { EvalStudio } from './components/EvalStudio.tsx';
import { HeaderBar } from './components/HeaderBar.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { Onboarding } from './components/Onboarding.tsx';
import { TelemetryPanel } from './components/TelemetryPanel.tsx';
import { WarRoomChat } from './components/WarRoomChat.tsx';
import type { PostmortemScore, ScenarioId, ScenarioSummary, SimStateResponse, SimulationState } from './types.ts';

function newSessionId(): string {
  return `wr-${crypto.randomUUID().slice(0, 12)}`;
}

function hasLegacyTabSession(): boolean {
  try {
    return Boolean(window.sessionStorage.getItem(LEGACY_TAB_SESSION_KEY));
  } catch {
    return false;
  }
}

function initialRoute(): 'landing' | 'app' {
  if (typeof window === 'undefined') {
    return 'app';
  }
  return shouldShowLanding({
    pathname: window.location.pathname,
    legacySession: hasLegacyTabSession(),
  })
    ? 'landing'
    : 'app';
}

export function App() {
  const [route] = useState<'landing' | 'app'>(() => initialRoute());

  if (route === 'landing') {
    return <LandingPage onEnter={markEnteredApp} />;
  }

  return <FaultLineApp />;
}

function FaultLineApp() {
  const [initialSession] = useState(() => loadOrCreateSession());
  const [mode, setMode] = useState<'war-room' | 'eval'>('war-room');
  const [sessionId, setSessionId] = useState<string>(initialSession.sessionId);
  const [scenarioId, setScenarioId] = useState<ScenarioId>(initialSession.scenarioId);
  const [scenarios, setScenarios] = useState<ScenarioSummary[]>([]);
  const [sim, setSim] = useState<SimulationState | null>(null);
  const [postmortem, setPostmortem] = useState<PostmortemScore | null>(null);
  const [verificationCode, setVerificationCode] = useState<string>('');
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => !isOnboardingComplete());
  const [incidentOpen, setIncidentOpen] = useState(false);

  const finishOnboarding = useCallback(() => {
    markOnboardingComplete();
    setShowOnboarding(false);
  }, []);

  useEffect(() => {
    markEnteredApp();
  }, []);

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
    saveStoredSession({ sessionId, scenarioId });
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

  useEffect(() => {
    if (!incidentOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIncidentOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [incidentOpen]);

  const switchScenario = async (nextScenario: ScenarioId) => {
    const nextSid = newSessionId();
    setScenarioId(nextScenario);
    setSessionId(nextSid);
    saveStoredSession({ sessionId: nextSid, scenarioId: nextScenario });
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

  const telemetryProps = {
    sim,
    scenarioId,
    scenarios,
    onSelectScenario: (id: ScenarioId) => void switchScenario(id),
    onReset: () => void switchScenario(scenarioId),
    onInjectLog: injectLogPayload,
  };

  return (
    <div className="app-shell">
      <HeaderBar
        mode={mode}
        onModeChange={setMode}
        incidentStatus={sim?.status ?? 'active'}
        onShowGuide={() => setShowOnboarding(true)}
      />

      {mode === 'war-room' ? (
        <>
          <div className="workbench-wrap">
            <main className="workbench frame">
              <TelemetryPanel {...telemetryProps} />
              <WarRoomChat
                sessionId={sessionId}
                scenarioId={scenarioId}
                postmortem={postmortem}
                verificationCode={verificationCode}
                incidentStatus={sim?.status ?? 'active'}
                onOpenIncident={() => setIncidentOpen(true)}
                onStateChanged={() => void fetchState(sessionId, scenarioId)}
              />
            </main>
          </div>

          {incidentOpen && (
            <div className="sheet-backdrop" onClick={() => setIncidentOpen(false)}>
              <div
                className="incident-sheet"
                role="dialog"
                aria-modal="true"
                aria-label="Incident telemetry"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="sheet-grab" aria-hidden="true" />
                <TelemetryPanel {...telemetryProps} onClose={() => setIncidentOpen(false)} />
              </div>
            </div>
          )}
        </>
      ) : (
        <EvalStudio />
      )}

      {showOnboarding && <Onboarding onDone={finishOnboarding} />}
    </div>
  );
}
