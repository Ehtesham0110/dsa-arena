import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { evaluateCourseFrame, resolvePlatformTopYAtZ } from '@dsa-arena/shared';
import type { PlayerId, TrackConfig } from '@dsa-arena/shared';
import { getActiveRaceRenderSnapshot } from '../bridge/raceSessionSource';
import {
  GATE_CRYSTAL_COUNT,
  createGateAnimationState,
  stepGateAnimationState,
} from './raceAnimations';
import type { GateAnimationState } from './raceAnimations';
import { WORLD_MATERIALS } from './worldMaterials';

export interface CheckpointGateProps {
  readonly track: TrackConfig;
  readonly checkpoint: TrackConfig['checkpoints'][number];
  readonly playerId: PlayerId;
  readonly laneCenterX: number;
  readonly laneHalfWidth: number;
}

const CLOSED_BARRIER_Y = 1.15;
const GATE_LINTEL_Y = 4.6;
const BURST_PARTICLE_COUNT = 14;

const CRYSTAL_DIM_COLOR = new THREE.Color('#334155');
const CRYSTAL_STAGE_COLOR = new THREE.Color('#38bdf8');
const CRYSTAL_LIT_COLOR = new THREE.Color('#34d399');
const CRYSTAL_FLASH_COLOR = new THREE.Color('#d1fae5');

const RUNE_IDLE_COLOR = new THREE.Color('#22d3ee');
const RUNE_ACTIVE_COLOR = new THREE.Color('#4ade80');
const RUNE_SURGE_COLOR = new THREE.Color('#a7f3d0');

const BARRIER_LOCKED_COLOR = new THREE.Color('#f87171');
const BARRIER_LOCKED_EMISSIVE = new THREE.Color('#dc2626');
const BARRIER_OPEN_COLOR = new THREE.Color('#4ade80');
const BARRIER_OPEN_EMISSIVE = new THREE.Color('#16a34a');

interface BurstSeed {
  readonly angle: number;
  readonly radialSpeed: number;
  readonly upwardSpeed: number;
  readonly originX: number;
  readonly originY: number;
  readonly scale: number;
}

/**
 * Per-player checkpoint gate synchronized to authoritative engine progression (`players[playerId]`):
 * - Before unlock: displays dim stage marker crystals and locked barrier.
 * - On `LOCKED -> UNLOCKED`: sequentially illuminates crystals, energizes pillar runes,
 *   retracts the barrier cleanly, and fires a single lightweight instanced burst.
 */
export function CheckpointGate({
  track,
  checkpoint,
  playerId,
  laneCenterX,
  laneHalfWidth,
}: CheckpointGateProps) {
  const animStateRef = useRef<GateAnimationState>(
    createGateAnimationState(checkpoint.index),
  );
  const barrierGroupRef = useRef<THREE.Group>(null);
  const leftBeaconRef = useRef<THREE.Mesh>(null);
  const rightBeaconRef = useRef<THREE.Mesh>(null);
  const burstMeshRef = useRef<THREE.InstancedMesh>(null);
  const crystalRefs = useRef<(THREE.Mesh | null)[]>([]);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tempColor = useMemo(() => new THREE.Color(), []);

  const pillarOffsetX = laneHalfWidth + 0.14;
  const barrierWidth = laneHalfWidth * 2 - 0.12;
  const isPlayer1 = playerId === 'player1';
  const tier = checkpoint.index; // 0..4 increasing architectural grandeur toward Finish Citadel
  const laneTrimMaterial = isPlayer1
    ? WORLD_MATERIALS.lane1Border
    : WORLD_MATERIALS.lane2Border;

  const burstSeeds = useMemo<readonly BurstSeed[]>(() => {
    return Array.from({ length: BURST_PARTICLE_COUNT }, (_, i) => {
      const side = i < BURST_PARTICLE_COUNT / 2 ? -1 : 1;
      const spreadIdx = i % (BURST_PARTICLE_COUNT / 2);
      const angle = (spreadIdx / (BURST_PARTICLE_COUNT / 2)) * Math.PI - Math.PI * 0.5;
      return {
        angle,
        radialSpeed: 1.5 + (i % 3) * 0.55,
        upwardSpeed: 3.1 + (i % 4) * 0.65,
        originX: i % 3 === 0 ? 0 : side * pillarOffsetX * 0.85,
        originY: i % 3 === 0 ? 1.25 : 2.1 + (i % 3) * 0.55,
        scale: 0.13 + (i % 3) * 0.04,
      };
    });
  }, [pillarOffsetX]);

  // Lightweight per-gate materials so each checkpoint animates independently without cross-lane leakage.
  const gateMats = useMemo(() => {
    const crystalMaterials = Array.from(
      { length: GATE_CRYSTAL_COUNT },
      (_, idx) =>
        new THREE.MeshStandardMaterial({
          color: idx <= checkpoint.index ? '#38bdf8' : '#334155',
          emissive: idx <= checkpoint.index ? '#0284c7' : '#0f172a',
          emissiveIntensity: idx <= checkpoint.index ? 0.32 : 0.05,
          roughness: 0.28,
          metalness: 0.22,
        }),
    );

    const runeMat = new THREE.MeshStandardMaterial({
      color: '#67e8f9',
      emissive: '#22d3ee',
      emissiveIntensity: 0.55,
      roughness: 0.24,
      metalness: 0.18,
    });

    const barrierMat = new THREE.MeshStandardMaterial({
      color: '#f87171',
      emissive: '#dc2626',
      emissiveIntensity: 0.72,
      roughness: 0.26,
      metalness: 0.16,
    });

    const burstMat = new THREE.MeshStandardMaterial({
      color: '#67e8f9',
      emissive: '#34d399',
      emissiveIntensity: 1.15,
      roughness: 0.2,
      metalness: 0.12,
    });

    return { crystalMaterials, runeMat, barrierMat, burstMat };
  }, [checkpoint.index]);

  useEffect(() => {
    return () => {
      for (const mat of gateMats.crystalMaterials) {
        mat.dispose();
      }
      gateMats.runeMat.dispose();
      gateMats.barrierMat.dispose();
      gateMats.burstMat.dispose();
    };
  }, [gateMats]);

  useFrame((state, delta) => {
    const player = getActiveRaceRenderSnapshot().players[playerId];
    const status = player.checkpointStatuses[checkpoint.index] ?? 'LOCKED';
    const isPuzzleActiveHere =
      player.status === 'AT_CHECKPOINT' &&
      player.currentCheckpointIndex === checkpoint.index;

    const nextAnim = stepGateAnimationState(
      animStateRef.current,
      status,
      delta,
      state.clock.elapsedTime,
    );
    animStateRef.current = nextAnim;

    // 1. Barrier mechanical + magical retraction
    if (barrierGroupRef.current) {
      barrierGroupRef.current.position.y = nextAnim.barrierY;
      barrierGroupRef.current.scale.set(nextAnim.barrierScaleX, 1, 1);
    }

    if (nextAnim.isUnlocked) {
      gateMats.barrierMat.color.copy(BARRIER_OPEN_COLOR);
      gateMats.barrierMat.emissive.copy(BARRIER_OPEN_EMISSIVE);
      gateMats.barrierMat.emissiveIntensity = 0.8 + nextAnim.runePulse * 0.45;
    } else {
      gateMats.barrierMat.color.copy(BARRIER_LOCKED_COLOR);
      gateMats.barrierMat.emissive.copy(BARRIER_LOCKED_EMISSIVE);
      gateMats.barrierMat.emissiveIntensity = 0.72;
    }

    // 2. Pillar & threshold rune surge (highlights softly while puzzle is active!)
    if (nextAnim.isUnlocked) {
      tempColor.lerpColors(RUNE_ACTIVE_COLOR, RUNE_SURGE_COLOR, Math.min(1, nextAnim.runePulse));
      gateMats.runeMat.color.copy(tempColor);
      gateMats.runeMat.emissive.copy(RUNE_ACTIVE_COLOR);
      gateMats.runeMat.emissiveIntensity = 0.75 + nextAnim.runePulse * 0.95;
    } else if (isPuzzleActiveHere) {
      const pulseWave = 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 5.2);
      gateMats.runeMat.color.set(isPlayer1 ? '#7dd3fc' : '#fdba74');
      gateMats.runeMat.emissive.set(isPlayer1 ? '#0ea5e9' : '#f97316');
      gateMats.runeMat.emissiveIntensity = 0.78 + pulseWave * 0.55;
    } else {
      gateMats.runeMat.color.set('#67e8f9');
      gateMats.runeMat.emissive.copy(RUNE_IDLE_COLOR);
      gateMats.runeMat.emissiveIntensity = 0.5;
    }

    // 3. Progressive stage crystals 0..4
    for (let i = 0; i < GATE_CRYSTAL_COUNT; i++) {
      const p = nextAnim.crystalProgress[i] ?? 0;
      const mat = gateMats.crystalMaterials[i];
      const mesh = crystalRefs.current[i];
      const isStageMarker = i <= checkpoint.index;

      if (p > 0) {
        const flashPeak = Math.sin(p * Math.PI);
        tempColor.lerpColors(CRYSTAL_LIT_COLOR, CRYSTAL_FLASH_COLOR, flashPeak * 0.7);
        mat.color.copy(tempColor);
        mat.emissive.copy(CRYSTAL_LIT_COLOR);
        mat.emissiveIntensity = 0.85 + flashPeak * 1.1;
        if (mesh) {
          const popScale = 1 + flashPeak * 0.42 + (p >= 1 ? 0.14 : 0);
          mesh.scale.set(popScale, popScale, popScale);
        }
      } else {
        mat.color.copy(isStageMarker ? CRYSTAL_STAGE_COLOR : CRYSTAL_DIM_COLOR);
        mat.emissive.set(isStageMarker ? '#0284c7' : '#0f172a');
        mat.emissiveIntensity = isStageMarker ? 0.32 : 0.05;
        if (mesh) {
          mesh.scale.set(1, 1, 1);
        }
      }
    }

    // 4. Pillar crown beacon spin
    const spinSpeed = nextAnim.isUnlocked ? 1.8 + nextAnim.runePulse * 5.2 : 0.45;
    const clampedDt = Math.min(delta, 0.05);
    if (leftBeaconRef.current) {
      leftBeaconRef.current.rotation.y += clampedDt * spinSpeed;
    }
    if (rightBeaconRef.current) {
      rightBeaconRef.current.rotation.y -= clampedDt * spinSpeed;
    }

    // 5. Lightweight single-trigger activation burst particles
    if (burstMeshRef.current) {
      burstMeshRef.current.visible = nextAnim.burstActive;
      if (nextAnim.burstActive) {
        const t = nextAnim.burstProgress;
        const arcDecay = Math.max(0, 1 - t);
        const radiusFactor = 1 - Math.pow(1 - t, 2);
        burstSeeds.forEach((seed, idx) => {
          const px = seed.originX + Math.sin(seed.angle) * seed.radialSpeed * radiusFactor;
          const py = seed.originY + seed.upwardSpeed * t - 2.1 * t * t;
          const pz = Math.cos(seed.angle) * seed.radialSpeed * radiusFactor;
          const s = seed.scale * arcDecay * 1.35;
          dummy.position.set(px, py, pz);
          dummy.rotation.set(t * 5 + idx, t * 4, 0);
          dummy.scale.set(s, s, s);
          dummy.updateMatrix();
          burstMeshRef.current!.setMatrixAt(idx, dummy.matrix);
        });
        burstMeshRef.current.instanceMatrix.needsUpdate = true;
      }
    }
  });

  const deckY = resolvePlatformTopYAtZ(track, checkpoint.z);
  const gateFrame = useMemo(
    () => evaluateCourseFrame(track, checkpoint.z - 0.65, laneCenterX, deckY),
    [checkpoint.z, deckY, laneCenterX, track],
  );

  return (
    <group
      position={[
        gateFrame.worldPosition.x,
        gateFrame.worldPosition.y,
        gateFrame.worldPosition.z,
      ]}
      rotation={[0, gateFrame.headingRadians, 0]}
    >
      {/* Threshold rune strip inlaid flush at deck level */}
      <mesh position={[0, 0.012, 0.65]} material={gateMats.runeMat}>
        <boxGeometry args={[laneHalfWidth * 2 - 0.04, 0.024, 0.14]} />
      </mesh>

      {/* Left & Right Sculpted Stone Monolith Pillars */}
      {[-1, 1].map((side) => {
        const px = side * pillarOffsetX;
        return (
          <group key={side} position={[px, 0, 0]}>
            {/* Stepped stone plinth + angled outer buttress wing */}
            <mesh position={[0, 0.24, 0]} material={WORLD_MATERIALS.stoneDark}>
              <boxGeometry args={[0.68, 0.48, 0.76]} />
            </mesh>
            <mesh position={[side * 0.24, 0.56, 0]} material={WORLD_MATERIALS.metalTrim}>
              <boxGeometry args={[0.32, 0.68, 0.62]} />
            </mesh>
            <mesh position={[0, 0.56, 0]} material={WORLD_MATERIALS.stoneMid}>
              <boxGeometry args={[0.56, 0.18, 0.6]} />
            </mesh>
            {/* Main sky-stone monolith shaft with brushed metallic side rib */}
            <mesh position={[0, 2.55, 0]} material={WORLD_MATERIALS.stoneLight}>
              <boxGeometry args={[0.46, 3.82, 0.5]} />
            </mesh>
            <mesh position={[side * 0.24, 2.55, 0]} material={WORLD_MATERIALS.metalTrim}>
              <boxGeometry args={[0.08, 3.55, 0.42]} />
            </mesh>
            {/* Front luminous rune channel (animates cleanly per player) */}
            <mesh position={[0, 2.55, 0.26]} material={gateMats.runeMat}>
              <boxGeometry args={[0.1, 3.25, 0.04]} />
            </mesh>
            {/* Player-lane identity collar & metallic capital */}
            <mesh position={[0, 0.72, 0]} material={laneTrimMaterial}>
              <boxGeometry args={[0.54, 0.1, 0.58]} />
            </mesh>
            <mesh position={[0, 4.54, 0]} material={WORLD_MATERIALS.stoneMid}>
              <boxGeometry args={[0.62, 0.24, 0.66]} />
            </mesh>
            {tier >= 2 ? (
              <mesh position={[side * 0.34, 4.22, 0]} rotation={[0, 0, -side * 0.28]} material={WORLD_MATERIALS.metalBright}>
                <boxGeometry args={[0.26, 0.72, 0.36]} />
              </mesh>
            ) : null}
          </group>
        );
      })}

      {/* Overhead Stone Lintel, Futuristic Trim & Progressive Crown */}
      <mesh
        position={[0, GATE_LINTEL_Y, 0]}
        material={WORLD_MATERIALS.stoneLight}
      >
        <boxGeometry args={[pillarOffsetX * 2 + 0.52, 0.42, 0.54]} />
      </mesh>
      <mesh
        position={[0, GATE_LINTEL_Y + 0.24, 0]}
        material={tier >= 4 ? WORLD_MATERIALS.finishGold : WORLD_MATERIALS.metalTrim}
      >
        <boxGeometry args={[pillarOffsetX * 2 + 0.28, 0.1, 0.6]} />
      </mesh>
      {tier >= 2 ? (
        <mesh position={[0, GATE_LINTEL_Y + 0.38, 0]} material={WORLD_MATERIALS.stoneMid}>
          <boxGeometry args={[barrierWidth * 0.56, 0.22, 0.44]} />
        </mesh>
      ) : null}
      {tier >= 4 ? (
        <group position={[0, GATE_LINTEL_Y + 0.66, 0]}>
          <mesh position={[0, 0, 0]} material={WORLD_MATERIALS.metalBright}>
            <boxGeometry args={[barrierWidth * 0.36, 0.22, 0.36]} />
          </mesh>
          <mesh position={[0, 0.22, 0]} material={gateMats.runeMat}>
            <octahedronGeometry args={[0.24, 0]} />
          </mesh>
        </group>
      ) : null}
      <mesh
        position={[0, GATE_LINTEL_Y - 0.12, 0.28]}
        material={WORLD_MATERIALS.stoneDeep}
      >
        <boxGeometry args={[barrierWidth * 0.72, 0.26, 0.06]} />
      </mesh>

      {/* Stage 1..5 Progressive Indicator Crystals on Lintel */}
      {Array.from({ length: GATE_CRYSTAL_COUNT }, (_, pipIndex) => {
        const offsetX = (pipIndex - (GATE_CRYSTAL_COUNT - 1) / 2) * 0.34;
        return (
          <mesh
            key={pipIndex}
            ref={(el) => {
              crystalRefs.current[pipIndex] = el;
            }}
            position={[offsetX, GATE_LINTEL_Y - 0.12, 0.32]}
            material={gateMats.crystalMaterials[pipIndex]}
          >
            <boxGeometry args={[0.22, 0.14, 0.05]} />
          </mesh>
        );
      })}

      {/* Status Beacons at Pillar Crowns */}
      <mesh
        ref={leftBeaconRef}
        position={[-pillarOffsetX, GATE_LINTEL_Y + 0.34, 0]}
        material={gateMats.barrierMat}
      >
        <octahedronGeometry args={[0.22, 0]} />
      </mesh>
      <mesh
        ref={rightBeaconRef}
        position={[pillarOffsetX, GATE_LINTEL_Y + 0.34, 0]}
        material={gateMats.barrierMat}
      >
        <octahedronGeometry args={[0.22, 0]} />
      </mesh>

      {/* Modular Animated Energy Barrier Group */}
      <group ref={barrierGroupRef} position={[0, CLOSED_BARRIER_Y, 0]}>
        <mesh position={[0, 0.18, 0]} material={gateMats.barrierMat}>
          <boxGeometry args={[barrierWidth, 0.36, 0.24]} />
        </mesh>
        <mesh position={[0, -0.34, 0]} material={gateMats.barrierMat}>
          <boxGeometry args={[barrierWidth, 0.18, 0.18]} />
        </mesh>
        {/* Framing stone end-clamps & diagonal hazard plates */}
        {[-barrierWidth * 0.26, 0, barrierWidth * 0.26].map((stripeX, idx) => (
          <mesh
            key={idx}
            position={[stripeX, 0.18, 0]}
            rotation={[0, 0, Math.PI / 5]}
            material={WORLD_MATERIALS.stoneDeep}
          >
            <boxGeometry args={[0.18, 0.42, 0.26]} />
          </mesh>
        ))}
        {[-barrierWidth * 0.49, barrierWidth * 0.49].map((capX, idx) => (
          <mesh
            key={idx}
            position={[capX, -0.06, 0]}
            material={WORLD_MATERIALS.stoneLight}
          >
            <boxGeometry args={[0.18, 0.92, 0.3]} />
          </mesh>
        ))}
      </group>

      {/* Instanced Unlock Burst Particles (hidden when inactive) */}
      <instancedMesh
        ref={burstMeshRef}
        visible={false}
        args={[undefined, undefined, BURST_PARTICLE_COUNT]}
        material={gateMats.burstMat}
      >
        <octahedronGeometry args={[1, 0]} />
      </instancedMesh>
    </group>
  );
}
