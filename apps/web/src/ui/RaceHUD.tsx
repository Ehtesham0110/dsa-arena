import { getOpponentPlayerId, matchStore } from '../bridge/matchStore';
import type { PlayerUiSnapshot } from '../bridge/matchStore';
import type { Player2Mode } from '@dsa-arena/shared';
import { useMatchSnapshot } from './useMatchSnapshot';

function formatMatchTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatStatusLabel(player: PlayerUiSnapshot): string {
  if (player.status === 'FINISHED') return 'FINISHED';
  if (player.status === 'AT_CHECKPOINT') return 'AT GATE';
  return 'RACING';
}

function PlayerProgressCard({
  player,
  variant,
  isLocal,
  showRoleTag,
  alignRight = false,
}: {
  readonly player: PlayerUiSnapshot;
  readonly variant: 'p1' | 'p2';
  readonly isLocal: boolean;
  readonly showRoleTag: boolean;
  readonly alignRight?: boolean;
}) {
  const percent = Math.round(player.progress * 100);
  const completedCount = player.checkpoints.filter((cp) => cp.status === 'UNLOCKED').length;
  const totalCount = player.checkpoints.length;
  const currentGate =
    completedCount >= totalCount
      ? 'Finish Sprint'
      : `Gate ${player.currentCheckpointIndex + 1}/${totalCount}`;
  const laneHint = player.id === 'player1' ? 'Left' : 'Right';
  const roleLabel = showRoleTag ? (isLocal ? 'YOU' : 'RIVAL') : null;

  return (
    <div
      className={`hud-player-card hud-player-card--${variant} ${
        alignRight ? 'hud-player-card--right' : ''
      }`}
      data-perspective-role={isLocal ? 'local' : 'opponent'}
      data-testid={`hud-${player.id}`}
    >
      <div className="hud-player-top">
        <span className={`hud-player-badge hud-player-badge--${variant}`}>
          {player.id === 'player1' ? 'P1' : 'P2'}
        </span>
        <span className="hud-player-name">{player.label}</span>
        {roleLabel ? (
          <span
            className="hud-player-role"
            data-testid={`hud-role-${player.id}`}
          >
            {roleLabel} · {laneHint}
          </span>
        ) : null}
        <span
          className={`hud-status-pill hud-status-pill--${player.status.toLowerCase()}`}
        >
          {formatStatusLabel(player)}
        </span>
      </div>

      <div className="hud-progress-track" aria-label={`${player.label} race progress`}>
        <div
          className={`hud-progress-fill hud-progress-fill--${variant}`}
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="hud-player-meta">
        <span>{percent}%</span>
        <span>{currentGate}</span>
        <span className="hud-cp-pips" aria-label="Checkpoints completed">
          {player.checkpoints.map((cp) => (
            <span
              key={cp.checkpointIndex}
              className={`hud-cp-pip ${
                cp.status === 'UNLOCKED' ? 'hud-cp-pip--unlocked' : ''
              }`}
              title={`Checkpoint ${cp.checkpointIndex + 1}: ${cp.status}`}
            />
          ))}
          <span className="hud-cp-count">
            {completedCount}/{totalCount}
          </span>
        </span>
      </div>
    </div>
  );
}

export interface RaceHUDProps {
  readonly onReturnToLobby?: () => void;
}

export function RaceHUD({ onReturnToLobby }: RaceHUDProps = {}) {
  const snapshot = useMatchSnapshot();
  const isLocalTwoPlayer = snapshot.player2Mode === 'LOCAL_HUMAN';
  const leftId = isLocalTwoPlayer ? 'player1' : snapshot.localPlayerId;
  const rightId = getOpponentPlayerId(leftId);
  const leftPlayer = snapshot.players[leftId];
  const rightPlayer = snapshot.players[rightId];
  const leadGapPercent = Math.round((leftPlayer.progress - rightPlayer.progress) * 100);
  const leftBadge = leftPlayer.id === 'player1' ? 'P1' : 'P2';
  const rightBadge = rightPlayer.id === 'player1' ? 'P1' : 'P2';

  const handleModeChange = (
    e: React.MouseEvent<HTMLButtonElement>,
    mode: Player2Mode,
  ) => {
    e.currentTarget.blur();
    matchStore.setPlayer2Mode(mode);
  };

  const handleReset = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    matchStore.reset();
  };

  return (
    <header className="race-hud" aria-label="Race HUD">
      <PlayerProgressCard
        player={leftPlayer}
        variant={leftPlayer.id === 'player1' ? 'p1' : 'p2'}
        isLocal={leftPlayer.id === snapshot.localPlayerId}
        showRoleTag={!isLocalTwoPlayer}
      />

      <div className="hud-center-panel">
        <div className="hud-center-top">
          <span className="hud-brand">DSA ARENA</span>
          <span className={`hud-diff-badge hud-diff-badge--${snapshot.difficulty}`}>
            {snapshot.difficulty.toUpperCase()}
          </span>
          <span className="hud-timer" data-testid="match-timer">
            {formatMatchTime(snapshot.elapsedSeconds)}
          </span>
        </div>

        <div className="hud-center-controls">
          <div className="hud-mode-switch" role="group" aria-label="Player 2 mode">
            <button
              type="button"
              className={`hud-mode-btn ${
                snapshot.player2Mode === 'AUTO_RIVAL' ? 'is-active' : ''
              }`}
              onClick={(e) => handleModeChange(e, 'AUTO_RIVAL')}
            >
              Auto-Rival
            </button>
            <button
              type="button"
              className={`hud-mode-btn ${
                snapshot.player2Mode === 'LOCAL_HUMAN' ? 'is-active' : ''
              }`}
              onClick={(e) => handleModeChange(e, 'LOCAL_HUMAN')}
            >
              2P Local
            </button>
          </div>

          <button
            type="button"
            className="hud-reset-btn"
            onClick={handleReset}
            data-testid="hud-reset-btn"
          >
            Reset
          </button>

          {onReturnToLobby ? (
            <button
              type="button"
              className="hud-reset-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                onReturnToLobby();
              }}
              data-testid="hud-lobby-btn"
            >
              Lobby
            </button>
          ) : null}
        </div>

        <div className="hud-center-sub">
          <span className="hud-controls-hint" data-testid="hud-controls-hint">
            {isLocalTwoPlayer ? (
              <>
                P1: <kbd>WASD</kbd>+<kbd>Space</kbd> · P2: <kbd>Arrows</kbd>+<kbd>R-Shift</kbd>
              </>
            ) : (
              <>
                {leftBadge}: <kbd>WASD</kbd>+<kbd>Space</kbd> · Rival: Auto
              </>
            )}
          </span>
          <span className="hud-gap-indicator" data-testid="opponent-gap">
            {leadGapPercent === 0
              ? 'Neck & Neck'
              : leadGapPercent > 0
                ? `${leftBadge} +${leadGapPercent}%`
                : `${rightBadge} +${Math.abs(leadGapPercent)}%`}
          </span>
        </div>
      </div>

      <PlayerProgressCard
        player={rightPlayer}
        variant={rightPlayer.id === 'player1' ? 'p1' : 'p2'}
        isLocal={false}
        showRoleTag={!isLocalTwoPlayer}
        alignRight
      />
    </header>
  );
}
