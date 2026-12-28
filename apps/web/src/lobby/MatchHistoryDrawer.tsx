import {
  MAX_MATCH_HISTORY_RECORDS,
  getTopicAccuracyList,
  useProgressionSnapshot,
} from '../progression';
import type { MatchHistoryRecord } from '../progression';

export interface MatchHistoryDrawerProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
}

function formatModeLabel(mode: MatchHistoryRecord['mode']): string {
  if (mode === 'AUTO_RIVAL') return 'Solo vs AI';
  if (mode === 'ONLINE_HUMAN') return 'Online 1v1';
  return '2P Local';
}

function formatDuration(seconds: number | null): string {
  if (seconds === null) {
    return 'DNF';
  }
  return `${seconds.toFixed(2)}s`;
}

function formatCompletedDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function MatchHistoryDrawer({ isOpen, onClose }: MatchHistoryDrawerProps) {
  const { state, levelProgress, persistence } = useProgressionSnapshot();
  const { stats, history, learning } = state;
  const accuracyDisplay = stats.accuracyPercent === null ? '—' : `${stats.accuracyPercent}%`;
  const visibleHistory = history.slice(0, MAX_MATCH_HISTORY_RECORDS);
  const topicEntries = getTopicAccuracyList(learning).slice(0, 6);
  const isSessionOnly = !persistence.persisted || persistence.storageUnavailable;

  return (
    <aside
      className={`history-drawer ${isOpen ? 'is-open' : ''}`}
      aria-label="Match History"
      aria-hidden={!isOpen}
      data-testid="match-history-drawer"
    >
      <div className="friends-drawer-header">
        <div>
          <div className="friends-title-row">
            <h2 className="friends-title">MATCH HISTORY</h2>
            <span className="history-count-badge" data-testid="history-count-badge">
              {visibleHistory.length}/{MAX_MATCH_HISTORY_RECORDS}
            </span>
          </div>
          <p className="friends-subtitle">
            Recent completed races &amp; lifetime DSA performance
          </p>
        </div>

        <button
          type="button"
          className="friends-close-btn"
          onClick={onClose}
          aria-label="Close Match History"
          data-testid="history-close-btn"
        >
          ×
        </button>
      </div>

      <div className="history-summary-strip" data-testid="history-summary-strip">
        <div className="history-summary-cell">
          <span>MATCHES</span>
          <strong>{stats.totalMatches}</strong>
        </div>
        <div className="history-summary-cell">
          <span>W / L / D</span>
          <strong>
            {stats.wins} / {stats.losses} / {stats.draws}
          </strong>
        </div>
        <div className="history-summary-cell">
          <span>ACC</span>
          <strong>{accuracyDisplay}</strong>
        </div>
        <div className="history-summary-cell">
          <span>TOTAL XP</span>
          <strong>{levelProgress.totalXp}</strong>
        </div>
      </div>

      {isSessionOnly ? (
        <div
          className="progression-session-notice history-persistence-banner"
          role="status"
          data-testid="history-persistence-warning"
        >
          Session-only mode: browser storage unavailable. History will not persist after
          closing this tab.
        </div>
      ) : null}

      {topicEntries.length > 0 ? (
        <div className="history-topics-box" data-testid="history-topic-analytics">
          <div className="history-topics-header">
            <span>TOPIC ACCURACY</span>
            {learning.legacyUnclassifiedMatches > 0 ? (
              <span className="history-legacy-note">
                {learning.legacyUnclassifiedMatches} legacy{' '}
                {learning.legacyUnclassifiedMatches === 1 ? 'match' : 'matches'} untracked
              </span>
            ) : null}
          </div>
          <div className="history-topics-grid">
            {topicEntries.map((entry) => (
              <span key={entry.topic} className="history-topic-pill">
                <span>{entry.topic}</span>
                <strong>
                  {entry.accuracyPercent === null ? '—' : `${entry.accuracyPercent}%`} (
                  {entry.correct}/{entry.attempted})
                </strong>
              </span>
            ))}
          </div>
        </div>
      ) : learning.legacyUnclassifiedMatches > 0 ? (
        <div className="history-topics-unavailable" data-testid="history-topic-unavailable">
          Topic-level analytics are unavailable for older saved matches.
        </div>
      ) : null}

      <div className="friends-drawer-body">
        {visibleHistory.length === 0 ? (
          <div className="history-empty-card" data-testid="history-empty">
            <div className="history-empty-title">No completed matches yet</div>
            <p className="history-empty-copy">
              Finish a Solo or 2-Player race to record your gates cleared, DSA accuracy,
              XP earned, and race history here.
            </p>
          </div>
        ) : (
          <div className="history-list" data-testid="history-list">
            {visibleHistory.map((record) => {
              const outcomeClass =
                record.result === 'WIN'
                  ? 'is-win'
                  : record.result === 'DRAW'
                    ? 'is-draw'
                    : 'is-loss';
              return (
                <article
                  key={record.matchId}
                  className={`history-item ${outcomeClass}`}
                  data-testid={`history-record-${record.matchId}`}
                >
                  <div className="history-item-top">
                    <div className="history-item-badges">
                      <span
                        className={`history-result-badge ${outcomeClass}`}
                      >
                        {record.result}
                      </span>
                      <span className="history-mode-tag">
                        {formatModeLabel(record.mode)}
                      </span>
                      <span
                        className={`history-diff-tag is-${record.difficulty}`}
                      >
                        {record.difficulty.toUpperCase()}
                      </span>
                    </div>
                    <span className="history-xp-pill">+{record.xpAwarded} XP</span>
                  </div>

                  <div className="history-item-meta">
                    <span>{formatCompletedDate(record.completedAt)}</span>
                    <span>Duration: {formatDuration(record.completionTimeSeconds)}</span>
                  </div>

                  <div className="history-item-metrics">
                    <span>
                      Gates:{' '}
                      <strong>
                        {record.gatesCleared}/{record.checkpointCount}
                      </strong>
                    </span>
                    <span>
                      Questions:{' '}
                      <strong>
                        {record.correctAnswers}/{record.questionsAttempted} correct
                      </strong>
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
