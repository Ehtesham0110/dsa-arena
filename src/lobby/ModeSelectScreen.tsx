import type { Difficulty } from '../engine';
import {
  DIFFICULTY_OPTIONS,
  GAME_MODE_OPTIONS,
  formatDifficultyInitial,
  getMatchSummary,
  isSupportedGameMode,
} from './matchConfig';
import type { GameModeId, SelectedMatchConfig } from './matchConfig';

export interface ModeSelectScreenProps {
  readonly config: SelectedMatchConfig;
  readonly playerName?: string;
  readonly onSelectMode: (modeId: GameModeId) => void;
  readonly onSelectDifficulty: (difficulty: Difficulty) => void;
  readonly onContinue: () => void;
  readonly onBackToLobby: () => void;
}

export function ModeSelectScreen({
  config,
  playerName,
  onSelectMode,
  onSelectDifficulty,
  onContinue,
  onBackToLobby,
}: ModeSelectScreenProps) {
  const summary = getMatchSummary(config, playerName);
  const canContinue = isSupportedGameMode(config.mode);

  return (
    <div className="setup-overlay" data-testid="mode-select-screen">
      <header className="lobby-topbar setup-topbar">
        <div className="lobby-brand">
          <span className="lobby-brand-mark" aria-hidden="true" />
          <span className="lobby-brand-text">DSA ARENA</span>
          <span className="lobby-brand-sub">SETUP</span>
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
              <span className="setup-section-sub">Choose how you want to race</span>
            </div>

            <div className="mode-grid" role="group" aria-label="Game modes">
              {GAME_MODE_OPTIONS.map((option) => {
                const isSelected = option.supported && config.mode === option.id;
                const isDisabled = !option.supported;
                const testId = `mode-card-${option.id.toLowerCase().replace(/_/g, '-')}`;

                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={isDisabled}
                    aria-pressed={option.supported ? isSelected : undefined}
                    className={`mode-card ${isSelected ? 'is-selected' : ''} ${
                      isDisabled ? 'is-disabled' : ''
                    }`}
                    onClick={() => {
                      if (option.supported) {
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
                        {option.badge}
                      </span>
                      {isSelected ? (
                        <span className="mode-selected-check" aria-hidden="true">
                          ✓ SELECTED
                        </span>
                      ) : null}
                    </div>

                    <div className="mode-card-title">{option.title}</div>
                    <p className="mode-card-desc">{option.description}</p>
                    {isDisabled ? (
                      <span className="mode-card-note">
                        Online multiplayer is not available yet.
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
                Shared 5-gate progression from the race engine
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
