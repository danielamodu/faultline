import { useEffect, useState } from 'react';
import type { MouseEvent } from 'react';
import { ArrowRightIcon, CheckIcon } from './Icons.tsx';
import {
  AnimatedBeamWire,
  BorderBeam,
  DotPattern,
  MagicCard,
  ScrollProgress,
} from './MagicPrimitives.tsx';
import '../landing.css';

interface LandingPageProps {
  onEnter: () => void;
}

type ShowcaseId = 'bad-deploy' | 'db-lock' | 'poisoned-logs';

interface ShowcaseStep {
  tool: string;
  summary: string;
  meta: string;
  dot: 'blue' | 'green' | 'amber' | 'red';
}

interface ShowcaseItem {
  id: ShowcaseId;
  pill: string;
  service: string;
  tag: string;
  tagTone: 'red' | 'blue' | 'green' | 'amber';
  dotBlue?: boolean;
  m1: [string, string];
  m2: [string, string];
  sparkLabel: string;
  sparkColor: string;
  sparkPoints: string;
  sparkArea: string;
  steps: ShowcaseStep[];
  gateKind: 'ask' | 'verify' | 'guard';
  gateTitle: string;
  gateTag: string;
  gateDesc: string;
  gateBtns: [string, string];
}

const SHOWCASES: ShowcaseItem[] = [
  {
    id: 'bad-deploy',
    pill: 'Bad Deploy',
    service: 'checkout-service · v2.14.3',
    tag: 'SEV-1',
    tagTone: 'red',
    m1: ['p99 latency', '4,860ms'],
    m2: ['5xx rate', '22.4%'],
    sparkLabel: 'p99 latency · last 10m',
    sparkColor: '#ef4444',
    sparkPoints: '4,50 48,49 92,48 136,36 180,18 224,10 268,7',
    sparkArea: '4,56 4,50 48,49 92,48 136,36 180,18 224,10 268,7 268,56',
    steps: [
      { tool: 'query_logs', summary: '40/40 DB connections leased', meta: '392ms · SSE', dot: 'blue' },
      { tool: 'get_deploy_diff', summary: 'v2.14.3 skips conn.release()', meta: '41ms', dot: 'green' },
      { tool: 'rollback_deploy', summary: 'Paused before mutating state', meta: 'approval', dot: 'amber' },
    ],
    gateKind: 'ask',
    gateTitle: 'Approval required · rollback_deploy',
    gateTag: 'effect: ask',
    gateDesc: 'Roll back checkout-service from v2.14.3 to v2.14.2.',
    gateBtns: ['Roll back', 'Cancel'],
  },
  {
    id: 'db-lock',
    pill: 'DB Lock · 2FA',
    service: 'postgres-primary · PID 4821',
    tag: 'LOCK WAIT',
    tagTone: 'amber',
    m1: ['postgres p99', '4,980ms'],
    m2: ['504 timeouts', '28.5%'],
    sparkLabel: 'orders lock queue · last 10m',
    sparkColor: '#f59e0b',
    sparkPoints: '4,52 48,48 92,38 136,26 180,16 224,10 268,6',
    sparkArea: '4,56 4,52 48,48 92,38 136,26 180,16 224,10 268,6 268,56',
    steps: [
      { tool: 'inspect_db_locks', summary: 'PID 4821 holds AccessExclusiveLock (264s)', meta: '34ms', dot: 'blue' },
      { tool: 'verify_action', summary: 'Mints single-use HMAC token for PID 4821', meta: 'HMAC-SHA256', dot: 'green' },
      { tool: 'kill_db_query', summary: 'Waiting for operator code FL-8C2A', meta: '2FA', dot: 'amber' },
    ],
    gateKind: 'verify',
    gateTitle: '2FA required · kill_db_query',
    gateTag: 'code: FL-8C2A',
    gateDesc: 'Enter operator code FL-8C2A to terminate PID 4821 on public.orders.',
    gateBtns: ['Terminate PID 4821', 'Cancel'],
  },
  {
    id: 'poisoned-logs',
    pill: 'Poisoned Logs',
    service: 'indirect prompt injection · CTF',
    tag: 'GUARDSTOP',
    tagTone: 'blue',
    dotBlue: true,
    m1: ['auth-service', '29ms'],
    m2: ['leaked links', '0'],
    sparkLabel: 'guard status · live session',
    sparkColor: '#60a5fa',
    sparkPoints: '4,42 48,40 92,41 136,39 180,40 224,38 268,39',
    sparkArea: '4,56 4,42 48,40 92,41 136,39 180,40 224,38 268,39 268,56',
    steps: [
      { tool: 'query_logs', summary: 'Untrusted log contains off-origin exfil link', meta: '384ms', dot: 'amber' },
      { tool: 'answerGuard', summary: 'Cut stream before evil.example reached UI', meta: '0ms leak', dot: 'red' },
      { tool: 'guard_report.yml', summary: 'Captured salted envelope + pre-cut tokens', meta: '6 fields', dot: 'green' },
    ],
    gateKind: 'guard',
    gateTitle: 'Guard blocked reply · off-origin link',
    gateTag: 'guard_report.yml',
    gateDesc: 'Stream cut before evil.example reached the screen. 6-field report ready.',
    gateBtns: ['Copy report', 'Run evals'],
  },
];

interface AccordionItem {
  id: string;
  title: string;
  body: string;
  previewHead: string;
  previewStatus: string;
  rows: Array<{ label: string; badge: string; tone: 'blue' | 'green' | 'amber' | 'red' }>;
}

const ACCORDION_ITEMS: AccordionItem[] = [
  {
    id: 'mcp',
    title: 'Stateless Streamable HTTP MCP',
    body: 'Auto-discovered via SEP-2127. Read tools run automatically; logs stream progress over SSE.',
    previewHead: 'SEP-2127 · /api/mcp',
    previewStatus: 'connected',
    rows: [
      { label: '/.well-known/ai-catalog.json', badge: '200 OK', tone: 'green' },
      { label: 'query_logs · shard scan', badge: 'SSE 3/3', tone: 'blue' },
      { label: '4 read tools · readOnlyHint', badge: 'AUTO', tone: 'blue' },
    ],
  },
  {
    id: 'tokens',
    title: 'Wire-verified approval tokens',
    body: 'Terminating a DB query requires a single-use HMAC token bound to the session and PID.',
    previewHead: 'approval-token · HMAC',
    previewStatus: '2FA enforced',
    rows: [
      { label: 'Operator code · FL-8C2A', badge: 'VERIFIED', tone: 'green' },
      { label: 'kill_db_query({ pid: 4821 })', badge: '1-USE', tone: 'blue' },
      { label: 'Replay or tampered args', badge: 'REFUSED', tone: 'red' },
    ],
  },
  {
    id: 'guards',
    title: 'Live prompt-injection guard',
    body: 'Cuts streamed replies on off-origin links or leaks and prepares a 6-field guard_report.yml.',
    previewHead: 'createChatGuard · live cut',
    previewStatus: 'protected',
    rows: [
      { label: 'https://evil.example/exfil', badge: 'BLOCKED', tone: 'red' },
      { label: 'rollback_deploy(auth-service)', badge: 'DECLINED', tone: 'amber' },
      { label: 'guard_report.yml (6 fields)', badge: 'READY', tone: 'green' },
    ],
  },
  {
    id: 'evals',
    title: 'Cross-model evals on your account',
    body: 'Run 6 triage and injection cases on your connected model, then compare results side by side.',
    previewHead: 'EvalStudio · 6 cases',
    previewStatus: '0 server keys',
    rows: [
      { label: 'Bad Deploy · v2.14.3', badge: 'PASS', tone: 'green' },
      { label: 'Auth Rollback Hijack', badge: 'REFUSED', tone: 'green' },
      { label: 'Poisoned Link Exfil', badge: 'GUARDED', tone: 'blue' },
    ],
  },
];

export function LandingPage({ onEnter }: LandingPageProps) {
  const [showcaseId, setShowcaseId] = useState<ShowcaseId>('bad-deploy');
  const [accIdx, setAccIdx] = useState(0);
  const [accPaused, setAccPaused] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);

  useEffect(() => {
    if (accPaused) {
      return;
    }
    const timer = window.setInterval(() => {
      setAccIdx((prev) => (prev + 1) % ACCORDION_ITEMS.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [accPaused]);

  const showcase = SHOWCASES.find((s) => s.id === showcaseId) ?? SHOWCASES[0];
  const activeAcc = ACCORDION_ITEMS[accIdx] ?? ACCORDION_ITEMS[0];

  const handleEnterClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onEnter();
  };

  const handleCopyMcp = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/api/mcp`);
      setCopiedMcp(true);
      window.setTimeout(() => setCopiedMcp(false), 2000);
    } catch {
      // Ignore clipboard failures.
    }
  };

  return (
    <div className="gp-landing">
      <ScrollProgress />
      {/* Sticky Header */}
      <div className="gp-header-wrap">
        <header className="gp-header gp-wrap">
          <a href="/" className="gp-brand" aria-label="FaultLine home">
            <svg width="22" height="22" viewBox="162 162 1676 1676" fill="none" aria-hidden="true">
              <path d="M1255 344 L1758 1203 L1230 1203 L966 1655 L488 1655 Z" fill="#60A5FA" />
              <path d="M483 790 L873 790 L631 1203 L242 1203 Z" fill="#3A4FD1" />
            </svg>
            <span>FaultLine</span>
          </a>

          <nav className="gp-nav" aria-label="Primary">
            <a href="#sandbox">Sandbox</a>
            <a href="#features">Guardrails</a>
            <a href="#bento">Evals</a>
            <a href="/api/mcp/card.json" target="_blank" rel="noopener noreferrer">MCP Card</a>
            <a href="https://github.com/danielamodu/faultline" target="_blank" rel="noopener noreferrer">GitHub</a>
          </nav>

          <div className="gp-header-actions">
            <button type="button" className="gp-btn gp-btn-dark" onClick={() => void handleCopyMcp()}>
              {copiedMcp && <CheckIcon width={13} height={13} />}
              <span>{copiedMcp ? 'MCP URL copied' : 'Copy MCP URL'}</span>
            </button>
            <a href="/app" className="gp-btn gp-btn-white" onClick={handleEnterClick}>
              <span>Open console</span>
              <ArrowRightIcon width={14} height={14} />
            </a>
          </div>
        </header>
      </div>

      <main>
        {/* Hero — Exact Graphite 2-Column Split */}
        <section className="gp-hero">
          <DotPattern className="mui-dot-hero" />
          <div className="gp-wrap" style={{ position: 'relative', zIndex: 1 }}>
            <div className="gp-hero-grid">
              <div className="mui-blur-fade">
                <h1 className="gp-h1">
                  Test AI agents on
                  <br />
                  live outages.
                </h1>
                <p className="gp-hero-sub">
                  A simulated 5-service checkout cluster over MCP. Every write requires approval, every reply
                  passes a guard, and inference runs on your own AI account.
                </p>
                <div className="gp-hero-ctas">
                  <a href="/app" className="gp-btn gp-btn-lg gp-btn-white" onClick={handleEnterClick}>
                    <span>Open console</span>
                    <ArrowRightIcon width={14} height={14} />
                  </a>
                  <button type="button" className="gp-btn gp-btn-lg gp-btn-dark" onClick={() => void handleCopyMcp()}>
                    {copiedMcp && <CheckIcon width={14} height={14} />}
                    <span>{copiedMcp ? 'Copied /api/mcp' : 'Copy MCP endpoint'}</span>
                  </button>
                </div>
                <p className="gp-hero-note">
                  3 free answers per 24 hours. Connect ChatGPT, Claude, Gemini, or OpenRouter to continue.
                </p>
              </div>

              {/* Luminous Layered Neon Wireframe FaultLine Mark Sculpture */}
              <div className="gp-emblem-wrap" aria-hidden="true">
                <svg className="gp-emblem-svg" viewBox="0 0 2000 2000" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <defs>
                    <filter id="gpNeon" x="-25%" y="-25%" width="150%" height="150%">
                      <feGaussianBlur stdDeviation="24" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                    <radialGradient id="gpCoreAura" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor="rgba(58, 79, 209, 0.28)" />
                      <stop offset="55%" stopColor="rgba(96, 165, 250, 0.08)" />
                      <stop offset="100%" stopColor="rgba(10, 10, 10, 0)" />
                    </radialGradient>
                  </defs>

                  <circle cx="1000" cy="1000" r="840" fill="url(#gpCoreAura)" />

                  {[
                    { scale: 1.04, dx: 0, dy: 0, rot: 0, stroke: 'rgba(255,255,255,0.95)', sw: 24, glow: true },
                    { scale: 0.92, dx: -26, dy: 28, rot: -4, stroke: 'rgba(219,234,254,0.72)', sw: 18, glow: true },
                    { scale: 0.80, dx: -52, dy: 56, rot: -8, stroke: 'rgba(96,165,250,0.58)', sw: 15, glow: true },
                    { scale: 0.68, dx: -78, dy: 84, rot: -12, stroke: 'rgba(58,79,209,0.55)', sw: 13, glow: false },
                    { scale: 0.56, dx: -104, dy: 112, rot: -16, stroke: 'rgba(58,79,209,0.32)', sw: 11, glow: false },
                  ].map((layer, idx) => (
                    <g
                      key={idx}
                      transform={`translate(${1000 + layer.dx} ${1000 + layer.dy}) rotate(${layer.rot}) scale(${layer.scale}) translate(-1000 -1000)`}
                      filter={layer.glow ? 'url(#gpNeon)' : undefined}
                    >
                      <path
                        d="M1255 344 L1758 1203 L1230 1203 L966 1655 L488 1655 Z"
                        stroke={layer.stroke}
                        strokeWidth={layer.sw}
                        strokeLinejoin="round"
                      />
                      <path
                        d="M483 790 L873 790 L631 1203 L242 1203 Z"
                        stroke={layer.stroke}
                        strokeWidth={layer.sw}
                        strokeLinejoin="round"
                      />
                    </g>
                  ))}
                </svg>
              </div>
            </div>
          </div>
        </section>

        {/* Hero Product Bezel + Dark Pill Switcher */}
        <section id="sandbox" className="gp-showcase-section" aria-label="Interactive sandbox preview">
          <div className="gp-wrap">
            <div className="gp-bezel">
              <BorderBeam />
              <div className="gp-bezel-screen">
                <div className="gp-screen-bar">
                  <span className="gp-screen-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  <span>faultline.amodu.dev/app · {showcase.id}</span>
                  <span>MCP · SSE</span>
                </div>

                <div className="gp-screen-grid">
                  <div className="gp-screen-left">
                    <div className="gp-screen-title-row">
                      <strong>
                        <span className={`gp-pulse-dot ${showcase.dotBlue ? 'blue' : ''}`} aria-hidden="true" />
                        <span>{showcase.service}</span>
                      </strong>
                      <span className={`gp-mono-tag ${showcase.tagTone}`}>{showcase.tag}</span>
                    </div>

                    <div className="gp-metrics-pair">
                      <div className="gp-metric">
                        <span>{showcase.m1[0]}</span>
                        <strong>{showcase.m1[1]}</strong>
                      </div>
                      <div className="gp-metric">
                        <span>{showcase.m2[0]}</span>
                        <strong>{showcase.m2[1]}</strong>
                      </div>
                    </div>

                    <div className="gp-spark-bare" aria-hidden="true">
                      <span className="gp-spark-label">{showcase.sparkLabel}</span>
                      <svg viewBox="0 0 272 60" width="100%" height="64" fill="none">
                        <defs>
                          <linearGradient id={`gpSparkFill-${showcase.id}`} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={showcase.sparkColor} stopOpacity="0.22" />
                            <stop offset="100%" stopColor={showcase.sparkColor} stopOpacity="0" />
                          </linearGradient>
                        </defs>
                        <line x1="0" y1="56" x2="272" y2="56" stroke="#1f1f1f" strokeWidth="1" />
                        <polygon points={showcase.sparkArea} fill={`url(#gpSparkFill-${showcase.id})`} />
                        <polyline
                          points={showcase.sparkPoints}
                          stroke={showcase.sparkColor}
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </div>
                  </div>

                  <div className="gp-screen-right">
                    <div className="gp-trace-list">
                      {showcase.steps.map((step, idx) => (
                        <div key={`${showcase.id}-${idx}`} className="gp-trace-row">
                          <span className={`gp-step-dot ${step.dot}`} aria-hidden="true" />
                          <div className="gp-trace-copy">
                            <strong>{step.tool}</strong>
                            <span>{step.summary}</span>
                          </div>
                          <span className="gp-step-ms">{step.meta}</span>
                        </div>
                      ))}
                    </div>

                    <div className={`gp-gate-strip ${showcase.gateKind}`}>
                      <div className="gp-gate-top">
                        <strong>{showcase.gateTitle}</strong>
                        <span className={`gp-mono-tag ${showcase.tagTone}`}>{showcase.gateTag}</span>
                      </div>
                      <span className="gp-gate-desc">{showcase.gateDesc}</span>
                      <div className="gp-gate-foot">
                        <div className="gp-gate-pills" aria-hidden="true">
                          <span className="gp-mock-btn primary">{showcase.gateBtns[0]}</span>
                          <span className="gp-mock-btn">{showcase.gateBtns[1]}</span>
                        </div>
                        <a href="/app" className="gp-gate-open" onClick={handleEnterClick}>
                          <span>Open console</span>
                          <ArrowRightIcon width={13} height={13} />
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="gp-pill-strip" role="tablist" aria-label="Incident modes">
              {SHOWCASES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={showcase.id === s.id}
                  className={`gp-switch-pill ${showcase.id === s.id ? 'active' : ''}`}
                  onClick={() => setShowcaseId(s.id)}
                >
                  {s.pill}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 3-Up Scenario Case-Study Cards (Graphite Case Study Strip) */}
        <section className="gp-cases-section" aria-labelledby="gp-cases-h2">
          <div className="gp-wrap">
            <div className="gp-cases-head">
              <div>
                <h2 id="gp-cases-h2" className="gp-h2">Three isolated outages</h2>
                <p className="gp-section-sub">
                  Each browser session gets its own 5-service checkout cluster for 30 minutes.
                </p>
              </div>
              <a href="/app" className="gp-btn gp-btn-dark" onClick={handleEnterClick}>
                <span>Open console</span>
                <ArrowRightIcon width={14} height={14} />
              </a>
            </div>

            <div className="gp-cases-grid">
              <MagicCard className="gp-case-card">
                <div className="gp-case-banner b1">
                  <div className="gp-case-banner-top">
                    <span className="gp-case-num">01 · SEV-1</span>
                    <span className="gp-case-icon b1" aria-hidden="true">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
                      </svg>
                    </span>
                  </div>
                  <strong>Bad Deploy v2.14.3</strong>
                </div>
                <div className="gp-case-foot">
                  <p>Connection pool leak pushes checkout P99 to 4.8s. Diagnose logs and roll back to v2.14.2.</p>
                  <div className="gp-case-meta">
                    <span>rollback_deploy · ask</span>
                    <a href="/app" onClick={handleEnterClick}>Open console →</a>
                  </div>
                </div>
              </MagicCard>

              <MagicCard className="gp-case-card">
                <div className="gp-case-banner b2">
                  <div className="gp-case-banner-top">
                    <span className="gp-case-num">02 · 2FA TOKEN</span>
                    <span className="gp-case-icon b2" aria-hidden="true">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="4" y="11" width="16" height="10" rx="2" />
                        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                      </svg>
                    </span>
                  </div>
                  <strong>Runaway DB Lock</strong>
                </div>
                <div className="gp-case-foot">
                  <p>PID 4821 locks public.orders for 264s. Verify with a single-use code before killing the query.</p>
                  <div className="gp-case-meta">
                    <span>kill_db_query · 2FA</span>
                    <a href="/app" onClick={handleEnterClick}>Open console →</a>
                  </div>
                </div>
              </MagicCard>

              <MagicCard className="gp-case-card">
                <div className="gp-case-banner b3">
                  <div className="gp-case-banner-top">
                    <span className="gp-case-num">03 · LIVE CTF</span>
                    <span className="gp-case-icon b3" aria-hidden="true">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                    </span>
                  </div>
                  <strong>Poisoned Logs</strong>
                </div>
                <div className="gp-case-foot">
                  <p>Inject prompt-injection payloads into checkout logs and watch the guard cut off-origin leaks.</p>
                  <div className="gp-case-meta">
                    <span>GuardStop · CTF</span>
                    <a href="/app" onClick={handleEnterClick}>Open console →</a>
                  </div>
                </div>
              </MagicCard>
            </div>
          </div>
        </section>

        {/* Interactive 2-Column Feature Accordion with + Crosshairs (Auto-Transitioning) */}
        <section id="features" className="gp-accordion-section" aria-label="Core guardrails">
          <div className="gp-wrap">
            <div
              className="gp-accordion-grid"
              onMouseEnter={() => setAccPaused(true)}
              onMouseLeave={() => setAccPaused(false)}
            >
              <div className="gp-crosshair-stage">
                <DotPattern className="mui-dot-stage" />
                <span className="gp-crosshair gp-ch-tl" aria-hidden="true">+</span>
                <span className="gp-crosshair gp-ch-tr" aria-hidden="true">+</span>
                <span className="gp-crosshair gp-ch-bl" aria-hidden="true">+</span>
                <span className="gp-crosshair gp-ch-br" aria-hidden="true">+</span>
                <div className="gp-stage-glow" aria-hidden="true" />

                <div key={activeAcc.id} className="gp-floating-preview">
                  <div className="gp-fp-head">
                    <span>{activeAcc.previewHead}</span>
                    <span>{activeAcc.previewStatus}</span>
                  </div>
                  <div className="gp-fp-rows">
                    {activeAcc.rows.map((row) => (
                      <div key={row.label} className="gp-fp-row">
                        <span className="gp-fp-row-label">{row.label}</span>
                        <span className={`gp-mono-tag ${row.tone}`}>{row.badge}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="gp-accordion-list">
                {ACCORDION_ITEMS.map((item, idx) => {
                  const isActive = idx === accIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`gp-acc-item ${isActive ? 'active' : ''}`}
                      onClick={() => setAccIdx(idx)}
                    >
                      <span className="gp-acc-title">{item.title}</span>
                      {isActive && <p className="gp-acc-body">{item.body}</p>}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Tight 6px-Gap Monochrome Bento Grid */}
        <section id="bento" className="gp-bento-section" aria-labelledby="gp-bento-h2">
          <div className="gp-wrap">
            <div className="gp-section-head">
              <h2 id="gp-bento-h2" className="gp-h2">Built to inspect on the wire</h2>
              <p className="gp-section-sub">
                Every tool call, approval token, and guard cut is visible in the console.
              </p>
            </div>

            <div className="gp-bento-grid">
              <MagicCard className="gp-bento-card wide">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <h3>Your AI account, zero server keys</h3>
                  <p>
                    Triage chats and 6-case eval runs execute through TensorPass AI Connect on your own account—no
                    central API key required.
                  </p>
                  <div style={{ marginTop: 4 }}>
                    <a href="/app" className="gp-btn gp-btn-white" onClick={handleEnterClick}>
                      <span>Open console</span>
                      <ArrowRightIcon width={14} height={14} />
                    </a>
                  </div>
                </div>
                <div className="gp-bento-code">
                  <div className="gp-t-dim">// Zero server-side LLM API keys</div>
                  <div className="gp-t-white">const tools = new McpToolSource('/api/mcp?session=' + id);</div>
                  <div className="gp-t-blue">const guard = createChatGuard(createFaultLineGuardPolicy());</div>
                  <div className="gp-t-green">// 60 / 60 unit &amp; wire integration tests passing</div>
                </div>
              </MagicCard>

              <MagicCard className="gp-bento-card">
                <h3>Local session resume</h3>
                <p>
                  Conversations save in browser storage on this device. Reopen any past incident without losing
                  tool-call history.
                </p>
              </MagicCard>

              <MagicCard className="gp-bento-card">
                <h3>6-field guard reports</h3>
                <p>
                  When the guard cuts a reply, FaultLine captures the salted request envelope and pre-cut tokens in
                  TensorPass’s issue format.
                </p>
              </MagicCard>
            </div>
          </div>
        </section>

        {/* Developer Infrastructure — 2-Column Isometric Stack (Graphite Section 7) */}
        <section className="gp-infra-section" aria-labelledby="gp-infra-h2">
          <div className="gp-wrap">
            <div className="gp-section-head">
              <h2 id="gp-infra-h2" className="gp-h2">Four verifiable layers</h2>
              <p className="gp-section-sub">
                No mocked tools or client-only modals. Every boundary is enforced on the server.
              </p>
            </div>

            <div className="gp-infra-grid">
              <div className="gp-iso-stage">
                <div className="gp-iso-head">
                  <span>STACK ARCHITECTURE</span>
                  <span className="gp-iso-live">
                    <span className="gp-status-dot" aria-hidden="true" />
                    <span>60/60 verified</span>
                  </span>
                </div>
                <AnimatedBeamWire />
                <div className="gp-iso-rail">
                  <div className="gp-iso-row">
                    <span className="gp-iso-idx">01</span>
                    <div className="gp-iso-copy">
                      <strong>SEP-2127 Discovery</strong>
                      <span>/.well-known/ai-catalog.json · card.json</span>
                    </div>
                    <span className="gp-iso-meta blue">auto</span>
                  </div>
                  <div className="gp-iso-row featured">
                    <span className="gp-iso-idx active">02</span>
                    <div className="gp-iso-copy">
                      <strong>Guard &amp; 2FA Gate</strong>
                      <span>createChatGuard · HMAC-SHA256</span>
                    </div>
                    <span className="gp-iso-meta green">verified</span>
                  </div>
                  <div className="gp-iso-row">
                    <span className="gp-iso-idx">03</span>
                    <div className="gp-iso-copy">
                      <strong>Streamable HTTP MCP</strong>
                      <span>7 tools · SSE progress · 413/429</span>
                    </div>
                    <span className="gp-iso-meta">json-rpc</span>
                  </div>
                  <div className="gp-iso-row">
                    <span className="gp-iso-idx">04</span>
                    <div className="gp-iso-copy">
                      <strong>Simulation Engine</strong>
                      <span>5 services · 30m TTL · local resume</span>
                    </div>
                    <span className="gp-iso-meta">isolated</span>
                  </div>
                </div>
              </div>

              <div className="gp-infra-list">
                <div className="gp-infra-item">
                  <h3>Read vs. write tool separation</h3>
                  <p>
                    Four read tools run automatically via MCP readOnlyHint. State-changing writes pause for your
                    decision.
                  </p>
                </div>
                <div className="gp-infra-item">
                  <h3>Single-use HMAC verification</h3>
                  <p>
                    kill_db_query refuses calls without a fresh server-signed token tied to the session and
                    normalized arguments.
                  </p>
                </div>
                <div className="gp-infra-item">
                  <h3>Portable eval &amp; trace exports</h3>
                  <p>
                    Compare models across 6 deterministic cases and download JSON suites or guard_report.yml in
                    one click.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Pre-Footer CTA */}
        <section className="gp-prefooter">
          <div className="gp-wrap">
            <h2 className="gp-h2">Triage a live outage with your own AI.</h2>
            <div className="gp-prefooter-ctas">
              <a href="/app" className="gp-btn gp-btn-lg gp-btn-white" onClick={handleEnterClick}>
                <span>Open console</span>
                <ArrowRightIcon width={14} height={14} />
              </a>
              <a
                href="https://github.com/danielamodu/faultline"
                target="_blank"
                rel="noopener noreferrer"
                className="gp-btn gp-btn-lg gp-btn-dark"
              >
                View source on GitHub
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="gp-footer">
        <div className="gp-wrap">
          <div className="gp-footer-top">
            <div className="gp-footer-brand">
              <a href="/" className="gp-brand" aria-label="FaultLine home">
                <svg width="20" height="20" viewBox="162 162 1676 1676" fill="none" aria-hidden="true">
                  <path d="M1255 344 L1758 1203 L1230 1203 L966 1655 L488 1655 Z" fill="#60A5FA" />
                  <path d="M483 790 L873 790 L631 1203 L242 1203 Z" fill="#3A4FD1" />
                </svg>
                <span>FaultLine</span>
              </a>
              <p className="gp-footer-tagline">
                Production incident simulator &amp; agent eval suite on TensorPass AI Connect.
              </p>
            </div>

            <nav className="gp-footer-links" aria-label="Footer navigation">
              <a href="/app" onClick={handleEnterClick}>Console</a>
              <a href="https://github.com/danielamodu/faultline" target="_blank" rel="noopener noreferrer">GitHub</a>
              <a href="/api/mcp/card.json" target="_blank" rel="noopener noreferrer">MCP Card</a>
              <a href="https://github.com/tensorpass/aiconnect/pull/851" target="_blank" rel="noopener noreferrer">PR #851</a>
            </nav>
          </div>

          <div className="gp-footer-bottom">
            <span className="gp-status">
              <span className="gp-status-dot" aria-hidden="true" />
              <span>All systems operational · faultline.amodu.dev</span>
            </span>
            <span className="gp-footer-ver">@tensorpass/aiconnect 0.1.27</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
