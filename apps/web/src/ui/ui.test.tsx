import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { matchStore } from '../bridge/matchStore';
import { OFFLINE_AI_PUZZLES } from '../data/offlineAiPuzzles';
import { CHECKPOINT_CATEGORY_ORDER, PUZZLE_CATEGORY_LABELS } from '@dsa-arena/shared';
import type { PuzzleDefinition } from '@dsa-arena/shared';
import { FloatingPuzzlePanel, RaceHUD, VictoryOverlay } from './index';

const TEST_PUZZLE: PuzzleDefinition = {
  id: 'ui-test-puzzle',
  category: 'CODE_TRACING',
  topic: 'Stacks',
  difficulty: 'easy',
  question: 'Which principle does a Stack follow?',
  codeSnippet: 'st.push(1);\nst.push(2);\n// pop -> ?',
  options: ['FIFO', 'LIFO', 'Random', 'Priority'],
  correctOptionIndex: 1,
  explanation: 'Stacks push and pop from the top, following Last-In First-Out (LIFO).',
  timeLimitSeconds: 15,
};

function decodeHtmlEntities(html: string): string {
  return html
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'");
}

function cleanInputForPlayer(playerId: 'player1' | 'player2') {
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
}

function advancePlayerToCheckpoint(playerId: 'player1' | 'player2') {
  for (let i = 0; i < 140; i += 1) {
    const snap = matchStore.getUiSnapshot();
    if (snap.status === 'FINISHED' || snap.players[playerId].status === 'AT_CHECKPOINT') {
      return;
    }
    matchStore.step(0.05, { [playerId]: cleanInputForPlayer(playerId) });
  }
}

function renderUI(): string {
  return decodeHtmlEntities(
    renderToStaticMarkup(
      <>
        <RaceHUD />
        <FloatingPuzzlePanel />
        <VictoryOverlay />
      </>,
    ),
  );
}

describe('Milestone 2.1 UI: 5-Checkpoint HUD, Categorized Puzzle Panels & Victory', () => {
  beforeEach(() => {
    matchStore.initialize({
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: [TEST_PUZZLE],
      seed: 10,
    });
  });

  it('renders 5-gate RaceHUD (0/5) with 3 hearts per player at match start without puzzle panel or victory overlay', () => {
    const html = renderUI();
    expect(html).toContain('DSA ARENA');
    expect(html).toContain('Player 1');
    expect(html).toContain('Auto-Rival');
    expect(html).toContain('Gate 1/5');
    expect(html).toContain('0/5');
    expect(html).toContain('data-testid="hearts-player1"');
    expect(html).toContain('aria-label="3 of 3 hearts remaining"');
    expect(html).toContain('data-testid="hearts-player2"');
    expect(html).not.toContain('puzzle-panel-player1');
    expect(html).not.toContain('victory-overlay');
  });

  it('shows category badge, code snippet, and sanitized prompt in AUTO_RIVAL mode', () => {
    advancePlayerToCheckpoint('player1');

    const html = renderUI();
    expect(html).toContain('data-testid="puzzle-panel-player1"');
    expect(html).toContain('data-testid="puzzle-hearts-player1"');
    expect(html).not.toContain('data-testid="puzzle-panel-player2"');
    expect(html).toContain(PUZZLE_CATEGORY_LABELS.CODE_TRACING);
    expect(html).toContain('data-testid="code-player1"');
    expect(html).toContain(TEST_PUZZLE.question);
    expect(html).toContain(TEST_PUZZLE.topic);
    expect(html).not.toContain('correctOptionIndex');
    expect(html).not.toContain(TEST_PUZZLE.explanation);
  });

  it('shows Gate 1..5 unlocked explanations between gates without obscuring the next gate puzzle', () => {
    matchStore.initialize({
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: OFFLINE_AI_PUZZLES,
      seed: 21,
    });

    const seenCategories: string[] = [];
    for (let gate = 0; gate < 5; gate += 1) {
      advancePlayerToCheckpoint('player1');

      const snapAtGate = matchStore.getUiSnapshot();
      const prompt = snapAtGate.players.player1.activePuzzle!;
      seenCategories.push(prompt.category);

      const gateHtml = renderUI();
      expect(gateHtml).toContain(`Gate ${gate + 1}/5`);
      expect(gateHtml).toContain(PUZZLE_CATEGORY_LABELS[prompt.category]);
      // Previous gate's unlock banner never obscures active puzzle panel
      expect(gateHtml).not.toContain('data-testid="unlocked-banner-player1"');

      const fullPuzzle = OFFLINE_AI_PUZZLES.find((p) => p.id === prompt.id)!;
      if (gate < 2) {
        const wrongIdx = fullPuzzle.correctOptionIndex === 0 ? 1 : 0;
        matchStore.submitAnswer('player1', wrongIdx);
        const wrongHtml = renderUI();
        expect(wrongHtml).toContain('Incorrect!');
        expect(wrongHtml).toContain('Retry in');
        const expectedHearts = 2 - gate;
        expect(wrongHtml).toContain(`aria-label="${expectedHearts} of 3 hearts remaining"`);

        // Wait out 0.75s cooldown before submitting the correct answer
        for (let i = 0; i < 16; i += 1) {
          matchStore.step(0.05);
        }
      }

      matchStore.submitAnswer('player1', fullPuzzle.correctOptionIndex);
      const unlockedHtml = renderUI();
      expect(unlockedHtml).toContain('data-testid="unlocked-banner-player1"');
      expect(unlockedHtml).toContain(`Gate ${gate + 1} Unlocked!`);
      expect(unlockedHtml).toContain(fullPuzzle.explanation);
      expect(unlockedHtml).toContain(`${gate + 1}/5`);
    }

    expect(seenCategories).toEqual(CHECKPOINT_CATEGORY_ORDER);
  });

  it('supports independent dual panels in LOCAL_HUMAN mode', () => {
    matchStore.setPlayer2Mode('LOCAL_HUMAN');

    for (let i = 0; i < 110; i += 1) {
      matchStore.step(0.05, {
        player1: cleanInputForPlayer('player1'),
        player2: cleanInputForPlayer('player2'),
      });
      const snap = matchStore.getUiSnapshot();
      if (
        snap.players.player1.status === 'AT_CHECKPOINT' &&
        snap.players.player2.status === 'AT_CHECKPOINT'
      ) {
        break;
      }
    }

    const bothHtml = renderUI();
    expect(bothHtml).toContain('data-testid="puzzle-panel-player1"');
    expect(bothHtml).toContain('data-testid="puzzle-panel-player2"');

    // Player 1 submits wrong answer; Player 2 still has 0 attempts and all 3 hearts
    matchStore.submitAnswer('player1', 0);
    const p1WrongHtml = renderUI();
    expect(p1WrongHtml).toContain('Attempts: 1');
    expect(p1WrongHtml).toContain('Attempts: 0');
    expect(p1WrongHtml).toContain('aria-label="2 of 3 hearts remaining"');

    // Player 2 unlocks independently while Player 1 remains at checkpoint
    matchStore.submitAnswer('player2', 1);
    const p2UnlockedHtml = renderUI();
    expect(p2UnlockedHtml).toContain('data-testid="puzzle-panel-player1"');
    expect(p2UnlockedHtml).not.toContain('data-testid="puzzle-panel-player2"');
    expect(p2UnlockedHtml).toContain('data-testid="unlocked-banner-player2"');
  });

  it('renders VictoryOverlay after 5 gates and restores 0/5 HUD and 3/3 hearts on reset', () => {
    matchStore.setPlayer2Mode('LOCAL_HUMAN');

    for (let gate = 0; gate < 5; gate += 1) {
      advancePlayerToCheckpoint('player1');
      matchStore.submitAnswer('player1', 1);
    }
    for (let i = 0; i < 160; i += 1) {
      if (matchStore.getUiSnapshot().status === 'FINISHED') break;
      matchStore.step(0.05, { player1: cleanInputForPlayer('player1') });
    }

    const victoryHtml = renderUI();
    expect(victoryHtml).toContain('data-testid="victory-overlay"');
    expect(victoryHtml).toContain('Player 1 Wins!');
    expect(victoryHtml).toContain('5/5');
    expect(victoryHtml).toContain('Play Again');

    matchStore.reset();
    const resetHtml = renderUI();
    expect(resetHtml).not.toContain('data-testid="victory-overlay"');
    expect(resetHtml).toContain('00:00.0');
    expect(resetHtml).toContain('0/5');
    expect(resetHtml).toContain('0%');
    expect(resetHtml).toContain('aria-label="3 of 3 hearts remaining"');
  });

  it('renders immediate ELIMINATION and DRAW result screens via VictoryOverlay and RaceHUD', () => {
    const fourOptionPuzzle: PuzzleDefinition = {
      ...TEST_PUZZLE,
      id: 'elim-ui-puzzle',
    };
    matchStore.initialize({
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [fourOptionPuzzle],
      seed: 12,
    });

    for (let i = 0; i < 110; i += 1) {
      matchStore.step(0.05, {
        player1: cleanInputForPlayer('player1'),
        player2: cleanInputForPlayer('player2'),
      });
      const snap = matchStore.getUiSnapshot();
      if (
        snap.players.player1.status === 'AT_CHECKPOINT' &&
        snap.players.player2.status === 'AT_CHECKPOINT'
      ) {
        break;
      }
    }

    // Wrong 1, 2, 3 on Player 1 -> immediate elimination victory for Player 2
    matchStore.submitAnswer('player1', 0);
    for (let i = 0; i < 16; i += 1) matchStore.step(0.05);
    matchStore.submitAnswer('player1', 2);
    for (let i = 0; i < 16; i += 1) matchStore.step(0.05);
    matchStore.submitAnswer('player1', 3);

    const elimHtml = renderUI();
    expect(elimHtml).toContain('data-testid="victory-overlay"');
    expect(elimHtml).toContain('KNOCKOUT ELIMINATION');
    expect(elimHtml).toContain('Player 2 Wins!');
    expect(elimHtml).toContain('Player 1 eliminated (0/3 hearts)');
    expect(elimHtml).toContain('ELIMINATED');
    expect(elimHtml).not.toContain('data-testid="puzzle-panel-player1"');

    // Reset and trigger simultaneous same-tick DRAW
    matchStore.reset();
    for (let i = 0; i < 110; i += 1) {
      matchStore.step(0.05, {
        player1: cleanInputForPlayer('player1'),
        player2: cleanInputForPlayer('player2'),
      });
      const snap = matchStore.getUiSnapshot();
      if (
        snap.players.player1.status === 'AT_CHECKPOINT' &&
        snap.players.player2.status === 'AT_CHECKPOINT'
      ) {
        break;
      }
    }

    matchStore.submitTickAnswers({ player1: 0, player2: 0 });
    for (let i = 0; i < 16; i += 1) matchStore.step(0.05);
    matchStore.submitTickAnswers({ player1: 2, player2: 2 });
    for (let i = 0; i < 16; i += 1) matchStore.step(0.05);
    matchStore.submitTickAnswers({ player1: 3, player2: 3 });

    const drawHtml = renderUI();
    expect(drawHtml).toContain('data-testid="victory-overlay"');
    expect(drawHtml).toContain('Mutual Elimination — Draw!');
    expect(drawHtml).toContain('data-testid="victory-outcome">DRAW<');
  });

  it('M4.4A: moves controls out of center HUD into styled corner keydocks by mode & perspective', () => {
    // 1. Default Solo Race (P1 local human): only P1 blue bottom-left WASD + Space + S Slide renders
    const soloP1Html = renderToStaticMarkup(<RaceHUD />);
    expect(soloP1Html).not.toContain('data-testid="hud-controls-hint"');
    expect(soloP1Html).toContain('data-testid="controls-dock-player1"');
    expect(soloP1Html).toContain('hud-keydock--p1');
    expect(soloP1Html).not.toContain('data-testid="controls-dock-player2"');
    expect(soloP1Html).toContain('>W<');
    expect(soloP1Html).toContain('>Space<');
    expect(soloP1Html).toContain('S Slide');

    // 2. Local 2-Player mode: P1 blue (left, WASD) + P2 orange (right, Arrows + R-Shift)
    matchStore.setPlayer2Mode('LOCAL_HUMAN');
    const dualHtml = renderToStaticMarkup(<RaceHUD />);
    expect(dualHtml).toContain('data-testid="controls-dock-player1"');
    expect(dualHtml).toContain('data-testid="controls-dock-player2"');
    expect(dualHtml).toContain('hud-keydock--p2');
    expect(dualHtml).toContain('>↑<');
    expect(dualHtml).toContain('>R-Shift<');
    expect(dualHtml).toContain('↓ Slide');

    // 3. Single-player P2 perspective: only P2 orange bottom-right WASD + Space renders
    matchStore.initialize({
      player2Mode: 'AUTO_RIVAL',
      localPlayerId: 'player2',
      puzzlePool: [TEST_PUZZLE],
      seed: 10,
    });
    const soloP2Html = renderToStaticMarkup(<RaceHUD />);
    expect(soloP2Html).not.toContain('data-testid="controls-dock-player1"');
    expect(soloP2Html).toContain('data-testid="controls-dock-player2"');
    expect(soloP2Html).toContain('P2:');
    expect(soloP2Html).toContain('>Space<');

    // 4. Corner driving dock hides while the player's checkpoint puzzle panel is active
    matchStore.initialize({
      player2Mode: 'LOCAL_HUMAN',
      localPlayerId: 'player1',
      puzzlePool: [TEST_PUZZLE],
      seed: 10,
    });
    advancePlayerToCheckpoint('player1');
    const puzzleOpenHtml = renderToStaticMarkup(<RaceHUD />);
    expect(puzzleOpenHtml).not.toContain('data-testid="controls-dock-player1"');
    expect(puzzleOpenHtml).toContain('data-testid="controls-dock-player2"');
  });
});
