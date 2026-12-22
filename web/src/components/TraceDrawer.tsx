import type { ToolActivity } from '@tensorpass/aiconnect-react';
import { WRITE_TOOLS } from '../ai/policies.ts';

export function TraceDrawer({ tools }: { tools: ToolActivity[] }) {
  if (tools.length === 0) {
    return null;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {tools.map((item, idx) => {
        const isWrite = WRITE_TOOLS.has(item.call.name);
        const approvalStatus = item.approval?.status;
        return (
          <div key={`${item.call.id}-${idx}`} className="tool-box">
            <div className="tool-box-head">
              <span>
                <strong>{item.call.name}</strong>
                <span className="tool-args"> {JSON.stringify(item.call.arguments)}</span>
              </span>
              <span className={`tag ${isWrite ? 'tag-amber' : 'tag-blue'}`}>
                {approvalStatus ? approvalStatus : item.result === null ? 'running' : isWrite ? 'write' : 'read'}
              </span>
            </div>

            {approvalStatus === 'pending' && item.decide && (
              <div className="approval-card">
                <div style={{ fontSize: 13, color: 'var(--ink)' }}>
                  <strong>AI Connect Tool Approval Gate</strong> — Model requested destructive action{' '}
                  <code>{item.call.name}</code>. Approve to execute on the simulated cluster?
                </div>
                <div className="approval-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => item.decide?.('approve')}
                  >
                    Approve &amp; Execute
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
