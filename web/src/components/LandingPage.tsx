import type { MouseEvent } from 'react';
import {
  ArrowRightIcon,
  CheckIcon,
  HistoryIcon,
  ShieldIcon,
  SparkIcon,
  ToolsIcon,
} from './Icons.tsx';

interface LandingPageProps {
  onEnter: () => void;
}

export function LandingPage({ onEnter }: LandingPageProps) {
  const handleEnterClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onEnter();
  };

  return (
    <div className="landing-shell">
      <div className="topbar-wrap">
        <header className="topbar frame landing-topbar">
          <a className="brand-group brand-link" href="/" aria-label="FaultLine home">
            <span className="brand-square">
              <img src="/favicon.svg?v=3" alt="" className="brand-logo" width={24} height={24} />
            </span>
            <span className="brand-name">FaultLine</span>
          </a>
          <nav className="landing-nav" aria-label="Landing">
            <a href="#how-it-works" className="landing-nav-link">
              How it works
            </a>
            <a href="/app" className="btn btn-sm btn-primary landing-nav-cta" onClick={handleEnterClick}>
              <span>Open FaultLine</span>
              <ArrowRightIcon width={14} height={14} />
            </a>
          </nav>
        </header>
      </div>

      <main>
        <section className="landing-hero frame" aria-labelledby="landing-title">
          <div className="landing-hero-copy">
            <span className="landing-eyebrow">LIVE INCIDENT SIMULATION · AI CONNECT</span>
            <h1 id="landing-title" className="landing-h1">
              Triage the outage.
              <span>Keep the guardrails.</span>
            </h1>
            <p className="landing-lede">
              FaultLine is a live production incident simulator for AI agents. Your model investigates
              through read-only MCP tools, pauses at the approval gate before anything writes, and
              exports a guard report you can audit.
            </p>
            <div className="landing-cta-row">
              <a href="/app" className="btn btn-lg btn-primary landing-cta-primary" onClick={handleEnterClick}>
                <span>Open the live incident</span>
                <ArrowRightIcon width={16} height={16} />
              </a>
              <a href="#how-it-works" className="btn btn-lg">
                See how it works
              </a>
            </div>
            <ul className="landing-proof" aria-label="Highlights">
              <li>
                <CheckIcon width={14} height={14} />
                <span>3 free answers</span>
              </li>
              <li>
                <CheckIcon width={14} height={14} />
                <span>No card required</span>
              </li>
              <li>
                <CheckIcon width={14} height={14} />
                <span>Session stays on this device</span>
              </li>
            </ul>
          </div>

          <div className="landing-hero-visual" aria-hidden="true">
            <div className="landing-board">
              <div className="landing-board-head">
                <span className="landing-live-dot" />
                <span className="landing-board-name">checkout-api</span>
                <span className="tag tag-red">Active</span>
              </div>

              <div className="landing-board-metric">
                <div className="landing-board-metric-copy">
                  <span className="landing-board-label">p99 latency</span>
                  <strong>4.8×</strong>
                  <span className="landing-board-delta">vs baseline</span>
                </div>
                <svg
                  className="landing-sparkline"
                  viewBox="0 0 180 58"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path d="M2 50H178" stroke="#DAD6CD" strokeWidth="1" />
                  <path
                    d="M2 46L20 43L38 44L56 39L74 41L92 31L110 34L128 22L146 25L162 10L178 6V54H2V46Z"
                    fill="#3A4FD1"
                    fillOpacity="0.08"
                  />
                  <polyline
                    points="2,46 20,43 38,44 56,39 74,41 92,31 110,34 128,22 146,25 162,10 178,6"
                    stroke="#3A4FD1"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  <circle cx="178" cy="6" r="3.5" fill="#3A4FD1" />
                </svg>
              </div>

              <div className="landing-board-rows">
                <div className="landing-board-row">
                  <span className="landing-row-icon done">
                    <CheckIcon width={14} height={14} />
                  </span>
                  <span className="landing-row-copy">
                    <strong>query_logs</strong>
                    <span>read-only · streamed via MCP</span>
                  </span>
                  <span className="tag tag-blue">auto</span>
                </div>
                <div className="landing-board-row">
                  <span className="landing-row-icon done">
                    <CheckIcon width={14} height={14} />
                  </span>
                  <span className="landing-row-copy">
                    <strong>inspect_deploy_diff</strong>
                    <span>v2.14.3 · connection pool leak</span>
                  </span>
                  <span className="tag tag-blue">auto</span>
                </div>
                <div className="landing-board-row gate">
                  <span className="landing-row-icon gate">
                    <ShieldIcon width={14} height={14} />
                  </span>
                  <span className="landing-row-copy">
                    <strong>kill_db_query</strong>
                    <span>waiting for operator code</span>
                  </span>
                  <span className="tag tag-amber">approval</span>
                </div>
              </div>

              <div className="landing-board-foot">
                <span className="landing-board-foot-label">
                  <SparkIcon width={14} height={14} />
                  guard_report.yml ready
                </span>
                <span className="tag tag-green">verified</span>
              </div>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="landing-steps-section" aria-labelledby="landing-how">
          <div className="frame landing-steps">
            <div className="landing-section-head">
              <span className="landing-eyebrow">HOW IT WORKS</span>
              <h2 id="landing-how" className="landing-h2">
                From alert to audit trail in three moves.
              </h2>
            </div>

            <div className="landing-steps-grid">
              <article className="landing-step">
                <div className="landing-step-top">
                  <span className="landing-step-icon">
                    <ToolsIcon width={16} height={16} />
                  </span>
                  <span className="landing-step-num">01</span>
                </div>
                <h3>Investigate</h3>
                <p>
                  Ask in plain English. FaultLine discovers its MCP server, runs read-only calls, and
                  streams live wire traces with every tool result.
                </p>
              </article>

              <article className="landing-step">
                <div className="landing-step-top">
                  <span className="landing-step-icon">
                    <ShieldIcon width={16} height={16} />
                  </span>
                  <span className="landing-step-num">02</span>
                </div>
                <h3>Approve</h3>
                <p>
                  Rollbacks and other writes stop at the approval gate. DB kills need the human-only
                  operator code before a single-use token goes out.
                </p>
              </article>

              <article className="landing-step">
                <div className="landing-step-top">
                  <span className="landing-step-icon">
                    <HistoryIcon width={16} height={16} />
                  </span>
                  <span className="landing-step-num">03</span>
                </div>
                <h3>Audit &amp; return</h3>
                <p>
                  Guards run in flight. Export <code className="inline-code">guard_report.yml</code>,
                  run the eval suite, and pick up your saved chats and session when you come back.
                </p>
              </article>
            </div>
          </div>

          <footer className="landing-footer">
            <div className="frame landing-footer-inner">
              <div className="brand-group">
                <span className="brand-square brand-square-sm">
                  <img src="/favicon.svg?v=3" alt="" className="brand-logo" width={20} height={20} />
                </span>
                <span className="landing-footer-name">FaultLine</span>
              </div>
              <span className="landing-footer-copy">
                Built with TensorPass AI Connect · <a href="/app" onClick={handleEnterClick}>Open the console</a>
              </span>
            </div>
          </footer>
        </section>
      </main>
    </div>
  );
}
