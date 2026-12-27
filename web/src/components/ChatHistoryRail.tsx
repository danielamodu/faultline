import { SCENARIO_LABELS, formatChatTime } from '../ai/chatHistory.ts';
import type { SavedChat } from '../ai/chatHistory.ts';
import { ChatIcon, CloseIcon, HistoryIcon, TrashIcon } from './Icons.tsx';

interface ChatHistoryRailProps {
  chats: SavedChat[];
  currentSessionId: string;
  selectedChatId: string | null;
  onSelect: (chat: SavedChat) => void;
  onDelete: (sessionId: string) => void;
  onClose?: () => void;
}

export function ChatHistoryRail({
  chats,
  currentSessionId,
  selectedChatId,
  onSelect,
  onDelete,
  onClose,
}: ChatHistoryRailProps) {
  const activeId = selectedChatId ?? currentSessionId;

  return (
    <aside className="history-rail" aria-label="Saved chat history">
      <div className="history-rail-head">
        <span className="history-rail-title">
          <HistoryIcon width={14} height={14} />
          <span>History</span>
        </span>
        <span className="history-rail-head-end">
          <span className="history-count-pill" aria-label={`${chats.length} saved chats`}>
            {chats.length}
          </span>
          {onClose && (
            <button
              type="button"
              className="soft-icon-btn history-rail-close"
              onClick={onClose}
              aria-label="Close history"
              title="Close"
            >
              <CloseIcon width={15} height={15} />
            </button>
          )}
        </span>
      </div>

      <div className="history-rail-list">
        {chats.length === 0 ? (
          <div className="history-rail-empty">
            <span className="history-rail-empty-icon" aria-hidden="true">
              <ChatIcon width={18} height={18} />
            </span>
            <p>No saved chats yet.</p>
            <span>Conversations appear here automatically and stay on this device.</span>
          </div>
        ) : (
          chats.map((chat) => {
            const isActive = chat.sessionId === activeId;
            const isCurrent = chat.sessionId === currentSessionId;
            const provider = chat.providerName ? ` · ${chat.providerName}` : '';
            return (
              <div
                key={chat.sessionId}
                className={`history-card ${isActive ? 'active' : ''}`}
              >
                <button
                  type="button"
                  className="history-card-btn"
                  onClick={() => onSelect(chat)}
                  aria-current={isActive ? 'true' : undefined}
                  title={chat.title}
                >
                  <span
                    className={`history-card-icon scenario-${chat.scenarioId}`}
                    aria-hidden="true"
                  >
                    <ChatIcon width={14} height={14} />
                  </span>
                  <span className="history-card-body">
                    <span className="history-card-title">{chat.title}</span>
                    <span className="history-card-meta">
                      <span>{SCENARIO_LABELS[chat.scenarioId]}</span>
                      <span>
                        {chat.turns.length} {chat.turns.length === 1 ? 'turn' : 'turns'}
                      </span>
                    </span>
                    <span className="history-card-time">
                      {formatChatTime(chat.updatedAt)}
                      {provider}
                    </span>
                  </span>
                  {isCurrent && <span className="history-current-dot" title="Current session" />}
                </button>
                <button
                  type="button"
                  className="history-delete-btn"
                  onClick={() => onDelete(chat.sessionId)}
                  aria-label={`Delete chat: ${chat.title}`}
                  title="Delete saved chat"
                >
                  <TrashIcon width={14} height={14} />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="history-rail-foot">
        <span className="history-foot-dot" aria-hidden="true" />
        <span>Saved on this device</span>
      </div>
    </aside>
  );
}
