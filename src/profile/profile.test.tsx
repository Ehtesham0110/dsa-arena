import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createMatchStore } from '../bridge/matchStore';
import { GarageScreen } from '../lobby/GarageScreen';
import { LobbyUI } from '../lobby/LobbyUI';
import { SHARED_MATERIALS } from '../scene/materials';
import {
  ACCENT_COLOR_OPTIONS,
  DEFAULT_APPEARANCE,
  DEFAULT_PLAYER_LEVEL,
  DEFAULT_USERNAME,
  PRIMARY_COLOR_OPTIONS,
  PROFILE_STORAGE_KEY,
  VISOR_COLOR_OPTIONS,
  createDefaultProfile,
  parseStoredProfile,
  sanitizeAppearance,
  validateUsername,
} from './playerProfile';
import type { CharacterAppearance, StorageLike } from './playerProfile';
import { createProfileStore } from './profileStore';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe('Milestone 3.4: Player Profile, Validation & Persistence', () => {
  it('creates default profile with RUNNER_01, level 1, and default P1 appearance', () => {
    const profile = createDefaultProfile();
    expect(profile).toEqual({
      username: DEFAULT_USERNAME,
      level: DEFAULT_PLAYER_LEVEL,
      appearance: DEFAULT_APPEARANCE,
    });
    expect(profile.username).toBe('RUNNER_01');
    expect(profile.level).toBe(1);
    expect(profile.appearance.primaryColor).toBe('#2563eb');
    expect(profile.appearance.accentColor).toBe('#67e8f9');
    expect(profile.appearance.visorColor).toBe('#0f172a');
    expect(profile.appearance.accessory).toBe('none');
  });

  it('validates usernames cleanly (empty, too short, too long, illegal chars, valid trim)', () => {
    expect(validateUsername('').valid).toBe(false);
    expect(validateUsername('   ').valid).toBe(false);
    expect(validateUsername('A').valid).toBe(false);
    expect(validateUsername('A'.repeat(17)).valid).toBe(false);
    expect(validateUsername('BAD@NAME!').valid).toBe(false);

    expect(validateUsername('  NOVA_ACE  ')).toEqual({
      valid: true,
      value: 'NOVA_ACE',
    });
    expect(validateUsername('Cyber-07')).toEqual({
      valid: true,
      value: 'Cyber-07',
    });
  });

  it('saves valid changes, persists across reloads, and resets appearance without erasing username', () => {
    const storage = createMemoryStorage();
    const storeA = createProfileStore(storage);

    const customAppearance: CharacterAppearance = {
      primaryColor: PRIMARY_COLOR_OPTIONS[2].hex, // emerald
      accentColor: ACCENT_COLOR_OPTIONS[1].hex, // orange
      visorColor: VISOR_COLOR_OPTIONS[3].hex, // plasma
      accessory: 'jetpack',
    };

    // Reject invalid username without mutating stored profile
    const bad = storeA.saveChanges('!', customAppearance);
    expect(bad.ok).toBe(false);
    expect(bad.error).toBeTruthy();
    expect(storeA.getProfile().username).toBe('RUNNER_01');

    // Save valid profile + custom appearance
    const saved = storeA.saveChanges('  TURBO_99 ', customAppearance);
    expect(saved.ok).toBe(true);
    expect(saved.profile.username).toBe('TURBO_99');
    expect(saved.profile.appearance).toEqual(customAppearance);

    // Reload in a brand new store instance backed by the same storage
    const storeB = createProfileStore(storage);
    expect(storeB.getProfile()).toEqual({
      username: 'TURBO_99',
      level: 1,
      appearance: customAppearance,
    });

    // Reset appearance keeps username and restores default colours + accessory
    const afterReset = storeB.resetAppearance();
    expect(afterReset.username).toBe('TURBO_99');
    expect(afterReset.appearance).toEqual(DEFAULT_APPEARANCE);

    const storeC = createProfileStore(storage);
    expect(storeC.getProfile().appearance).toEqual(DEFAULT_APPEARANCE);
    expect(storeC.getProfile().username).toBe('TURBO_99');
  });

  it('handles missing, corrupt, and disallowed localStorage data safely', () => {
    expect(parseStoredProfile(null)).toEqual(createDefaultProfile());
    expect(parseStoredProfile('{not-json')).toEqual(createDefaultProfile());
    expect(parseStoredProfile('123')).toEqual(createDefaultProfile());

    const tampered = JSON.stringify({
      username: '<script>',
      level: 999,
      appearance: {
        primaryColor: '#ff00ff',
        accentColor: '#123456',
        visorColor: VISOR_COLOR_OPTIONS[2].hex, // valid
        accessory: 'laser_wings', // invalid
      },
    });
    const parsed = parseStoredProfile(tampered);
    expect(parsed.username).toBe(DEFAULT_USERNAME);
    expect(parsed.level).toBe(1);
    expect(parsed.appearance).toEqual({
      primaryColor: DEFAULT_APPEARANCE.primaryColor,
      accentColor: DEFAULT_APPEARANCE.accentColor,
      visorColor: VISOR_COLOR_OPTIONS[2].hex,
      accessory: 'none',
    });

    const storage = createMemoryStorage({ [PROFILE_STORAGE_KEY]: 'broken!!!' });
    const store = createProfileStore(storage);
    expect(store.getProfile()).toEqual(createDefaultProfile());

    expect(sanitizeAppearance(undefined)).toEqual(DEFAULT_APPEARANCE);
  });

  it('reports persisted: false cleanly when storage throws on write', () => {
    const failingStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const store = createProfileStore(failingStorage);
    const result = store.saveChanges('SAFE_RUN', DEFAULT_APPEARANCE);
    expect(result.ok).toBe(true);
    expect(result.persisted).toBe(false);
    expect(store.getProfile().username).toBe('SAFE_RUN');
  });

  it('keeps shared global materials isolated so Player 2 never inherits customization', () => {
    const p1ColorBefore = SHARED_MATERIALS.p1Body.color.getHexString();
    const p2ColorBefore = SHARED_MATERIALS.p2Body.color.getHexString();
    const visorColorBefore = SHARED_MATERIALS.visor.color.getHexString();

    const store = createProfileStore(createMemoryStorage());
    store.saveChanges('VORTEX', {
      primaryColor: PRIMARY_COLOR_OPTIONS[4].hex, // crimson
      accentColor: ACCENT_COLOR_OPTIONS[4].hex, // gold
      visorColor: VISOR_COLOR_OPTIONS[1].hex, // solar
      accessory: 'winglet',
    });

    expect(SHARED_MATERIALS.p1Body.color.getHexString()).toBe(p1ColorBefore);
    expect(SHARED_MATERIALS.p2Body.color.getHexString()).toBe(p2ColorBefore);
    expect(SHARED_MATERIALS.visor.color.getHexString()).toBe(visorColorBefore);
  });
});

describe('Milestone 3.4: Garage UI & Race Compatibility', () => {
  it('renders GarageScreen with identity input, palettes, accessories, preview controls, Reset, and Save', () => {
    const profile = createDefaultProfile();
    const draft: CharacterAppearance = {
      ...DEFAULT_APPEARANCE,
      primaryColor: PRIMARY_COLOR_OPTIONS[3].hex,
      accessory: 'fin',
    };

    const html = renderToStaticMarkup(
      <GarageScreen
        savedProfile={profile}
        draftAppearance={draft}
        autoRotate={true}
        onChangeDraftAppearance={() => {}}
        onRotateLeft={() => {}}
        onRotateRight={() => {}}
        onToggleAutoRotate={() => {}}
        onSave={() => ({ ok: true })}
        onResetAppearance={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(html).toContain('data-testid="garage-screen"');
    expect(html).toContain('data-testid="garage-username-input"');
    expect(html).toContain('data-testid="garage-primary-cobalt"');
    expect(html).toContain('data-testid="garage-accent-orange"');
    expect(html).toContain('data-testid="garage-visor-plasma"');
    expect(html).toContain('data-testid="garage-accessory-jetpack"');
    expect(html).toContain('data-testid="garage-rotate-left"');
    expect(html).toContain('data-testid="garage-rotate-right"');
    expect(html).toContain('data-testid="garage-reset-btn"');
    expect(html).toContain('data-testid="garage-save-btn"');
    expect(html).toContain('data-testid="garage-back-lobby-btn"');
    expect(html).toContain('data-testid="garage-unsaved-badge"');
  });

  it('renders honest placeholder dashes in LobbyUI instead of invented win/accuracy stats', () => {
    const html = renderToStaticMarkup(<LobbyUI onPlay={() => {}} onOpenGarage={() => {}} />);
    expect(html).toContain('LVL 1');
    expect(html).not.toContain('84%');
    expect(html).not.toContain('LVL 12');
    expect(html).toContain('—');
  });

  it('preserves existing race initialization and rematch behavior alongside profile customization', () => {
    const match = createMatchStore();
    const snap = match.initialize({
      checkpointCount: 5,
      player2Mode: 'LOCAL_HUMAN',
      adaptiveDifficulty: { explicitDifficulty: 'medium' },
    });
    expect(snap.player2Mode).toBe('LOCAL_HUMAN');
    expect(snap.difficulty).toBe('medium');
    expect(snap.checkpointCount).toBe(5);

    const rematch = match.reset();
    expect(rematch.status).toBe('RACING');
    expect(rematch.player2Mode).toBe('LOCAL_HUMAN');
    expect(rematch.difficulty).toBe('medium');
    expect(rematch.players.player1.position.z).toBe(0);
    expect(rematch.players.player2.position.z).toBe(0);
  });
});
