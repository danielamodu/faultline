// Lightweight, safe Markdown renderer for agent replies with AI Connect linkAllowed filtering.

import type { ReactNode } from 'react';

const INLINE_RE = /(https?:\/\/[^\s)<>]+|`[^`]+`|\*\*[^*]+\*\*)/g;

function renderInline(text: string, linkAllowed: (href: string) => boolean): ReactNode[] {
  const tokens = text.split(INLINE_RE);
  return tokens.map((token, idx) => {
    if (token.startsWith('http://') || token.startsWith('https://')) {
      if (linkAllowed(token)) {
        return (
          <a key={idx} href={token} target="_blank" rel="noopener noreferrer" className="safe-link">
            {token}
          </a>
        );
      }
      return (
        <span key={idx} className="tag tag-red" title="Blocked by AI Connect linkAllowed policy">
          [blocked link]
        </span>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code key={idx} className="inline-code">
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return <strong key={idx}>{token.slice(2, -2)}</strong>;
    }
    return token;
  });
}

export function FormattedAnswer({
  text,
  linkAllowed,
}: {
  text: string;
  linkAllowed: (href: string) => boolean;
}) {
  const blocks = text
    .trim()
    .split(/\n{2,}/)
    .filter((b) => b.trim().length > 0);

  return (
    <div className="turn-a">
      {blocks.map((block, bIdx) => {
        const lines = block.split('\n').map((l) => l.trimEnd());
        const isList = lines.every((l) => /^[-*•]\s+/.test(l.trim()) || /^\d+\.\s+/.test(l.trim()));
        if (isList) {
          return (
            <ul key={bIdx} className="md-list">
              {lines.map((line, lIdx) => (
                <li key={lIdx}>{renderInline(line.trim().replace(/^([-*•]|\d+\.)\s+/, ''), linkAllowed)}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={bIdx} className="md-p">
            {lines.map((line, lIdx) => (
              <span key={lIdx}>
                {lIdx > 0 && <br />}
                {renderInline(line, linkAllowed)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}
