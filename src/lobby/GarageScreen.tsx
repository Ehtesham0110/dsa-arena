import { useState } from 'react';
import {
  ACCENT_COLOR_OPTIONS,
  ACCESSORY_OPTIONS,
  DEFAULT_APPEARANCE,
  MAX_USERNAME_LENGTH,
  PRIMARY_COLOR_OPTIONS,
  VISOR_COLOR_OPTIONS,
  appearancesEqual,
  validateUsername,
} from '../profile';
import type { CharacterAppearance, PlayerProfile } from '../profile';
import { useProgressionSnapshot } from '../progression';

export interface GarageScreenProps {
  readonly savedProfile: PlayerProfile;
  readonly draftAppearance: CharacterAppearance;
  readonly autoRotate: boolean;
  readonly onChangeDraftAppearance: (next: CharacterAppearance) => void;
  readonly onRotateLeft: () => void;
  readonly onRotateRight: () => void;
  readonly onToggleAutoRotate: () => void;
  readonly onSave: (username: string, appearance: CharacterAppearance) => {
    readonly ok: boolean;
    readonly persisted?: boolean;
    readonly error?: string;
  };
  readonly onResetAppearance: () => void;
  readonly onBackToLobby: () => void;
}

export function GarageScreen({
  savedProfile,
  draftAppearance,
  autoRotate,
  onChangeDraftAppearance,
  onRotateLeft,
  onRotateRight,
  onToggleAutoRotate,
  onSave,
  onResetAppearance,
  onBackToLobby,
}: GarageScreenProps) {
  const progression = useProgressionSnapshot();
  const { levelProgress, persistence } = progression;
  const { stats } = progression.state;
  const [usernameDraft, setUsernameDraft] = useState(savedProfile.username);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const usernameCheck = validateUsername(usernameDraft);
  const hasUnsavedChanges =
    usernameDraft.trim() !== savedProfile.username ||
    !appearancesEqual(draftAppearance, savedProfile.appearance);
  const isDefaultAppearance = appearancesEqual(draftAppearance, DEFAULT_APPEARANCE);

  const handleSave = () => {
    const result = onSave(usernameDraft, draftAppearance);
    if (!result.ok) {
      setError(result.error ?? 'Invalid username.');
      setNotice(null);
      return;
    }
    setUsernameDraft(usernameDraft.trim());
    setError(null);
    setNotice(
      result.persisted === false
        ? 'Updated for this session only (browser storage unavailable).'
        : 'Profile & appearance saved locally.',
    );
  };

  const handleReset = () => {
    onResetAppearance();
    setError(null);
    setNotice('Appearance reset to default racer colours.');
  };

  return (
    <div className="garage-overlay" data-testid="garage-screen">
      <header className="lobby-topbar setup-topbar">
        <div className="lobby-brand">
          <span className="lobby-brand-mark" aria-hidden="true" />
          <span className="lobby-brand-text">DSA ARENA</span>
          <span className="lobby-brand-sub">GARAGE</span>
        </div>

        <div className="setup-step-pill">
          <span className="lobby-dot" aria-hidden="true" />
          <span>LOCAL PROFILE &amp; CUSTOMIZATION</span>
        </div>

        <button
          type="button"
          className="setup-nav-back-btn"
          onClick={onBackToLobby}
          data-testid="garage-back-lobby-btn"
        >
          ← Back to Lobby
        </button>
      </header>

      {/* Left Identity Card */}
      <aside className="garage-identity-card" aria-label="Player identity">
        <div className="setup-summary-kicker">PILOT IDENTITY</div>

        <div className="garage-level-row">
          <span className="lobby-level-badge" data-testid="garage-level">
            LVL {levelProgress.level}
          </span>
          <div>
            <div className="garage-rank-title">LOCAL RACER</div>
            <div className="garage-rank-sub">
              {levelProgress.totalXp} XP ·{' '}
              {!persistence.persisted || persistence.storageUnavailable
                ? 'Session-only storage'
                : 'Saved in this browser'}
            </div>
          </div>
        </div>

        <label className="garage-field-label" htmlFor="garage-username-input">
          DISPLAY NAME
        </label>
        <input
          id="garage-username-input"
          type="text"
          className={`garage-username-input ${error ? 'is-error' : ''}`}
          maxLength={MAX_USERNAME_LENGTH + 4}
          value={usernameDraft}
          onChange={(e) => {
            setUsernameDraft(e.target.value);
            if (error) setError(null);
            if (notice) setNotice(null);
          }}
          placeholder="RUNNER_01"
          data-testid="garage-username-input"
        />
        <div className="garage-input-meta">
          <span className={error ? 'garage-error-text' : 'garage-hint-text'} data-testid="garage-username-feedback">
            {error ?? '2–16 chars: letters, numbers, spaces, - or _'}
          </span>
          <span className="garage-char-count">
            {usernameDraft.trim().length}/{MAX_USERNAME_LENGTH}
          </span>
        </div>

        <div className="garage-stats-note">
          <div className="garage-stats-note-title">PROGRESSION SUMMARY</div>
          <p>
            {stats.totalMatches} {stats.totalMatches === 1 ? 'match' : 'matches'} ·{' '}
            {stats.wins}W / {stats.losses}L · Accuracy:{' '}
            {stats.accuracyPercent === null ? '—' : `${stats.accuracyPercent}%`}
          </p>
        </div>

        <div className="garage-preview-controls" aria-label="Preview rotation controls">
          <span className="garage-field-label">TURNTABLE</span>
          <div className="garage-rotate-row">
            <button
              type="button"
              className="garage-rotate-btn"
              onClick={onRotateLeft}
              aria-label="Rotate character left"
              data-testid="garage-rotate-left"
            >
              ⟲
            </button>
            <button
              type="button"
              className={`garage-rotate-btn garage-rotate-btn--wide ${
                autoRotate ? 'is-active' : ''
              }`}
              onClick={onToggleAutoRotate}
              aria-pressed={autoRotate}
              data-testid="garage-autorotate-toggle"
            >
              {autoRotate ? 'Auto-Spin ON' : 'Auto-Spin OFF'}
            </button>
            <button
              type="button"
              className="garage-rotate-btn"
              onClick={onRotateRight}
              aria-label="Rotate character right"
              data-testid="garage-rotate-right"
            >
              ⟳
            </button>
          </div>
        </div>
      </aside>

      {/* Right Customization Drawer */}
      <aside className="garage-custom-panel" aria-label="Character customization">
        <div className="garage-panel-header">
          <h1 className="garage-panel-title">APPEARANCE</h1>
          {hasUnsavedChanges ? (
            <span className="garage-unsaved-badge" data-testid="garage-unsaved-badge">
              UNSAVED
            </span>
          ) : (
            <span className="garage-saved-pill">SYNCED</span>
          )}
        </div>

        <div className="garage-panel-body">
          {/* Primary Armor */}
          <section className="garage-group">
            <div className="garage-field-label">PRIMARY ARMOR</div>
            <div className="garage-swatch-grid">
              {PRIMARY_COLOR_OPTIONS.map((opt) => {
                const selected = draftAppearance.primaryColor === opt.hex;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`garage-swatch ${selected ? 'is-selected' : ''}`}
                    style={{ backgroundColor: opt.hex }}
                    aria-label={opt.label}
                    aria-pressed={selected}
                    title={opt.label}
                    onClick={() => {
                      setNotice(null);
                      onChangeDraftAppearance({
                        ...draftAppearance,
                        primaryColor: opt.hex,
                      });
                    }}
                    data-testid={`garage-primary-${opt.id}`}
                  />
                );
              })}
            </div>
          </section>

          {/* Secondary / Accent Glow */}
          <section className="garage-group">
            <div className="garage-field-label">SECONDARY &amp; ACCENT GLOW</div>
            <div className="garage-swatch-grid">
              {ACCENT_COLOR_OPTIONS.map((opt) => {
                const selected = draftAppearance.accentColor === opt.hex;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`garage-swatch ${selected ? 'is-selected' : ''}`}
                    style={{ backgroundColor: opt.hex }}
                    aria-label={opt.label}
                    aria-pressed={selected}
                    title={opt.label}
                    onClick={() => {
                      setNotice(null);
                      onChangeDraftAppearance({
                        ...draftAppearance,
                        accentColor: opt.hex,
                      });
                    }}
                    data-testid={`garage-accent-${opt.id}`}
                  />
                );
              })}
            </div>
          </section>

          {/* Visor Colour */}
          <section className="garage-group">
            <div className="garage-field-label">VISOR TINT</div>
            <div className="garage-swatch-grid">
              {VISOR_COLOR_OPTIONS.map((opt) => {
                const selected = draftAppearance.visorColor === opt.hex;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`garage-swatch ${selected ? 'is-selected' : ''}`}
                    style={{
                      backgroundColor: opt.hex,
                      boxShadow: selected
                        ? `0 0 0 2px #22d3ee, inset 0 0 10px ${opt.emissiveHex}`
                        : `inset 0 0 8px ${opt.emissiveHex}`,
                    }}
                    aria-label={opt.label}
                    aria-pressed={selected}
                    title={opt.label}
                    onClick={() => {
                      setNotice(null);
                      onChangeDraftAppearance({
                        ...draftAppearance,
                        visorColor: opt.hex,
                      });
                    }}
                    data-testid={`garage-visor-${opt.id}`}
                  />
                );
              })}
            </div>
          </section>

          {/* Accessories */}
          <section className="garage-group">
            <div className="garage-field-label">ACCESSORY</div>
            <div className="garage-accessory-grid">
              {ACCESSORY_OPTIONS.map((opt) => {
                const selected = draftAppearance.accessory === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`garage-accessory-btn ${selected ? 'is-selected' : ''}`}
                    aria-pressed={selected}
                    title={opt.description}
                    onClick={() => {
                      setNotice(null);
                      onChangeDraftAppearance({
                        ...draftAppearance,
                        accessory: opt.id,
                      });
                    }}
                    data-testid={`garage-accessory-${opt.id}`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {notice ? (
          <div className="garage-notice" role="status" data-testid="garage-notice">
            {notice}
          </div>
        ) : null}

        <div className="garage-actions">
          <button
            type="button"
            className="setup-secondary-btn garage-reset-btn"
            disabled={isDefaultAppearance}
            onClick={handleReset}
            data-testid="garage-reset-btn"
          >
            Reset Appearance
          </button>
          <button
            type="button"
            className="setup-primary-btn garage-save-btn"
            disabled={!usernameCheck.valid}
            onClick={handleSave}
            data-testid="garage-save-btn"
          >
            Save Changes
          </button>
        </div>
      </aside>
    </div>
  );
}
