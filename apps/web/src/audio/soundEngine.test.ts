import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OFFLINE_AI_PUZZLES } from '../data/offlineAiPuzzles';
import { createMatchStore } from '../bridge/matchStore';
import { RaceHUD } from '../ui';
import {
  collectFrameAudioEvents,
  collectUiMatchAudioEvents,
  createSoundEngine,
  soundEngine,
} from './soundEngine';
import type { MinimalAudioContext } from './soundEngine';

const POOL = OFFLINE_AI_PUZZLES.slice(0, 5);

function createMockAudioContext(state: AudioContextState = 'running') {
  let oscStarts = 0;
  let resumeCalls = 0;
  const ctx: MinimalAudioContext = {
    state,
    currentTime: 10,
    destination: {},
    resume: vi.fn(async () => {
      resumeCalls += 1;
    }),
    createOscillator: vi.fn(() => ({
      type: 'sine' as OscillatorType,
      frequency: {
        value: 440,
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      start: vi.fn(() => {
        oscStarts += 1;
      }),
      stop: vi.fn(),
    })),
    createGain: vi.fn(() => ({
      gain: {
        value: 0,
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    })),
  };

  return {
    ctx,
    getOscStarts: () => oscStarts,
    getResumeCalls: () => resumeCalls,
  };
}

describe('Milestone 4.4C: Procedural Web Audio SFX Engine & Controls', () => {
  it('respects browser autoplay restrictions and mute/unmute state', () => {
    const mock = createMockAudioContext('suspended');
    const engine = createSoundEngine({
      createContext: () => mock.ctx,
      initialMuted: false,
      storageKey: 'test-mute-1',
    });

    // Blocked cleanly before any user gesture
    expect(engine.play('race_start')).toBe(false);
    expect(mock.getOscStarts()).toBe(0);

    // User gesture unlocks Web Audio and resumes suspended context
    engine.unlockFromGesture();
    expect(mock.getResumeCalls()).toBe(1);
    expect(engine.play('jump')).toBe(true);
    expect(mock.getOscStarts()).toBe(1);

    // Muting silences all SFX and notifies subscribers; unmuting restores playback
    const listener = vi.fn();
    const unsub = engine.subscribe(listener);
    expect(engine.toggleMute()).toBe(true);
    expect(listener).toHaveBeenCalledWith(true);
    expect(engine.play('correct')).toBe(false);
    expect(mock.getOscStarts()).toBe(1);

    expect(engine.toggleMute()).toBe(false);
    expect(listener).toHaveBeenCalledWith(false);
    expect(engine.play('checkpoint_unlock')).toBe(true);
    expect(mock.getOscStarts()).toBe(3); // 2 oscillator notes in checkpoint_unlock
    unsub();
  });

  it('handles missing or broken AudioContext gracefully without interrupting gameplay', () => {
    const missingCtxEngine = createSoundEngine({
      createContext: () => null,
      initialMuted: false,
      storageKey: 'test-mute-missing',
    });
    missingCtxEngine.unlockFromGesture();
    expect(() => missingCtxEngine.play('victory')).not.toThrow();
    expect(missingCtxEngine.play('victory')).toBe(false);

    const throwingCtxEngine = createSoundEngine({
      createContext: () => ({
        state: 'running',
        currentTime: 0,
        destination: {},
        resume: async () => {},
        createOscillator: () => {
          throw new Error('Audio node unavailable');
        },
        createGain: () => {
          throw new Error('Gain node unavailable');
        },
      }),
      storageKey: 'test-mute-throwing',
    });
    throwingCtxEngine.unlockFromGesture();
    expect(() => throwingCtxEngine.play('collision')).not.toThrow();
    expect(throwingCtxEngine.play('collision')).toBe(false);
  });

  it('extracts race_start, jump, collision, correct/incorrect answers, checkpoint unlock, and finish audio cues', () => {
    const store = createMatchStore({
      localPlayerId: 'player1',
      player2Mode: 'AUTO_RIVAL',
      adaptiveDifficulty: { explicitDifficulty: 'easy' },
      puzzlePool: POOL,
      seed: 4,
    });

    const initialUi = store.getUiSnapshot();
    const initialRender = store.getRenderSnapshot();

    // Match reset emits race_start cue cleanly
    const rematchUi = store.reset();
    expect(collectUiMatchAudioEvents(initialUi, rematchUi)).toEqual(['race_start']);

    // Frame cue detects jump
    store.step(0.05, {
      player1: { forward: true, slide: false, left: false, right: false, jump: true },
    });
    const afterJumpRender = store.getRenderSnapshot();
    expect(collectFrameAudioEvents(initialRender, afterJumpRender)).toContain('jump');

    // Frame cue detects slide on ground
    for (let i = 0; i < 20 && !store.getRenderSnapshot().players.player1.isGrounded; i++) {
      store.step(0.05, {
        player1: { forward: true, slide: false, left: false, right: false, jump: false },
      });
    }
    const beforeSlideRender = store.getRenderSnapshot();
    store.step(0.05, {
      player1: { forward: true, slide: true, left: false, right: false, jump: false },
    });
    const afterSlideRender = store.getRenderSnapshot();
    expect(collectFrameAudioEvents(beforeSlideRender, afterSlideRender)).toContain('slide');

    // Frame cue detects landing after airborne jump and fall/respawn cues cleanly
    const groundedSnapshot = afterSlideRender;
    const airborneSnapshot = {
      ...groundedSnapshot,
      elapsedSeconds: groundedSnapshot.elapsedSeconds + 0.05,
      players: {
        ...groundedSnapshot.players,
        player1: { ...groundedSnapshot.players.player1, isGrounded: false, velocityY: 5 },
      },
    };
    const landedSnapshot = {
      ...groundedSnapshot,
      elapsedSeconds: groundedSnapshot.elapsedSeconds + 0.25,
      players: {
        ...groundedSnapshot.players,
        player1: { ...groundedSnapshot.players.player1, isGrounded: true, velocityY: 0 },
      },
    };
    expect(collectFrameAudioEvents(airborneSnapshot, landedSnapshot)).toContain('land');

    const fallingSnapshot = {
      ...airborneSnapshot,
      elapsedSeconds: groundedSnapshot.elapsedSeconds + 0.4,
      players: {
        ...airborneSnapshot.players,
        player1: { ...airborneSnapshot.players.player1, fallPhase: 'FALLING' as const },
      },
    };
    expect(collectFrameAudioEvents(airborneSnapshot, fallingSnapshot)).toContain('fall');

    const respawnedSnapshot = {
      ...fallingSnapshot,
      elapsedSeconds: groundedSnapshot.elapsedSeconds + 1.1,
      players: {
        ...fallingSnapshot.players,
        player1: {
          ...fallingSnapshot.players.player1,
          fallPhase: 'NONE' as const,
          isGrounded: true,
          lastRespawnedAtSeconds: groundedSnapshot.elapsedSeconds + 1.1,
        },
      },
    };
    expect(collectFrameAudioEvents(fallingSnapshot, respawnedSnapshot)).toContain('respawn');

    // Drive forward into Hurdle 1 to verify collision cue
    let prevRender = afterSlideRender;
    let collisionCues: string[] = [];
    for (let i = 0; i < 60; i++) {
      store.step(0.05, {
        player1: { forward: true, slide: false, left: false, right: false, jump: false },
      });
      const currRender = store.getRenderSnapshot();
      collisionCues.push(...collectFrameAudioEvents(prevRender, currRender));
      prevRender = currRender;
      if (collisionCues.includes('collision')) break;
    }
    expect(collisionCues).toContain('collision');

    // Jump over Hurdle 1 and reach Gate 1
    for (let i = 0; i < 160; i++) {
      const p1 = store.getRenderSnapshot().players.player1;
      store.step(0.05, {
        player1: {
          forward: true,
          slide: false,
          left: false,
          right: false,
          jump: p1.isGrounded && p1.staggerRemainingSeconds <= 0 && p1.position.z <= -13 && p1.position.z >= -16,
        },
      });
      if (store.getUiSnapshot().players.player1.status === 'AT_CHECKPOINT') break;
    }
    const atGateUi = store.getUiSnapshot();
    const activePuzzle = POOL.find((p) => p.id === atGateUi.players.player1.activePuzzle!.id)!;
    const wrongIdx = (activePuzzle.correctOptionIndex + 1) % activePuzzle.options.length;

    const afterWrongUi = store.submitAnswer('player1', wrongIdx).snapshot;
    expect(collectUiMatchAudioEvents(atGateUi, afterWrongUi)).toContain('incorrect');
    expect(collectUiMatchAudioEvents(atGateUi, afterWrongUi)).toContain('heart_loss');

    // Wait out 0.75s wrong-answer cooldown before answering correctly
    for (let i = 0; i < 16; i++) {
      store.step(0.05);
    }

    const afterCorrectUi = store.submitAnswer('player1', activePuzzle.correctOptionIndex).snapshot;
    expect(collectUiMatchAudioEvents(afterWrongUi, afterCorrectUi)).toEqual([
      'correct',
      'checkpoint_unlock',
    ]);
  });

  it('renders HUD sound mute toggle clearly in RaceHUD', () => {
    soundEngine.setMuted(false);
    const unmutedHtml = renderToStaticMarkup(createElement(RaceHUD));
    expect(unmutedHtml).toContain('data-testid="hud-mute-btn"');
    expect(unmutedHtml).toContain('SFX On');

    soundEngine.setMuted(true);
    const mutedHtml = renderToStaticMarkup(createElement(RaceHUD));
    expect(mutedHtml).toContain('Muted');
    soundEngine.setMuted(false);
  });

  it('emits countdown_tick on 3-2-1 steps and countdown_go when countdown hits zero', () => {
    const timed = createMatchStore({
      player2Mode: 'AUTO_RIVAL',
      puzzlePool: POOL,
      countdownSeconds: 3,
      seed: 12,
    });
    const ui3 = timed.getUiSnapshot();
    for (let i = 0; i < 20; i += 1) {
      timed.step(0.05);
    }
    const ui2 = timed.getUiSnapshot();
    expect(Math.ceil(ui2.countdownRemainingSeconds)).toBe(2);
    expect(collectUiMatchAudioEvents(ui3, ui2)).toEqual(['countdown_tick']);

    for (let i = 0; i < 20; i += 1) {
      timed.step(0.05);
    }
    const ui1 = timed.getUiSnapshot();
    expect(Math.ceil(ui1.countdownRemainingSeconds)).toBe(1);
    expect(collectUiMatchAudioEvents(ui2, ui1)).toEqual(['countdown_tick']);

    for (let i = 0; i < 20; i += 1) {
      timed.step(0.05);
    }
    const uiGo = timed.getUiSnapshot();
    expect(uiGo.countdownRemainingSeconds).toBe(0);
    expect(collectUiMatchAudioEvents(ui1, uiGo)).toEqual(['countdown_go']);
  });
});
