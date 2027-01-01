import { useState } from 'react';
import { onlineStore, useOnlineState } from '../online/onlineStore';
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

type GarageSection = 'ALL' | 'ARMOR' | 'ACCENT' | 'VISOR' | 'ACCESSORY';

const GARAGE_SECTIONS: ReadonlyArray<{ readonly id: GarageSection; readonly label: string }> = [
  { id: 'ALL', label: 'ALL' },
  { id: 'ARMOR', label: 'ARMOR' },
  { id: 'ACCENT', label: 'ACCENT' },
  { id: 'VISOR', label: 'VISOR' },
  { id: 'ACCESSORY', label: 'GEAR' },
];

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
  const online = useOnlineState();
  const onlineProg = online.progression;
  const { levelProgress, persistence } = progression;
  const { stats } = progression.state;
  const [usernameDraft, setUsernameDraft] = useState(savedProfile.username);
  const [activeSection, setActiveSection] = useState<GarageSection>('ALL');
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
      {/* Reference 2 Top HUD Strip: Left Identity & Back/Reset | Right XP Bar & Level Square */}
      <header className="garage-topbar">
        <div className="garage-top-left">
          <div className="garage-identity-strip">
            <span
              className="garage-avatar-chip"
              style={{ backgroundColor: draftAppearance.primaryColor }}
              aria-hidden="true"
            >
              {savedProfile.username.slice(0, 2).toUpperCase()}
            </span>
            <span className="garage-top-name">{savedProfile.username}</span>
            <span className="garage-top-stats">
              {stats.totalMatches} {stats.totalMatches === 1 ? 'match' : 'matches'} ·{' '}
              {stats.wins}W / {stats.losses}L
              {stats.draws > 0 ? ` / ${stats.draws}D` : ''} · Accuracy:{' '}
              {stats.accuracyPercent === null ? '—' : `${stats.accuracyPercent}%`}
            </span>
          </div>

          <div className="garage-top-buttons">
            <button
              type="button"
              className="garage-nav-pill"
              onClick={onBackToLobby}
              data-testid="garage-back-lobby-btn"
            >
              « BACK
            </button>
            <button
              type="button"
              className="garage-nav-pill"
              disabled={isDefaultAppearance}
              onClick={handleReset}
              data-testid="garage-reset-btn"
            >
              RESET
            </button>
            {hasUnsavedChanges ? (
              <span className="garage-unsaved-badge" data-testid="garage-unsaved-badge">
                UNSAVED
              </span>
            ) : (
              <span className="garage-saved-pill">SAVED</span>
            )}
          </div>
        </div>

        <div className="garage-top-right">
          <div className="garage-online-chip" data-testid="garage-online-hud">
            {onlineProg.loaded ? (
              <>
                <span className="garage-track-tag is-online">ONLINE 1V1</span>
                <strong>LVL {onlineProg.levelProgress.level}</strong>
                <span>{onlineProg.levelProgress.totalXp} XP</span>
                <span>
                  {onlineProg.stats.wins}W/{onlineProg.stats.losses}L
                </span>
              </>
            ) : onlineProg.status === 'ERROR' ? (
              <>
                <span className="garage-track-tag is-online">ONLINE 1V1</span>
                <span>Sync error</span>
                <button
                  type="button"
                  className="lobby-inline-retry-btn"
                  onClick={() => void onlineStore.refreshProgression({ force: true })}
                  data-testid="garage-online-retry-btn"
                >
                  Retry
                </button>
              </>
            ) : onlineProg.status === 'LOADING' || online.status === 'CONNECTING' ? (
              <span data-testid="garage-online-loading">ONLINE 1V1 · Loading...</span>
            ) : (
              <span data-testid="garage-online-offline">ONLINE 1V1 · Offline</span>
            )}
          </div>

          <div className="garage-xp-hud">
            <div className="garage-xp-meta">
              <span className="garage-track-tag is-ai">AI MODE</span>
              <span>{levelProgress.totalXp} XP</span>
              <span>
                {levelProgress.xpIntoLevel}/{levelProgress.xpRequiredForNextLevel}
              </span>
            </div>
            <div className="garage-xp-track">
              <div
                className="garage-xp-fill"
                style={{ width: `${levelProgress.progressPercent}%` }}
              />
            </div>
            {!persistence.persisted || persistence.storageUnavailable ? (
              <div className="garage-storage-note">Session-only storage</div>
            ) : null}
          </div>
          <div className="garage-level-square" data-testid="garage-level">
            LVL {levelProgress.level}
          </div>
        </div>
      </header>

      {/* Reference 2 Left Floating Customization Strip — Scenic Character Stays Open on Right */}
      <aside className="garage-floating-panel" aria-label="Character customization">
        <div className="garage-category-bar" role="tablist" aria-label="Customization categories">
          {GARAGE_SECTIONS.map((sec) => (
            <button
              key={sec.id}
              type="button"
              role="tab"
              aria-selected={activeSection === sec.id}
              className={`garage-cat-tab ${activeSection === sec.id ? 'is-active' : ''}`}
              onClick={() => setActiveSection(sec.id)}
            >
              {sec.label}
            </button>
          ))}
        </div>

        <div className="garage-panel-body">
          {/* Racer Name */}
          <section className="garage-group">
            <div className="garage-field-row">
              <label className="garage-field-label" htmlFor="garage-username-input">
                RACER NAME
              </label>
              <span className="garage-char-count">
                {usernameDraft.trim().length}/{MAX_USERNAME_LENGTH}
              </span>
            </div>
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
            {error ? (
              <div className="garage-error-text" data-testid="garage-username-feedback">
                {error}
              </div>
            ) : null}
          </section>

          {/* Primary Color */}
          <section
            className={`garage-group ${
              activeSection !== 'ALL' && activeSection !== 'ARMOR' ? 'is-dimmed' : ''
            }`}
          >
            <div className="garage-field-label">MAIN COLOR</div>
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

          {/* Accent Color */}
          <section
            className={`garage-group ${
              activeSection !== 'ALL' && activeSection !== 'ACCENT' ? 'is-dimmed' : ''
            }`}
          >
            <div className="garage-field-label">ACCENT COLOR</div>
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

          {/* Visor Color */}
          <section
            className={`garage-group ${
              activeSection !== 'ALL' && activeSection !== 'VISOR' ? 'is-dimmed' : ''
            }`}
          >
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
                      backgroundColor: opt.emissiveHex ?? opt.hex,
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
          <section
            className={`garage-group ${
              activeSection !== 'ALL' && activeSection !== 'ACCESSORY' ? 'is-dimmed' : ''
            }`}
          >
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

        <div className="garage-footer-controls">
          <div className="garage-rotate-row" aria-label="Preview rotation controls">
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

          <button
            type="button"
            className="garage-save-btn"
            disabled={!usernameCheck.valid}
            onClick={handleSave}
            data-testid="garage-save-btn"
          >
            SAVE CHANGES
          </button>
        </div>
      </aside>
    </div>
  );
}
