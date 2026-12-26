import { useState } from 'react';
import type { FormEvent } from 'react';
import type { ToolActivity } from '@tensorpass/aiconnect-react';
import type { WireToolTrace } from '../ai/client.ts';
import { normalizeToolArguments } from '../ai/toolArgs.ts';
import { WRITE_TOOLS } from '../ai/policies.ts';

interface TraceDrawerProps {
  tools: ToolActivity[];
  wireByCallKey: Map<string, WireToolTrace>;
  verificationCode: string;
}

function VerifyCodeCard({
  item,
  verificationCode,
}: {
  item: ToolActivity;
  verificationCode: string;
}) {
  const [code, setCode] = useState('');

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      return;
    }
    item.decide?.({ code: trimmed });
  };

  return (
    <div className="approval-card">
      <div style={{ fontSize: 12.5, color: 'var(--ink)', display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <span>
          <strong>Second-factor verification:</strong> <code>{item.call.name}</code>
        </span>
        {verificationCode && (
          <span className="tag tag-blue" title="Human-only operator code (never sent to the model)">
            Operator code: {verificationCode}
          </span>
        )}
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--ink-soft)' }}>
        Mints a single-use server-signed <code>app.tensorpass/approvalToken</code> bound to these exact arguments.
      </div>
      <form className="verify-form" onSubmit={handleSubmit}>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={verificationCode || 'Enter operator code'}
          aria-label="Operator verification code"
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={!code.trim()}>
          Verify &amp; Run
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => item.decide?.('decline')}
        >
          Decline
        </button>
      </form>
    </div>
  );
}

export function TraceDrawer({ tools, wireByCallKey, verificationCode }: TraceDrawerProps) {
  if (tools.length === 0) {
    return null;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {tools.map((item, idx) => {
        const isWrite = WRITE_TOOLS.has(item.call.name);
        const approvalStatus = item.approval?.status;
        const wire = wireByCallKey.get(`${item.call.id}:${idx}`);

        return (
          <div key={`${item.call.id}-${idx}`} className="tool-box">
            <div className="tool-box-head">
              <span>
                <strong>{item.call.name}</strong>
                <span className="tool-args"> {JSON.stringify(normalizeToolArguments(item.call.arguments))}</span>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {wire?.durationMs !== null && wire?.durationMs !== undefined && (
                  <span className="wire-ms">{wire.durationMs}ms</span>
                )}
                <span className={`tag ${isWrite ? 'tag-amber' : 'tag-blue'}`}>
                  {item.approval?.checking
                    ? 'verifying'
                    : approvalStatus
                      ? approvalStatus
                      : item.result === null
                        ? 'running'
                        : isWrite
                          ? 'write'
                          : 'read'}
                </span>
              </span>
            </div>

            {wire && wire.progress.length > 0 && (
              <div className="sse-progress-list" aria-label="MCP SSE progress">
                {wire.progress.map((frame, fIdx) => (
                  <div key={fIdx} className="sse-progress-row">
                    <span className="sse-step">
                      {frame.progress}/{frame.total ?? '?'}
                    </span>
                    <span>{frame.message ?? 'Streaming progress...'}</span>
                  </div>
                ))}
              </div>
            )}

            {approvalStatus === 'pending' && item.decide && (
              item.approval?.step === 'verify' && item.approval?.factor === 'code' ? (
                <VerifyCodeCard item={item} verificationCode={verificationCode} />
              ) : (
                <div className="approval-card">
                  <div style={{ fontSize: 13, color: 'var(--ink)' }}>
                    <strong>Approval required:</strong> Run <code>{item.call.name}</code>?
                  </div>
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
                      Decline
                    </button>
                  </div>
                </div>
              )
            )}

            {approvalStatus === 'declined' && item.approval?.reason && (
              <div style={{ fontSize: 11.5, color: '#B42318', fontFamily: 'var(--ff-mono)' }}>
                {item.approval.reason}
              </div>
            )}

            {item.result !== null && (
              <details>
                <summary className="trace-toggle">View MCP tool result</summary>
                <pre className="code-block" style={{ marginTop: 6 }}>{item.result}</pre>
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}
