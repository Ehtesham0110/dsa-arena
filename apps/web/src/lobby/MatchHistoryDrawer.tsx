import { useState } from 'react';
import {
  LEVEL_REWARD_MILESTONES,
  MAX_MATCH_HISTORY_RECORDS,
  getUnlockedLevelRewards,
} from '@dsa-arena/shared';
import type { Difficulty, MatchOutcome } from '@dsa-arena/shared';
import { onlineStore, useOnlineState } from '../online/onlineStore';
import type { OnlineMatchHistoryEntry } from '../online/onlineTypes';
import {
  getTopicAccuracyList,
  useProgressionSnapshot,
} from '../progression';
import type { MatchHistoryRecord } from '../progression';

export type HistoryModeFilter = 'ALL' | 'AI' | 'ONLINE';

export interface MatchHistoryDrawerProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly initialFilter?: HistoryModeFilter;
}

interface UnifiedHistoryItem {
  readonly matchId: string;
  readonly source: 'AI' | 'ONLINE';
  readonly completedAt: string;
  readonly modeLabel: string;
  readonly difficulty: Difficulty;
  readonly result: MatchOutcome;
  readonly completionTimeSeconds: number | null;
  readonly durationSeconds?: number;
  readonly gatesCleared: number;
  readonly checkpointCount: number;
  readonly questionsAttempted: number;
  readonly correctAnswers: number;
  readonly xpAwarded: number;
  readonly opponentName?: string;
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

function toUnifiedFromAi(record: MatchHistoryRecord): UnifiedHistoryItem {
  return {
    matchId: record.matchId,
    source: 'AI',
    completedAt: record.completedAt,
    modeLabel: formatModeLabel(record.mode),
    difficulty: record.difficulty,
    result: record.result,
    completionTimeSeconds: record.completionTimeSeconds,
    gatesCleared: record.gatesCleared,
    checkpointCount: record.checkpointCount,
    questionsAttempted: record.questionsAttempted,
    correctAnswers: record.correctAnswers,
    xpAwarded: record.xpAwarded,
  };
}

function toUnifiedFromOnline(entry: OnlineMatchHistoryEntry): UnifiedHistoryItem {
  return {
    matchId: entry.matchId,
    source: 'ONLINE',
    completedAt: entry.completedAt,
    modeLabel: 'Online 1v1',
    difficulty: entry.difficulty,
    result: entry.result,
    completionTimeSeconds: entry.completionTimeSeconds,
    durationSeconds: entry.durationSeconds,
    gatesCleared: entry.gatesCleared,
    checkpointCount: entry.checkpointCount,
    questionsAttempted: entry.questionsAttempted,
    correctAnswers: entry.correctAnswers,
    xpAwarded: entry.xpAwarded,
    opponentName: entry.opponent?.username,
  };
}

export function MatchHistoryDrawer({
  isOpen,
  onClose,
  initialFilter = 'ALL',
}: MatchHistoryDrawerProps) {
  const [filter, setFilter] = useState<HistoryModeFilter>(initialFilter);
  const { state, levelProgress, persistence } = useProgressionSnapshot();
  const online = useOnlineState();
  const onlineProg = online.progression;
  const { stats, history, learning } = state;

  const aiAccuracyDisplay =
    stats.accuracyPercent === null ? '—' : `${stats.accuracyPercent}%`;
  const onlineAccuracyDisplay =
    onlineProg.stats.accuracyPercent === null ? '—' : `${onlineProg.stats.accuracyPercent}%`;

  const aiItems = history
    .filter((entry) => filter !== 'AI' || entry.mode === 'AUTO_RIVAL')
    .map(toUnifiedFromAi);
  const onlineItems = onlineProg.loaded ? onlineProg.history.map(toUnifiedFromOnline) : [];

  const combinedDeduped = (() => {
    if (filter === 'AI') return aiItems;
    if (filter === 'ONLINE') return onlineItems;
    const seen = new Set<string>();
    const merged: UnifiedHistoryItem[] = [];
    for (const item of [...onlineItems, ...aiItems]) {
      const key = item.source + ':' + item.matchId;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    merged.sort((a, b) => {
      const diff = Date.parse(b.completedAt) - Date.parse(a.completedAt);
      if (diff !== 0) return diff;
      return b.matchId.localeCompare(a.matchId);
    });
    return merged;
  })();

  const visibleHistory = combinedDeduped.slice(0, MAX_MATCH_HISTORY_RECORDS);
  const aiTopicEntries = getTopicAccuracyList(learning).slice(0, 6);
  const onlineTopicEntries = getTopicAccuracyList(onlineProg.learning).slice(0, 6);
  const aiUnlockedBadges = getUnlockedLevelRewards(0, levelProgress.level);
  const onlineUnlockedBadges = LEVEL_REWARD_MILESTONES.filter((m) =>
    onlineProg.unlockedBadges.includes(m.rewardKey),
  );
  const isSessionOnly = !persistence.persisted || persistence.storageUnavailable;
  const showAiSummary = filter === 'ALL' || filter === 'AI';
  const loadingOnline = onlineProg.status === 'LOADING' || online.status === 'CONNECTING' ||
    (!onlineProg.loaded && online.status === 'CONNECTED' && onlineProg.status === 'IDLE');
  const showOnlineSummary = filter !== 'AI' &&
    (filter === 'ONLINE' || onlineProg.loaded || loadingOnline || onlineProg.status === 'ERROR');
  const awaitingHistory = showOnlineSummary &&
    (!onlineProg.loaded || loadingOnline || onlineProg.status === 'ERROR');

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
            Separate Online 1v1 (server) &amp; AI Mode (local) performance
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

      <div
        className="history-filter-tabs"
        role="tablist"
        aria-label="History mode filter"
        data-testid="history-filter-tabs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'ALL'}
          className={`history-filter-btn ${filter === 'ALL' ? 'is-active' : ''}`}
          onClick={() => setFilter('ALL')}
          data-testid="history-filter-all"
        >
          All
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'AI'}
          className={`history-filter-btn ${filter === 'AI' ? 'is-active' : ''}`}
          onClick={() => setFilter('AI')}
          data-testid="history-filter-ai"
        >
          AI Mode
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'ONLINE'}
          className={`history-filter-btn ${filter === 'ONLINE' ? 'is-active' : ''}`}
          onClick={() => setFilter('ONLINE')}
          data-testid="history-filter-online"
        >
          Online 1v1
        </button>
      </div>

      {showAiSummary ? (
        <div className="history-summary-strip" data-testid="history-summary-strip">
          <div className="history-summary-cell">
            <span>AI MATCHES</span>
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
            <strong>{aiAccuracyDisplay}</strong>
          </div>
          <div className="history-summary-cell">
            <span>TOTAL XP</span>
            <strong>{levelProgress.totalXp}</strong>
          </div>
        </div>
      ) : null}

      {showOnlineSummary ? (
        <div className="history-online-summary-wrap" data-testid="history-online-summary-strip">
          {onlineProg.loaded ? (
            <>
              <div className="history-online-summary-header">
                <span className="lobby-track-pill is-online">ONLINE 1V1 · SERVER</span>
                <span className="history-online-lvl-tag">
                  LVL {onlineProg.levelProgress.level}
                </span>
              </div>
              <div className="history-summary-strip is-online-strip">
                <div className="history-summary-cell">
                  <span>MATCHES</span>
                  <strong>{onlineProg.stats.totalMatches}</strong>
                </div>
                <div className="history-summary-cell">
                  <span>W / L / D</span>
                  <strong>
                    {onlineProg.stats.wins} / {onlineProg.stats.losses} /{' '}
                    {onlineProg.stats.draws}
                  </strong>
                </div>
                <div className="history-summary-cell">
                  <span>ACC</span>
                  <strong>{onlineAccuracyDisplay}</strong>
                </div>
                <div className="history-summary-cell">
                  <span>ONLINE XP</span>
                  <strong>{onlineProg.levelProgress.totalXp}</strong>
                </div>
              </div>
              {onlineUnlockedBadges.length > 0 ? (
                <div className="history-badges-row" data-testid="history-online-badges">
                  {onlineUnlockedBadges.map((b) => (
                    <span key={b.rewardKey} className="lobby-badge-chip is-online">
                      {b.label}
                    </span>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
          {onlineProg.status === 'ERROR' ? (
            <div className="history-online-error-banner" data-testid="history-online-error">
              <span>{onlineProg.error ?? 'Failed to load Online 1v1 progression.'}</span>
              <button
                type="button"
                className="lobby-inline-retry-btn"
                onClick={() => void onlineStore.refreshProgression({ force: true })}
                data-testid="history-online-retry-btn"
              >
                Retry
              </button>
            </div>
          ) : loadingOnline ? (
            <div className="history-topics-unavailable" data-testid="history-online-loading">
              Loading Online 1v1 history &amp; stats from server...
            </div>
          ) : !onlineProg.loaded ? (
            <div className="history-topics-unavailable" data-testid="history-online-offline">
              Connect online to view server-saved Online 1v1 stats, badges &amp; history.
            </div>
          ) : null}
        </div>
      ) : null}

      {filter === 'AI' && aiUnlockedBadges.length > 0 ? (
        <div className="history-badges-row is-ai-row" data-testid="history-ai-badges">
          {aiUnlockedBadges.map((b) => (
            <span key={b.rewardKey} className="lobby-badge-chip">
              {b.label}
            </span>
          ))}
        </div>
      ) : null}

      {filter !== 'ONLINE' && isSessionOnly ? (
        <div
          className="progression-session-notice history-persistence-banner"
          role="status"
          data-testid="history-persistence-warning"
        >
          Session-only mode: browser storage unavailable. History will not persist after
          closing this tab.
        </div>
      ) : null}

      {filter !== 'ONLINE' ? (
        aiTopicEntries.length > 0 ? (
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
              {aiTopicEntries.map((entry) => (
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
        ) : null
      ) : null}

      {filter !== 'AI' && onlineProg.loaded && onlineTopicEntries.length > 0 ? (
        <div className="history-topics-box" data-testid="history-online-topic-analytics">
          <div className="history-topics-header">
            <span>ONLINE TOPIC ACCURACY</span>
          </div>
          <div className="history-topics-grid">
            {onlineTopicEntries.map((entry) => (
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
      ) : null}

      <div className="friends-drawer-body">
        {visibleHistory.length === 0 && awaitingHistory ? null : visibleHistory.length === 0 ? (
          <div className="history-empty-card" data-testid="history-empty">
            <div className="history-empty-title">
              {filter === 'ONLINE'
                ? 'No Online 1v1 matches recorded yet'
                : filter === 'AI'
                  ? 'No AI Mode matches recorded yet'
                  : 'No completed matches yet'}
            </div>
            <p className="history-empty-copy">
              {filter === 'ONLINE'
                ? 'Complete an Online 1v1 race to persist your server XP, badges, and match record here.'
                : 'Finish a Solo AI or Online 1v1 race to record your gates cleared, DSA accuracy, XP earned, and race history here.'}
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
                  key={`${record.source}-${record.matchId}`}
                  className={`history-item ${outcomeClass}`}
                  data-testid={`history-record-${record.matchId}`}
                >
                  <div className="history-item-top">
                    <div className="history-item-badges">
                      <span className={`history-result-badge ${outcomeClass}`}>
                        {record.result}
                      </span>
                      <span className="history-mode-tag">{record.modeLabel}</span>
                      <span className={`history-diff-tag is-${record.difficulty}`}>
                        {record.difficulty.toUpperCase()}
                      </span>
                    </div>
                    <span className="history-xp-pill">+{record.xpAwarded} XP</span>
                  </div>

                  <div className="history-item-meta">
                    <span>{formatCompletedDate(record.completedAt)}</span>
                    <span>
                      Duration: {formatDuration(record.completionTimeSeconds)}
                      {record.opponentName ? ` · vs ${record.opponentName}` : ''}
                    </span>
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
