import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { matchStore } from '../bridge/matchStore';
import type { PlayerId } from '../engine';
import { SHARED_MATERIALS } from './materials';

export interface CheckpointGateProps {
  readonly checkpointIndex: number;
  readonly z: number;
  readonly playerId: PlayerId;
  readonly laneCenterX: number;
  readonly laneHalfWidth: number;
}

const CLOSED_BARRIER_Y = 1.15;
const OPEN_BARRIER_Y = 3.55;

const STAGE_SIGN_CACHE = new Map<string, THREE.MeshBasicMaterial>();

function getStageSignMaterial(stageNumber: number, playerId: PlayerId): THREE.Material {
  const key = `${playerId}:${stageNumber}`;
  const cached = STAGE_SIGN_CACHE.get(key);
  if (cached) {
    return cached;
  }

  if (typeof document === 'undefined') {
    return SHARED_MATERIALS.gateTrim;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return SHARED_MATERIALS.gateTrim;
  }

  const accent = playerId === 'player1' ? '#3b82f6' : '#f97316';
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 48px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`GATE ${stageNumber}`, canvas.width / 2, canvas.height / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const mat = new THREE.MeshBasicMaterial({ map: texture });
  STAGE_SIGN_CACHE.set(key, mat);
  return mat;
}

export function CheckpointGate({
  checkpointIndex,
  z,
  playerId,
  laneCenterX,
  laneHalfWidth,
}: CheckpointGateProps) {
  const barrierGroupRef = useRef<THREE.Group>(null);
  const barrierMeshRef = useRef<THREE.Mesh>(null);
  const leftBeaconRef = useRef<THREE.Mesh>(null);
  const rightBeaconRef = useRef<THREE.Mesh>(null);
  const padMeshRef = useRef<THREE.Mesh>(null);
  const openProgressRef = useRef(0);

  const stageNumber = checkpointIndex + 1;
  const pillarOffsetX = laneHalfWidth + 0.15;
  const beamWidth = laneHalfWidth * 2 - 0.1;

  const signMaterial = useMemo(
    () => getStageSignMaterial(stageNumber, playerId),
    [playerId, stageNumber],
  );
  const laneTrimMaterial =
    playerId === 'player1'
      ? SHARED_MATERIALS.lane1Accent
      : SHARED_MATERIALS.lane2Accent;
  const pipOffsets = useMemo(() => {
    const count = Math.min(stageNumber, 5);
    const spacing = 0.34;
    const startX = -((count - 1) * spacing) / 2;
    return Array.from({ length: count }, (_, idx) => startX + idx * spacing);
  }, [stageNumber]);

  useFrame((_, delta) => {
    const render = matchStore.renderRef.current;
    const status = render.players[playerId].checkpointStatuses[checkpointIndex] ?? 'LOCKED';
    const isUnlocked = status === 'UNLOCKED';
    const targetOpen = isUnlocked ? 1 : 0;

    // Frame-rate independent smooth barrier lift/drop
    const lerpFactor = 1 - Math.exp(-10 * Math.min(delta, 0.05));
    openProgressRef.current += (targetOpen - openProgressRef.current) * lerpFactor;

    if (barrierGroupRef.current) {
      barrierGroupRef.current.position.y = THREE.MathUtils.lerp(
        CLOSED_BARRIER_Y,
        OPEN_BARRIER_Y,
        openProgressRef.current,
      );
    }

    const activeMaterial = isUnlocked
      ? SHARED_MATERIALS.gateUnlocked
      : SHARED_MATERIALS.gateLocked;

    if (barrierMeshRef.current && barrierMeshRef.current.material !== activeMaterial) {
      barrierMeshRef.current.material = activeMaterial;
    }
    if (leftBeaconRef.current && leftBeaconRef.current.material !== activeMaterial) {
      leftBeaconRef.current.material = activeMaterial;
    }
    if (rightBeaconRef.current && rightBeaconRef.current.material !== activeMaterial) {
      rightBeaconRef.current.material = activeMaterial;
    }
    if (padMeshRef.current && padMeshRef.current.material !== activeMaterial) {
      padMeshRef.current.material = activeMaterial;
    }
  });

  return (
    <group position={[laneCenterX, 0, z]}>
      {/* Ground checkpoint trigger pad (player stands squarely on pad at z) */}
      <mesh
        ref={padMeshRef}
        position={[0, 0.03, 0.05]}
        material={SHARED_MATERIALS.gateLocked}
      >
        <boxGeometry args={[laneHalfWidth * 1.9, 0.05, 1.4]} />
      </mesh>

      {/* Gate frame & barrier offset slightly ahead (-Z) so stopped avatars stand cleanly in front */}
      <group position={[0, 0, -0.65]}>
        {/* Left & Right gate pillars */}
        <mesh
          position={[-pillarOffsetX, 1.65, 0]}
          material={SHARED_MATERIALS.gatePillar}
        >
          <boxGeometry args={[0.42, 3.3, 0.42]} />
        </mesh>
        <mesh
          position={[pillarOffsetX, 1.65, 0]}
          material={SHARED_MATERIALS.gatePillar}
        >
          <boxGeometry args={[0.42, 3.3, 0.42]} />
        </mesh>

        {/* Overhead gate lintel */}
        <mesh
          position={[0, 3.35, 0]}
          material={SHARED_MATERIALS.gateTrim}
        >
          <boxGeometry args={[pillarOffsetX * 2 + 0.55, 0.34, 0.52]} />
        </mesh>

        {/* Stage number plaque facing approaching player (+Z) */}
        <mesh position={[0, 3.92, 0]} material={SHARED_MATERIALS.gateTrim}>
          <boxGeometry args={[2.15, 0.82, 0.22]} />
        </mesh>
        <mesh position={[0, 3.92, 0.12]} material={signMaterial}>
          <planeGeometry args={[2.0, 0.72]} />
        </mesh>

        {/* Stage pip blocks (1 to 5) atop lintel for quick silhouette reading */}
        {pipOffsets.map((pipX, idx) => (
          <mesh
            key={idx}
            position={[pipX, 4.46, 0]}
            material={laneTrimMaterial}
          >
            <boxGeometry args={[0.22, 0.22, 0.22]} />
          </mesh>
        ))}

        {/* Status beacons on top of pillars */}
        <mesh
          ref={leftBeaconRef}
          position={[-pillarOffsetX, 3.7, 0]}
          material={SHARED_MATERIALS.gateLocked}
        >
          <boxGeometry args={[0.36, 0.36, 0.36]} />
        </mesh>
        <mesh
          ref={rightBeaconRef}
          position={[pillarOffsetX, 3.7, 0]}
          material={SHARED_MATERIALS.gateLocked}
        >
          <boxGeometry args={[0.36, 0.36, 0.36]} />
        </mesh>

        {/* Sliding physical barrier beam */}
        <group ref={barrierGroupRef} position={[0, CLOSED_BARRIER_Y, 0]}>
          <mesh ref={barrierMeshRef} material={SHARED_MATERIALS.gateLocked}>
            <boxGeometry args={[beamWidth, 1.35, 0.24]} />
          </mesh>
          <mesh position={[0, 0, 0]} material={SHARED_MATERIALS.gateTrim}>
            <boxGeometry args={[beamWidth * 0.85, 0.22, 0.28]} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
