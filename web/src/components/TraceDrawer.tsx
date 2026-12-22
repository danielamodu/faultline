import type { ToolActivity } from '@tensorpass/aiconnect-react';
import { WRITE_TOOLS } from '../ai/policies.ts';

export function TraceDrawer({ tools }: { tools: ToolActivity[] }) {
  if (tools.length === 0) {
    return null;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {tools.map((item, idx) => {
        const isWrite = WRITE_TOOLS.has(item.call.name);
        const approvalStatus = item.approval?.status;
        return (
          <div key={`${item.call.id}-${idx}`} className="tool-chip">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span>
                <strong>{item.call.name}</strong>
                <span style={{ color: 'var(--text-2)', marginLeft: 6 }}>
                  {JSON.stringify(item.call.arguments)}
                </span>
              </span>
              <span className={`tag ${isWrite ? 'tag-amber' : 'tag-blue'}`}>
                {approvalStatus ? approvalStatus : item.result === null ? 'running' : isWrite ? 'write' : 'read'}
              </span>
            </div>

            {approvalStatus === 'pending' && item.decide && (
              <div className="approval-card" style={{ marginTop: 6 }}>
                <div style={{ fontSize: 12, color: 'var(--text-0)' }}>
                  <strong>AI Connect Tool Approval Gate:</strong> Model requested destructive action{' '}
                  <code>{item.call.name}</code>. Approve to execute on the simulated cluster?
                </div>
                <div className="approval-actions">
                  <button
                    type="button"
                    className="btn btn-approve"
                    onClick={() => item.decide?.('approve')}
                  >
                    Approve &amp; Execute
                  </button>
                  <button
                    type="button"
                    className="btn btn-decline"
                    onClick={() => item.decide?.('decline')}
                  >
                    Decline
                  </button>
                </div>
              </div>
            )}

            {item.result !== null && (
              <details>
                <summary style={{ cursor: 'pointer', color: 'var(--text-2)' }}>View MCP tool result</summary>
                <pre className="code-block" style={{ marginTop: 6 }}>{item.result}</pre>
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}
