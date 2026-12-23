import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createMatchStore } from '../bridge/matchStore';
import { DEFAULT_CHECKPOINT_COUNT, DIFFICULTY_PROGRESSION } from '@dsa-arena/shared';
import { ModeSelectScreen } from './ModeSelectScreen';
import { RacePrepScreen } from './RacePrepScreen';
import {
  createDefaultMatchConfig,
  getMatchSummary,
  selectDifficulty,
  selectGameMode,
  toCreateMatchOptions,
} from './matchConfig';
import type { SelectedMatchConfig } from './matchConfig';

describe('Milestone 3.3: Match Configuration State', () => {
  it('initializes with SOLO_RACE, medium difficulty, and 5 checkpoints by default', () => {
    const config = createDefaultMatchConfig();
    expect(config).toEqual({
      mode: 'SOLO_RACE',
      difficulty: 'medium',
      checkpointCount: DEFAULT_CHECKPOINT_COUNT,
    });
    expect(config.checkpointCount).toBe(5);
  });

  it('switches cleanly between supported modes and refuses FRIENDS_RACE', () => {
    let config = createDefaultMatchConfig();

    config = selectGameMode(config, 'LOCAL_2_PLAYER');
    expect(config.mode).toBe('LOCAL_2_PLAYER');

    const ignored = selectGameMode(config, 'FRIENDS_RACE');
    expect(ignored.mode).toBe('LOCAL_2_PLAYER');
    expect(ignored).toBe(config);

    config = selectGameMode(config, 'SOLO_RACE');
    expect(config.mode).toBe('SOLO_RACE');
  });

  it('switches between easy, medium, and hard and reuses engine DIFFICULTY_PROGRESSION', () => {
    let config = createDefaultMatchConfig();

    for (const diff of ['easy', 'medium', 'hard'] as const) {
      config = selectDifficulty(config, diff);
      expect(config.difficulty).toBe(diff);
      expect(getMatchSummary(config).gateDifficulties).toEqual(
        DIFFICULTY_PROGRESSION[diff],
      );
    }
  });

  it('produces exact CreateMatchOptions and applies mode & difficulty in matchStore.initialize and reset', () => {
    const store = createMatchStore();

    const soloHard = selectDifficulty(createDefaultMatchConfig(), 'hard');
    const soloOpts = toCreateMatchOptions(soloHard);
    expect(soloOpts).toEqual({
      checkpointCount: 5,
      player2Mode: 'AUTO_RIVAL',
      adaptiveDifficulty: { explicitDifficulty: 'hard' },
    });

    const soloSnap = store.initialize(soloOpts!);
    expect(soloSnap.player2Mode).toBe('AUTO_RIVAL');
    expect(soloSnap.difficulty).toBe('hard');
    expect(soloSnap.checkpointCount).toBe(5);
    expect(soloSnap.players.player2.label).toBe('Auto-Rival');

    const localEasy = selectDifficulty(
      selectGameMode(createDefaultMatchConfig(), 'LOCAL_2_PLAYER'),
      'easy',
    );
    const localOpts = toCreateMatchOptions(localEasy);
    expect(localOpts).toEqual({
      checkpointCount: 5,
      player2Mode: 'LOCAL_HUMAN',
      adaptiveDifficulty: { explicitDifficulty: 'easy' },
    });

    const localSnap = store.initialize(localOpts!);
    expect(localSnap.player2Mode).toBe('LOCAL_HUMAN');
    expect(localSnap.difficulty).toBe('easy');
    expect(localSnap.checkpointCount).toBe(5);
    expect(localSnap.players.player2.label).toBe('Player 2');

    // Rematch reset preserves selected mode, difficulty, and checkpoint count
    const resetSnap = store.reset();
    expect(resetSnap.player2Mode).toBe('LOCAL_HUMAN');
    expect(resetSnap.difficulty).toBe('easy');
    expect(resetSnap.checkpointCount).toBe(5);

    // Defensive check: unsupported config returns null and cannot initialize a match
    const badConfig = {
      ...createDefaultMatchConfig(),
      mode: 'FRIENDS_RACE',
    } as unknown as SelectedMatchConfig;
    expect(toCreateMatchOptions(badConfig)).toBeNull();
  });
});

describe('Milestone 3.3: Mode Selection & Race Preparation UI', () => {
  it('renders only one selected mode card and keeps Friends Race disabled with COMING SOON', () => {
    const config = selectGameMode(createDefaultMatchConfig(), 'LOCAL_2_PLAYER');
    const html = renderToStaticMarkup(
      <ModeSelectScreen
        config={config}
        onSelectMode={() => {}}
        onSelectDifficulty={() => {}}
        onContinue={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(html).toContain('data-testid="mode-select-screen"');
    expect(html).toContain('data-testid="mode-back-lobby-btn"');
    expect(html).toContain('data-testid="mode-continue-btn"');

    // Exactly one aria-pressed="true" mode card (LOCAL_2_PLAYER)
    const modeGridHtml = html.slice(
      html.indexOf('aria-label="Game modes"'),
      html.indexOf('SELECT DIFFICULTY'),
    );
    expect(modeGridHtml.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(modeGridHtml).toMatch(
      /aria-pressed="true"[^>]*data-testid="mode-card-local-2-player"/,
    );
    expect(modeGridHtml).toMatch(
      /aria-pressed="false"[^>]*data-testid="mode-card-solo-race"/,
    );

    // FRIENDS RACE disabled and clearly labelled COMING SOON
    expect(modeGridHtml).toMatch(/disabled=""[^>]*data-testid="mode-card-friends-race"/);
    expect(modeGridHtml).toContain('COMING SOON');

    // Summary reflects selected config
    expect(html).toContain('LOCAL 2 PLAYER');
    expect(html).toContain('5 Gates');
    expect(html).toContain('Player 2 (Local)');
  });

  it('renders RacePrepScreen with branding, mode/difficulty, 5 gates, controls, back button, and CONFIRM RACE', () => {
    const config = selectDifficulty(
      selectGameMode(createDefaultMatchConfig(), 'LOCAL_2_PLAYER'),
      'hard',
    );
    const html = renderToStaticMarkup(
      <RacePrepScreen
        config={config}
        onConfirmRace={() => {}}
        onBackToModeSelect={() => {}}
        onBackToLobby={() => {}}
      />,
    );

    expect(html).toContain('data-testid="race-prep-screen"');
    expect(html).toContain('DSA ARENA');
    expect(html).toContain('LOCAL 2 PLAYER');
    expect(html).toContain('HARD');
    expect(html).toContain('5 CHECKPOINTS');
    expect(html).toContain('RUNNER_01 (Blue Lane)');
    expect(html).toContain('Player 2 (Local) (Coral Lane)');
    expect(html).toContain('R-Shift');
    expect(html).toContain('data-testid="prep-change-settings-btn"');
    expect(html).toContain('data-testid="prep-back-btn"');
    expect(html).toContain('data-testid="prep-confirm-race-btn"');
    expect(html).toContain('CONFIRM RACE');
  });
});
