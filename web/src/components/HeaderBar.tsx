import { useEffect, useRef, useState } from 'react';
import { answeringState } from '@tensorpass/aiconnect';
import { BrandMark, useAiConnect } from '@tensorpass/aiconnect-react';
import type { IncidentStatus } from '../types.ts';

interface HeaderBarProps {
  mode: 'war-room' | 'eval';
  onModeChange: (mode: 'war-room' | 'eval') => void;
  incidentStatus: IncidentStatus;
}

export function HeaderBar({ mode, onModeChange, incidentStatus }: HeaderBarProps) {
  const { client, state, openPicker } = useAiConnect();
  const active = answeringState(state);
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

  return (
    <div className="topbar-wrap">
      <header className="topbar frame">
        <div className="brand-group">
          <span className={`brand-square ${incidentStatus === 'recovered' ? 'recovered' : ''}`}>F</span>
          <span className="brand-name">FaultLine</span>
        </div>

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

        <div className="account-menu-wrap" ref={menuRef}>
          {active ? (
            <>
              <button
                type="button"
                className="btn btn-sm account-btn"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen((open) => !open)}
              >
                <span className="account-dot" />
                <span>{active.providerName}</span>
                <span className="account-caret" aria-hidden="true">▾</span>
              </button>

              {menuOpen && (
                <div className="account-dropdown" role="menu">
                  <div className="account-dropdown-meta">
                    <strong>{active.providerName}</strong>
                    {active.model && <span>{active.model}</span>}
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
            <button type="button" className="btn btn-sm btn-primary connect-ai-btn" onClick={openPicker}>
              <BrandMark className="connect-brand-mark" />
              <span>Connect AI</span>
            </button>
          )}
        </div>
      </header>
    </div>
  );
}
