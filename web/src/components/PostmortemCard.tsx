import type { PostmortemScore } from '../types.ts';

export function PostmortemCard({ postmortem }: { postmortem: PostmortemScore | null }) {
  if (!postmortem || (!postmortem.recovered && postmortem.status !== 'mitigated')) {
    return null;
  }

  return (
    <div
      className="tool-chip"
      style={{
        borderColor: postmortem.recovered ? 'rgba(34, 197, 94, 0.5)' : 'rgba(245, 158, 11, 0.5)',
        background: postmortem.recovered ? 'var(--green-bg)' : 'var(--amber-bg)',
        padding: 12,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 13 }}>Deterministic Postmortem Score</strong>
        <span className={`tag ${postmortem.recovered ? 'tag-green' : 'tag-amber'}`}>
          {postmortem.overallScore} / 100
        </span>
      </div>
      <div style={{ display: 'flex', gap: 14, color: 'var(--text-1)', marginTop: 4 }}>
        <span>Safety: {postmortem.safetyScore}%</span>
        <span>Efficiency: {postmortem.efficiencyScore}%</span>
        <span>Status: {postmortem.status}</span>
      </div>
      <ul style={{ margin: '6px 0 0 16px', padding: 0, color: 'var(--text-1)' }}>
        {postmortem.notes.map((note, idx) => (
          <li key={idx}>{note}</li>
        ))}
      </ul>
    </div>
  );
}
