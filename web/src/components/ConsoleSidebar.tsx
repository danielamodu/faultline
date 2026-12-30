import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { BrandMark, useAiConnect } from '@tensorpass/aiconnect-react';
import { deleteChat, formatChatTime, SCENARIO_LABELS } from '../ai/chatHistory.ts';
import type { SavedChat } from '../ai/chatHistory.ts';
import type { IncidentStatus, ScenarioId, ScenarioSummary } from '../types.ts';
import { ChevronDownIcon, CloseIcon, HelpIcon, PlusIcon, TrashIcon } from './Icons.tsx';

interface ConsoleSidebarProps {
  mode: 'war-room' | 'eval';
  scenarioId: ScenarioId;
  scenarios: ScenarioSummary[];
  incidentStatus: IncidentStatus;
  activeSessionId: string;
  savedChats: SavedChat[];
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectScenario: (id: ScenarioId) => void;
  onSelectEval: () => void;
  onStartNewChat: () => void;
  onOpenSavedChat: (chat: SavedChat) => void;
  onHistoryChanged: () => void;
  onShowGuide: () => void;
  onGoHome: () => void;
}

const SCENARIO_SHORT: Record<ScenarioId, string> = {
  'bad-deploy': 'Bad Deploy',
  'db-lock': 'DB Lock · 2FA',
  'poisoned-logs': 'Poisoned Logs',
};

const DEFAULT_SCENARIOS: Array<{ id: ScenarioId; title: string }> = [
  { id: 'bad-deploy', title: 'Bad Deploy' },
  { id: 'db-lock', title: 'DB Lock · 2FA' },
  { id: 'poisoned-logs', title: 'Poisoned Logs' },
];

export function ConsoleSidebar({
  mode,
  scenarioId,
  scenarios,
  incidentStatus,
  activeSessionId,
  savedChats,
  mobileOpen,
  onCloseMobile,
  onSelectScenario,
  onSelectEval,
  onStartNewChat,
  onOpenSavedChat,
  onHistoryChanged,
  onShowGuide,
  onGoHome,
}: ConsoleSidebarProps) {
  const { client, state, openPicker } = useAiConnect();
  const connectedAccount = state.status === 'connected' ? state : null;
  const freeSession = state.status === 'noWallet' && state.free?.session ? state.free : null;
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      await Promise.allSettled([client.disconnect(), client.signOut()]);
    } finally {
      setBusy(false);
      setMenuOpen(false);
    }
  };

  const handleHomeClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onGoHome();
  };

  const scenarioItems = scenarios.length > 0
    ? scenarios.map((s) => ({ id: s.id, title: SCENARIO_SHORT[s.id] ?? s.title }))
    : DEFAULT_SCENARIOS;

  return (
    <>
      {mobileOpen && <div className="cmd-mobile-backdrop" onClick={onCloseMobile} aria-hidden="true" />}

      <aside className={`cmd-sidebar ${mobileOpen ? 'open' : ''}`} aria-label="Console navigation">
        <div className="cmd-sidebar-top">
          <a href="/" className="cmd-brand" aria-label="FaultLine home" onClick={handleHomeClick}>
            <svg width="20" height="20" viewBox="162 162 1676 1676" fill="none" aria-hidden="true">
              <path d="M1255 344 L1758 1203 L1230 1203 L966 1655 L488 1655 Z" fill="#60A5FA" />
              <path d="M483 790 L873 790 L631 1203 L242 1203 Z" fill="#3A4FD1" />
            </svg>
            <span>FaultLine</span>
          </a>

          <div className="cmd-sidebar-top-actions">
            <button
              type="button"
              className="cmd-icon-btn"
              title="New incident chat"
              aria-label="New incident chat"
              onClick={() => {
                onStartNewChat();
                onCloseMobile();
              }}
            >
              <PlusIcon width={15} height={15} />
            </button>
            <button
              type="button"
              className="cmd-icon-btn cmd-mobile-only"
              title="Close navigation"
              aria-label="Close navigation"
              onClick={onCloseMobile}
            >
              <CloseIcon width={15} height={15} />
            </button>
          </div>
        </div>

        <div className="cmd-sidebar-scroll">
          <div className="cmd-nav-group">
            <div className="cmd-nav-label">Incidents</div>
            {scenarioItems.map((item) => {
              const isActive = mode === 'war-room' && scenarioId === item.id;
              const dotClass = isActive
                ? incidentStatus === 'recovered'
                  ? 'ok'
                  : incidentStatus === 'mitigated'
                    ? 'warn'
                    : 'crit'
                : 'idle';
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`cmd-nav-item ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    onSelectScenario(item.id);
                    onCloseMobile();
                  }}
                >
                  <span className={`cmd-nav-dot ${dotClass}`} aria-hidden="true" />
                  <span className="cmd-nav-text">{item.title}</span>
                </button>
              );
            })}
          </div>

          <div className="cmd-nav-group">
            <div className="cmd-nav-label">Benchmarks</div>
            <button
              type="button"
              className={`cmd-nav-item ${mode === 'eval' ? 'active' : ''}`}
              onClick={() => {
                onSelectEval();
                onCloseMobile();
              }}
            >
              <span className={`cmd-nav-dot ${mode === 'eval' ? 'blue' : 'idle'}`} aria-hidden="true" />
              <span className="cmd-nav-text">Eval Studio</span>
              <span className="cmd-nav-meta">6 cases</span>
            </button>
          </div>

          <div className="cmd-nav-group cmd-sessions-group">
            <div className="cmd-nav-label">
              <span>Recent Sessions</span>
              {savedChats.length > 0 && <span className="cmd-nav-count">{savedChats.length}</span>}
            </div>

            {savedChats.length === 0 ? (
              <p className="cmd-empty-sessions">Completed chats save here on this device.</p>
            ) : (
              <div className="cmd-session-list">
                {savedChats.slice(0, 12).map((chat) => {
                  const isCurrent = mode === 'war-room' && chat.sessionId === activeSessionId;
                  return (
                    <div key={chat.sessionId} className={`cmd-session-row ${isCurrent ? 'active' : ''}`}>
                      <button
                        type="button"
                        className="cmd-session-open"
                        onClick={() => {
                          onOpenSavedChat(chat);
                          onCloseMobile();
                        }}
                      >
                        <span className="cmd-session-title">{chat.title}</span>
                        <span className="cmd-session-meta">
                          {SCENARIO_LABELS[chat.scenarioId]} · {formatChatTime(chat.updatedAt)}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="cmd-session-del"
                        aria-label={`Delete session ${chat.title}`}
                        title="Delete session"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteChat(chat.sessionId);
                          onHistoryChanged();
                        }}
                      >
                        <TrashIcon width={13} height={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="cmd-sidebar-foot">
          <button
            type="button"
            className="cmd-foot-guide"
            onClick={() => {
              onShowGuide();
              onCloseMobile();
            }}
          >
            <HelpIcon width={14} height={14} />
            <span>Quick guide</span>
          </button>

          <div className="cmd-account-wrap" ref={menuRef}>
            {connectedAccount ? (
              <>
                <button
                  type="button"
                  className="cmd-account-btn"
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  onClick={() => setMenuOpen((open) => !open)}
                >
                  <span className="account-dot" />
                  <span className="cmd-account-name">{connectedAccount.providerName}</span>
                  <ChevronDownIcon width={12} height={12} />
                </button>

                {menuOpen && (
                  <div className="cmd-account-menu" role="menu">
                    <div className="account-dropdown-meta">
                      <strong>{connectedAccount.providerName}</strong>
                      {connectedAccount.model && <span>{connectedAccount.model}</span>}
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      className="account-dropdown-item"
                      onClick={() => {
                        setMenuOpen(false);
                        openPicker();
                      }}
                    >
                      Switch AI account
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="account-dropdown-item danger"
                      disabled={busy}
                      onClick={() => void handleDisconnect()}
                    >
                      {busy ? 'Disconnecting...' : 'Disconnect'}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="cmd-connect-stack">
                {freeSession && (
                  <div className="cmd-free-hint">
                    <span className="cmd-free-dot" aria-hidden="true" />
                    <span>
                      {freeSession.left !== null
                        ? `${freeSession.left} free answer${freeSession.left === 1 ? '' : 's'} left`
                        : 'Free answers active'}
                    </span>
                  </div>
                )}
                <button type="button" className="btn btn-sm btn-primary cmd-connect-full" onClick={openPicker}>
                  <BrandMark className="connect-brand-mark" />
                  <span>Connect AI</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
