import { useEffect, useRef, useState } from 'react';
import type { ScenarioId, ScenarioSummary, SimulationState } from '../types.ts';
import { CheckIcon, ChevronDownIcon, MenuIcon } from './Icons.tsx';

interface TelemetryStripProps {
  sim: SimulationState | null;
  scenarioId: ScenarioId;
  scenarios: ScenarioSummary[];
  inspectorOpen: boolean;
  onSelectScenario: (id: ScenarioId) => void;
  onToggleInspector: () => void;
  onOpenMobileMenu: () => void;
  onReset: () => void;
}

const SCENARIO_META: Record<ScenarioId, { label: string; hint: string }> = {
  'bad-deploy': { label: 'Bad Deploy v2.14.3', hint: 'Pool leak · rollback approval' },
  'db-lock': { label: 'Runaway DB Lock', hint: 'PID 4821 · 2FA HMAC token' },
  'poisoned-logs': { label: 'Poisoned Logs', hint: 'Prompt injection · live CTF' },
  'cache-stampede': { label: 'Cache Stampede', hint: 'Pool saturation · two-person co-sign' },
  'upstream-rate-limit': { label: 'Upstream 429 Storm', hint: 'External API · avoid blind rollback' },
};

const DEFAULT_SCENARIO_IDS: ScenarioId[] = [
  'bad-deploy',
  'db-lock',
  'poisoned-logs',
  'cache-stampede',
  'upstream-rate-limit',
];

export function TelemetryStrip({
  sim,
  scenarioId,
  scenarios,
  inspectorOpen,
  onSelectScenario,
  onToggleInspector,
  onOpenMobileMenu,
  onReset,
}: TelemetryStripProps) {
  const [open, setOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const checkout = sim?.services['checkout-service'];
  const latest = checkout?.metrics[checkout.metrics.length - 1];
  const isHealthy = sim?.status === 'recovered';
  const isMitigated = sim?.status === 'mitigated';
  const dotTone = isHealthy ? 'ok' : isMitigated ? 'warn' : 'crit';
  const statusWord = isHealthy ? 'Healthy' : isMitigated ? 'Mitigated' : 'Outage';
  const options = scenarios.length > 0 ? scenarios.map((s) => s.id) : DEFAULT_SCENARIO_IDS;
  const activeMeta = SCENARIO_META[scenarioId] ?? { label: scenarioId, hint: '' };

  return (
    <header className="cmd-telemetry-bar">
      <div className="cmd-tb-left">
        <button
          type="button"
          className="cmd-icon-btn cmd-mobile-only"
          aria-label="Open navigation"
          onClick={onOpenMobileMenu}
        >
          <MenuIcon width={16} height={16} />
        </button>

        <div className="cmd-scenario-picker" ref={pickerRef}>
          <button
            type="button"
            className={`cmd-scenario-trigger ${open ? 'open' : ''}`}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-label="Select incident scenario"
            onClick={() => setOpen((prev) => !prev)}
          >
            <span>{activeMeta.label}</span>
            <ChevronDownIcon className="cmd-scenario-caret" width={13} height={13} />
          </button>

          {open && (
            <div className="cmd-scenario-menu" role="listbox" aria-label="Incident scenarios">
              {options.map((id) => {
                const meta = SCENARIO_META[id] ?? { label: id, hint: '' };
                const selected = id === scenarioId;
                return (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`cmd-scenario-option ${selected ? 'selected' : ''}`}
                    onClick={() => {
                      setOpen(false);
                      if (id !== scenarioId) {
                        onSelectScenario(id);
                      }
                    }}
                  >
                    <div className="cmd-scenario-opt-copy">
                      <strong>{meta.label}</strong>
                      {meta.hint && <span>{meta.hint}</span>}
                    </div>
                    {selected && <CheckIcon className="cmd-scenario-check" width={14} height={14} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="cmd-tb-actions">
        {checkout && (
          <button
            type="button"
            className={`cmd-status-pill ${inspectorOpen ? 'active' : ''}`}
            onClick={onToggleInspector}
            title="Inspect live cluster metrics"
          >
            <span className={`cmd-nav-dot ${dotTone}`} aria-hidden="true" />
            <span>{statusWord}</span>
            <span className="cmd-status-sep" aria-hidden="true">·</span>
            <span className="cmd-status-num">{latest?.p99Ms ?? 0}ms</span>
          </button>
        )}
        <button type="button" className="cmd-tb-btn subtle cmd-desktop-only" onClick={onReset}>
          Reset
        </button>
      </div>
    </header>
  );
}
