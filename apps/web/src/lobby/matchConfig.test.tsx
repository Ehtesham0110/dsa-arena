import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createMatchStore } from '../bridge/matchStore';
import { DEFAULT_CHECKPOINT_COUNT, DIFFICULTY_PROGRESSION } from '@dsa-arena/shared';
import { RaceHUD } from '../ui';
import { ModeSelectScreen } from './ModeSelectScreen';
import { RacePrepScreen } from './RacePrepScreen';
import {
  PUBLIC_GAME_MODE_OPTIONS,
  createDefaultMatchConfig,
  getMatchSummary,
  selectDifficulty,
  selectGameMode,
  toCreateMatchOptions,
} from './matchConfig';
import type { SelectedMatchConfig } from './matchConfig';

describe('Milestone 3.3 / M4.7.2: Match Configuration State & Public Mode Cleanup', () => {
  it('initializes with SOLO_RACE, medium difficulty, and 5 checkpoints by default', () => {
    const config = createDefaultMatchConfig();
    expect(config).toEqual({
      mode: 'SOLO_RACE',
      difficulty: 'medium',
      checkpointCount: DEFAULT_CHECKPOINT_COUNT,
    });
    expect(config.checkpointCount).toBe(5);
  });

  it('exposes only AI MODE and ONLINE 1V1 publicly and blocks public switching into Local 2P', () => {
    expect(PUBLIC_GAME_MODE_OPTIONS.map((o) => o.id)).toEqual([
      'SOLO_RACE',
      'FRIENDS_RACE',
    ]);
    expect(PUBLIC_GAME_MODE_OPTIONS.map((o) => o.title)).toEqual([
      'AI MODE',
      'ONLINE 1V1',
    ]);

    const config = createDefaultMatchConfig();
    const ignoredLocal = selectGameMode(config, 'LOCAL_2_PLAYER');
    expect(ignoredLocal).toBe(config);
    expect(ignoredLocal.mode).toBe('SOLO_RACE');

    const ignoredOfflineFriends = selectGameMode(config, 'FRIENDS_RACE');
    expect(ignoredOfflineFriends).toBe(config);
    expect(ignoredOfflineFriends.mode).toBe('SOLO_RACE');

    const onlineFriends = selectGameMode(config, 'FRIENDS_RACE', {
      allowFriendsRace: true,
    });
    expect(onlineFriends.mode).toBe('FRIENDS_RACE');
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

  it('produces exact CreateMatchOptions for AI Mode while preserving internal LOCAL_HUMAN / ONLINE_HUMAN support', () => {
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

    // Internal/preserved LOCAL_HUMAN engine initialization still works cleanly when invoked directly
    const localSnap = store.initialize({
      checkpointCount: 5,
      player2Mode: 'LOCAL_HUMAN',
      adaptiveDifficulty: { explicitDifficulty: 'easy' },
    });
    expect(localSnap.player2Mode).toBe('LOCAL_HUMAN');
    expect(localSnap.players.player2.label).toBe('Player 2');

    // Rematch reset preserves selected mode, difficulty, and checkpoint count
    const resetSnap = store.reset();
    expect(resetSnap.player2Mode).toBe('LOCAL_HUMAN');
    expect(resetSnap.difficulty).toBe('easy');

    // Defensive check: unsupported public config returns null and cannot initialize offline match
    const badConfig = {
      ...createDefaultMatchConfig(),
      mode: 'FRIENDS_RACE',
    } as unknown as SelectedMatchConfig;
    expect(toCreateMatchOptions(badConfig)).toBeNull();
  });
});

describe('Milestone 3.3 / M4.7.2: Mode Selection, HUD Cleanup & Race Preparation UI', () => {
  it('renders only AI MODE and ONLINE 1V1 cards and omits Local 2P entry points', () => {
    const config = createDefaultMatchConfig();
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

    const modeGridHtml = html.slice(
      html.indexOf('aria-label="Game modes"'),
      html.indexOf('SELECT DIFFICULTY'),
    );
    expect(modeGridHtml.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(modeGridHtml).toMatch(
      /aria-pressed="true"[^>]*data-testid="mode-card-solo-race"/,
    );
    expect(modeGridHtml.match(/data-testid="mode-card-/g)).toHaveLength(2);
    expect(modeGridHtml).toContain('COMPETE AGAINST AI');
    expect(modeGridHtml).toContain('CHALLENGE ANOTHER PLAYER');
    expect(modeGridHtml).toContain('Disconnected');
    expect(modeGridHtml).toContain('AI MODE');
    expect(modeGridHtml).toContain('ONLINE 1V1');
    expect(modeGridHtml).not.toContain('mode-card-local-2-player');
    expect(modeGridHtml).not.toContain('LOCAL 2 PLAYER');
    expect(modeGridHtml).toMatch(/disabled=""[^>]*data-testid="mode-card-friends-race"/);

    // RaceHUD omits the public 2P Local toggle button
    const hudHtml = renderToStaticMarkup(<RaceHUD />);
    expect(hudHtml).toContain('data-testid="hud-mode-badge"');
    expect(hudHtml).toContain('AI Mode');
    expect(hudHtml).not.toContain('2P Local');
  });

  it('renders simplified RacePrepScreen with mode, player, AUTO RIVAL (AI), 5 checkpoints, and CONFIRM RACE', () => {
    const config = selectDifficulty(createDefaultMatchConfig(), 'hard');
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
    expect(html).toContain('AI MODE');
    expect(html).toContain('HARD');
    expect(html).toContain('5 CHECKPOINTS');
    expect(html).toContain('RUNNER_01');
    expect(html).toContain('AUTO RIVAL (AI)');
    expect(html).not.toContain('Navigates hurdles');
    expect(html).toContain('data-testid="prep-change-settings-btn"');
    expect(html).toContain('data-testid="prep-back-btn"');
    expect(html).toContain('data-testid="prep-confirm-race-btn"');
    expect(html).toContain('CONFIRM RACE');
  });
});
