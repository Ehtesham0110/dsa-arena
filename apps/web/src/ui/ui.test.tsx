import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { matchStore } from '../bridge/matchStore';
import { MILESTONE_PUZZLES } from '@dsa-arena/shared/data';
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

  it('renders 5-gate RaceHUD (0/5) at match start without puzzle panel or victory overlay', () => {
    const html = renderUI();
    expect(html).toContain('DSA ARENA');
    expect(html).toContain('Player 1');
    expect(html).toContain('Auto-Rival');
    expect(html).toContain('Gate 1/5');
    expect(html).toContain('0/5');
    expect(html).not.toContain('puzzle-panel-player1');
    expect(html).not.toContain('victory-overlay');
  });

  it('shows category badge, code snippet, and sanitized prompt in AUTO_RIVAL mode', () => {
    matchStore.setPlayerInput('player1', { forward: true });
    for (let i = 0; i < 70; i += 1) {
      matchStore.step(0.05);
    }

    const html = renderUI();
    expect(html).toContain('data-testid="puzzle-panel-player1"');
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
      puzzlePool: MILESTONE_PUZZLES,
      seed: 21,
    });
    matchStore.setPlayerInput('player1', { forward: true });

    const seenCategories: string[] = [];
    for (let gate = 0; gate < 5; gate += 1) {
      for (let i = 0; i < 110; i += 1) {
        if (matchStore.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT') {
          break;
        }
        matchStore.step(0.05);
      }

      const snapAtGate = matchStore.getUiSnapshot();
      const prompt = snapAtGate.players.player1.activePuzzle!;
      seenCategories.push(prompt.category);

      const gateHtml = renderUI();
      expect(gateHtml).toContain(`Gate ${gate + 1}/5`);
      expect(gateHtml).toContain(PUZZLE_CATEGORY_LABELS[prompt.category]);
      // Previous gate's unlock banner never obscures active puzzle panel
      expect(gateHtml).not.toContain('data-testid="unlocked-banner-player1"');

      const fullPuzzle = MILESTONE_PUZZLES.find((p) => p.id === prompt.id)!;
      const wrongIdx = fullPuzzle.correctOptionIndex === 0 ? 1 : 0;
      matchStore.submitAnswer('player1', wrongIdx);
      expect(renderUI()).toContain('Incorrect answer');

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
    matchStore.setPlayerInput('player1', { forward: true });
    matchStore.setPlayerInput('player2', { forward: true });

    for (let i = 0; i < 65; i += 1) {
      matchStore.step(0.05);
    }

    const bothHtml = renderUI();
    expect(bothHtml).toContain('data-testid="puzzle-panel-player1"');
    expect(bothHtml).toContain('data-testid="puzzle-panel-player2"');

    // Player 1 submits wrong answer; Player 2 still has 0 attempts
    matchStore.submitAnswer('player1', 0);
    const p1WrongHtml = renderUI();
    expect(p1WrongHtml).toContain('Attempts: 1');
    expect(p1WrongHtml).toContain('Attempts: 0');

    // Player 2 unlocks independently while Player 1 remains at checkpoint
    matchStore.submitAnswer('player2', 1);
    const p2UnlockedHtml = renderUI();
    expect(p2UnlockedHtml).toContain('data-testid="puzzle-panel-player1"');
    expect(p2UnlockedHtml).not.toContain('data-testid="puzzle-panel-player2"');
    expect(p2UnlockedHtml).toContain('data-testid="unlocked-banner-player2"');
  });

  it('renders VictoryOverlay after 5 gates and restores 0/5 HUD on reset', () => {
    matchStore.setPlayer2Mode('LOCAL_HUMAN');
    matchStore.setPlayerInput('player1', { forward: true });

    for (let gate = 0; gate < 5; gate += 1) {
      for (let i = 0; i < 110; i += 1) {
        if (matchStore.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT') {
          break;
        }
        matchStore.step(0.05);
      }
      matchStore.submitAnswer('player1', 1);
    }
    for (let i = 0; i < 120; i += 1) {
      matchStore.step(0.05);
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
  });

  it('M4.4A: moves controls out of center HUD into styled corner keydocks by mode & perspective', () => {
    // 1. Default Solo Race (P1 local human): only P1 blue bottom-left WASD + Space renders
    const soloP1Html = renderToStaticMarkup(<RaceHUD />);
    expect(soloP1Html).not.toContain('data-testid="hud-controls-hint"');
    expect(soloP1Html).toContain('data-testid="controls-dock-player1"');
    expect(soloP1Html).toContain('hud-keydock--p1');
    expect(soloP1Html).not.toContain('data-testid="controls-dock-player2"');
    expect(soloP1Html).toContain('>W<');
    expect(soloP1Html).toContain('>Space<');

    // 2. Local 2-Player mode: P1 blue (left, WASD) + P2 orange (right, Arrows + R-Shift)
    matchStore.setPlayer2Mode('LOCAL_HUMAN');
    const dualHtml = renderToStaticMarkup(<RaceHUD />);
    expect(dualHtml).toContain('data-testid="controls-dock-player1"');
    expect(dualHtml).toContain('data-testid="controls-dock-player2"');
    expect(dualHtml).toContain('hud-keydock--p2');
    expect(dualHtml).toContain('>↑<');
    expect(dualHtml).toContain('>R-Shift<');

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
    matchStore.setPlayerInput('player1', { forward: true });
    for (let i = 0; i < 160; i++) {
      matchStore.step(0.05);
      if (matchStore.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT') break;
    }
    const puzzleOpenHtml = renderToStaticMarkup(<RaceHUD />);
    expect(puzzleOpenHtml).not.toContain('data-testid="controls-dock-player1"');
    expect(puzzleOpenHtml).toContain('data-testid="controls-dock-player2"');
  });
});
