import { describe, expect, it } from 'vitest';
import { createTrackConfig } from '@dsa-arena/shared';
import { isSanctuaryCheckpointActivated } from './LowPolyScenery';
import { WORLD_COLORS, WORLD_MATERIALS } from './worldMaterials';

describe('Milestone 4.4D: Hybrid Fantasy-Futuristic World Polish', () => {
  it('activates sanctuary crystal reactivity when either racer unlocks that checkpoint and ignores null indices', () => {
    const locked = ['LOCKED', 'LOCKED', 'LOCKED', 'LOCKED', 'LOCKED'];
    const p1UnlockedGate2 = ['UNLOCKED', 'UNLOCKED', 'LOCKED', 'LOCKED', 'LOCKED'];
    const p2UnlockedGate1 = ['UNLOCKED', 'LOCKED', 'LOCKED', 'LOCKED', 'LOCKED'];

    expect(isSanctuaryCheckpointActivated(locked, locked, null)).toBe(false);
    expect(isSanctuaryCheckpointActivated(locked, locked, -1)).toBe(false);
    expect(isSanctuaryCheckpointActivated(locked, locked, 0)).toBe(false);

    expect(isSanctuaryCheckpointActivated(p1UnlockedGate2, locked, 1)).toBe(true);
    expect(isSanctuaryCheckpointActivated(p1UnlockedGate2, locked, 2)).toBe(false);

    expect(isSanctuaryCheckpointActivated(locked, p2UnlockedGate1, 0)).toBe(true);
    expect(isSanctuaryCheckpointActivated(locked, p2UnlockedGate1, 1)).toBe(false);
  });

  it('defines cohesive M4.4D hybrid fantasy-futuristic shared materials and preserves track geometry invariants', () => {
    expect(WORLD_COLORS.skyTop).toBeTruthy();
    expect(WORLD_COLORS.skyHorizon).toBeTruthy();
    expect(WORLD_MATERIALS.mountainNear).toBeTruthy();
    expect(WORLD_MATERIALS.mountainMid).toBeTruthy();
    expect(WORLD_MATERIALS.mountainFar).toBeTruthy();
    expect(WORLD_MATERIALS.waterfallStream.transparent).toBe(true);
    expect(WORLD_MATERIALS.waterfallFoam.transparent).toBe(true);
    expect(WORLD_MATERIALS.metalTrim.metalness).toBeGreaterThan(0.5);
    expect(WORLD_MATERIALS.metalBright.metalness).toBeGreaterThan(0.5);

    const track = createTrackConfig(5);
    expect(track.laneCenters.player1).toBe(-3.5);
    expect(track.laneCenters.player2).toBe(3.5);
    expect(track.laneHalfWidth).toBe(1.8);
    expect(track.checkpoints.map((c) => c.z)).toEqual([-30, -60, -90, -120, -150]);
    expect(track.finishZ).toBe(-185);
  });
});
