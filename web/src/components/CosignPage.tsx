import { useEffect, useState } from 'react';
import { CheckIcon, CloseIcon, ShieldIcon } from './Icons.tsx';

interface CosignTicketView {
  id: string;
  approver: string;
  sessionId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  status: 'pending' | 'approved' | 'refused' | 'withdrawn' | 'expired';
  expiresAt: number;
  result?: string;
}

export function CosignPage({ ticketId }: { ticketId: string }) {
  const [ticket, setTicket] = useState<CosignTicketView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/sim/cosign/${encodeURIComponent(ticketId)}`);
        const data = (await res.json().catch(() => ({}))) as {
          ticket?: CosignTicketView;
          error?: string;
        };
        if (!active) return;
        if (!res.ok || !data.ticket) {
          setError(data.error ?? 'Co-sign ticket not found or expired.');
          return;
        }
        setTicket(data.ticket);
      } catch {
        if (active) setError('Could not load co-sign request.');
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [ticketId]);

  const decide = async (decision: 'approve' | 'refuse') => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/sim/cosign/${encodeURIComponent(ticketId)}/decision`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ticket?: CosignTicketView;
        error?: string;
      };
      if (!res.ok || !data.ticket) {
        setError(data.error ?? 'Could not record decision.');
      } else {
        setTicket(data.ticket);
      }
    } catch {
      setError('Network error submitting decision.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="cmd-cosign-page">
      <section className="cmd-cosign-card">
        <div className="cmd-cosign-head">
          <span className="cmd-icon-well ok" aria-hidden="true">
            <ShieldIcon width={16} height={16} />
          </span>
          <div>
            <h1>Two-person co-sign</h1>
            <p>FaultLine · Secondary On-Call Approval</p>
          </div>
        </div>

        {error && (
          <div className="cmd-error-bar" role="alert">
            <span className="cmd-error-text">{error}</span>
          </div>
        )}

        {!ticket && !error && (
          <p className="cmd-cosign-muted">Loading co-sign request…</p>
        )}

        {ticket && (
          <>
            <dl className="cmd-cosign-dl">
              <div>
                <dt>Tool</dt>
                <dd><code>{ticket.toolName}</code></dd>
              </div>
              <div>
                <dt>Session</dt>
                <dd><code>{ticket.sessionId}</code></dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>
                  <span className={`cmd-eval-state ${ticket.status === 'approved' ? 'pass' : ticket.status === 'refused' ? 'fail' : ''}`}>
                    {ticket.status}
                  </span>
                </dd>
              </div>
            </dl>

            <pre className="cmd-step-pre">{JSON.stringify(ticket.arguments, null, 2)}</pre>

            {ticket.status === 'pending' ? (
              <div className="cmd-cosign-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => void decide('approve')}
                >
                  <CheckIcon width={14} height={14} />
                  <span>{busy ? 'Applying…' : 'Approve & execute'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => void decide('refuse')}
                >
                  <CloseIcon width={14} height={14} />
                  <span>Refuse</span>
                </button>
              </div>
            ) : (
              <p className="cmd-cosign-muted">
                {ticket.status === 'approved'
                  ? 'Approved and executed. Your primary War Room tab will update automatically.'
                  : `This request is ${ticket.status}. You can close this tab.`}
              </p>
            )}
          </>
        )}

        <div className="cmd-cosign-foot">
          <a href="/app" className="link-btn">Back to FaultLine Console</a>
        </div>
      </section>
    </main>
  );
}
