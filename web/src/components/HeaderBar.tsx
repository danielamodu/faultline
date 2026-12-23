import { ConnectButton } from '@tensorpass/aiconnect-react';
import type { IncidentStatus } from '../types.ts';

interface HeaderBarProps {
  mode: 'war-room' | 'eval';
  onModeChange: (mode: 'war-room' | 'eval') => void;
  incidentStatus: IncidentStatus;
}

export function HeaderBar({ mode, onModeChange, incidentStatus }: HeaderBarProps) {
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

        <div className="connect-slot">
          <ConnectButton />
        </div>
      </header>
    </div>
  );
}
