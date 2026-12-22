import { ConnectButton, useAiConnect } from '@tensorpass/aiconnect-react';
import type { IncidentStatus } from '../types.ts';

interface HeaderBarProps {
  mode: 'war-room' | 'eval';
  onModeChange: (mode: 'war-room' | 'eval') => void;
  incidentStatus: IncidentStatus;
}

export function HeaderBar({ mode, onModeChange, incidentStatus }: HeaderBarProps) {
  const { state } = useAiConnect();
  const isConnected = state.status === 'connected';
  const providerLabel = isConnected
    ? `${state.providerName}${state.model ? ` · ${state.model}` : ''}`
    : 'Not connected';

  return (
    <header className="topbar">
      <div className="brand-group">
        <div className="brand-mark">
          <span className={`brand-dot ${incidentStatus === 'recovered' ? 'recovered' : ''}`} />
          <span>FaultLine</span>
        </div>
        <span className="brand-sub">AI Connect + Streaming MCP</span>
      </div>

      <nav className="mode-tabs" aria-label="Workspace mode">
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
        <span className={`conn-pill ${isConnected ? 'connected' : ''}`}>{providerLabel}</span>
        <ConnectButton />
      </div>
    </header>
  );
}
