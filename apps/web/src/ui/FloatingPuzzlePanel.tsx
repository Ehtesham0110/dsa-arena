import { useEffect } from 'react';
import type { PlayerUiSnapshot } from '../bridge/matchStore';
import { submitActiveRaceAnswer } from '../bridge/raceSessionSource';
import { useOnlineState } from '../online/onlineStore';
import { PUZZLE_CATEGORY_LABELS } from '@dsa-arena/shared';
import type { PlayerId } from '@dsa-arena/shared';
import { useMatchSnapshot } from './useMatchSnapshot';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

interface PlayerPuzzleCardProps {
  readonly player: PlayerUiSnapshot;
  readonly playerId: PlayerId;
  readonly totalCheckpoints: number;
  readonly enableNumberHotkeys: boolean;
  readonly externalSubmissionLocked?: boolean;
}

function PlayerPuzzleCard({
  player,
  playerId,
  totalCheckpoints,
  enableNumberHotkeys,
  externalSubmissionLocked = false,
}: PlayerPuzzleCardProps) {
  const isAtCheckpoint =
    player.status === 'AT_CHECKPOINT' && player.activePuzzle !== null;
  const unlockedBanner =
    player.status === 'RACING' ? player.lastUnlockedCheckpoint : null;
  const isUnlockedBanner = unlockedBanner !== null;

  const activePuzzleId = player.activePuzzle?.id ?? null;
  const optionCount = player.activePuzzle?.options.length ?? 0;
  const isCooldown = player.cooldownRemainingSeconds > 0;
  const isExpired = player.timeRemainingSeconds <= 0 && !isCooldown;
  const submissionsLocked =
    !isAtCheckpoint || isCooldown || isExpired || externalSubmissionLocked;

  useEffect(() => {
    if (
      !enableNumberHotkeys ||
      !isAtCheckpoint ||
      !activePuzzleId ||
      optionCount <= 0 ||
      submissionsLocked
    ) {
      return undefined;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const num = Number(event.key);
      if (Number.isInteger(num) && num >= 1 && num <= optionCount) {
        submitActiveRaceAnswer(playerId, num - 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    enableNumberHotkeys,
    isAtCheckpoint,
    activePuzzleId,
    optionCount,
    submissionsLocked,
    playerId,
  ]);

  if (!isAtCheckpoint && !isUnlockedBanner) {
    return null;
  }

  const variant = playerId === 'player1' ? 'p1' : 'p2';

  if (isUnlockedBanner && unlockedBanner) {
    return (
      <div
        className={`puzzle-unlocked-toast puzzle-unlocked-toast--${variant}`}
        data-testid={`unlocked-banner-${playerId}`}
      >
        <div className="puzzle-unlocked-header">
          <span className={`puzzle-player-tag puzzle-player-tag--${variant}`}>
            {player.label}
          </span>
          <span className="puzzle-unlocked-title">
            Gate {unlockedBanner.checkpointIndex + 1} Unlocked!
          </span>
        </div>
        {unlockedBanner.explanation ? (
          <p className="puzzle-unlocked-explanation">{unlockedBanner.explanation}</p>
        ) : null}
      </div>
    );
  }

  const puzzle = player.activePuzzle!;
  const isUrgent = !isCooldown && player.timeRemainingSeconds <= 5;
  const displayTimer = isCooldown
    ? player.cooldownRemainingSeconds
    : player.timeRemainingSeconds;

  const isWrongFeedback = player.feedback.kind === 'INCORRECT';

  return (
    <section
      key={isWrongFeedback ? `wrong-${player.attempts}` : 'steady'}
      className={`puzzle-card puzzle-card--${variant} ${
        isWrongFeedback ? 'puzzle-card--wrong-shake' : ''
      }`}
      aria-label={`${player.label} Checkpoint Puzzle`}
      data-testid={`puzzle-panel-${playerId}`}
    >
      <div className="puzzle-card-header">
        <div className="puzzle-badges">
          <span className={`puzzle-player-tag puzzle-player-tag--${variant}`}>
            {player.label}
          </span>
          <span className="puzzle-chip puzzle-chip--category">
            {PUZZLE_CATEGORY_LABELS[puzzle.category]}
          </span>
          <span className="puzzle-chip">{puzzle.topic}</span>
          <span className={`puzzle-chip puzzle-chip--${puzzle.difficulty}`}>
            {puzzle.difficulty.toUpperCase()}
          </span>
          <span className="puzzle-gate-label">
            Gate {player.currentCheckpointIndex + 1}/{totalCheckpoints}
          </span>
        </div>

        <div className="puzzle-meta-right">
          <span
            className={`puzzle-hearts puzzle-hearts--${variant}`}
            data-testid={`puzzle-hearts-${playerId}`}
            title={`${player.hearts} of ${player.maxHearts} hearts remaining`}
          >
            {Array.from({ length: player.maxHearts }, (_, idx) => (
              <span
                key={idx}
                className={idx < player.hearts ? 'puzzle-heart is-full' : 'puzzle-heart is-lost'}
                aria-hidden="true"
              >
                ♥
              </span>
            ))}
          </span>
          <span className="puzzle-attempts" data-testid={`attempts-${playerId}`}>
            Attempts: {player.attempts}
          </span>
          <span
            className={`puzzle-timer ${isUrgent ? 'is-urgent' : ''} ${
              isCooldown ? 'is-cooldown' : ''
            }`}
            data-testid={`timer-${playerId}`}
          >
            {isCooldown
              ? `Retry in ${displayTimer.toFixed(1)}s`
              : `${displayTimer.toFixed(1)}s`}
          </span>
        </div>
      </div>

      <h2 className="puzzle-question">{puzzle.question}</h2>

      {puzzle.codeSnippet ? (
        <pre className="puzzle-code" data-testid={`code-${playerId}`}>
          <code>{puzzle.codeSnippet}</code>
        </pre>
      ) : null}

      <div className="puzzle-options">
        {puzzle.options.map((option, index) => {
          const wasLastWrong =
            player.feedback.kind === 'INCORRECT' &&
            player.activeCheckpoint?.lastSelectedOptionIndex === index;

          return (
            <button
              key={`${puzzle.id}-opt-${index}`}
              type="button"
              disabled={submissionsLocked}
              onClick={(e) => {
                e.currentTarget.blur();
                submitActiveRaceAnswer(playerId, index);
              }}
              className={`puzzle-option-btn ${wasLastWrong ? 'is-wrong' : ''}`}
              data-testid={`option-${playerId}-${index}`}
            >
              <span className="puzzle-option-key">
                {enableNumberHotkeys ? index + 1 : OPTION_LETTERS[index] ?? index + 1}
              </span>
              <span className="puzzle-option-text">{option}</span>
            </button>
          );
        })}
      </div>

      {player.feedback.kind === 'INCORRECT' || player.feedback.kind === 'TIMED_OUT' ? (
        <div
          className={`puzzle-feedback puzzle-feedback--${player.feedback.kind.toLowerCase()}`}
          role="status"
          data-testid={`feedback-${playerId}`}
        >
          {player.feedback.message}
        </div>
      ) : null}
    </section>
  );
}

export function FloatingPuzzlePanel() {
  const snapshot = useMatchSnapshot();
  const online = useOnlineState();

  if (snapshot.status === 'FINISHED') {
    return null;
  }

  const isLocalTwoPlayer = snapshot.player2Mode === 'LOCAL_HUMAN';
  const isOnlineMatch = snapshot.player2Mode === 'ONLINE_HUMAN';
  const localPlayerId = snapshot.localPlayerId;
  const localPlayer = snapshot.players[localPlayerId];
  const onlineLocked =
    isOnlineMatch &&
    (online.activeMatch.phase !== 'RACING' ||
      online.activeMatch.pendingAnswerCheckpointIndex ===
        localPlayer.currentCheckpointIndex);
  if (isLocalTwoPlayer) {
    return (
      <div className="puzzle-overlay puzzle-overlay--dual">
        <div className="puzzle-slot puzzle-slot--p1">
          <PlayerPuzzleCard
            player={snapshot.players.player1}
            playerId="player1"
            totalCheckpoints={snapshot.checkpointCount}
            enableNumberHotkeys
          />
        </div>

        <div className="puzzle-slot puzzle-slot--p2">
          <PlayerPuzzleCard
            player={snapshot.players.player2}
            playerId="player2"
            totalCheckpoints={snapshot.checkpointCount}
            enableNumberHotkeys={false}
          />
        </div>
      </div>
    );
  }

  const slotVariant = localPlayerId === 'player1' ? 'p1' : 'p2';

  return (
    <div className="puzzle-overlay puzzle-overlay--single">
      <div className={`puzzle-slot puzzle-slot--${slotVariant}`}>
        <PlayerPuzzleCard
          player={localPlayer}
          playerId={localPlayerId}
          totalCheckpoints={snapshot.checkpointCount}
          enableNumberHotkeys
          externalSubmissionLocked={onlineLocked}
        />
      </div>
    </div>
  );
}
