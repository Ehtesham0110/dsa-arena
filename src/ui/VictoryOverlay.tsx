import { matchStore } from '../bridge/matchStore';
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

  if (snapshot.status !== 'FINISHED' || !snapshot.winnerId) {
    return null;
  }

  const winner = snapshot.players[snapshot.winnerId];
  const p1 = snapshot.players.player1;
  const p2 = snapshot.players.player2;
  const isP1Winner = snapshot.winnerId === 'player1';

  const handleRematch = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    matchStore.reset();
  };

  return (
    <div className="victory-backdrop" role="dialog" aria-modal="true" data-testid="victory-overlay">
      <div className={`victory-card victory-card--${isP1Winner ? 'p1' : 'p2'}`}>
        <div className="victory-kicker">MATCH COMPLETE</div>
        <h1 className="victory-title">{winner.label} Wins!</h1>
        <p className="victory-subtitle">
          Finished in {formatFinishTime(winner.finishTimeSeconds)} · Difficulty:{' '}
          <strong>{snapshot.difficulty.toUpperCase()}</strong>
        </p>

        <div className="victory-stats-grid">
          <div className="victory-stat-box victory-stat-box--p1">
            <div className="victory-stat-name">{p1.label}</div>
            <div className="victory-stat-row">
              <span>Progress</span>
              <strong>{Math.round(p1.progress * 100)}%</strong>
            </div>
            <div className="victory-stat-row">
              <span>Finish Time</span>
              <strong>{formatFinishTime(p1.finishTimeSeconds)}</strong>
            </div>
            <div className="victory-stat-row">
              <span>Gates Cleared</span>
              <strong>
                {p1.checkpoints.filter((c) => c.status === 'UNLOCKED').length}/
                {snapshot.checkpointCount}
              </strong>
            </div>
            <div className="victory-stat-row">
              <span>Total Attempts</span>
              <strong>
                {p1.checkpoints.reduce((sum, c) => sum + c.attempts, 0)}
              </strong>
            </div>
          </div>

          <div className="victory-stat-box victory-stat-box--p2">
            <div className="victory-stat-name">{p2.label}</div>
            <div className="victory-stat-row">
              <span>Progress</span>
              <strong>{Math.round(p2.progress * 100)}%</strong>
            </div>
            <div className="victory-stat-row">
              <span>Finish Time</span>
              <strong>{formatFinishTime(p2.finishTimeSeconds)}</strong>
            </div>
            <div className="victory-stat-row">
              <span>Gates Cleared</span>
              <strong>
                {p2.checkpoints.filter((c) => c.status === 'UNLOCKED').length}/
                {snapshot.checkpointCount}
              </strong>
            </div>
            <div className="victory-stat-row">
              <span>Total Attempts</span>
              <strong>
                {p2.checkpoints.reduce((sum, c) => sum + c.attempts, 0)}
              </strong>
            </div>
          </div>
        </div>

        <div className={onReturnToLobby ? 'victory-actions' : undefined}>
          <button
            type="button"
            className="victory-rematch-btn"
            onClick={handleRematch}
            data-testid="victory-rematch-btn"
          >
            Play Again
          </button>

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
