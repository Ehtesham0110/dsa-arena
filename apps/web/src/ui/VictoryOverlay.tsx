import { useEffect, useState } from 'react';
import { getOpponentPlayerId, matchStore } from '../bridge/matchStore';
import { onlineStore, useOnlineState } from '../online/onlineStore';
import {
  buildCompletedMatchInput,
  getLevelProgress,
  processCompletedMatch,
  summarizeMatchLearning,
  useProgressionSnapshot,
} from '../progression';
import { useMatchSnapshot } from './useMatchSnapshot';

function formatFinishTime(seconds: number | null): string {
  if (seconds === null) return 'Did not finish';
  return `${seconds.toFixed(2)}s`;
}

export interface VictoryOverlayProps {
  readonly onReturnToLobby?: () => void;
}

export function VictoryOverlay({ onReturnToLobby }: VictoryOverlayProps = {}) {
  const snapshot = useMatchSnapshot();
  const progression = useProgressionSnapshot();
  const online = useOnlineState();
  const [rematchBusy, setRematchBusy] = useState(false);

  useEffect(() => {
    setRematchBusy(false);
  }, [snapshot.matchId, online.activeMatch.rematch?.status]);

  if (snapshot.status !== 'FINISHED') {
    return null;
  }

  const isDraw =
    snapshot.finishReason === 'DRAW' ||
    (snapshot.finishReason === 'DISCONNECT_FORFEIT' && snapshot.winnerId === null);
  if (!isDraw && !snapshot.winnerId) {
    return null;
  }

  const isOnlineMatch = snapshot.player2Mode === 'ONLINE_HUMAN';
  const isElimination = snapshot.finishReason === 'ELIMINATION';
  const isDisconnectForfeit = snapshot.finishReason === 'DISCONNECT_FORFEIT';
  const localPlayerId = snapshot.localPlayerId;
  const winnerId = snapshot.winnerId;
  const winner = winnerId ? snapshot.players[winnerId] : null;
  const loser = winnerId ? snapshot.players[getOpponentPlayerId(winnerId)] : null;
  const isP1Winner = winnerId === 'player1';
  const isLocalWinner = winnerId !== null && winnerId === localPlayerId;

  const confirmedOnlineFinished =
    isOnlineMatch &&
    online.activeMatch.finishedResult?.matchId === snapshot.matchId &&
    online.activeMatch.finishedResult.progression?.userId === online.user?.userId
      ? (online.activeMatch.finishedResult.progression ?? null)
      : null;
  const confirmedOnlineLast =
    isOnlineMatch && online.progression.lastMatchResult?.matchId === snapshot.matchId
      ? online.progression.lastMatchResult
      : null;
  const confirmedOnlineHistory = isOnlineMatch
    ? online.progression.history.find((entry) => entry.matchId === snapshot.matchId) ?? null
    : null;
  const onlineProgressionResult = confirmedOnlineFinished ?? confirmedOnlineLast;
  const onlineHasConfirmedRewards = Boolean(
    onlineProgressionResult || confirmedOnlineHistory,
  );

  // Use the persisted record when App has already recorded this offline match, or derive
  // deterministically via the pure progression processor if rendered standalone.
  const recordedMatch = isOnlineMatch
    ? undefined
    : progression.state.history.find((entry) => entry.matchId === snapshot.matchId);
  const derivedPreview =
    isOnlineMatch || recordedMatch
      ? null
      : processCompletedMatch(
          progression.state,
          buildCompletedMatchInput(snapshot, localPlayerId),
        );

  const outcome = isOnlineMatch
    ? (onlineProgressionResult?.outcome ??
      confirmedOnlineHistory?.result ??
      (isDraw ? 'DRAW' : isLocalWinner ? 'WIN' : 'LOSS'))
    : (recordedMatch?.result ??
      derivedPreview?.record?.result ??
      (isDraw ? 'DRAW' : isLocalWinner ? 'WIN' : 'LOSS'));
  const xpBreakdown = isOnlineMatch
    ? (onlineProgressionResult?.xpBreakdown ?? confirmedOnlineHistory?.xpBreakdown ?? null)
    : (recordedMatch?.xpBreakdown ?? derivedPreview?.xpBreakdown ?? null);
  const levelProgress = isOnlineMatch
    ? (onlineProgressionResult?.levelProgress ?? online.progression.levelProgress)
    : recordedMatch
      ? progression.levelProgress
      : derivedPreview?.rewarded
        ? getLevelProgress(derivedPreview.state.totalXp)
        : progression.levelProgress;

  const previousLevel = isOnlineMatch
    ? (onlineProgressionResult?.previousLevel ?? levelProgress.level)
    : recordedMatch
      ? getLevelProgress(
          Math.max(0, progression.levelProgress.totalXp - recordedMatch.xpAwarded),
        ).level
      : (derivedPreview?.previousLevel ?? progression.levelProgress.level);
  const leveledUp = isOnlineMatch
    ? Boolean(onlineProgressionResult?.leveledUp)
    : levelProgress.level > previousLevel;
  const onlineNewBadges = isOnlineMatch
    ? (onlineProgressionResult?.newlyUnlockedBadges ?? [])
    : [];

  const localPlayer = snapshot.players[localPlayerId];
  const opponentPlayerId = getOpponentPlayerId(localPlayerId);
  const opponentPlayer = snapshot.players[opponentPlayerId];
  const localCardVariant = localPlayerId === 'player1' ? 'p1' : 'p2';
  const opponentCardVariant = opponentPlayerId === 'player1' ? 'p1' : 'p2';
  const localGatesCleared =
    recordedMatch?.gatesCleared ??
    localPlayer.checkpoints.filter((c) => c.status === 'UNLOCKED').length;
  const localQuestionsAttempted =
    recordedMatch?.questionsAttempted ??
    localPlayer.checkpoints.reduce((sum, c) => sum + c.attempts, 0);
  const localCorrectAnswers = recordedMatch?.correctAnswers ?? localGatesCleared;
  const hasDisclosures = snapshot.checkpointPuzzles.some(
    (meta) => meta.explanation !== undefined,
  );
  const completedInput =
    recordedMatch || (isOnlineMatch && !hasDisclosures)
      ? null
      : buildCompletedMatchInput(snapshot, localPlayerId);
  const learningSummary = summarizeMatchLearning(
    recordedMatch?.questionOutcomes ??
      derivedPreview?.record?.questionOutcomes ??
      completedInput?.questionOutcomes,
    localQuestionsAttempted,
    localCorrectAnswers,
  );
  const revisionNotes = learningSummary.struggledTopics.slice(0, 2);
  const isSessionOnly =
    !isOnlineMatch &&
    (!progression.persistence.persisted || progression.persistence.storageUnavailable);

  const handleRematch = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    matchStore.reset();
  };

  const rematchState = isOnlineMatch ? online.activeMatch.rematch : null;
  const localRematchVote = rematchState?.votes[localPlayerId] ?? 'PENDING';
  const opponentRematchVote = rematchState?.votes[opponentPlayerId] ?? 'PENDING';
  const canVoteOnlineRematch =
    isOnlineMatch &&
    !isDisconnectForfeit &&
    Boolean(online.activeRoom) &&
    (online.activeRoom?.participants.length ?? 0) >= 2 &&
    online.status === 'CONNECTED';

  const rematchStatusBanner = (() => {
    if (!isOnlineMatch || isDisconnectForfeit) return null;
    if (!rematchState) {
      if (!canVoteOnlineRematch) {
        return {
          tone: 'is-muted',
          text: 'Opponent left the room — rematch unavailable.',
        };
      }
      return null;
    }
    if (rematchState.status === 'ACCEPTED') {
      return {
        tone: 'is-accepted',
        text: 'OPPONENT ACCEPTED · LAUNCHING NEW RACE...',
      };
    }
    if (rematchState.status === 'DECLINED') {
      return {
        tone: 'is-declined',
        text:
          rematchState.declinedBy === localPlayerId
            ? 'REMATCH DECLINED · YOU DECLINED'
            : 'REMATCH DECLINED BY OPPONENT',
      };
    }
    if (rematchState.status === 'EXPIRED') {
      return {
        tone: 'is-expired',
        text: 'REMATCH EXPIRED (TIMED OUT)',
      };
    }
    if (rematchState.status === 'CANCELLED') {
      return {
        tone: 'is-declined',
        text:
          rematchState.reason === 'PLAYER_DISCONNECTED'
            ? 'OPPONENT DISCONNECTED · REMATCH CANCELLED'
            : 'OPPONENT LEFT ROOM · REMATCH CANCELLED',
      };
    }
    // REQUESTED
    if (localRematchVote === 'ACCEPTED' && opponentRematchVote === 'PENDING') {
      return {
        tone: 'is-waiting',
        text: 'REMATCH REQUESTED · WAITING FOR OPPONENT...',
      };
    }
    if (opponentRematchVote === 'ACCEPTED' && localRematchVote === 'PENDING') {
      return {
        tone: 'is-incoming',
        text: `${opponentPlayer.label} REQUESTED A REMATCH!`,
      };
    }
    return null;
  })();

  const showOnlineRequestBtn =
    isOnlineMatch &&
    canVoteOnlineRematch &&
    (!rematchState ||
      (rematchState.status === 'REQUESTED' && localRematchVote === 'ACCEPTED'));
  const showOnlineRespondBtns =
    isOnlineMatch &&
    canVoteOnlineRematch &&
    rematchState?.status === 'REQUESTED' &&
    opponentRematchVote === 'ACCEPTED' &&
    localRematchVote === 'PENDING';

  const handleRequestOnlineRematch = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    if (rematchBusy || !canVoteOnlineRematch) return;
    setRematchBusy(true);
    try {
      await onlineStore.requestRematch();
    } finally {
      setRematchBusy(false);
    }
  };

  const handleRespondOnlineRematch = async (
    e: React.MouseEvent<HTMLButtonElement>,
    action: 'ACCEPT' | 'DECLINE',
  ) => {
    e.currentTarget.blur();
    if (rematchBusy || !canVoteOnlineRematch) return;
    setRematchBusy(true);
    try {
      await onlineStore.respondRematch(action);
    } finally {
      setRematchBusy(false);
    }
  };

  const cardThemeClass = isDraw
    ? 'victory-card--draw'
    : isP1Winner
      ? 'victory-card--p1'
      : 'victory-card--p2';
  const outcomePillClass =
    outcome === 'WIN' ? 'is-win' : outcome === 'DRAW' ? 'is-draw' : 'is-loss';
  const kickerText = isDisconnectForfeit
    ? isDraw
      ? 'MUTUAL DISCONNECT FORFEIT'
      : 'DISCONNECT FORFEIT'
    : isDraw
      ? 'MUTUAL ELIMINATION'
      : isElimination
        ? 'KNOCKOUT ELIMINATION'
        : 'MATCH COMPLETE';
  const titleText = isDisconnectForfeit
    ? isDraw
      ? 'Mutual Disconnect — Draw!'
      : `${winner!.label} Wins by Forfeit!`
    : isDraw
      ? 'Mutual Elimination — Draw!'
      : `${winner!.label} Wins!`;
  const difficultyBadge = <strong>{snapshot.difficulty.toUpperCase()}</strong>;

  return (
    <div className="victory-backdrop" role="dialog" aria-modal="true" data-testid="victory-overlay">
      <div className={`victory-card ${cardThemeClass}`}>
        <div className="victory-top-badges">
          <div className="victory-kicker">{kickerText}</div>
          <span
            className={`victory-outcome-pill ${outcomePillClass}`}
            data-testid="victory-outcome"
          >
            {outcome}
          </span>
        </div>

        <h1 className="victory-title">{titleText}</h1>
        <p className="victory-subtitle">
          {isDisconnectForfeit ? (
            isDraw ? (
              <>Both racers failed to reconnect within 30s · Difficulty: {difficultyBadge}</>
            ) : isLocalWinner ? (
              <>
                Opponent failed to reconnect within the 30s grace period · Difficulty:{' '}
                {difficultyBadge}
              </>
            ) : (
              <>
                Disconnected beyond the 30s grace period · Difficulty: {difficultyBadge}
              </>
            )
          ) : isDraw ? (
            <>Both racers lost all 3 hearts · Difficulty: {difficultyBadge}</>
          ) : isElimination && loser ? (
            <>
              {loser.label} eliminated (0/{loser.maxHearts} hearts) · Difficulty:{' '}
              {difficultyBadge}
            </>
          ) : (
            <>
              Finished in {formatFinishTime(winner?.finishTimeSeconds ?? null)} · Difficulty:{' '}
              {difficultyBadge}
            </>
          )}
        </p>

        {isOnlineMatch && !onlineHasConfirmedRewards ? (
          <section
            className="victory-progression-box victory-online-pending"
            aria-label="Online progression confirmation"
            data-testid="victory-online-pending"
          >
            <div className="victory-xp-header">
              <div className="victory-xp-earned-wrap">
                <span className="victory-xp-label">ONLINE 1V1 REWARDS</span>
                <strong className="victory-pending-text">
                  {online.progression.status === 'ERROR'
                    ? 'Server sync unavailable'
                    : 'Confirming with server...'}
                </strong>
              </div>
              {online.progression.status !== 'LOADING' ? (
                <button
                  type="button"
                  className="victory-retry-sync-btn"
                  onClick={() => void onlineStore.refreshProgression({ force: true })}
                  data-testid="victory-online-retry-btn"
                >
                  Retry Sync
                </button>
              ) : null}
            </div>
            <p className="victory-pending-copy">
              {online.progression.status === 'ERROR'
                ? (online.progression.error ??
                  'Could not verify Online XP rewards yet.')
                : 'Waiting for authoritative server confirmation before displaying XP and level updates.'}
            </p>
          </section>
        ) : null}

        {xpBreakdown ? (
          <section className="victory-progression-box" aria-label="Match progression rewards">
            <div className="victory-xp-header">
              <div className="victory-xp-earned-wrap">
                <span className="victory-xp-label">
                  {isOnlineMatch ? 'ONLINE XP EARNED' : 'XP EARNED'}
                </span>
                <strong className="victory-xp-earned" data-testid="victory-xp-earned">
                  +{xpBreakdown.totalXp} XP
                </strong>
              </div>

              <div className="victory-level-pill-wrap">
                {leveledUp ? (
                  <span className="victory-levelup-tag" data-testid="victory-levelup-badge">
                    LEVEL UP!
                  </span>
                ) : null}
                <span className="victory-level-badge" data-testid="victory-level">
                  LVL {levelProgress.level}
                </span>
                <span className="victory-total-xp" data-testid="victory-total-xp">
                  {levelProgress.totalXp} {isOnlineMatch ? 'Online Total XP' : 'Total XP'}
                </span>
              </div>
            </div>

            {onlineNewBadges.length > 0 ? (
              <div className="victory-badges-unlocked" data-testid="victory-online-badges">
                {onlineNewBadges.map((badge) => (
                  <span key={badge.rewardKey} className="victory-badge-chip">
                    {badge.label}
                  </span>
                ))}
              </div>
            ) : null}

            <div className="victory-xp-progress">
              <div className="victory-xp-progress-meta">
                <span>
                  {levelProgress.xpIntoLevel} / {levelProgress.xpRequiredForNextLevel} XP
                </span>
                <span>
                  {levelProgress.xpToNextLevel} XP to LVL {levelProgress.level + 1}
                </span>
              </div>
              <div
                className="victory-xp-track"
                role="progressbar"
                aria-label="Updated level XP progress"
                aria-valuenow={levelProgress.progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="victory-xp-fill"
                  style={{ width: `${levelProgress.progressPercent}%` }}
                />
              </div>
            </div>

            <div className="victory-xp-breakdown" data-testid="victory-xp-breakdown">
              <div className="victory-breakdown-item">
                <span>Correct Answers ({localCorrectAnswers})</span>
                <strong>+{xpBreakdown.correctAnswerXp} XP</strong>
              </div>
              <div className="victory-breakdown-item">
                <span>Race Completion</span>
                <strong>+{xpBreakdown.completionXp} XP</strong>
              </div>
              <div className="victory-breakdown-item">
                <span>Victory Bonus</span>
                <strong>+{xpBreakdown.victoryBonusXp} XP</strong>
              </div>
            </div>

            {isSessionOnly ? (
              <div
                className="progression-session-notice victory-persistence-notice"
                role="status"
                data-testid="victory-persistence-warning"
              >
                Session-only mode: browser storage is unavailable, so earned XP will not
                persist after closing this tab.
              </div>
            ) : null}
          </section>
        ) : null}

        <section
          className="victory-learning-box"
          aria-label="Post-race DSA learning summary"
          data-testid="victory-learning-summary"
        >
          <div className="victory-learning-header">
            <span className="victory-learning-title">DSA LEARNING SUMMARY</span>
            <span
              className="victory-learning-accuracy"
              data-testid="victory-match-accuracy"
            >
              Accuracy:{' '}
              <strong>
                {learningSummary.matchAccuracyPercent === null
                  ? '—'
                  : `${learningSummary.matchAccuracyPercent}%`}
              </strong>{' '}
              ({learningSummary.correctAnswers}/{learningSummary.questionsAttempted})
            </span>
          </div>

          {learningSummary.questionsAttempted === 0 ? (
            <p className="victory-learning-empty" data-testid="victory-learning-empty">
              No checkpoint questions were attempted in this race.
            </p>
          ) : (
            <div className="victory-learning-body">
              {learningSummary.masteredTopics.length > 0 ? (
                <div className="victory-topic-group" data-testid="victory-mastered-topics">
                  <span className="victory-topic-label">Strong Topics</span>
                  <div className="victory-topic-chips">
                    {learningSummary.masteredTopics.map((topic) => (
                      <span key={topic} className="victory-topic-chip is-strong">
                        {topic}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {learningSummary.struggledTopics.length > 0 ? (
                <div className="victory-topic-group" data-testid="victory-struggled-topics">
                  <span className="victory-topic-label">Needs Review</span>
                  <div className="victory-topic-chips">
                    {learningSummary.struggledTopics.map((item, idx) => (
                      <span
                        key={`${item.topic}-${idx}`}
                        className="victory-topic-chip is-review"
                      >
                        {item.topic} ({item.solved ? `${item.attempts} tries` : 'Missed'})
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {revisionNotes.length > 0 ? (
                <div className="victory-revision-notes" data-testid="victory-revision-notes">
                  {revisionNotes.map((item, idx) => (
                    <p key={`${item.topic}-note-${idx}`} className="victory-revision-item">
                      <strong>{item.topic}:</strong>{' '}
                      {item.explanation ??
                        `Solved in ${item.attempts} attempts — review core ${item.topic} concepts.`}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </section>

        <div className="victory-stats-grid">
          <div className={`victory-stat-box victory-stat-box--${localCardVariant}`}>
            <div className="victory-stat-name">{localPlayer.label}</div>
            <div className="victory-stat-row">
              <span>Progress</span>
              <strong>{Math.round(localPlayer.progress * 100)}%</strong>
            </div>
            <div className="victory-stat-row">
              <span>Finish Time</span>
              <strong>
                {localPlayer.status === 'ELIMINATED'
                  ? 'Eliminated'
                  : formatFinishTime(localPlayer.finishTimeSeconds)}
              </strong>
            </div>
            <div className="victory-stat-row">
              <span>Hearts</span>
              <strong>
                {localPlayer.hearts}/{localPlayer.maxHearts}
              </strong>
            </div>
            <div className="victory-stat-row">
              <span>Gates Cleared</span>
              <strong>
                {localGatesCleared}/{snapshot.checkpointCount}
              </strong>
            </div>
            <div className="victory-stat-row">
              <span>Questions</span>
              <strong>
                {localCorrectAnswers}/{localQuestionsAttempted} correct
              </strong>
            </div>
          </div>

          <div className={`victory-stat-box victory-stat-box--${opponentCardVariant}`}>
            <div className="victory-stat-name">{opponentPlayer.label}</div>
            <div className="victory-stat-row">
              <span>Progress</span>
              <strong>{Math.round(opponentPlayer.progress * 100)}%</strong>
            </div>
            <div className="victory-stat-row">
              <span>Finish Time</span>
              <strong>
                {opponentPlayer.status === 'ELIMINATED'
                  ? 'Eliminated'
                  : formatFinishTime(opponentPlayer.finishTimeSeconds)}
              </strong>
            </div>
            <div className="victory-stat-row">
              <span>Hearts</span>
              <strong>
                {opponentPlayer.hearts}/{opponentPlayer.maxHearts}
              </strong>
            </div>
            <div className="victory-stat-row">
              <span>Gates Cleared</span>
              <strong>
                {opponentPlayer.checkpoints.filter((c) => c.status === 'UNLOCKED').length}/
                {snapshot.checkpointCount}
              </strong>
            </div>
            <div className="victory-stat-row">
              <span>Total Attempts</span>
              <strong>
                {opponentPlayer.checkpoints.reduce((sum, c) => sum + c.attempts, 0)}
              </strong>
            </div>
          </div>
        </div>

        {isOnlineMatch && rematchStatusBanner ? (
          <div
            className={`victory-rematch-banner ${rematchStatusBanner.tone}`}
            role="status"
            data-testid="victory-rematch-status"
          >
            {rematchStatusBanner.text}
          </div>
        ) : null}

        {isOnlineMatch && online.error && !rematchStatusBanner ? (
          <div
            className="victory-rematch-banner is-declined"
            role="alert"
            data-testid="victory-rematch-error"
          >
            {online.error}
          </div>
        ) : null}

        <div className={onReturnToLobby || isOnlineMatch ? 'victory-actions' : undefined}>
          {!isOnlineMatch ? (
            <button
              type="button"
              className="victory-rematch-btn"
              onClick={handleRematch}
              data-testid="victory-rematch-btn"
            >
              Play Again
            </button>
          ) : showOnlineRespondBtns ? (
            <>
              <button
                type="button"
                className="victory-rematch-btn"
                disabled={rematchBusy}
                onClick={(e) => void handleRespondOnlineRematch(e, 'ACCEPT')}
                data-testid="victory-rematch-accept-btn"
              >
                {rematchBusy ? 'Accepting...' : 'Accept Rematch'}
              </button>
              <button
                type="button"
                className="victory-lobby-btn victory-decline-btn"
                disabled={rematchBusy}
                onClick={(e) => void handleRespondOnlineRematch(e, 'DECLINE')}
                data-testid="victory-rematch-decline-btn"
              >
                Decline
              </button>
            </>
          ) : showOnlineRequestBtn ? (
            <button
              type="button"
              className="victory-rematch-btn"
              disabled={
                rematchBusy ||
                (rematchState?.status === 'REQUESTED' && localRematchVote === 'ACCEPTED')
              }
              onClick={(e) => void handleRequestOnlineRematch(e)}
              data-testid="victory-rematch-btn"
            >
              {rematchState?.status === 'REQUESTED' && localRematchVote === 'ACCEPTED'
                ? 'WAITING FOR OPPONENT...'
                : rematchBusy
                  ? 'Requesting...'
                  : 'REMATCH'}
            </button>
          ) : null}

          {onReturnToLobby ? (
            <button
              type="button"
              className="victory-lobby-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                onReturnToLobby();
              }}
              data-testid="victory-lobby-btn"
            >
              Return to Lobby
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
