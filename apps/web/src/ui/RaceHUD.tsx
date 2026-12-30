import { useEffect, useRef } from 'react';
import { getOpponentPlayerId, matchStore } from '../bridge/matchStore';
import type { PlayerUiSnapshot } from '../bridge/matchStore';
import { useOnlineState } from '../online/onlineStore';
import { soundEngine, useSoundMuted } from '../audio/soundEngine';
import {
  createOvertakeTrackerState,
  stepOvertakeTracker,
} from '../scene/cinematicFeedback';
import type { OvertakeTrackerState } from '../scene/cinematicFeedback';
import { useMatchSnapshot } from './useMatchSnapshot';

function formatMatchTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatStatusLabel(player: PlayerUiSnapshot): string {
  if (player.status === 'ELIMINATED') return 'ELIMINATED';
  if (player.status === 'FINISHED') return 'FINISHED';
  if (player.status === 'AT_CHECKPOINT') return 'AT GATE';
  return 'RACING';
}

function PlayerHearts({
  playerId,
  hearts,
  maxHearts,
  variant,
}: {
  readonly playerId: PlayerUiSnapshot['id'];
  readonly hearts: number;
  readonly maxHearts: number;
  readonly variant: 'p1' | 'p2';
}) {
  return (
    <div
      className={`hud-hearts hud-hearts--${variant}`}
      data-testid={`hearts-${playerId}`}
      aria-label={`${hearts} of ${maxHearts} hearts remaining`}
    >
      {Array.from({ length: maxHearts }, (_, idx) => {
        const isFull = idx < hearts;
        return (
          <span
            key={idx}
            className={`hud-heart ${isFull ? 'is-full' : 'is-lost'}`}
            data-heart-state={isFull ? 'full' : 'lost'}
          >
            <svg
              viewBox="0 0 24 24"
              width="13"
              height="13"
              aria-hidden="true"
              className="hud-heart-icon"
            >
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
            </svg>
          </span>
        );
      })}
    </div>
  );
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
      } ${player.status === 'ELIMINATED' ? 'hud-player-card--eliminated' : ''}`}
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
        <PlayerHearts
          playerId={player.id}
          hearts={player.hearts}
          maxHearts={player.maxHearts}
          variant={variant}
        />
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

interface ControlKeyDockProps {
  readonly badge: 'P1' | 'P2';
  readonly variant: 'p1' | 'p2';
  readonly scheme: 'wasd' | 'arrows';
}

function ControlKeyDock({ badge, variant, scheme }: ControlKeyDockProps) {
  const keys =
    scheme === 'wasd'
      ? {
          up: 'W',
          left: 'A',
          down: 'S',
          right: 'D',
          jump: 'Space',
          label: `${badge} WASD movement, S slide, and Space jump controls`,
        }
      : {
          up: '↑',
          left: '←',
          down: '↓',
          right: '→',
          jump: 'R-Shift',
          label: `${badge} Arrow keys movement, Down Arrow slide, and Right Shift jump controls`,
        };

  return (
    <div
      className={`hud-keydock hud-keydock--${variant}`}
      data-testid={`controls-dock-${variant === 'p1' ? 'player1' : 'player2'}`}
      aria-label={keys.label}
    >
      <span className="hud-keydock-badge">{badge}:</span>
      <div className="hud-keydock-pad">
        <div className="hud-keycap-cluster">
          <span aria-hidden="true" />
          <kbd className="hud-keycap">{keys.up}</kbd>
          <span aria-hidden="true" />
          <kbd className="hud-keycap">{keys.left}</kbd>
          <kbd className="hud-keycap">{keys.down}</kbd>
          <kbd className="hud-keycap">{keys.right}</kbd>
        </div>
        <div className="hud-keydock-jump">
          <kbd className="hud-keycap hud-keycap--wide">{keys.jump}</kbd>
          <span className="hud-keydock-sub">
            Jump · {keys.down} Slide
          </span>
        </div>
      </div>
    </div>
  );
}

export interface RaceHUDProps {
  readonly onReturnToLobby?: () => void;
}

export function RaceHUD({ onReturnToLobby }: RaceHUDProps = {}) {
  const snapshot = useMatchSnapshot();
  const online = useOnlineState();
  const isMuted = useSoundMuted();
  const overtakeRef = useRef<OvertakeTrackerState>(createOvertakeTrackerState());
  const prevElapsedRef = useRef(snapshot.elapsedSeconds);
  const dt = Math.max(0, snapshot.elapsedSeconds - prevElapsedRef.current);
  prevElapsedRef.current = snapshot.elapsedSeconds;

  overtakeRef.current = stepOvertakeTracker(
    overtakeRef.current,
    snapshot.players.player1.position.z,
    snapshot.players.player2.position.z,
    snapshot.elapsedSeconds,
    dt > 0 ? dt : 0.1,
  );
  const overtakeBanner =
    snapshot.status === 'RACING' ? overtakeRef.current.activeBanner : null;

  useEffect(() => {
    overtakeRef.current = createOvertakeTrackerState();
  }, [snapshot.matchId]);

  const isLocalTwoPlayer = snapshot.player2Mode === 'LOCAL_HUMAN';
  const isOnlineMode = snapshot.player2Mode === 'ONLINE_HUMAN';
  const isFinished = snapshot.status === 'FINISHED';
  const onlineCountdownSec =
    isOnlineMode && online.activeMatch.phase === 'COUNTDOWN'
      ? Math.max(0, online.activeMatch.countdownRemainingMs / 1000)
      : 0;
  const activeCountdownSec = isOnlineMode
    ? onlineCountdownSec
    : (snapshot.countdownRemainingSeconds ?? 0);
  const isCountdown = !isFinished && activeCountdownSec > 0;
  const countdownBeat = isCountdown
    ? Math.max(1, Math.min(3, Math.ceil(activeCountdownSec)))
    : 0;
  const showGoOverlay =
    !isFinished &&
    !isCountdown &&
    snapshot.hasCountdown &&
    snapshot.elapsedSeconds < 0.75;
  const countdownOverlayText = isCountdown
    ? String(countdownBeat)
    : showGoOverlay
      ? 'GO!'
      : null;
  const leftId = isLocalTwoPlayer ? 'player1' : snapshot.localPlayerId;
  const rightId = getOpponentPlayerId(leftId);
  const opponentConn =
    isOnlineMode && online.activeMatch.connections
      ? online.activeMatch.connections[rightId]
      : null;
  const isLocalReconnecting = isOnlineMode && online.activeMatch.reconnecting;
  const localReconnectSeconds = isLocalReconnecting
    ? Math.max(1, Math.ceil(online.activeMatch.localGraceRemainingMs / 1000))
    : 0;
  const isOpponentDisconnected =
    isOnlineMode && !isFinished && opponentConn !== null && !opponentConn.connected;
  const opponentGraceSeconds = isOpponentDisconnected && opponentConn
    ? Math.max(0, Math.ceil(opponentConn.graceRemainingMs / 1000))
    : 0;
  const onlineStatusNote =
    isOnlineMode && online.activeMatch.error
      ? online.activeMatch.error.message
      : isOnlineMode && !isLocalReconnecting && online.status !== 'CONNECTED'
        ? `Connection: ${online.status}`
        : null;
  const recoveryNotice =
    isOnlineMode &&
    !isLocalReconnecting &&
    !isOpponentDisconnected &&
    !onlineStatusNote
      ? online.activeMatch.recoveryNotice
      : null;
  const leftPlayer = snapshot.players[leftId];
  const rightPlayer = snapshot.players[rightId];
  const leadGapPercent = Math.round((leftPlayer.progress - rightPlayer.progress) * 100);
  const leftBadge = leftPlayer.id === 'player1' ? 'P1' : 'P2';
  const rightBadge = rightPlayer.id === 'player1' ? 'P1' : 'P2';
  const modeBadgeLabel =
    snapshot.player2Mode === 'AUTO_RIVAL'
      ? 'AI Mode'
      : snapshot.player2Mode === 'ONLINE_HUMAN'
        ? 'Online 1v1'
        : '2P Local';

  const handleReset = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    matchStore.reset();
  };

  const showP1Controls =
    !isFinished &&
    (isLocalTwoPlayer || snapshot.localPlayerId === 'player1') &&
    !snapshot.players.player1.activePuzzle;
  const showP2Controls =
    !isFinished &&
    (isLocalTwoPlayer || snapshot.localPlayerId === 'player2') &&
    !snapshot.players.player2.activePuzzle;

  return (
    <>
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
          <div className="hud-mode-switch" aria-label="Match mode">
            <span className="hud-mode-btn is-active" data-testid="hud-mode-badge">
              {modeBadgeLabel}
            </span>
          </div>

          {!isOnlineMode ? (
            <button
              type="button"
              className="hud-reset-btn"
              onClick={handleReset}
              data-testid="hud-reset-btn"
            >
              Reset
            </button>
          ) : null}

          <button
            type="button"
            className={`hud-reset-btn hud-mute-btn ${isMuted ? 'is-muted' : ''}`}
            onClick={(e) => {
              e.currentTarget.blur();
              soundEngine.unlockFromGesture();
              soundEngine.toggleMute();
            }}
            aria-pressed={isMuted}
            aria-label={isMuted ? 'Unmute game sound effects' : 'Mute game sound effects'}
            data-testid="hud-mute-btn"
          >
            {isMuted ? 'Muted' : 'SFX On'}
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

        <div className="hud-center-sub hud-center-sub--clean">
          {isLocalReconnecting ? (
            <span
              className="hud-overtake-pill hud-overtake-pill--p2"
              data-testid="hud-reconnecting-badge"
            >
              RECONNECTING... ({localReconnectSeconds}s)
            </span>
          ) : onlineStatusNote ? (
            <span className="hud-gap-indicator" data-testid="hud-online-status">
              {onlineStatusNote}
            </span>
          ) : isOpponentDisconnected ? (
            <span
              className="hud-overtake-pill hud-overtake-pill--p2"
              data-testid="hud-opponent-disconnected"
            >
              OPPONENT DISCONNECTED · {opponentGraceSeconds}s GRACE
            </span>
          ) : isCountdown ? (
            <span
              className="hud-overtake-pill hud-overtake-pill--p1"
              data-testid="hud-countdown-badge"
            >
              STARTING IN {countdownBeat}...
            </span>
          ) : recoveryNotice ? (
            <span
              className="hud-overtake-pill hud-overtake-pill--p1"
              data-testid="hud-recovery-notice"
            >
              {recoveryNotice}
            </span>
          ) : overtakeBanner ? (
            <span
              className={`hud-overtake-pill hud-overtake-pill--${
                overtakeBanner.overtakenBy === 'player1' ? 'p1' : 'p2'
              }`}
              data-testid="hud-overtake-badge"
            >
              OVERTAKE · {overtakeBanner.overtakenBy === 'player1' ? 'P1' : 'P2'} LEADS!
            </span>
          ) : (
            <span className="hud-gap-indicator" data-testid="opponent-gap">
              {leadGapPercent === 0
                ? 'Neck & Neck'
                : leadGapPercent > 0
                  ? `${leftBadge} +${leadGapPercent}%`
                  : `${rightBadge} +${Math.abs(leadGapPercent)}%`}
            </span>
          )}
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

      {(showP1Controls || showP2Controls) ? (
        <div className="hud-corner-controls" data-testid="hud-corner-controls">
          {showP1Controls ? (
            <ControlKeyDock badge="P1" variant="p1" scheme="wasd" />
          ) : null}
          {showP2Controls ? (
            <ControlKeyDock
              badge="P2"
              variant="p2"
              scheme={isLocalTwoPlayer ? 'arrows' : 'wasd'}
            />
          ) : null}
        </div>
      ) : null}

      {countdownOverlayText ? (
        <div
          key={countdownOverlayText}
          className={`race-countdown-overlay ${countdownOverlayText === 'GO!' ? 'is-go' : ''}`}
          role="status"
          aria-live="assertive"
          data-testid="race-countdown-overlay"
        >
          <span className="race-countdown-text">{countdownOverlayText}</span>
        </div>
      ) : null}
    </>
  );
}
