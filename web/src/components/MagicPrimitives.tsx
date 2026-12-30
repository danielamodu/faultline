import { useEffect, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';

/**
 * Magic UI — ScrollProgress
 * Razor-thin scroll progress bar pinned to the top edge of the viewport.
 */
export function ScrollProgress() {
  const [pct, setPct] = useState(0);

  useEffect(() => {
    const update = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - doc.clientHeight;
      setPct(max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return (
    <div className="mui-scroll-progress" aria-hidden="true">
      <div className="mui-scroll-progress-bar" style={{ transform: `scaleX(${pct / 100})` }} />
    </div>
  );
}

/**
 * Magic UI — DotPattern
 * Subtle SVG radial-masked dot grid for dark architectural depth.
 */
export function DotPattern({ className = '' }: { className?: string }) {
  return (
    <svg className={`mui-dot-pattern ${className}`} aria-hidden="true">
      <defs>
        <pattern id="mui-dots" width="22" height="22" patternUnits="userSpaceOnUse">
          <circle cx="1.2" cy="1.2" r="1" fill="currentColor" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#mui-dots)" />
    </svg>
  );
}

/**
 * Magic UI — BorderBeam
 * Animated luminous perimeter beam around a dark bezel container.
 */
export function BorderBeam() {
  return <div className="mui-border-beam" aria-hidden="true" />;
}

/**
 * Magic UI — MagicCard
 * Cursor-tracking subtle radial spotlight on dark cards.
 */
export function MagicCard({
  className = '',
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const handleMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
  };

  return (
    <div className={`mui-magic-card ${className}`} onMouseMove={handleMove}>
      {children}
    </div>
  );
}

/**
 * Magic UI — AnimatedBeamWire
 * Live animated SVG beam showing wire flow: Your AI -> Guard & 2FA -> MCP Cluster.
 */
export function AnimatedBeamWire() {
  return (
    <div className="mui-beam-stage" aria-hidden="true">
      <svg className="mui-beam-svg" viewBox="0 0 460 64" fill="none" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="muiBeamGrad1" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(96,165,250,0)" />
            <stop offset="50%" stopColor="#60A5FA" />
            <stop offset="100%" stopColor="rgba(96,165,250,0)" />
          </linearGradient>
          <linearGradient id="muiBeamGrad2" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(74,222,128,0)" />
            <stop offset="50%" stopColor="#4ADE80" />
            <stop offset="100%" stopColor="rgba(74,222,128,0)" />
          </linearGradient>
        </defs>

        {/* Base tracks */}
        <path d="M96 32 L202 32" stroke="#242424" strokeWidth="1.5" />
        <path d="M258 32 L364 32" stroke="#242424" strokeWidth="1.5" />

        {/* Animated glowing pulses */}
        <path
          d="M96 32 L202 32"
          stroke="url(#muiBeamGrad1)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="34 140"
          className="mui-beam-pulse"
        />
        <path
          d="M258 32 L364 32"
          stroke="url(#muiBeamGrad2)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="34 140"
          className="mui-beam-pulse delay"
        />
      </svg>

      <div className="mui-beam-nodes">
        <div className="mui-beam-node">
          <span className="mui-node-dot" />
          <span>Your AI</span>
        </div>
        <div className="mui-beam-node center">
          <span className="mui-node-dot blue" />
          <span>Guard &amp; 2FA</span>
        </div>
        <div className="mui-beam-node">
          <span className="mui-node-dot green" />
          <span>MCP Cluster</span>
        </div>
      </div>
    </div>
  );
}
