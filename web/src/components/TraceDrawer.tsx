import { useState } from 'react';
import type { FormEvent } from 'react';
import type { ToolActivity } from '@tensorpass/aiconnect-react';
import type { WireToolTrace } from '../ai/client.ts';
import { normalizeToolArguments } from '../ai/toolArgs.ts';
import { WRITE_TOOLS } from '../ai/policies.ts';
import { ChevronDownIcon } from './Icons.tsx';

interface TraceDrawerProps {
  tools: ToolActivity[];
  wireByCallKey: Map<string, WireToolTrace>;
  verificationCode: string;
}

function summarizeArgs(args: Record<string, unknown>): string {
  const normalized = normalizeToolArguments(args);
  const entries = Object.entries(normalized).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (entries.length === 0) {
    return '';
  }
  return entries.map(([, v]) => String(v)).join(' · ');
}

function VerifyCodeCard({
  item,
  verificationCode,
}: {
  item: ToolActivity;
  verificationCode: string;
}) {
  const [code, setCode] = useState('');
  const argHint = summarizeArgs(item.call.arguments);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      return;
    }
    item.decide?.({ code: trimmed });
  };

  return (
    <div className="cmd-gate-card verify">
      <div className="cmd-gate-head">
        <strong>2FA required · {item.call.name}</strong>
        {verificationCode && (
          <span className="cmd-gate-code" title="Human-only operator code (never sent to the model)">
            Code: {verificationCode}
          </span>
        )}
      </div>
      <p className="cmd-gate-desc">
        Enter the operator code to sign a single-use approval token{argHint ? ` for ${argHint}` : ''}.
      </p>
      <form className="verify-form" onSubmit={handleSubmit}>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={verificationCode || 'Operator code'}
          aria-label="Operator verification code"
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={!code.trim()}>
          Verify &amp; run
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => item.decide?.('decline')}
        >
          Cancel
        </button>
      </form>
    </div>
  );
}

export function TraceDrawer({ tools, wireByCallKey, verificationCode }: TraceDrawerProps) {
  const [expanded, setExpanded] = useState(false);

  if (tools.length === 0) {
    return null;
  }

  const runningItem = tools.find((t) => t.result === null && t.approval?.status !== 'pending');
  const pendingItems = tools
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => item.approval?.status === 'pending' && Boolean(item.decide));

  let totalMs = 0;
  let hasDuration = false;
  let activeProgressMsg: string | null = null;

  tools.forEach((item, idx) => {
    const wire = wireByCallKey.get(`${item.call.id}:${idx}`);
    if (wire?.durationMs !== null && wire?.durationMs !== undefined) {
      totalMs += wire.durationMs;
      hasDuration = true;
    }
    if (item === runningItem && wire && wire.progress.length > 0) {
      const latestFrame = wire.progress[wire.progress.length - 1];
      if (latestFrame?.message) {
        activeProgressMsg = latestFrame.message;
      }
    }
  });

  const summaryText = runningItem
    ? activeProgressMsg ?? `Running ${runningItem.call.name}...`
    : `Used ${tools.length} ${tools.length === 1 ? 'tool' : 'tools'}${hasDuration ? ` · ${totalMs}ms` : ''}`;

  return (
    <div className="cmd-trace-wrap">
      <button
        type="button"
        className={`cmd-trace-summary ${expanded ? 'open' : ''} ${runningItem ? 'running' : ''}`}
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        <span className={`cmd-trace-dot ${runningItem ? 'pulse' : ''}`} aria-hidden="true" />
        <span>{summaryText}</span>
        <ChevronDownIcon className="cmd-trace-caret" width={13} height={13} />
      </button>

      {expanded && (
        <div className="cmd-steps-rail">
          {tools.map((item, idx) => {
            const isWrite = WRITE_TOOLS.has(item.call.name);
            const approvalStatus = item.approval?.status;
            const wire = wireByCallKey.get(`${item.call.id}:${idx}`);
            const argSummary = summarizeArgs(item.call.arguments);
            const dotTone =
              approvalStatus === 'declined'
                ? 'red'
                : approvalStatus === 'pending' || item.result === null
                  ? 'blue'
                  : isWrite
                    ? 'amber'
                    : 'green';

            return (
              <div key={`${item.call.id}-${idx}`} className="cmd-step-item">
                <details className="cmd-step-details">
                  <summary className="cmd-step-row">
                    <span className={`cmd-step-node ${dotTone}`} aria-hidden="true" />
                    <span className="cmd-step-name">{item.call.name}</span>
                    {argSummary && <span className="cmd-step-arg">{argSummary}</span>}
                    <span className="cmd-step-right">
                      {approvalStatus && approvalStatus !== 'pending' && (
                        <span className={`cmd-step-state ${approvalStatus}`}>{approvalStatus}</span>
                      )}
                      {wire?.durationMs !== null && wire?.durationMs !== undefined && (
                        <span className="cmd-step-ms">{wire.durationMs}ms</span>
                      )}
                    </span>
                  </summary>

                  <div className="cmd-step-body">
                    {wire && wire.progress.length > 0 && (
                      <div className="cmd-step-sse" aria-label="MCP SSE progress">
                        {wire.progress.map((frame, fIdx) => (
                          <div key={fIdx} className="cmd-step-sse-row">
                            <span>{frame.progress}/{frame.total ?? '?'}</span>
                            <span>{frame.message ?? 'Streaming...'}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {approvalStatus === 'declined' && item.approval?.reason && (
                      <div className="cmd-step-reason">{item.approval.reason}</div>
                    )}
                    {item.result !== null && (
                      <pre className="cmd-step-pre">{item.result}</pre>
                    )}
                  </div>
                </details>
              </div>
            );
          })}
        </div>
      )}

      {pendingItems.map(({ item, idx }) => (
        <div key={`gate-${item.call.id}-${idx}`}>
          {item.approval?.step === 'verify' && item.approval?.factor === 'code' ? (
            <VerifyCodeCard item={item} verificationCode={verificationCode} />
          ) : (
            <div className="cmd-gate-card">
              <div className="cmd-gate-head">
                <strong>Approval required · {item.call.name}</strong>
              </div>
              <p className="cmd-gate-desc">
                Run <code>{item.call.name}</code>
                {summarizeArgs(item.call.arguments) ? ` (${summarizeArgs(item.call.arguments)})` : ''}?
              </p>
              <div className="approval-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => item.decide?.('approve')}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => item.decide?.('decline')}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
