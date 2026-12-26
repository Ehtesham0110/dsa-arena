import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PuzzleDefinition } from '@dsa-arena/shared';
import type { StorageLike } from '../profile/playerProfile';

const capturedEffects: Array<() => void | (() => void)> = [];

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useEffect: (effect: () => void | (() => void)) => {
      capturedEffects.push(effect);
    },
  };
});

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

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const TEST_PUZZLE: PuzzleDefinition = {
  id: 'ui-prog-puzzle',
  category: 'COMPLEXITY',
  topic: 'Arrays',
  difficulty: 'easy',
  question: 'What is array index access complexity?',
  options: ['O(1)', 'O(log n)', 'O(n)', 'O(n^2)'],
  correctOptionIndex: 0,
  explanation: 'Direct memory offset takes O(1).',
  timeLimitSeconds: 20,
};

function decodeHtmlEntities(html: string): string {
  return html
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'");
}

describe('Milestone 3.5.3: Progression UI Integration', () => {
  let activeCleanups: Array<() => void>;

  beforeEach(() => {
    capturedEffects.length = 0;
    activeCleanups = [];
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
  });

  afterEach(() => {
    for (const cleanup of activeCleanups) {
      cleanup();
    }
    vi.unstubAllGlobals();
  });

  async function loadModulesWithStorage(storage: StorageLike | null) {
    if (storage) {
      vi.stubGlobal('window', {
        localStorage: storage,
        ResizeObserver: MockResizeObserver,
      });
    } else {
      vi.stubGlobal('window', {
        ResizeObserver: MockResizeObserver,
      });
    }

    const [
      { App },
      { matchStore },
      { GarageScreen, LobbyUI, MatchHistoryDrawer },
      { VictoryOverlay },
      profileMod,
      progressionMod,
    ] = await Promise.all([
      import('../App'),
      import('../bridge/matchStore'),
      import('../lobby'),
      import('../ui'),
      import('../profile'),
      import('./index'),
    ]);

    progressionMod.progressionStore.reload();
    return {
      App,
      matchStore,
      GarageScreen,
      LobbyUI,
      MatchHistoryDrawer,
      VictoryOverlay,
      createDefaultProfile: profileMod.createDefaultProfile,
      ...progressionMod,
    };
  }

  function finishRaceForPlayer(
    matchStore: Awaited<ReturnType<typeof loadModulesWithStorage>>['matchStore'],
    playerId: 'player1' | 'player2',
    wrongFirst = false,
  ) {
    const cleanInput = () => {
      const r = matchStore.getRenderSnapshot();
      const p = r.players[playerId];
      const staticObs = r.track.obstacles.find(
        (o) =>
          o.kind !== 'MOVING_BARRIER' &&
          o.z < p.position.z &&
          p.position.z - o.z < 3.6,
      );
      const movingObs = r.track.obstacles.find(
        (o) =>
          o.kind === 'MOVING_BARRIER' &&
          o.z < p.position.z &&
          p.position.z - o.z < 3.6,
      );
      return {
        forward: true,
        slide: staticObs?.kind === 'OVERHEAD_BARRIER',
        left: movingObs !== undefined,
        right: false,
        jump: p.isGrounded && staticObs?.kind === 'STATIC_HURDLE',
      };
    };

    for (let i = 0; i < 140; i += 1) {
      const snap = matchStore.getUiSnapshot();
      if (snap.status === 'FINISHED' || snap.players[playerId].status === 'AT_CHECKPOINT') {
        break;
      }
      matchStore.step(0.05, { [playerId]: cleanInput() });
    }
    if (wrongFirst) {
      matchStore.submitAnswer(playerId, 2);
      for (let i = 0; i < 16; i += 1) {
        matchStore.step(0.05);
      }
    }
    matchStore.submitAnswer(playerId, 0);
    for (let i = 0; i < 160; i += 1) {
      if (matchStore.getUiSnapshot().status === 'FINISHED') {
        break;
      }
      matchStore.step(0.05, { [playerId]: cleanInput() });
    }
  }

  it('renders honest zero-match lobby progression and empty match history state', async () => {
    const storage = createMemoryStorage();
    const { LobbyUI, MatchHistoryDrawer } = await loadModulesWithStorage(storage);

    const lobbyHtml = decodeHtmlEntities(
      renderToStaticMarkup(<LobbyUI onPlay={() => {}} onOpenGarage={() => {}} />),
    );
    expect(lobbyHtml).toContain('LVL 1');
    expect(lobbyHtml).toContain('0 TOTAL XP');
    expect(lobbyHtml).toContain('0 / 100 XP');
    expect(lobbyHtml).toContain('100 to LVL 2');
    expect(lobbyHtml).toContain('data-testid="lobby-stat-matches">0<');
    expect(lobbyHtml).toContain('data-testid="lobby-stat-wins">0<');
    expect(lobbyHtml).toContain('data-testid="lobby-stat-losses">0<');
    expect(lobbyHtml).toContain('data-testid="lobby-stat-accuracy">—<');
    expect(lobbyHtml).toContain('data-testid="lobby-stat-xp">0<');
    expect(lobbyHtml).not.toContain('data-testid="progression-persistence-warning"');

    const emptyHistoryHtml = decodeHtmlEntities(
      renderToStaticMarkup(<MatchHistoryDrawer isOpen={true} onClose={() => {}} />),
    );
    expect(emptyHistoryHtml).toContain('data-testid="history-empty"');
    expect(emptyHistoryHtml).toContain('No completed matches yet');
    expect(emptyHistoryHtml).toContain('0/100');
  });

  it('updates Lobby profile, XP progress, Victory screen (WIN + level up), and Match History after races', async () => {
    const storage = createMemoryStorage();
    const {
      App,
      matchStore,
      GarageScreen,
      LobbyUI,
      MatchHistoryDrawer,
      VictoryOverlay,
      createDefaultProfile,
    } = await loadModulesWithStorage(storage);

    matchStore.initialize({
      checkpointCount: 1,
      player2Mode: 'AUTO_RIVAL',
      adaptiveDifficulty: { explicitDifficulty: 'medium' },
      puzzlePool: [TEST_PUZZLE],
      seed: 11,
    });

    renderToStaticMarkup(<App />);
    const cleanup = capturedEffects[0]();
    if (typeof cleanup === 'function') activeCleanups.push(cleanup);

    // Race 1 (WIN with 1 wrong + 1 right = 1/2 accuracy, 90 XP -> Level 1: 90/100)
    finishRaceForPlayer(matchStore, 'player1', true);

    const victory1Html = decodeHtmlEntities(renderToStaticMarkup(<VictoryOverlay />));
    expect(victory1Html).toContain('data-testid="victory-outcome">WIN<');
    expect(victory1Html).toContain('data-testid="victory-xp-earned">+90 XP<');
    expect(victory1Html).toContain('Correct Answers (1)');
    expect(victory1Html).toContain('+10 XP');
    expect(victory1Html).toContain('+30 XP');
    expect(victory1Html).toContain('+50 XP');
    expect(victory1Html).toContain('data-testid="victory-level">LVL 1<');
    expect(victory1Html).toContain('90 Total XP');
    expect(victory1Html).toContain('90 / 100 XP');
    expect(victory1Html).toContain('1/2 correct');
    expect(victory1Html).not.toContain('data-testid="victory-levelup-badge"');

    // Race 2 (WIN with 1/1 -> +90 XP = 180 XP -> Level 2: 80/150)
    matchStore.reset();
    finishRaceForPlayer(matchStore, 'player1', false);

    const victory2Html = decodeHtmlEntities(renderToStaticMarkup(<VictoryOverlay />));
    expect(victory2Html).toContain('data-testid="victory-levelup-badge">LEVEL UP!<');
    expect(victory2Html).toContain('data-testid="victory-level">LVL 2<');
    expect(victory2Html).toContain('180 Total XP');
    expect(victory2Html).toContain('80 / 150 XP');
    expect(victory2Html).toContain('70 XP to LVL 3');

    // Lobby reflects real cumulative progression & accuracy (2/3 = 67%)
    const lobbyAfterHtml = decodeHtmlEntities(
      renderToStaticMarkup(<LobbyUI onPlay={() => {}} onOpenGarage={() => {}} />),
    );
    expect(lobbyAfterHtml).toContain('LVL 2');
    expect(lobbyAfterHtml).toContain('180 TOTAL XP');
    expect(lobbyAfterHtml).toContain('80 / 150 XP');
    expect(lobbyAfterHtml).toContain('data-testid="lobby-stat-matches">2<');
    expect(lobbyAfterHtml).toContain('data-testid="lobby-stat-wins">2<');
    expect(lobbyAfterHtml).toContain('data-testid="lobby-stat-losses">0<');
    expect(lobbyAfterHtml).toContain('data-testid="lobby-stat-accuracy">67%<');
    expect(lobbyAfterHtml).toContain('data-testid="lobby-stat-xp">180<');

    // Garage identity card also reflects genuine progression level & stats
    const profile = createDefaultProfile();
    const garageHtml = decodeHtmlEntities(
      renderToStaticMarkup(
        <GarageScreen
          savedProfile={profile}
          draftAppearance={profile.appearance}
          autoRotate={true}
          onChangeDraftAppearance={() => {}}
          onRotateLeft={() => {}}
          onRotateRight={() => {}}
          onToggleAutoRotate={() => {}}
          onSave={() => ({ ok: true })}
          onResetAppearance={() => {}}
          onBackToLobby={() => {}}
        />,
      ),
    );
    expect(garageHtml).toContain('data-testid="garage-level">LVL 2<');
    expect(garageHtml).toContain('180 XP');
    expect(garageHtml).toContain('2 matches · 2W / 0L · Accuracy: 67%');

    // Match History drawer displays both recorded entries with all required metrics
    const historyHtml = decodeHtmlEntities(
      renderToStaticMarkup(<MatchHistoryDrawer isOpen={true} onClose={() => {}} />),
    );
    expect(historyHtml).toContain('data-testid="history-list"');
    expect(historyHtml).toContain('2/100');
    expect(historyHtml).toContain('Solo vs AI');
    expect(historyHtml).toContain('MEDIUM');
    expect(historyHtml).toContain('WIN');
    expect(historyHtml).toContain('+90 XP');
    expect(historyHtml).toContain('1/1 correct');
    expect(historyHtml).toContain('1/2 correct');
  });

  it('displays LOSS outcome and zero victory bonus accurately on Victory screen and Match History', async () => {
    const storage = createMemoryStorage();
    const {
      App,
      matchStore,
      MatchHistoryDrawer,
      VictoryOverlay,
    } = await loadModulesWithStorage(storage);

    matchStore.initialize({
      checkpointCount: 1,
      player2Mode: 'LOCAL_HUMAN',
      adaptiveDifficulty: { explicitDifficulty: 'hard' },
      puzzlePool: [TEST_PUZZLE],
      seed: 22,
    });

    renderToStaticMarkup(<App />);
    const cleanup = capturedEffects[0]();
    if (typeof cleanup === 'function') activeCleanups.push(cleanup);

    // Player 2 wins before Player 1 clears Gate 1
    finishRaceForPlayer(matchStore, 'player2', false);

    const lossVictoryHtml = decodeHtmlEntities(renderToStaticMarkup(<VictoryOverlay />));
    expect(lossVictoryHtml).toContain('Player 2 Wins!');
    expect(lossVictoryHtml).toContain('data-testid="victory-outcome">LOSS<');
    expect(lossVictoryHtml).toContain('data-testid="victory-xp-earned">+0 XP<');
    expect(lossVictoryHtml).toContain('+0 XP'); // 0 correct, 0 completion, and 0 victory bonus
    expect(lossVictoryHtml).toContain('0 Total XP');
    expect(lossVictoryHtml).toContain('0/0 correct');

    const historyHtml = decodeHtmlEntities(
      renderToStaticMarkup(<MatchHistoryDrawer isOpen={true} onClose={() => {}} />),
    );
    expect(historyHtml).toContain('LOSS');
    expect(historyHtml).toContain('2P Local');
    expect(historyHtml).toContain('HARD');
    expect(historyHtml).toContain('Duration: DNF');
    expect(historyHtml).toContain('+0 XP');
  });

  it('shows clear session-only persistence warnings when browser storage is unavailable or fails', async () => {
    const failingStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };

    const {
      App,
      matchStore,
      LobbyUI,
      MatchHistoryDrawer,
      VictoryOverlay,
    } = await loadModulesWithStorage(failingStorage);

    matchStore.initialize({
      checkpointCount: 1,
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [TEST_PUZZLE],
      seed: 33,
    });

    renderToStaticMarkup(<App />);
    const cleanup = capturedEffects[0]();
    if (typeof cleanup === 'function') activeCleanups.push(cleanup);

    const lobbyHtml = decodeHtmlEntities(
      renderToStaticMarkup(<LobbyUI onPlay={() => {}} onOpenGarage={() => {}} />),
    );
    expect(lobbyHtml).toContain('data-testid="progression-persistence-warning"');
    expect(lobbyHtml).toContain('Session-only progress');

    const historyHtml = decodeHtmlEntities(
      renderToStaticMarkup(<MatchHistoryDrawer isOpen={true} onClose={() => {}} />),
    );
    expect(historyHtml).toContain('data-testid="history-persistence-warning"');
    expect(historyHtml).toContain('Session-only mode');

    finishRaceForPlayer(matchStore, 'player1', false);
    const victoryHtml = decodeHtmlEntities(renderToStaticMarkup(<VictoryOverlay />));
    expect(victoryHtml).toContain('data-testid="victory-persistence-warning"');
    expect(victoryHtml).toContain('will not persist');
  });

  it('enforces the 100-record cap in MatchHistoryDrawer and includes responsive layout rules', async () => {
    const records = Array.from({ length: 105 }, (_, idx) => {
      const num = idx + 1;
      const minute = String(num % 60).padStart(2, '0');
      const hour = String(Math.floor(num / 60)).padStart(2, '0');
      return {
        matchId: `hist-${String(num).padStart(3, '0')}`,
        completedAt: `2026-12-20T${hour}:${minute}:00.000Z`,
        mode: 'AUTO_RIVAL',
        difficulty: 'easy',
        result: 'WIN',
        completionTimeSeconds: 18.5,
        gatesCleared: 1,
        checkpointCount: 1,
        questionsAttempted: 1,
        correctAnswers: 1,
        xpAwarded: 90,
        xpBreakdown: {
          correctAnswerXp: 10,
          completionXp: 30,
          victoryBonusXp: 50,
          totalXp: 90,
        },
      };
    });

    const storage = createMemoryStorage({
      'dsa-arena.progression.v1': JSON.stringify({
        version: 1,
        totalXp: 9450,
        rewardedMatchIds: records.map((r) => r.matchId),
        history: records,
        stats: {
          totalMatches: 105,
          wins: 105,
          losses: 0,
          totalGatesCleared: 105,
          totalQuestionsAttempted: 105,
          totalCorrectAnswers: 105,
          accuracyPercent: 100,
        },
      }),
    });

    const { MatchHistoryDrawer, LobbyUI, VictoryOverlay, matchStore } =
      await loadModulesWithStorage(storage);
    const html = decodeHtmlEntities(
      renderToStaticMarkup(<MatchHistoryDrawer isOpen={true} onClose={() => {}} />),
    );
    expect(html).toContain('100/100');
    expect(html).toContain('history-record-hist-105');
    expect(html).not.toContain('history-record-hist-005');

    // Verify responsive structural containers, progress bars, and aria attributes
    expect(html).toContain('class="history-drawer is-open"');
    expect(html).toContain('class="history-summary-strip"');
    expect(html).toContain('class="friends-drawer-body"');

    const lobbyHtml = decodeHtmlEntities(
      renderToStaticMarkup(<LobbyUI onPlay={() => {}} onOpenGarage={() => {}} />),
    );
    expect(lobbyHtml).toContain('role="progressbar"');
    expect(lobbyHtml).toContain('class="lobby-stats-grid"');
    expect(lobbyHtml).toContain('data-testid="open-history-btn"');

    matchStore.initialize({
      checkpointCount: 1,
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: [TEST_PUZZLE],
      seed: 44,
    });
    finishRaceForPlayer(matchStore, 'player1', false);
    const victoryHtml = decodeHtmlEntities(renderToStaticMarkup(<VictoryOverlay />));
    expect(victoryHtml).toContain('role="progressbar"');
    expect(victoryHtml).toContain('class="victory-xp-breakdown"');
    expect(victoryHtml).toContain('class="victory-stats-grid"');
  });
});
