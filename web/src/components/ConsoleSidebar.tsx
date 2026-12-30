import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { BrandMark, useAiConnect } from '@tensorpass/aiconnect-react';
import { deleteChat, formatChatTime, SCENARIO_LABELS } from '../ai/chatHistory.ts';
import type { SavedChat } from '../ai/chatHistory.ts';
import type { IncidentStatus } from '../types.ts';
import { CheckIcon, ChevronDownIcon, CloseIcon, HelpIcon, PlusIcon, ToolsIcon, TrashIcon } from './Icons.tsx';

interface ConsoleSidebarProps {
  mode: 'war-room' | 'eval';
  inspectorOpen: boolean;
  toolsOpen: boolean;
  incidentStatus: IncidentStatus;
  activeSessionId: string;
  savedChats: SavedChat[];
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectWarRoom: () => void;
  onToggleCluster: () => void;
  onToggleTools: () => void;
  onSelectEval: () => void;
  onStartNewChat: () => void;
  onOpenSavedChat: (chat: SavedChat) => void;
  onHistoryChanged: () => void;
  onShowGuide: () => void;
  onGoHome: () => void;
}

export function ConsoleSidebar({
  mode,
  inspectorOpen,
  toolsOpen,
  incidentStatus,
  activeSessionId,
  savedChats,
  mobileOpen,
  onCloseMobile,
  onSelectWarRoom,
  onToggleCluster,
  onToggleTools,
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
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleChats = normalizedQuery
    ? savedChats.filter(
        (chat) =>
          chat.title.toLowerCase().includes(normalizedQuery) ||
          SCENARIO_LABELS[chat.scenarioId].toLowerCase().includes(normalizedQuery),
      )
    : savedChats;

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

  const handleCopyMcp = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/api/mcp`);
      setCopiedMcp(true);
      window.setTimeout(() => setCopiedMcp(false), 1800);
    } catch {
      // Ignore clipboard failures.
    }
  };

  const handleHomeClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onGoHome();
  };

  const isChatActive = mode === 'war-room' && !toolsOpen && !inspectorOpen;
  const dotTone = incidentStatus === 'recovered' ? 'ok' : incidentStatus === 'mitigated' ? 'warn' : 'crit';

  return (
    <>
      {mobileOpen && <div className="cmd-mobile-backdrop" onClick={onCloseMobile} aria-hidden="true" />}

      <aside className={`cmd-sidebar ${mobileOpen ? 'open' : ''}`} aria-label="Console navigation">
        <div className="cmd-sidebar-top">
          <a href="/" className="cmd-brand" aria-label="FaultLine home" onClick={handleHomeClick}>
            <svg width="19" height="19" viewBox="162 162 1676 1676" fill="none" aria-hidden="true">
              <path d="M1255 344 L1758 1203 L1230 1203 L966 1655 L488 1655 Z" fill="#60A5FA" />
              <path d="M483 790 L873 790 L631 1203 L242 1203 Z" fill="#3A4FD1" />
            </svg>
            <span>FaultLine</span>
          </a>

          <button
            type="button"
            className="cmd-icon-btn cmd-mobile-only"
            title="Close navigation"
            aria-label="Close navigation"
            onClick={onCloseMobile}
          >
            <CloseIcon width={14} height={14} />
          </button>
        </div>

        <div className="cmd-sidebar-scroll">
          <button
            type="button"
            className="cmd-new-chat-btn"
            onClick={() => {
              onStartNewChat();
              onCloseMobile();
            }}
          >
            <PlusIcon width={14} height={14} />
            <span>New chat</span>
          </button>

          <div className="cmd-nav-group">
            <div className="cmd-nav-label">Workspace</div>
            <button
              type="button"
              className={`cmd-nav-item ${isChatActive ? 'active' : ''}`}
              onClick={() => {
                onSelectWarRoom();
                onCloseMobile();
              }}
            >
              <svg className="cmd-nav-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              <span className="cmd-nav-text">War Room</span>
            </button>

            <button
              type="button"
              className={`cmd-nav-item ${mode === 'war-room' && inspectorOpen ? 'active' : ''}`}
              onClick={() => {
                onToggleCluster();
                onCloseMobile();
              }}
            >
              <svg className="cmd-nav-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
              </svg>
              <span className="cmd-nav-text">Cluster</span>
              <span className={`cmd-nav-dot ${dotTone}`} aria-hidden="true" />
            </button>

            <button
              type="button"
              className={`cmd-nav-item ${mode === 'war-room' && toolsOpen ? 'active' : ''}`}
              onClick={() => {
                onToggleTools();
                onCloseMobile();
              }}
            >
              <ToolsIcon className="cmd-nav-icon" width={15} height={15} />
              <span className="cmd-nav-text">MCP Tools</span>
            </button>

            <button
              type="button"
              className={`cmd-nav-item ${mode === 'eval' ? 'active' : ''}`}
              onClick={() => {
                onSelectEval();
                onCloseMobile();
              }}
            >
              <svg className="cmd-nav-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 11l3 3L22 4" />
                <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
              </svg>
              <span className="cmd-nav-text">Eval Studio</span>
            </button>
          </div>

          {savedChats.length > 0 && (
            <div className="cmd-nav-group">
              <div className="cmd-nav-label">
                <span>History</span>
                <span className="cmd-nav-count">{visibleChats.length}</span>
              </div>
              {savedChats.length >= 3 && (
                <div className="cmd-search-wrap">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <input
                    type="search"
                    className="cmd-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search chats"
                    aria-label="Search chats"
                  />
                </div>
              )}
              <div className="cmd-session-list">
                {visibleChats.length === 0 ? (
                  <p className="cmd-empty-sessions">No matching chats.</p>
                ) : (
                  visibleChats.slice(0, 12).map((chat) => {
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
                          aria-label={`Delete ${chat.title}`}
                          title="Delete"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteChat(chat.sessionId);
                            onHistoryChanged();
                          }}
                        >
                          <TrashIcon width={12} height={12} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        <div className="cmd-sidebar-foot">
          <button
            type="button"
            className="cmd-mcp-card"
            onClick={() => void handleCopyMcp()}
            title="Copy Streamable HTTP MCP endpoint"
          >
            <span className="cmd-mcp-left">
              <span className="cmd-nav-dot ok" aria-hidden="true" />
              <span className="cmd-mcp-url">/api/mcp</span>
            </span>
            <span className="cmd-mcp-action">
              {copiedMcp ? <CheckIcon width={12} height={12} /> : 'Copy'}
            </span>
          </button>

          {freeSession && !connectedAccount && (
            <div className="cmd-free-hint">
              {freeSession.left !== null
                ? `${freeSession.left} free answer${freeSession.left === 1 ? '' : 's'} left`
                : 'Free answers active'}
            </div>
          )}

          <div className="cmd-foot-row">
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
                        Switch account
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
                <button type="button" className="btn btn-sm btn-primary cmd-connect-full" onClick={openPicker}>
                  <BrandMark className="connect-brand-mark" />
                  <span>Connect AI</span>
                </button>
              )}
            </div>

            <button
              type="button"
              className="cmd-icon-btn"
              title="Quick guide"
              aria-label="Open quick guide"
              onClick={() => {
                onShowGuide();
                onCloseMobile();
              }}
            >
              <HelpIcon width={14} height={14} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
