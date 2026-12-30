import { useCallback, useEffect, useState } from 'react';
import { useAiConnect } from '@tensorpass/aiconnect-react';
import {
  isOnboardingComplete,
  LEGACY_TAB_SESSION_KEY,
  loadOrCreateSession,
  markEnteredApp,
  markOnboardingComplete,
  saveStoredSession,
  shouldShowLanding,
} from './ai/deviceState.ts';
import { listChats } from './ai/chatHistory.ts';
import type { SavedChat } from './ai/chatHistory.ts';
import {
  clearKeptConversation,
  conversationStorageKey,
  resumeAnswererFromState,
  seedSavedChatResume,
} from './ai/resumeChat.ts';
import { ConsoleSidebar } from './components/ConsoleSidebar.tsx';
import { CosignPage } from './components/CosignPage.tsx';
import { EvalStudio } from './components/EvalStudio.tsx';
import { MenuIcon } from './components/Icons.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { Onboarding } from './components/Onboarding.tsx';
import { TelemetryPanel } from './components/TelemetryPanel.tsx';
import { TelemetryStrip } from './components/TelemetryStrip.tsx';
import { WarRoomChat } from './components/WarRoomChat.tsx';
import type { PostmortemScore, ScenarioId, ScenarioSummary, SimStateResponse, SimulationState } from './types.ts';
import './console.css';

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

function cosignTicketFromPath(pathname: string): string | null {
  const match = pathname.replace(/\/+$/, '').match(/^\/cosign\/([a-zA-Z0-9_-]{4,64})$/);
  return match ? match[1] : null;
}

function initialRoute(): 'landing' | 'app' | 'cosign' {
  if (typeof window === 'undefined') {
    return 'app';
  }
  if (cosignTicketFromPath(window.location.pathname)) {
    return 'cosign';
  }
  return shouldShowLanding({
    pathname: window.location.pathname,
    legacySession: hasLegacyTabSession(),
  })
    ? 'landing'
    : 'app';
}

export function App() {
  const [route, setRoute] = useState<'landing' | 'app' | 'cosign'>(() => initialRoute());
  const [cosignId, setCosignId] = useState<string | null>(() =>
    typeof window !== 'undefined' ? cosignTicketFromPath(window.location.pathname) : null,
  );

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    if (route === 'app' && (window.location.pathname === '/' || window.location.pathname === '')) {
      window.history.replaceState(null, '', `/app${window.location.search}${window.location.hash}`);
    }
  }, [route]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const onPopState = () => {
      const normalized = window.location.pathname.replace(/\/+$/, '') || '/';
      const ticket = cosignTicketFromPath(normalized);
      if (ticket) {
        setCosignId(ticket);
        setRoute('cosign');
      } else {
        setCosignId(null);
        setRoute(normalized === '/' ? 'landing' : 'app');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleEnterApp = useCallback(() => {
    markEnteredApp();
    if (typeof window !== 'undefined' && window.location.pathname !== '/app') {
      window.history.pushState(null, '', '/app');
    }
    setRoute('app');
  }, []);

  const handleGoHome = useCallback(() => {
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.pushState(null, '', '/');
    }
    setRoute('landing');
  }, []);

  if (route === 'cosign' && cosignId) {
    return <CosignPage ticketId={cosignId} />;
  }

  if (route === 'landing') {
    return <LandingPage onEnter={handleEnterApp} />;
  }

  return <FaultLineApp onGoHome={handleGoHome} />;
}

function FaultLineApp({ onGoHome }: { onGoHome: () => void }) {
  const { state: aiState } = useAiConnect();
  const [initialSession] = useState(() => loadOrCreateSession());
  const [mode, setMode] = useState<'war-room' | 'eval'>('war-room');
  const [sessionId, setSessionId] = useState<string>(initialSession.sessionId);
  const [scenarioId, setScenarioId] = useState<ScenarioId>(initialSession.scenarioId);
  const [chatInstance, setChatInstance] = useState(0);
  const [pendingResume, setPendingResume] = useState<SavedChat | null>(() => {
    try {
      if (window.sessionStorage.getItem(conversationStorageKey())) {
        return null;
      }
    } catch {
      return null;
    }
    const existing = listChats().find(
      (chat) => chat.sessionId === initialSession.sessionId && chat.turns.length > 0,
    );
    return existing ?? null;
  });
  const [scenarios, setScenarios] = useState<ScenarioSummary[]>([]);
  const [sim, setSim] = useState<SimulationState | null>(null);
  const [postmortem, setPostmortem] = useState<PostmortemScore | null>(null);
  const [verificationCode, setVerificationCode] = useState<string>('');
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => !isOnboardingComplete());
  const [incidentOpen, setIncidentOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [savedChats, setSavedChats] = useState<SavedChat[]>(() => listChats());

  const refreshSavedChats = useCallback(() => {
    setSavedChats(listChats());
  }, []);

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
    clearKeptConversation();
    setPendingResume(null);
    setScenarioId(nextScenario);
    setSessionId(nextSid);
    saveStoredSession({ sessionId: nextSid, scenarioId: nextScenario });
    setChatInstance((current) => current + 1);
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

  const startNewChat = () => {
    const nextSid = newSessionId();
    clearKeptConversation();
    setPendingResume(null);
    setSessionId(nextSid);
    saveStoredSession({ sessionId: nextSid, scenarioId });
    setChatInstance((current) => current + 1);
    void fetchState(nextSid, scenarioId);
  };

  const openSavedChat = (chat: SavedChat) => {
    const answerer = resumeAnswererFromState(aiState);
    if (answerer && seedSavedChatResume(chat, answerer)) {
      setPendingResume(null);
    } else {
      // No AI answers the page yet (free answers exhausted / not connected).
      // Keep the transcript visible and seed it as soon as a connection appears.
      setPendingResume(chat);
    }
    setSessionId(chat.sessionId);
    setScenarioId(chat.scenarioId);
    saveStoredSession({ sessionId: chat.sessionId, scenarioId: chat.scenarioId });
    setChatInstance((current) => current + 1);
    void fetchState(chat.sessionId, chat.scenarioId);
  };

  useEffect(() => {
    if (!pendingResume) {
      return;
    }
    const answerer = resumeAnswererFromState(aiState);
    if (!answerer) {
      return;
    }
    const pending = pendingResume;
    setPendingResume(null);
    if (seedSavedChatResume(pending, answerer)) {
      setChatInstance((current) => current + 1);
    }
  }, [aiState, pendingResume]);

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
    onSelectScenario: (id: ScenarioId) => {
      setMode('war-room');
      void switchScenario(id);
    },
    onReset: () => void switchScenario(scenarioId),
    onInjectLog: injectLogPayload,
  };

  return (
    <div className="cmd-shell">
      <ConsoleSidebar
        mode={mode}
        inspectorOpen={incidentOpen}
        toolsOpen={toolsOpen}
        incidentStatus={sim?.status ?? 'active'}
        activeSessionId={sessionId}
        savedChats={savedChats}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onSelectWarRoom={() => {
          setMode('war-room');
          setToolsOpen(false);
          setIncidentOpen(false);
        }}
        onToggleCluster={() => {
          setMode('war-room');
          setIncidentOpen((open) => !open);
        }}
        onToggleTools={() => {
          setMode('war-room');
          setToolsOpen((open) => !open);
        }}
        onSelectEval={() => {
          setIncidentOpen(false);
          setToolsOpen(false);
          setMode('eval');
        }}
        onStartNewChat={() => {
          setMode('war-room');
          setToolsOpen(false);
          startNewChat();
        }}
        onOpenSavedChat={(chat) => {
          setMode('war-room');
          setToolsOpen(false);
          openSavedChat(chat);
        }}
        onHistoryChanged={refreshSavedChats}
        onShowGuide={() => setShowOnboarding(true)}
        onGoHome={onGoHome}
      />

      <div className="cmd-main">
        {mode === 'war-room' ? (
          <>
            <TelemetryStrip
              sim={sim}
              scenarioId={scenarioId}
              scenarios={scenarios}
              inspectorOpen={incidentOpen}
              onSelectScenario={(id) => {
                setToolsOpen(false);
                void switchScenario(id);
              }}
              onToggleInspector={() => setIncidentOpen((open) => !open)}
              onOpenMobileMenu={() => setMobileNavOpen(true)}
              onReset={() => {
                setToolsOpen(false);
                void switchScenario(scenarioId);
              }}
            />

            <div className="cmd-stage-body">
              <WarRoomChat
                key={`${sessionId}:${chatInstance}`}
                sessionId={sessionId}
                scenarioId={scenarioId}
                postmortem={postmortem}
                verificationCode={verificationCode}
                toolsOpen={toolsOpen}
                onCloseTools={() => setToolsOpen(false)}
                onHistoryChanged={refreshSavedChats}
                onStateChanged={() => void fetchState(sessionId, scenarioId)}
              />
            </div>

            {incidentOpen && (
              <>
                <div className="cmd-inspector-backdrop" onClick={() => setIncidentOpen(false)} aria-hidden="true" />
                <aside
                  className="cmd-inspector-drawer"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Cluster telemetry and CTF inspector"
                >
                  <TelemetryPanel {...telemetryProps} onClose={() => setIncidentOpen(false)} />
                </aside>
              </>
            )}
          </>
        ) : (
          <div className="cmd-eval-stage">
            <header className="cmd-telemetry-bar">
              <div className="cmd-tb-left">
                <button
                  type="button"
                  className="cmd-icon-btn cmd-mobile-only"
                  aria-label="Open navigation"
                  onClick={() => setMobileNavOpen(true)}
                >
                  <MenuIcon width={16} height={16} />
                </button>
                <div className="cmd-tb-title-group">
                  <strong className="cmd-tb-title">Eval Studio</strong>
                </div>
              </div>
              <div className="cmd-tb-actions">
                <button type="button" className="cmd-tb-btn subtle" onClick={() => setMode('war-room')}>
                  Back to chat
                </button>
              </div>
            </header>
            <EvalStudio />
          </div>
        )}
      </div>

      {showOnboarding && <Onboarding onDone={finishOnboarding} />}
    </div>
  );
}
