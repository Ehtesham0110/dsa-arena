import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ModeSelectScreen } from '../lobby/ModeSelectScreen';
import { RacePrepScreen } from '../lobby/RacePrepScreen';
import {
  createDefaultMatchConfig,
  selectGameMode,
  toCreateMatchOptions,
} from '../lobby/matchConfig';
import { createOnlineStore } from './onlineStore';

describe('Milestone 4.3: Frontend Online Integration & Mode Safety', () => {
  it('initializes onlineStore safely without browser globals and preserves Solo/Local2P offline defaults', () => {
    const store = createOnlineStore({ serverUrl: 'http://127.0.0.1:3001', storage: null });
    expect(store.getState().status).toBe('DISCONNECTED');
    expect(store.getState().activeRoom).toBeNull();

    const defaultCfg = createDefaultMatchConfig();
    expect(defaultCfg.mode).toBe('SOLO_RACE');

    // Without onlineAvailable flag, FRIENDS_RACE remains blocked (preserving M3.3 rules)
    expect(selectGameMode(defaultCfg, 'FRIENDS_RACE').mode).toBe('SOLO_RACE');

    // With allowFriendsRace: true (when connected to M4.3 backend), FRIENDS_RACE is selectable
    const friendsCfg = selectGameMode(defaultCfg, 'FRIENDS_RACE', { allowFriendsRace: true });
    expect(friendsCfg.mode).toBe('FRIENDS_RACE');
    // Offline match engine runner remains safely null for FRIENDS_RACE until M4.4 sync
    expect(toCreateMatchOptions(friendsCfg)).toBeNull();
  });

  it('unlocks FRIENDS_RACE in ModeSelectScreen and shows 1v1 room prep in RacePrepScreen when onlineAvailable', () => {
    const friendsCfg = selectGameMode(createDefaultMatchConfig(), 'FRIENDS_RACE', {
      allowFriendsRace: true,
    });

    const modeHtml = renderToStaticMarkup(
      <ModeSelectScreen
        config={friendsCfg}
        onlineAvailable
        onSelectMode={() => {}}
        onSelectDifficulty={() => {}}
        onContinue={() => {}}
        onBackToLobby={() => {}}
      />,
    );
    expect(modeHtml).toContain('ONLINE 1V1');
    expect(modeHtml).toContain('Connected');
    expect(modeHtml).toMatch(/aria-pressed="true"[^>]*data-testid="mode-card-friends-race"/);
    expect(modeHtml).toContain('data-testid="summary-mode">ONLINE 1V1');
    expect(modeHtml).toContain('data-testid="mode-card-friends-race"');
    expect(modeHtml).not.toContain('disabled=""[^>]*data-testid="mode-card-friends-race"');

    const prepHtml = renderToStaticMarkup(
      <RacePrepScreen
        config={friendsCfg}
        playerName="RUNNER_01"
        onConfirmRace={() => {}}
        onBackToModeSelect={() => {}}
        onBackToLobby={() => {}}
      />,
    );
    expect(prepHtml).toContain('data-testid="prep-online-room-box"');
    expect(prepHtml).toContain('data-testid="prep-create-room-btn"');
    expect(prepHtml).not.toContain('prep-join-code-input');
    expect(prepHtml).toContain('Join from Home');
    expect(prepHtml).toContain('WAITING FOR PLAYERS (1V1)');
  });
});
