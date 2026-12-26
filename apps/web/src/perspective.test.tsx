import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PuzzleDefinition } from '@dsa-arena/shared';
import { createMatchStore, getOpponentPlayerId, matchStore } from './bridge/matchStore';
import type { KeyboardEventTarget } from './bridge/matchStore';
import type { CharacterAppearance } from './profile';
import { computeFollowCameraTargets } from './scene/FollowCamera';
import { resolvePlayerAvatarAppearance } from './scene/PlayerAvatar';
import { FloatingPuzzlePanel, RaceHUD, VictoryOverlay } from './ui';

const PERSPECTIVE_PUZZLE: PuzzleDefinition = {
  id: 'm42-perspective-puzzle',
  category: 'DATA_STRUCTURES',
  topic: 'Stacks and Queues',
  difficulty: 'easy',
  question: 'Which data structure processes items in First-In First-Out order?',
  options: ['Stack', 'Queue', 'Binary Heap', 'Trie'],
  correctOptionIndex: 1,
  explanation: 'A queue dequeues elements in the exact order they were enqueued (FIFO).',
  timeLimitSeconds: 15,
};

const LOCAL_SAVED_APPEARANCE: CharacterAppearance = {
  primaryColor: '#dc2626',
  accentColor: '#fde047',
  visorColor: '#431407',
  accessory: 'jetpack',
};

const REMOTE_OPPONENT_APPEARANCE: CharacterAppearance = {
  primaryColor: '#059669',
  accentColor: '#67e8f9',
  visorColor: '#2e1065',
  accessory: 'winglet',
};

function createMockEventTarget(): KeyboardEventTarget & {
  emit: (type: 'keydown' | 'keyup' | 'blur', event?: unknown) => void;
} {
  const listeners: Record<'keydown' | 'keyup' | 'blur', Set<(e: unknown) => void>> = {
    keydown: new Set(),
    keyup: new Set(),
    blur: new Set(),
  };

  return {
    addEventListener(type, fn) {
      listeners[type].add(fn);
    },
    removeEventListener(type, fn) {
      listeners[type].delete(fn);
    },
    emit(type, event = {}) {
      for (const fn of [...listeners[type]]) {
        fn(event);
      }
    },
  };
}

function decodeHtml(html: string): string {
  return html
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'");
}

describe('Milestone 4.2: Player Perspective & Dynamic Character Identity', () => {
  beforeEach(() => {
    matchStore.initialize({
      localPlayerId: 'player1',
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: [PERSPECTIVE_PUZZLE],
      seed: 12,
    });
  });

  it('supports localPlayerId = player1 perspective with WASD/Space routed strictly to player1', () => {
    const store = createMatchStore({
      localPlayerId: 'player1',
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [PERSPECTIVE_PUZZLE],
      seed: 5,
    });

    // Simulate online/single-seat mode (setPlayer2Mode back to non-LOCAL_HUMAN or test AUTO_RIVAL)
    store.initialize({
      localPlayerId: 'player1',
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: [PERSPECTIVE_PUZZLE],
      seed: 5,
    });

    const target = createMockEventTarget();
    const detach = store.attachKeyboardListeners(target);
    try {
      expect(store.getUiSnapshot().localPlayerId).toBe('player1');
      expect(getOpponentPlayerId('player1')).toBe('player2');

      // Primary WASD + Space controls player1 only
      target.emit('keydown', { code: 'KeyW', key: 'w' });
      target.emit('keydown', { code: 'Space', key: ' ', preventDefault: vi.fn() });
      // Secondary Arrow keys must not steer opponent in single-seat mode
      target.emit('keydown', { code: 'ArrowUp', key: 'ArrowUp' });

      expect(store.getInputs()).toEqual({
        player1: { forward: true, slide: false, left: false, right: false, jump: true },
        player2: { forward: false, slide: false, left: false, right: false, jump: false },
      });

      const beforeP1Z = store.renderRef.current.players.player1.position.z;
      store.step(0.05);
      expect(store.renderRef.current.players.player1.position.z).toBeLessThan(beforeP1Z);
      expect(store.renderRef.current.players.player1.isGrounded).toBe(false);
    } finally {
      detach();
    }
  });

  it('supports localPlayerId = player2 perspective with WASD/Space routed exclusively to player2', () => {
    const store = createMatchStore({
      localPlayerId: 'player2',
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: [PERSPECTIVE_PUZZLE],
      seed: 9,
      playerAppearances: {
        player1: REMOTE_OPPONENT_APPEARANCE,
        player2: LOCAL_SAVED_APPEARANCE,
      },
    });

    // Switch to non-AutoRival-stepped behavior? Note: if Auto-Rival is active, simulation overrides player2 input;
    // verify keyboard input routing directly AND verify reset preserves localPlayerId & appearances.
    const target = createMockEventTarget();
    const detach = store.attachKeyboardListeners(target);
    try {
      expect(store.getUiSnapshot().localPlayerId).toBe('player2');
      expect(getOpponentPlayerId('player2')).toBe('player1');

      target.emit('keydown', { code: 'KeyW', key: 'w' });
      target.emit('keydown', { code: 'KeyD', key: 'd' });
      target.emit('keydown', { code: 'Space', key: ' ', preventDefault: vi.fn() });
      // Secondary arrows must never hijack player1 or double-drive player2
      target.emit('keydown', { code: 'ArrowUp', key: 'ArrowUp' });
      target.emit('keydown', { code: 'ShiftRight', key: 'Shift' });

      expect(store.getInputs()).toEqual({
        player1: { forward: false, slide: false, left: false, right: false, jump: false },
        player2: { forward: true, slide: false, left: false, right: true, jump: true },
      });

      const resetSnap = store.reset();
      expect(resetSnap.localPlayerId).toBe('player2');
      expect(resetSnap.playerAppearances.player1).toEqual(REMOTE_OPPONENT_APPEARANCE);
      expect(resetSnap.playerAppearances.player2).toEqual(LOCAL_SAVED_APPEARANCE);
    } finally {
      detach();
    }
  });

  it('computes FollowCamera targets for both player1 (left lane) and player2 (right lane)', () => {
    const store = createMatchStore({
      localPlayerId: 'player1',
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [PERSPECTIVE_PUZZLE],
    });

    // Advance only player1 forward
    store.setPlayerInput('player1', { forward: true });
    for (let i = 0; i < 20; i += 1) {
      store.step(0.05);
    }
    const p1Cam = computeFollowCameraTargets(store.renderRef.current);
    expect(p1Cam.localPlayerId).toBe('player1');
    expect(p1Cam.opponentId).toBe('player2');
    // Lane 1 center = -3.5 -> camera X follows player1's lane side (< 0)
    expect(p1Cam.cameraPosition.x).toBeLessThan(0);
    expect(p1Cam.cameraPosition.z).toBeCloseTo(
      store.renderRef.current.players.player1.position.z + 9.4 + Math.min(Math.abs(p1Cam.zDelta) * 0.24, 6.2),
      4,
    );

    // Switch local perspective to player2 -> camera immediately shifts to follow right lane (+3.5) and trailing P2 Z
    store.setLocalPlayerId('player2');
    const p2Cam = computeFollowCameraTargets(store.renderRef.current);
    expect(p2Cam.localPlayerId).toBe('player2');
    expect(p2Cam.opponentId).toBe('player1');
    expect(p2Cam.cameraPosition.x).toBeGreaterThan(0);
    // Player 1 is ahead of Player 2 (`zDelta = p2.z - p1.z > 0`)
    expect(p2Cam.zDelta).toBeGreaterThan(0);
    expect(p2Cam.lookAt.z).toBeLessThan(store.renderRef.current.players.player2.position.z - 8.5);
  });

  it('resolves local saved appearance and remote opponent appearance cleanly without leakage', () => {
    // 1. Default Solo Race (local=player1, no remote appearance assigned):
    expect(
      resolvePlayerAvatarAppearance('player1', 'player1', LOCAL_SAVED_APPEARANCE, {}),
    ).toEqual(LOCAL_SAVED_APPEARANCE);
    expect(
      resolvePlayerAvatarAppearance('player2', 'player1', LOCAL_SAVED_APPEARANCE, {}),
    ).toBeUndefined();

    // 2. Guest perspective (local=player2, no remote appearance for opponent player1 yet):
    expect(
      resolvePlayerAvatarAppearance('player2', 'player2', LOCAL_SAVED_APPEARANCE, {}),
    ).toEqual(LOCAL_SAVED_APPEARANCE);
    expect(
      resolvePlayerAvatarAppearance('player1', 'player2', LOCAL_SAVED_APPEARANCE, {}),
    ).toBeUndefined();

    // 3. Assigned remote opponent appearance: local keeps saved appearance, opponent gets assigned remote appearance
    const assignedMap = { player1: REMOTE_OPPONENT_APPEARANCE };
    expect(
      resolvePlayerAvatarAppearance('player2', 'player2', LOCAL_SAVED_APPEARANCE, assignedMap),
    ).toEqual(LOCAL_SAVED_APPEARANCE);
    expect(
      resolvePlayerAvatarAppearance('player1', 'player2', LOCAL_SAVED_APPEARANCE, assignedMap),
    ).toEqual(REMOTE_OPPONENT_APPEARANCE);
  });

  it('binds FloatingPuzzlePanel exclusively to localPlayerId and never exposes opponent puzzles', () => {
    matchStore.initialize({
      localPlayerId: 'player2',
      player2Mode: 'AUTO_RIVAL',
      checkpointCount: 1,
      puzzlePool: [PERSPECTIVE_PUZZLE],
      seed: 10,
    });

    // Advance player1 (opponent) to Gate 1 while keeping player2 behind? Auto-rival moves player2 too,
    // so reset into step with manual inputOverrides so ONLY opponent (player1) reaches Gate 1 first.
    for (let i = 0; i < 70; i += 1) {
      const p1 = matchStore.getRenderSnapshot().players.player1;
      matchStore.step(0.05, {
        player1: {
          forward: true,
          slide: false,
          left: false,
          right: false,
          jump: p1.isGrounded && p1.position.z <= -13 && p1.position.z >= -16,
        },
      });
      if (matchStore.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT') {
        break;
      }
    }
    const snapOpponentAtGate = matchStore.getUiSnapshot();
    expect(snapOpponentAtGate.players.player1.status).toBe('AT_CHECKPOINT');

    // Opponent is at checkpoint -> localPlayer (player2) has NOT reached Gate 1 yet if stopped,
    // or wait: in AUTO_RIVAL player2 also steps automatically; verify puzzle-panel-player1 is NEVER rendered!
    const htmlWithOpponentAtGate = decodeHtml(renderToStaticMarkup(<FloatingPuzzlePanel />));
    expect(htmlWithOpponentAtGate).not.toContain('data-testid="puzzle-panel-player1"');
    expect(htmlWithOpponentAtGate).not.toContain('data-testid="unlocked-banner-player1"');

    // Drive until localPlayerId ('player2') reaches Gate 1
    for (let i = 0; i < 80; i += 1) {
      if (matchStore.getUiSnapshot().players.player2.status === 'AT_CHECKPOINT') {
        break;
      }
      matchStore.step(0.05);
    }
    expect(matchStore.getUiSnapshot().players.player2.status).toBe('AT_CHECKPOINT');

    const htmlLocalAtGate = decodeHtml(renderToStaticMarkup(<FloatingPuzzlePanel />));
    expect(htmlLocalAtGate).toContain('data-testid="puzzle-panel-player2"');
    expect(htmlLocalAtGate).not.toContain('data-testid="puzzle-panel-player1"');
    expect(htmlLocalAtGate).toContain(PERSPECTIVE_PUZZLE.question);
    expect(htmlLocalAtGate).toContain('data-testid="option-player2-1"');
    expect(htmlLocalAtGate).toContain('<span class="puzzle-option-key">2</span>');
  });

  it('renders RaceHUD and VictoryOverlay accurately from localPlayerId = player2 perspective', () => {
    matchStore.initialize({
      localPlayerId: 'player2',
      player2Mode: 'AUTO_RIVAL',
      checkpointCount: 1,
      puzzlePool: [PERSPECTIVE_PUZZLE],
      seed: 10,
    });

    const hudHtml = decodeHtml(renderToStaticMarkup(<RaceHUD />));
    // Left slot shows local player (player2, YOU · Right), Right slot shows opponent (player1, RIVAL · Left)
    expect(hudHtml).toContain('data-testid="hud-role-player2">YOU · Right');
    expect(hudHtml).toContain('data-testid="hud-role-player1">RIVAL · Left');
    expect(hudHtml).toContain('P2:');
    expect(hudHtml.indexOf('data-testid="hud-player2"')).toBeLessThan(
      hudHtml.indexOf('data-testid="hud-player1"'),
    );

    // Let player2 solve Gate 1 cleanly and finish ahead to win
    for (let i = 0; i < 320; i += 1) {
      if (matchStore.getUiSnapshot().players.player2.status === 'AT_CHECKPOINT') {
        matchStore.submitAnswer('player2', PERSPECTIVE_PUZZLE.correctOptionIndex);
      }
      if (matchStore.getUiSnapshot().status === 'FINISHED') {
        break;
      }
      matchStore.step(0.05);
    }

    const finishedSnap = matchStore.getUiSnapshot();
    expect(finishedSnap.status).toBe('FINISHED');
    expect(finishedSnap.winnerId).toBe('player2');

    const victoryHtml = decodeHtml(renderToStaticMarkup(<VictoryOverlay />));
    expect(victoryHtml).toContain('data-testid="victory-outcome">WIN<');
    expect(victoryHtml).toContain('+90 XP'); // 10 correct + 30 completion + 50 victory bonus
    expect(victoryHtml).toContain('1/1 correct');
  });

  it('preserves existing Solo Race and Local 2 Player controls and dual puzzle behavior', () => {
    // 1. Solo Race default
    matchStore.initialize({
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: [PERSPECTIVE_PUZZLE],
      seed: 4,
    });
    expect(matchStore.getUiSnapshot().localPlayerId).toBe('player1');
    const soloHud = decodeHtml(renderToStaticMarkup(<RaceHUD />));
    expect(soloHud).toContain('Auto-Rival');
    expect(soloHud.indexOf('data-testid="hud-player1"')).toBeLessThan(
      soloHud.indexOf('data-testid="hud-player2"'),
    );

    // 2. Local 2 Player shared keyboard preserves WASD -> P1 & Arrows -> P2 + dual puzzle cards
    const localStore = createMatchStore({
      player2Mode: 'LOCAL_HUMAN',
      puzzlePool: [PERSPECTIVE_PUZZLE],
      seed: 4,
    });
    localStore.setKeyState('KeyW', true);
    localStore.setKeyState('ArrowUp', true);
    expect(localStore.getInputs()).toEqual({
      player1: { forward: true, slide: false, left: false, right: false, jump: false },
      player2: { forward: true, slide: false, left: false, right: false, jump: false },
    });

    matchStore.setPlayer2Mode('LOCAL_HUMAN');
    for (let i = 0; i < 80; i += 1) {
      const r = matchStore.getRenderSnapshot();
      matchStore.step(0.05, {
        player1: {
          forward: true,
          slide: false,
          left: false,
          right: false,
          jump: r.players.player1.isGrounded && r.players.player1.position.z <= -13 && r.players.player1.position.z >= -16,
        },
        player2: {
          forward: true,
          slide: false,
          left: false,
          right: false,
          jump: r.players.player2.isGrounded && r.players.player2.position.z <= -13 && r.players.player2.position.z >= -16,
        },
      });
    }
    const dualPuzzleHtml = decodeHtml(renderToStaticMarkup(<FloatingPuzzlePanel />));
    expect(dualPuzzleHtml).toContain('data-testid="puzzle-panel-player1"');
    expect(dualPuzzleHtml).toContain('data-testid="puzzle-panel-player2"');
  });
});
