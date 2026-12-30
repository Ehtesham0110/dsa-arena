import { useSyncExternalStore } from 'react';
import type { PlayerId } from '@dsa-arena/shared';
import type { MatchRenderSnapshot, MatchUiSnapshot } from '../bridge/matchStore';

export type SoundEffectId =
  | 'race_start'
  | 'countdown_tick'
  | 'countdown_go'
  | 'jump'
  | 'land'
  | 'slide'
  | 'fall'
  | 'respawn'
  | 'collision'
  | 'correct'
  | 'incorrect'
  | 'heart_loss'
  | 'elimination'
  | 'checkpoint_unlock'
  | 'victory'
  | 'finish_loss'
  | 'draw';

export interface MinimalAudioNode {
  connect(dest: unknown): void;
  disconnect?(): void;
}

export interface MinimalGainNode extends MinimalAudioNode {
  gain: {
    value: number;
    setValueAtTime?(value: number, startTime: number): void;
    exponentialRampToValueAtTime?(value: number, endTime: number): void;
    linearRampToValueAtTime?(value: number, endTime: number): void;
  };
}

export interface MinimalOscillatorNode extends MinimalAudioNode {
  type: OscillatorType;
  frequency: {
    value: number;
    setValueAtTime?(value: number, startTime: number): void;
    exponentialRampToValueAtTime?(value: number, endTime: number): void;
  };
  start(when?: number): void;
  stop(when?: number): void;
}

export interface MinimalAudioContext {
  readonly state: AudioContextState | string;
  readonly currentTime: number;
  readonly destination: unknown;
  resume(): Promise<void>;
  createOscillator(): MinimalOscillatorNode;
  createGain(): MinimalGainNode;
}

export interface SoundEngineOptions {
  readonly createContext?: () => MinimalAudioContext | null;
  readonly storageKey?: string;
  readonly initialMuted?: boolean;
}

type MuteListener = (muted: boolean) => void;

const DEFAULT_STORAGE_KEY = 'dsa_arena_muted_v1';

interface ToneStep {
  readonly freqStart: number;
  readonly freqEnd: number;
  readonly duration: number;
  readonly delay?: number;
  readonly type?: OscillatorType;
  readonly peakGain?: number;
}

const SFX_RECIPES: Readonly<Record<SoundEffectId, readonly ToneStep[]>> = {
  race_start: [
    { freqStart: 440, freqEnd: 440, duration: 0.08, delay: 0, type: 'triangle', peakGain: 0.08 },
    { freqStart: 554.37, freqEnd: 554.37, duration: 0.08, delay: 0.09, type: 'triangle', peakGain: 0.08 },
    { freqStart: 659.25, freqEnd: 880, duration: 0.16, delay: 0.18, type: 'triangle', peakGain: 0.1 },
  ],
  countdown_tick: [
    { freqStart: 523.25, freqEnd: 523.25, duration: 0.09, delay: 0, type: 'triangle', peakGain: 0.09 },
  ],
  countdown_go: [
    { freqStart: 659.25, freqEnd: 659.25, duration: 0.07, delay: 0, type: 'triangle', peakGain: 0.095 },
    { freqStart: 783.99, freqEnd: 1046.5, duration: 0.2, delay: 0.07, type: 'triangle', peakGain: 0.11 },
  ],
  jump: [
    { freqStart: 240, freqEnd: 520, duration: 0.11, delay: 0, type: 'sine', peakGain: 0.075 },
  ],
  land: [
    { freqStart: 145, freqEnd: 82, duration: 0.065, delay: 0, type: 'sine', peakGain: 0.042 },
  ],
  slide: [
    { freqStart: 310, freqEnd: 145, duration: 0.12, delay: 0, type: 'triangle', peakGain: 0.065 },
  ],
  fall: [
    { freqStart: 420, freqEnd: 140, duration: 0.24, delay: 0, type: 'sine', peakGain: 0.05 },
  ],
  respawn: [
    { freqStart: 330, freqEnd: 660, duration: 0.14, delay: 0, type: 'triangle', peakGain: 0.055 },
  ],
  collision: [
    { freqStart: 155, freqEnd: 58, duration: 0.16, delay: 0, type: 'sawtooth', peakGain: 0.09 },
    { freqStart: 110, freqEnd: 45, duration: 0.14, delay: 0.03, type: 'triangle', peakGain: 0.08 },
  ],
  correct: [
    { freqStart: 523.25, freqEnd: 587.33, duration: 0.09, delay: 0, type: 'triangle', peakGain: 0.08 },
    { freqStart: 659.25, freqEnd: 783.99, duration: 0.14, delay: 0.08, type: 'triangle', peakGain: 0.09 },
  ],
  incorrect: [
    { freqStart: 230, freqEnd: 150, duration: 0.15, delay: 0, type: 'sawtooth', peakGain: 0.065 },
    { freqStart: 175, freqEnd: 120, duration: 0.14, delay: 0.09, type: 'triangle', peakGain: 0.06 },
  ],
  heart_loss: [
    { freqStart: 320, freqEnd: 170, duration: 0.12, delay: 0.05, type: 'triangle', peakGain: 0.075 },
  ],
  elimination: [
    { freqStart: 290, freqEnd: 190, duration: 0.16, delay: 0, type: 'sawtooth', peakGain: 0.085 },
    { freqStart: 185, freqEnd: 95, duration: 0.28, delay: 0.14, type: 'triangle', peakGain: 0.09 },
  ],
  checkpoint_unlock: [
    { freqStart: 783.99, freqEnd: 880, duration: 0.1, delay: 0.13, type: 'sine', peakGain: 0.085 },
    { freqStart: 1046.5, freqEnd: 1174.66, duration: 0.22, delay: 0.22, type: 'triangle', peakGain: 0.095 },
  ],
  victory: [
    { freqStart: 523.25, freqEnd: 523.25, duration: 0.1, delay: 0, type: 'triangle', peakGain: 0.09 },
    { freqStart: 659.25, freqEnd: 659.25, duration: 0.1, delay: 0.1, type: 'triangle', peakGain: 0.09 },
    { freqStart: 783.99, freqEnd: 783.99, duration: 0.1, delay: 0.2, type: 'triangle', peakGain: 0.09 },
    { freqStart: 1046.5, freqEnd: 1174.66, duration: 0.28, delay: 0.3, type: 'triangle', peakGain: 0.11 },
  ],
  finish_loss: [
    { freqStart: 440, freqEnd: 392, duration: 0.14, delay: 0, type: 'triangle', peakGain: 0.075 },
    { freqStart: 349.23, freqEnd: 293.66, duration: 0.22, delay: 0.14, type: 'sine', peakGain: 0.07 },
  ],
  draw: [
    { freqStart: 440, freqEnd: 440, duration: 0.12, delay: 0, type: 'triangle', peakGain: 0.075 },
    { freqStart: 493.88, freqEnd: 440, duration: 0.22, delay: 0.13, type: 'sine', peakGain: 0.075 },
  ],
};

function defaultCreateContext(): MinimalAudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as Window & { webkitAudioContext?: typeof AudioContext };
  const Ctor = window.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  try {
    return new Ctor() as unknown as MinimalAudioContext;
  } catch {
    return null;
  }
}

function readStoredMute(storageKey: string): boolean | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

function writeStoredMute(storageKey: string, muted: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(storageKey, muted ? 'true' : 'false');
  } catch {
    // Ignore storage quota or sandbox restrictions cleanly
  }
}

export interface SoundEngine {
  isMuted(): boolean;
  setMuted(muted: boolean): void;
  toggleMute(): boolean;
  unlockFromGesture(): void;
  play(sfx: SoundEffectId): boolean;
  subscribe(listener: MuteListener): () => void;
  attachGestureUnlocker(): () => void;
}

export function createSoundEngine(options: SoundEngineOptions = {}): SoundEngine {
  const storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY;
  const createContext = options.createContext ?? defaultCreateContext;

  let ctx: MinimalAudioContext | null = null;
  let contextInitAttempted = false;
  let muted = options.initialMuted ?? readStoredMute(storageKey) ?? false;
  let gestureUnlocked = false;
  const listeners = new Set<MuteListener>();

  function getOrCreateContext(): MinimalAudioContext | null {
    if (ctx) {
      return ctx;
    }
    if (contextInitAttempted) {
      return null;
    }
    contextInitAttempted = true;
    try {
      ctx = createContext();
    } catch {
      ctx = null;
    }
    return ctx;
  }

  function unlockFromGesture(): void {
    gestureUnlocked = true;
    if (muted) {
      return;
    }
    const audioCtx = getOrCreateContext();
    if (!audioCtx) {
      return;
    }
    if (audioCtx.state === 'suspended') {
      try {
        void audioCtx.resume().catch(() => {
          // Ignore browser autoplay rejection silently
        });
      } catch {
        // Safe fallback when audio resume rejects synchronously
      }
    }
  }

  function play(sfx: SoundEffectId): boolean {
    if (muted || !gestureUnlocked) {
      return false;
    }
    const recipe = SFX_RECIPES[sfx];
    if (!recipe || recipe.length === 0) {
      return false;
    }

    const audioCtx = getOrCreateContext();
    if (!audioCtx) {
      return false;
    }

    if (audioCtx.state === 'suspended') {
      try {
        void audioCtx.resume().catch(() => {});
      } catch {
        return false;
      }
    }

    try {
      const now = audioCtx.currentTime;
      for (const step of recipe) {
        const startAt = now + (step.delay ?? 0);
        const endAt = startAt + step.duration;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const peak = step.peakGain ?? 0.08;

        osc.type = step.type ?? 'triangle';
        if (osc.frequency.setValueAtTime) {
          osc.frequency.setValueAtTime(step.freqStart, startAt);
        } else {
          osc.frequency.value = step.freqStart;
        }
        if (osc.frequency.exponentialRampToValueAtTime && step.freqEnd > 0) {
          osc.frequency.exponentialRampToValueAtTime(step.freqEnd, endAt);
        }

        if (gain.gain.setValueAtTime) {
          gain.gain.setValueAtTime(0.0001, startAt);
          gain.gain.exponentialRampToValueAtTime?.(peak, startAt + 0.015);
          gain.gain.exponentialRampToValueAtTime?.(0.0001, endAt);
        } else {
          gain.gain.value = peak;
        }

        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(startAt);
        osc.stop(endAt + 0.02);
      }
      return true;
    } catch {
      // Missing or restricted audio pipeline must never disrupt gameplay
      return false;
    }
  }

  function setMuted(nextMuted: boolean): void {
    if (muted === nextMuted) {
      return;
    }
    muted = nextMuted;
    writeStoredMute(storageKey, muted);
    if (!muted && gestureUnlocked) {
      unlockFromGesture();
    }
    for (const listener of [...listeners]) {
      listener(muted);
    }
  }

  function toggleMute(): boolean {
    setMuted(!muted);
    return muted;
  }

  function subscribe(listener: MuteListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function attachGestureUnlocker(): () => void {
    if (
      typeof window === 'undefined' ||
      typeof window.addEventListener !== 'function' ||
      typeof window.removeEventListener !== 'function'
    ) {
      return () => {};
    }
    const onGesture = () => {
      unlockFromGesture();
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }

  return {
    isMuted: () => muted,
    setMuted,
    toggleMute,
    unlockFromGesture,
    play,
    subscribe,
    attachGestureUnlocker,
  };
}

export const soundEngine: SoundEngine = createSoundEngine();

export function useSoundMuted(): boolean {
  return useSyncExternalStore(
    soundEngine.subscribe,
    soundEngine.isMuted,
    soundEngine.isMuted,
  );
}

/**
 * Computes discrete race audio cues cleanly from two sequential UI/render states
 * so missing assets, duplicates, and non-local AI spam are avoided cleanly.
 */
export function collectUiMatchAudioEvents(
  prev: MatchUiSnapshot,
  curr: MatchUiSnapshot,
): readonly SoundEffectId[] {
  const currBeat = Math.max(0, Math.ceil(curr.countdownRemainingSeconds ?? 0));

  // Ignore match resets/re-initializations so resets don't emit finish/unlock sounds
  if (prev.matchId !== curr.matchId) {
    return [currBeat > 0 ? 'countdown_tick' : 'race_start'];
  }

  const events: SoundEffectId[] = [];
  const prevBeat = Math.max(0, Math.ceil(prev.countdownRemainingSeconds ?? 0));
  if (currBeat > 0 && currBeat < prevBeat) {
    events.push('countdown_tick');
  } else if (prevBeat > 0 && currBeat === 0 && curr.status === 'RACING') {
    events.push('countdown_go');
  }
  const activeIds: readonly PlayerId[] =
    curr.player2Mode === 'LOCAL_HUMAN'
      ? ['player1', 'player2']
      : [curr.localPlayerId];

  for (const playerId of activeIds) {
    const prevP = prev.players[playerId];
    const currP = curr.players[playerId];

    // Checkpoint unlocked transition (correct answer)
    const prevUnlockedCount = prevP.checkpoints.filter((c) => c.status === 'UNLOCKED').length;
    const currUnlockedCount = currP.checkpoints.filter((c) => c.status === 'UNLOCKED').length;
    if (currUnlockedCount > prevUnlockedCount) {
      events.push('correct', 'checkpoint_unlock');
    } else if (
      (currP.feedback.kind === 'INCORRECT' || currP.feedback.kind === 'TIMED_OUT') &&
      (currP.attempts > prevP.attempts ||
        currP.timedOutCount > prevP.timedOutCount ||
        prevP.feedback.kind !== currP.feedback.kind)
    ) {
      events.push('incorrect');
      if (currP.hearts < prevP.hearts && currP.hearts > 0) {
        events.push('heart_loss');
      }
    } else if (currP.hearts < prevP.hearts && currP.hearts > 0) {
      events.push('heart_loss');
    }
  }

  if (prev.status !== 'FINISHED' && curr.status === 'FINISHED') {
    if (curr.finishReason === 'DRAW') {
      events.push('draw');
    } else {
      const localWon =
        curr.player2Mode === 'LOCAL_HUMAN' || curr.winnerId === curr.localPlayerId;
      if (curr.finishReason === 'ELIMINATION' && !localWon) {
        events.push('elimination');
      } else {
        events.push(localWon ? 'victory' : 'finish_loss');
      }
    }
  }

  return events;
}

/**
 * Computes frame-rate physics sound cues (jump & obstacle collision) strictly
 * from authoritative local/human player transitions so AI hits never clutter audio.
 */
export function collectFrameAudioEvents(
  prev: MatchRenderSnapshot,
  curr: MatchRenderSnapshot,
): readonly SoundEffectId[] {
  // Ignore match resets
  if (curr.elapsedSeconds < prev.elapsedSeconds) {
    return [];
  }

  const events: SoundEffectId[] = [];
  const activeIds: readonly PlayerId[] =
    curr.player2Mode === 'LOCAL_HUMAN'
      ? ['player1', 'player2']
      : [curr.localPlayerId];

  for (const playerId of activeIds) {
    const prevP = prev.players[playerId];
    const currP = curr.players[playerId];

    if (prevP.isGrounded && !currP.isGrounded && currP.velocityY > 0.1) {
      events.push('jump');
    }

    if (
      !prevP.isGrounded &&
      currP.isGrounded &&
      currP.fallPhase === 'NONE' &&
      currP.lastRespawnedAtSeconds === prevP.lastRespawnedAtSeconds
    ) {
      events.push('land');
    }

    if (prevP.fallPhase !== 'FALLING' && currP.fallPhase === 'FALLING') {
      events.push('fall');
    }

    if (
      currP.lastRespawnedAtSeconds !== null &&
      currP.lastRespawnedAtSeconds !== prevP.lastRespawnedAtSeconds
    ) {
      events.push('respawn');
    }

    if (prevP.slideRemainingSeconds <= 0 && currP.slideRemainingSeconds > 0) {
      events.push('slide');
    }

    if (
      currP.lastHitAtSeconds !== null &&
      currP.lastHitAtSeconds !== prevP.lastHitAtSeconds
    ) {
      events.push('collision');
    }
  }

  return events;
}
