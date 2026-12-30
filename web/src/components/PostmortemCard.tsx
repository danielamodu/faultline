import type { PostmortemScore } from '../types.ts';

export function PostmortemCard({ postmortem }: { postmortem: PostmortemScore | null }) {
  if (!postmortem || (!postmortem.recovered && postmortem.status !== 'mitigated')) {
    return null;
  }

  return (
    <details className={`cmd-postmortem ${postmortem.recovered ? 'recovered' : 'mitigated'}`}>
      <summary className="cmd-pm-summary">
        <span className="cmd-pm-left">
          <span className={`cmd-nav-dot ${postmortem.recovered ? 'ok' : 'warn'}`} aria-hidden="true" />
          <strong>{postmortem.recovered ? 'Incident recovered' : 'Incident mitigated'}</strong>
          <span className="cmd-pm-meta">
            Safety {postmortem.safetyScore}% · Efficiency {postmortem.efficiencyScore}%
          </span>
        </span>
        <span className="cmd-pm-score">{postmortem.overallScore} / 100</span>
      </summary>
      {postmortem.notes.length > 0 && (
        <ul className="cmd-pm-notes">
          {postmortem.notes.map((note, idx) => (
            <li key={idx}>{note}</li>
          ))}
        </ul>
      )}
    </details>
  );
}
