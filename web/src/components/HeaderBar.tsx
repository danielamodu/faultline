import { answeringState } from '@tensorpass/aiconnect';
import { ConnectButton, useAiConnect } from '@tensorpass/aiconnect-react';
import type { IncidentStatus } from '../types.ts';

interface HeaderBarProps {
  mode: 'war-room' | 'eval';
  onModeChange: (mode: 'war-room' | 'eval') => void;
  incidentStatus: IncidentStatus;
}

export function HeaderBar({ mode, onModeChange, incidentStatus }: HeaderBarProps) {
  const { state } = useAiConnect();
  const active = answeringState(state);
  const providerLabel = active
    ? `${active.providerName}${active.model ? ` · ${active.model}` : ''}`
    : 'No AI connected';

  return (
    <div className="topbar-wrap">
      <header className="topbar frame">
        <div className="brand-group">
          <span className={`brand-square ${incidentStatus === 'recovered' ? 'recovered' : ''}`}>F</span>
          <span className="brand-name">FaultLine</span>
          <span className="brand-eyebrow">AI Connect / Streaming MCP</span>
        </div>

        <nav className="mode-nav" aria-label="Workspace mode">
          <button
            type="button"
            className={`mode-tab ${mode === 'war-room' ? 'active' : ''}`}
            onClick={() => onModeChange('war-room')}
          >
            Live War Room
          </button>
          <button
            type="button"
            className={`mode-tab ${mode === 'eval' ? 'active' : ''}`}
            onClick={() => onModeChange('eval')}
          >
            Eval &amp; Guard Suite
          </button>
        </nav>

        <div className="header-right">
          <span className="conn-status">
            <span className={`status-dot ${active ? 'online' : ''}`} />
            {providerLabel}
          </span>
          <div className="connect-slot">
            <ConnectButton />
          </div>
        </div>
      </header>
    </div>
  );
}
