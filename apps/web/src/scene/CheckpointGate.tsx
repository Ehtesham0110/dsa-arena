import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlayerId, TrackConfig } from '@dsa-arena/shared';
import { matchStore } from '../bridge/matchStore';
import { WORLD_MATERIALS } from './worldMaterials';

export interface CheckpointGateProps {
  readonly checkpoint: TrackConfig['checkpoints'][number];
  readonly playerId: PlayerId;
  readonly laneCenterX: number;
  readonly laneHalfWidth: number;
}

const CLOSED_BARRIER_Y = 1.15;
const OPEN_BARRIER_Y = 3.65;
const GATE_LINTEL_Y = 4.6;
const TOTAL_STAGES = 5;

/**
 * Per-player checkpoint gate designed modularly for M4.4 animations:
 * `barrierGroupRef` drives independent barrier elevation, while `leftBeaconRef`
 * and `rightBeaconRef` handle gate status luminescence without touching bridge geometry.
 */
export function CheckpointGate({
  checkpoint,
  playerId,
  laneCenterX,
  laneHalfWidth,
}: CheckpointGateProps) {
  const barrierGroupRef = useRef<THREE.Group>(null);
  const barrierBeamRef = useRef<THREE.Mesh>(null);
  const barrierLowerBeamRef = useRef<THREE.Mesh>(null);
  const leftBeaconRef = useRef<THREE.Mesh>(null);
  const rightBeaconRef = useRef<THREE.Mesh>(null);
  const progressYRef = useRef(CLOSED_BARRIER_Y);

  const pillarOffsetX = laneHalfWidth + 0.14;
  const barrierWidth = laneHalfWidth * 2 - 0.12;
  const isPlayer1 = playerId === 'player1';
  const laneTrimMaterial = isPlayer1
    ? WORLD_MATERIALS.lane1Border
    : WORLD_MATERIALS.lane2Border;

  useFrame((_state, delta) => {
    const status =
      matchStore.renderRef.current.players[playerId].checkpointStatuses[
        checkpoint.index
      ] ?? 'LOCKED';
    const isUnlocked = status === 'UNLOCKED';

    const targetY = isUnlocked ? OPEN_BARRIER_Y : CLOSED_BARRIER_Y;
    const clampedDt = Math.min(delta, 0.05);
    progressYRef.current = THREE.MathUtils.lerp(
      progressYRef.current,
      targetY,
      1 - Math.exp(-8.5 * clampedDt),
    );

    if (barrierGroupRef.current) {
      barrierGroupRef.current.position.y = progressYRef.current;
    }

    const activeMat = isUnlocked
      ? WORLD_MATERIALS.gateUnlocked
      : WORLD_MATERIALS.gateLocked;

    if (barrierBeamRef.current && barrierBeamRef.current.material !== activeMat) {
      barrierBeamRef.current.material = activeMat;
    }
    if (
      barrierLowerBeamRef.current &&
      barrierLowerBeamRef.current.material !== activeMat
    ) {
      barrierLowerBeamRef.current.material = activeMat;
    }
    if (leftBeaconRef.current && leftBeaconRef.current.material !== activeMat) {
      leftBeaconRef.current.material = activeMat;
    }
    if (rightBeaconRef.current && rightBeaconRef.current.material !== activeMat) {
      rightBeaconRef.current.material = activeMat;
    }
  });

  return (
    <group position={[laneCenterX, 0, checkpoint.z - 0.65]}>
      {/* Threshold rune strip inlaid flush at deck level */}
      <mesh
        position={[0, 0.012, 0.65]}
        material={WORLD_MATERIALS.cyanSeamBright}
      >
        <boxGeometry args={[laneHalfWidth * 2 - 0.04, 0.024, 0.14]} />
      </mesh>

      {/* Left & Right Sculpted Stone Monolith Pillars */}
      {[-1, 1].map((side) => {
        const px = side * pillarOffsetX;
        return (
          <group key={side} position={[px, 0, 0]}>
            {/* Stepped stone plinth */}
            <mesh position={[0, 0.24, 0]} material={WORLD_MATERIALS.stoneDark}>
              <boxGeometry args={[0.68, 0.48, 0.72]} />
            </mesh>
            <mesh position={[0, 0.56, 0]} material={WORLD_MATERIALS.stoneMid}>
              <boxGeometry args={[0.56, 0.18, 0.6]} />
            </mesh>
            {/* Main sky-stone monolith shaft */}
            <mesh position={[0, 2.55, 0]} material={WORLD_MATERIALS.stoneLight}>
              <boxGeometry args={[0.46, 3.82, 0.5]} />
            </mesh>
            {/* Front luminous cyan rune channel */}
            <mesh
              position={[0, 2.55, 0.26]}
              material={WORLD_MATERIALS.cyanSeamBright}
            >
              <boxGeometry args={[0.1, 3.25, 0.04]} />
            </mesh>
            {/* Player-lane identity collar near pedestal */}
            <mesh position={[0, 0.72, 0]} material={laneTrimMaterial}>
              <boxGeometry args={[0.54, 0.1, 0.58]} />
            </mesh>
            {/* Crown capital */}
            <mesh position={[0, 4.54, 0]} material={WORLD_MATERIALS.stoneMid}>
              <boxGeometry args={[0.62, 0.24, 0.66]} />
            </mesh>
          </group>
        );
      })}

      {/* Overhead Stone Lintel & Stage Crest Board */}
      <mesh
        position={[0, GATE_LINTEL_Y, 0]}
        material={WORLD_MATERIALS.stoneLight}
      >
        <boxGeometry args={[pillarOffsetX * 2 + 0.52, 0.42, 0.54]} />
      </mesh>
      <mesh
        position={[0, GATE_LINTEL_Y - 0.12, 0.28]}
        material={WORLD_MATERIALS.stoneDeep}
      >
        <boxGeometry args={[barrierWidth * 0.72, 0.26, 0.06]} />
      </mesh>

      {/* Stage 1..5 Glowing Indicator Crystals on Lintel */}
      {Array.from({ length: TOTAL_STAGES }, (_, pipIndex) => {
        const offsetX = (pipIndex - (TOTAL_STAGES - 1) / 2) * 0.34;
        const isLit = pipIndex <= checkpoint.index;
        return (
          <mesh
            key={pipIndex}
            position={[offsetX, GATE_LINTEL_Y - 0.12, 0.32]}
            material={
              isLit
                ? WORLD_MATERIALS.stagePipActive
                : WORLD_MATERIALS.stagePipIdle
            }
          >
            <boxGeometry args={[0.22, 0.14, 0.05]} />
          </mesh>
        );
      })}

      {/* Status Beacons at Pillar Crowns */}
      <mesh
        ref={leftBeaconRef}
        position={[-pillarOffsetX, GATE_LINTEL_Y + 0.34, 0]}
        material={WORLD_MATERIALS.gateLocked}
      >
        <octahedronGeometry args={[0.22, 0]} />
      </mesh>
      <mesh
        ref={rightBeaconRef}
        position={[pillarOffsetX, GATE_LINTEL_Y + 0.34, 0]}
        material={WORLD_MATERIALS.gateLocked}
      >
        <octahedronGeometry args={[0.22, 0]} />
      </mesh>

      {/* Modular Animated Energy Barrier Group */}
      <group ref={barrierGroupRef} position={[0, CLOSED_BARRIER_Y, 0]}>
        <mesh
          ref={barrierBeamRef}
          position={[0, 0.18, 0]}
          material={WORLD_MATERIALS.gateLocked}
        >
          <boxGeometry args={[barrierWidth, 0.36, 0.24]} />
        </mesh>
        <mesh
          ref={barrierLowerBeamRef}
          position={[0, -0.34, 0]}
          material={WORLD_MATERIALS.gateLocked}
        >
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
    </group>
  );
}
