import { formatDifficultyInitial, getMatchSummary } from './matchConfig';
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
  const summary = getMatchSummary(config, playerName);
  const isLocal2P = config.mode === 'LOCAL_2_PLAYER';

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
              <div className="setup-summary-kicker">READY TO LAUNCH</div>
              <h1 className="prep-title" data-testid="prep-mode-title">
                {summary.modeTitle}
              </h1>
            </div>

            <div className="prep-badges">
              <span
                className={`prep-diff-badge is-${summary.difficulty}`}
                data-testid="prep-difficulty-badge"
              >
                {summary.difficultyLabel.toUpperCase()}
              </span>
              <span className="prep-gates-badge" data-testid="prep-gates-badge">
                {summary.checkpointCount} CHECKPOINTS
              </span>
            </div>
          </div>

          <div className="prep-matchup-grid">
            <div className="prep-racer-box is-p1">
              <span className="prep-racer-tag">PLAYER 1</span>
              <div className="prep-racer-name" data-testid="prep-p1-name">
                {summary.player1Label}
              </div>
              <div className="prep-racer-controls">
                <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Move · <kbd>Space</kbd> Jump ·{' '}
                <kbd>1–4</kbd> Solve Gates
              </div>
            </div>

            <div className="prep-vs-divider" aria-hidden="true">
              VS
            </div>

            <div className="prep-racer-box is-p2">
              <span className="prep-racer-tag">{isLocal2P ? 'PLAYER 2' : 'OPPONENT'}</span>
              <div className="prep-racer-name" data-testid="prep-opponent-name">
                {summary.opponentLabel}
              </div>
              <div className="prep-racer-controls">
                {isLocal2P ? (
                  <>
                    <kbd>←↑↓→</kbd> Move · <kbd>R-Shift</kbd>/<kbd>/</kbd> Jump · Panel Click
                  </>
                ) : (
                  'Navigates hurdles & solves gates using the same rules.'
                )}
              </div>
            </div>
          </div>

          <div className="prep-circuit-section">
            <div className="prep-circuit-header">
              <span>5-CHECKPOINT CIRCUIT</span>
              <span className="prep-circuit-note">
                Both racers face the exact same shared puzzle sequence
              </span>
            </div>

            <div className="prep-gate-list">
              {summary.checkpointLabels.map((label, idx) => {
                const diff = summary.gateDifficulties[idx] ?? summary.difficulty;
                return (
                  <div key={`prep-gate-${idx}`} className="prep-gate-item">
                    <span className="prep-gate-num">G{idx + 1}</span>
                    <span className="prep-gate-cat">{label}</span>
                    <span className={`diff-gate-chip is-${diff}`}>
                      {formatDifficultyInitial(diff)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="prep-actions">
            <button
              type="button"
              className="setup-secondary-btn"
              onClick={onBackToModeSelect}
              data-testid="prep-back-btn"
            >
              Back
            </button>
            <button
              type="button"
              className="prep-confirm-btn"
              onClick={onConfirmRace}
              data-testid="prep-confirm-race-btn"
            >
              CONFIRM RACE
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
