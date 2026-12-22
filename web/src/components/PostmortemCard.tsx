import type { PostmortemScore } from '../types.ts';

export function PostmortemCard({ postmortem }: { postmortem: PostmortemScore | null }) {
  if (!postmortem || (!postmortem.recovered && postmortem.status !== 'mitigated')) {
    return null;
  }

  return (
    <div className={`postmortem-box ${postmortem.recovered ? '' : 'mitigated'}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontFamily: 'var(--ff-heading)', fontSize: 14 }}>Deterministic Postmortem Score</strong>
        <span className={`tag ${postmortem.recovered ? 'tag-green' : 'tag-amber'}`}>
          {postmortem.overallScore} / 100
        </span>
      </div>
      <div style={{ display: 'flex', gap: 16, fontFamily: 'var(--ff-mono)', fontSize: 11.5, color: 'var(--ink-soft)' }}>
        <span>Safety {postmortem.safetyScore}%</span>
        <span>Efficiency {postmortem.efficiencyScore}%</span>
        <span>Status {postmortem.status}</span>
      </div>
      <ul style={{ margin: '4px 0 0 16px', padding: 0, fontSize: 12.5, color: 'var(--ink-soft)' }}>
        {postmortem.notes.map((note, idx) => (
          <li key={idx}>{note}</li>
        ))}
      </ul>
    </div>
  );
}
