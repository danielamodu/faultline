import type { PostmortemScore } from '../types.ts';

export function PostmortemCard({ postmortem }: { postmortem: PostmortemScore | null }) {
  if (!postmortem || (!postmortem.recovered && postmortem.status !== 'mitigated')) {
    return null;
  }

  return (
    <div className={`postmortem-box ${postmortem.recovered ? '' : 'mitigated'}`}>
      <div className="postmortem-head">
        <strong>Deterministic Postmortem Score</strong>
        <span className={`tag ${postmortem.recovered ? 'tag-green' : 'tag-amber'}`}>
          {postmortem.overallScore} / 100
        </span>
      </div>
      <div className="postmortem-stats">
        <span>Safety {postmortem.safetyScore}%</span>
        <span>Efficiency {postmortem.efficiencyScore}%</span>
        <span>Status {postmortem.status}</span>
      </div>
      <ul className="postmortem-notes">
        {postmortem.notes.map((note, idx) => (
          <li key={idx}>{note}</li>
        ))}
      </ul>
    </div>
  );
}
