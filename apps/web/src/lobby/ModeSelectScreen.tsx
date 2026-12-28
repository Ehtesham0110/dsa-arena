import type { Difficulty } from '@dsa-arena/shared';
import {
  DIFFICULTY_OPTIONS,
  PUBLIC_GAME_MODE_OPTIONS,
  formatDifficultyInitial,
  getMatchSummary,
  isSupportedGameMode,
} from './matchConfig';
import type { GameModeId, SelectedMatchConfig } from './matchConfig';

export interface ModeSelectScreenProps {
  readonly config: SelectedMatchConfig;
  readonly playerName?: string;
  readonly onlineAvailable?: boolean;
  readonly onSelectMode: (modeId: GameModeId) => void;
  readonly onSelectDifficulty: (difficulty: Difficulty) => void;
  readonly onContinue: () => void;
  readonly onBackToLobby: () => void;
}

function ModeEmblem({ modeId }: { readonly modeId: GameModeId }) {
  if (modeId === 'SOLO_RACE') {
    return (
      <svg viewBox="0 0 36 36" className="mode-emblem-svg" aria-hidden="true">
        <path
          d="M10 28V8l16 5-16 5"
          fill="#facc15"
          stroke="#ffffff"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <circle cx="10" cy="8" r="2.2" fill="#ffffff" />
      </svg>
    );
  }
  if (modeId === 'LOCAL_2_PLAYER') {
    return (
      <svg viewBox="0 0 36 36" className="mode-emblem-svg" aria-hidden="true">
        <rect x="6" y="9" width="10" height="18" rx="3" fill="#60a5fa" stroke="#ffffff" strokeWidth="2" />
        <rect x="20" y="9" width="10" height="18" rx="3" fill="#fb923c" stroke="#ffffff" strokeWidth="2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 36 36" className="mode-emblem-svg" aria-hidden="true">
      <circle cx="13" cy="14" r="4.5" fill="#93c5fd" stroke="#ffffff" strokeWidth="2" />
      <circle cx="23" cy="14" r="4.5" fill="#93c5fd" stroke="#ffffff" strokeWidth="2" />
      <path d="M7 27c0-3.5 3-6 6-6s6 2.5 6 6M17 27c0-3.5 3-6 6-6s6 2.5 6 6" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function ModeSelectScreen({
  config,
  playerName,
  onlineAvailable = false,
  onSelectMode,
  onSelectDifficulty,
  onContinue,
  onBackToLobby,
}: ModeSelectScreenProps) {
  const summary = getMatchSummary(config, playerName);
  const canContinue = isSupportedGameMode(config.mode, {
    allowFriendsRace: onlineAvailable,
  });

  return (
    <div className="setup-overlay" data-testid="mode-select-screen">
      <header className="lobby-topbar setup-topbar">
        <div className="lobby-brand">
          <span className="lobby-brand-mark" aria-hidden="true" />
          <span className="lobby-brand-text">DSA ARENA</span>
          <span className="lobby-brand-sub">SELECT MODE</span>
        </div>

        <div className="setup-step-pill">
          <span className="lobby-dot" aria-hidden="true" />
          <span>STEP 1 / 2 · MODE &amp; DIFFICULTY</span>
        </div>

        <button
          type="button"
          className="setup-nav-back-btn"
          onClick={onBackToLobby}
          data-testid="mode-back-lobby-btn"
        >
          ← Back to Lobby
        </button>
      </header>

      <div className="setup-content">
        <section className="setup-main-column" aria-label="Game mode and difficulty selection">
          <div className="setup-section">
            <div className="setup-section-header">
              <h1 className="setup-heading">SELECT GAME MODE</h1>
              <span className="setup-section-sub">Choose your racing format</span>
            </div>

            <div className="mode-grid" role="group" aria-label="Game modes">
              {PUBLIC_GAME_MODE_OPTIONS.map((option) => {
                const isOptionSupported = isSupportedGameMode(option.id, {
                  allowFriendsRace: onlineAvailable,
                });
                const isSelected = isOptionSupported && config.mode === option.id;
                const isDisabled = !isOptionSupported;
                const badgeText =
                  option.id === 'FRIENDS_RACE' && onlineAvailable
                    ? 'ONLINE 1V1'
                    : option.id === 'FRIENDS_RACE'
                      ? 'SERVER OFFLINE'
                      : option.badge;
                const testId = `mode-card-${option.id.toLowerCase().replace(/_/g, '-')}`;

                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={isDisabled}
                    aria-pressed={isOptionSupported ? isSelected : undefined}
                    className={`mode-card ${isSelected ? 'is-selected' : ''} ${
                      isDisabled ? 'is-disabled' : ''
                    }`}
                    onClick={() => {
                      if (isOptionSupported) {
                        onSelectMode(option.id);
                      }
                    }}
                    data-testid={testId}
                  >
                    <div className="mode-card-top">
                      <span
                        className={`mode-card-badge ${
                          isDisabled ? 'is-soon' : isSelected ? 'is-selected' : ''
                        }`}
                      >
                        {badgeText}
                      </span>
                      {isSelected ? (
                        <span className="mode-selected-check" aria-hidden="true">
                          ✓ SELECTED
                        </span>
                      ) : null}
                    </div>

                    <div className="mode-card-hero">
                      <div className={`mode-emblem-hex ${isSelected ? 'is-selected' : ''}`}>
                        <ModeEmblem modeId={option.id} />
                      </div>
                      <div className="mode-card-title">{option.title}</div>
                    </div>

                    <p className="mode-card-desc">{option.description}</p>
                    {isDisabled ? (
                      <span className="mode-card-note">
                        Connect to online services to host or join a 1v1 race.
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="setup-section">
            <div className="setup-section-header">
              <h2 className="setup-heading">SELECT DIFFICULTY</h2>
              <span className="setup-section-sub">
                Shared 5-gate difficulty curve for both racers
              </span>
            </div>

            <div className="diff-grid" role="group" aria-label="Match difficulty">
              {DIFFICULTY_OPTIONS.map((option) => {
                const isSelected = config.difficulty === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={isSelected}
                    className={`diff-card diff-card--${option.id} ${
                      isSelected ? 'is-selected' : ''
                    }`}
                    onClick={() => onSelectDifficulty(option.id)}
                    data-testid={`difficulty-card-${option.id}`}
                  >
                    <div className="diff-card-header">
                      <span className="diff-card-title">{option.label}</span>
                      <span className="diff-gate-chips" aria-label={`${option.label} gate difficulties`}>
                        {option.gateDifficulties.map((g, idx) => (
                          <span
                            key={`${option.id}-g${idx}`}
                            className={`diff-gate-chip is-${g}`}
                            title={`Gate ${idx + 1}: ${g}`}
                          >
                            {formatDifficultyInitial(g)}
                          </span>
                        ))}
                      </span>
                    </div>
                    <p className="diff-card-desc">{option.description}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <aside className="setup-summary-card" aria-label="Match configuration summary">
          <div className="setup-summary-kicker">MATCH SUMMARY</div>

          <dl className="setup-summary-list">
            <div className="setup-summary-row">
              <dt>Mode</dt>
              <dd data-testid="summary-mode">{summary.modeTitle}</dd>
            </div>
            <div className="setup-summary-row">
              <dt>Difficulty</dt>
              <dd className={`is-diff-${summary.difficulty}`} data-testid="summary-difficulty">
                {summary.difficultyLabel}
              </dd>
            </div>
            <div className="setup-summary-row">
              <dt>Checkpoints</dt>
              <dd data-testid="summary-checkpoints">{summary.checkpointCount} Gates</dd>
            </div>
            <div className="setup-summary-row">
              <dt>Player 1</dt>
              <dd className="is-p1">{summary.player1Label}</dd>
            </div>
            <div className="setup-summary-row">
              <dt>Opponent</dt>
              <dd className="is-p2" data-testid="summary-opponent">
                {summary.opponentLabel}
              </dd>
            </div>
          </dl>

          <div className="setup-gate-legend">
            <span className="setup-gate-legend-label">Gate Curve</span>
            <div className="setup-gate-legend-pills">
              {summary.gateDifficulties.map((diff, idx) => (
                <span key={`sum-g${idx}`} className={`diff-gate-chip is-${diff}`}>
                  G{idx + 1}:{formatDifficultyInitial(diff)}
                </span>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="setup-primary-btn"
            disabled={!canContinue}
            onClick={onContinue}
            data-testid="mode-continue-btn"
          >
            CONTINUE TO PREP →
          </button>
        </aside>
      </div>
    </div>
  );
}
