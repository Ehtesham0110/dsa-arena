import { useState } from 'react';
import { onlineStore, useOnlineState } from '../online/onlineStore';
import { getMatchSummary } from './matchConfig';
import type { SelectedMatchConfig } from './matchConfig';

export interface RacePrepScreenProps {
  readonly config: SelectedMatchConfig;
  readonly playerName?: string;
  readonly onConfirmRace: () => void;
  readonly onBackToModeSelect: () => void;
  readonly onBackToLobby: () => void;
}

export function RacePrepScreen({
  config,
  playerName,
  onConfirmRace,
  onBackToModeSelect,
  onBackToLobby,
}: RacePrepScreenProps) {
  const online = useOnlineState();
  const [joinCode, setJoinCode] = useState('');
  const [isStartingOnline, setIsStartingOnline] = useState(false);
  const summary = getMatchSummary(config, playerName);
  const isFriendsRace = config.mode === 'FRIENDS_RACE';

  const room = online.activeRoom;
  const localOnlineUser = online.user;
  const isHost = Boolean(room && localOnlineUser && room.hostUserId === localOnlineUser.userId);
  const localParticipant = room?.participants.find(
    (p) => p.userId === localOnlineUser?.userId,
  );
  const effectiveDifficulty = isFriendsRace && room ? room.difficulty : summary.difficulty;
  const effectiveSummary =
    effectiveDifficulty === summary.difficulty
      ? summary
      : getMatchSummary({ ...config, difficulty: effectiveDifficulty }, playerName);

  const onlineErrorText = online.activeMatch.error?.message ?? online.error;
  const isRoomReady = room?.status === 'READY';
  const canHostStart = Boolean(
    isFriendsRace &&
      isHost &&
      isRoomReady &&
      online.activeMatch.phase === 'IDLE' &&
      !isStartingOnline,
  );
  const onlineStartLabel = isStartingOnline
    ? 'STARTING RACE...'
    : isRoomReady
      ? isHost
        ? 'START ONLINE RACE'
        : 'WAITING FOR HOST TO START'
      : 'WAITING FOR PLAYERS (1V1)';

  const handleStartOnlineRace = async () => {
    if (!room || !canHostStart) return;
    setIsStartingOnline(true);
    try {
      await onlineStore.startMatch(room.roomId);
    } finally {
      setIsStartingOnline(false);
    }
  };

  return (
    <div className="setup-overlay" data-testid="race-prep-screen">
      <header className="lobby-topbar setup-topbar">
        <div className="lobby-brand">
          <span className="lobby-brand-mark" aria-hidden="true" />
          <span className="lobby-brand-text">DSA ARENA</span>
          <span className="lobby-brand-sub">PREP</span>
        </div>

        <div className="setup-step-pill">
          <span className="lobby-dot" aria-hidden="true" />
          <span>STEP 2 / 2 · RACE PREPARATION</span>
        </div>

        <div className="prep-topbar-actions">
          <button
            type="button"
            className="setup-nav-back-btn"
            onClick={onBackToModeSelect}
            data-testid="prep-change-settings-btn"
          >
            ← Change Settings
          </button>
          <button
            type="button"
            className="setup-nav-back-btn is-subtle"
            onClick={onBackToLobby}
            data-testid="prep-back-lobby-btn"
          >
            Lobby
          </button>
        </div>
      </header>

      <div className="prep-center-wrap">
        <section className="prep-card" aria-label="Race preparation summary">
          <div className="prep-header">
            <div>
              <h1 className="prep-title" data-testid="prep-mode-title">
                {summary.modeTitle}
              </h1>
            </div>

            <div className="prep-badges">
              <span
                className={`prep-diff-badge is-${effectiveSummary.difficulty}`}
                data-testid="prep-difficulty-badge"
              >
                {effectiveSummary.difficultyLabel.toUpperCase()}
              </span>
              <span className="prep-gates-badge" data-testid="prep-gates-badge">
                {effectiveSummary.checkpointCount} CHECKPOINTS
              </span>
            </div>
          </div>

          {isFriendsRace ? (
            <div className="prep-online-room-box" data-testid="prep-online-room-box">
              {!room ? (
                <div className="prep-online-empty">
                  <div className="prep-online-controls">
                    <button
                      type="button"
                      className="friend-btn friend-btn--accept"
                      onClick={() => void onlineStore.createRoom(config.difficulty)}
                      data-testid="prep-create-room-btn"
                    >
                      Create 1v1 Room
                    </button>
                    <input
                      type="text"
                      className="friends-search-input"
                      placeholder="Room code..."
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      data-testid="prep-join-code-input"
                    />
                    <button
                      type="button"
                      className="friend-btn friend-btn--invite"
                      onClick={() => void onlineStore.joinRoomByCode(joinCode)}
                      data-testid="prep-join-code-btn"
                    >
                      Join Room
                    </button>
                  </div>
                </div>
              ) : (
                <div className="prep-online-active">
                  <div className="prep-online-room-meta">
                    <span className="prep-room-code-pill" data-testid="prep-room-code">
                      ROOM CODE: {room.roomCode}
                    </span>
                    <span className="prep-room-status">
                      {room.participants.length}/{room.capacity} PLAYERS · {room.status}
                    </span>
                  </div>
                  <div className="prep-online-controls">
                    {isHost ? (
                      <div className="hud-mode-switch" role="group" aria-label="Room difficulty">
                        {(['easy', 'medium', 'hard'] as const).map((diff) => (
                          <button
                            key={diff}
                            type="button"
                            className={`hud-mode-btn ${room.difficulty === diff ? 'is-active' : ''}`}
                            onClick={() => void onlineStore.setRoomDifficulty(diff)}
                            data-testid={`prep-room-diff-${diff}`}
                          >
                            {diff.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <button
                      type="button"
                      className="friend-btn friend-btn--accept"
                      onClick={() =>
                        void onlineStore.setReady(!(localParticipant?.isReady ?? false))
                      }
                      data-testid="prep-ready-toggle-btn"
                    >
                      {localParticipant?.isReady ? 'Unready' : 'Ready Up'}
                    </button>
                    <button
                      type="button"
                      className="friend-btn friend-btn--decline"
                      onClick={() => void onlineStore.leaveRoom()}
                      data-testid="prep-leave-room-btn"
                    >
                      Leave Room
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          <div className="prep-matchup-grid">
            <div className="prep-racer-box is-p1">
              <span className="prep-racer-tag">
                {isFriendsRace ? 'PLAYER 1 · HOST' : 'PLAYER 1'}
              </span>
              <div className="prep-racer-name" data-testid="prep-p1-name">
                {isFriendsRace && room?.slots.player1
                  ? `${room.slots.player1.username} (LV ${room.slots.player1.level})`
                  : playerName || effectiveSummary.player1Label}
              </div>
              {isFriendsRace ? (
                <div className="prep-racer-controls">
                  {room?.slots.player1?.isReady ? 'READY' : 'WAITING...'}
                </div>
              ) : null}
            </div>

            <div className="prep-vs-divider" aria-hidden="true">
              VS
            </div>

            <div className="prep-racer-box is-p2">
              <span className="prep-racer-tag">
                {isFriendsRace ? 'PLAYER 2 · CHALLENGER' : 'OPPONENT'}
              </span>
              <div className="prep-racer-name" data-testid="prep-opponent-name">
                {isFriendsRace
                  ? room?.slots.player2
                    ? `${room.slots.player2.username} (LV ${room.slots.player2.level})`
                    : 'Waiting for opponent'
                  : 'AUTO RIVAL (AI)'}
              </div>
              {isFriendsRace ? (
                <div className="prep-racer-controls">
                  {room?.slots.player2
                    ? room.slots.player2.isReady
                      ? 'READY'
                      : 'NOT READY'
                    : 'Open Slot'}
                </div>
              ) : null}
            </div>
          </div>

          <div className="prep-circuit-section">
            <div className="prep-gate-list">
              {effectiveSummary.checkpointLabels.map((label, idx) => (
                <div key={`prep-gate-${idx}`} className="prep-gate-item">
                  <span className="prep-gate-num">G{idx + 1}</span>
                  <span className="prep-gate-cat">{label}</span>
                </div>
              ))}
            </div>
          </div>

          {isFriendsRace && onlineErrorText ? (
            <div
              className="friends-feedback is-error"
              role="alert"
              data-testid="prep-online-error"
            >
              {onlineErrorText}
            </div>
          ) : null}

          <div className="prep-actions">
            <button
              type="button"
              className="setup-secondary-btn"
              onClick={onBackToModeSelect}
              data-testid="prep-back-btn"
            >
              Back
            </button>
            {isFriendsRace ? (
              <button
                type="button"
                className="prep-confirm-btn"
                disabled={!canHostStart}
                onClick={() => void handleStartOnlineRace()}
                data-testid="prep-confirm-race-btn"
              >
                {onlineStartLabel}
              </button>
            ) : (
              <button
                type="button"
                className="prep-confirm-btn"
                onClick={onConfirmRace}
                data-testid="prep-confirm-race-btn"
              >
                CONFIRM RACE
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
