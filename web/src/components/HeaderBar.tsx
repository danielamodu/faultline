import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { BrandMark, useAiConnect } from '@tensorpass/aiconnect-react';
import type { IncidentStatus } from '../types.ts';
import { ChevronDownIcon, HelpIcon } from './Icons.tsx';

interface HeaderBarProps {
  mode: 'war-room' | 'eval';
  onModeChange: (mode: 'war-room' | 'eval') => void;
  incidentStatus: IncidentStatus;
  onShowGuide: () => void;
  onGoHome: () => void;
}

export function HeaderBar({ mode, onModeChange, incidentStatus, onShowGuide, onGoHome }: HeaderBarProps) {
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

  const handleSwitchAccount = () => {
    setMenuOpen(false);
    openPicker();
  };

  const handleHomeClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onGoHome();
  };

  return (
    <div className="topbar-wrap">
      <header className="topbar frame">
        <a href="/" className="brand-group brand-link" aria-label="FaultLine home" onClick={handleHomeClick}>
          <span className={`brand-square ${incidentStatus === 'recovered' ? 'recovered' : ''}`}>
            <svg width="22" height="22" viewBox="162 162 1676 1676" fill="none" aria-hidden="true">
              <path d="M1255 344 L1758 1203 L1230 1203 L966 1655 L488 1655 Z" fill="#60A5FA" />
              <path d="M483 790 L873 790 L631 1203 L242 1203 Z" fill="#3A4FD1" />
            </svg>
          </span>
          <span className="brand-name">FaultLine</span>
        </a>

        <nav className="mode-nav" aria-label="View">
          <button
            type="button"
            className={`mode-tab ${mode === 'war-room' ? 'active' : ''}`}
            onClick={() => onModeChange('war-room')}
          >
            Incidents
          </button>
          <button
            type="button"
            className={`mode-tab ${mode === 'eval' ? 'active' : ''}`}
            onClick={() => onModeChange('eval')}
          >
            Evals
          </button>
        </nav>

        <div className="topbar-actions">
          <button
            type="button"
            className="soft-icon-btn"
            onClick={onShowGuide}
            aria-label="Open quick guide"
            title="Quick guide"
          >
            <HelpIcon width={16} height={16} />
          </button>

          <div className="account-menu-wrap" ref={menuRef}>
          {connectedAccount ? (
            <>
              <button
                type="button"
                className="btn btn-sm account-btn"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen((open) => !open)}
              >
                <span className="account-dot" />
                <span className="account-provider">{connectedAccount.providerName}</span>
                <span className="account-caret" aria-hidden="true"><ChevronDownIcon width={12} height={12} /></span>
              </button>

              {menuOpen && (
                <div className="account-dropdown" role="menu">
                  <div className="account-dropdown-meta">
                    <strong>{connectedAccount.providerName}</strong>
                    {connectedAccount.model && <span>{connectedAccount.model}</span>}
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className="account-dropdown-item"
                    onClick={handleSwitchAccount}
                  >
                    Switch / Add AI account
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
            <div className="header-connect-group">
              {freeSession && (
                <span className="tag tag-green free-tag" title="TensorPass free answers available before connecting an account">
                  {freeSession.left !== null ? `${freeSession.left} free` : 'Free answers'}
                </span>
              )}
              <button type="button" className="btn btn-sm btn-primary connect-ai-btn" onClick={openPicker}>
                <BrandMark className="connect-brand-mark" />
                <span>Connect AI</span>
              </button>
            </div>
          )}
          </div>
        </div>
      </header>
    </div>
  );
}
