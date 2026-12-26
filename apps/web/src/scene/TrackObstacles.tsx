import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { OVERHEAD_BARRIER_MIN_Y, getObstacleLaneOffsetX } from '@dsa-arena/shared';
import type { TrackConfig } from '@dsa-arena/shared';
import { matchStore } from '../bridge/matchStore';
import { WORLD_MATERIALS } from './worldMaterials';

function StaticHurdle({
  obstacle,
  laneCenterX,
}: {
  readonly obstacle: TrackConfig['obstacles'][number];
  readonly laneCenterX: number;
}) {
  const postOffsetX = Math.max(0.25, obstacle.width / 2 - 0.12);
  const barY = obstacle.height - 0.16;

  return (
    <group position={[laneCenterX + obstacle.laneOffsetX, 0, obstacle.z]}>
      {/* Stone base pedestals */}
      <mesh position={[-postOffsetX, 0.08, 0]} material={WORLD_MATERIALS.stoneDark}>
        <boxGeometry args={[0.26, 0.16, obstacle.depth + 0.18]} />
      </mesh>
      <mesh position={[postOffsetX, 0.08, 0]} material={WORLD_MATERIALS.stoneDark}>
        <boxGeometry args={[0.26, 0.16, obstacle.depth + 0.18]} />
      </mesh>

      {/* Uprights in chamfered sky-stone */}
      <mesh
        position={[-postOffsetX, obstacle.height / 2, 0]}
        material={WORLD_MATERIALS.stoneMid}
      >
        <boxGeometry args={[0.15, obstacle.height, 0.16]} />
      </mesh>
      <mesh
        position={[postOffsetX, obstacle.height / 2, 0]}
        material={WORLD_MATERIALS.stoneMid}
      >
        <boxGeometry args={[0.15, obstacle.height, 0.16]} />
      </mesh>

      {/* High-contrast amber strike beam */}
      <mesh position={[0, barY, 0]} material={WORLD_MATERIALS.hurdleAmber}>
        <boxGeometry args={[obstacle.width, 0.24, obstacle.depth]} />
      </mesh>
      {/* Crisp slate caution accents & bright top jump lip */}
      <mesh
        position={[-obstacle.width * 0.25, barY, 0]}
        material={WORLD_MATERIALS.finishCheckDark}
      >
        <boxGeometry args={[0.18, 0.25, obstacle.depth + 0.02]} />
      </mesh>
      <mesh
        position={[obstacle.width * 0.25, barY, 0]}
        material={WORLD_MATERIALS.finishCheckDark}
      >
        <boxGeometry args={[0.18, 0.25, obstacle.depth + 0.02]} />
      </mesh>
      <mesh
        position={[0, obstacle.height - 0.02, 0]}
        material={WORLD_MATERIALS.stoneLight}
      >
        <boxGeometry args={[obstacle.width + 0.04, 0.06, obstacle.depth + 0.03]} />
      </mesh>
    </group>
  );
}

function MovingBarrier({
  obstacle,
  laneCenterX,
  laneHalfWidth,
}: {
  readonly obstacle: TrackConfig['obstacles'][number];
  readonly laneCenterX: number;
  readonly laneHalfWidth: number;
}) {
  const sliderRef = useRef<THREE.Group>(null);
  const trackWidth = (laneHalfWidth - 0.1) * 2;

  useFrame(() => {
    if (!sliderRef.current) {
      return;
    }
    const elapsed = matchStore.renderRef.current.elapsedSeconds;
    sliderRef.current.position.x = getObstacleLaneOffsetX(obstacle, elapsed);
  });

  return (
    <group position={[laneCenterX, 0, obstacle.z]}>
      {/* Recessed stone guide rail & thin cyan pulse groove */}
      <mesh position={[0, 0.02, 0]} material={WORLD_MATERIALS.stoneDark}>
        <boxGeometry args={[trackWidth, 0.04, 0.28]} />
      </mesh>
      <mesh position={[0, 0.045, 0]} material={WORLD_MATERIALS.cyanSeamSoft}>
        <boxGeometry args={[trackWidth - 0.18, 0.014, 0.06]} />
      </mesh>

      <group ref={sliderRef} position={[obstacle.laneOffsetX, 0, 0]}>
        {/* Crimson barrier core */}
        <mesh
          position={[0, obstacle.height / 2, 0]}
          material={WORLD_MATERIALS.movingCrimson}
        >
          <boxGeometry args={[obstacle.width, obstacle.height, obstacle.depth]} />
        </mesh>
        {/* Top cap in dark alloy & front chevron strip */}
        <mesh
          position={[0, obstacle.height - 0.09, 0]}
          material={WORLD_MATERIALS.finishCheckDark}
        >
          <boxGeometry
            args={[obstacle.width + 0.04, 0.18, obstacle.depth + 0.03]}
          />
        </mesh>
        <mesh
          position={[0, obstacle.height * 0.48, 0]}
          material={WORLD_MATERIALS.stoneLight}
        >
          <boxGeometry args={[obstacle.width * 0.45, 0.14, obstacle.depth + 0.03]} />
        </mesh>
        {/* Sky-stone side bumper pods with cyan emitters */}
        {[-1, 1].map((side) => (
          <group key={side} position={[side * (obstacle.width / 2 - 0.06), 0, 0]}>
            <mesh
              position={[0, obstacle.height / 2, 0]}
              material={WORLD_MATERIALS.stoneLight}
            >
              <boxGeometry args={[0.16, obstacle.height + 0.08, obstacle.depth + 0.08]} />
            </mesh>
            <mesh
              position={[0, obstacle.height * 0.72, 0]}
              material={WORLD_MATERIALS.cyanSeamBright}
            >
              <boxGeometry args={[0.19, 0.22, obstacle.depth + 0.1]} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

function OverheadBarrier({
  obstacle,
  laneCenterX,
}: {
  readonly obstacle: TrackConfig['obstacles'][number];
  readonly laneCenterX: number;
}) {
  const postOffsetX = Math.max(0.25, obstacle.width / 2 + 0.08);
  const beamBottomY = obstacle.minY ?? OVERHEAD_BARRIER_MIN_Y;
  const beamThickness = Math.max(0.42, obstacle.height - beamBottomY - 0.55);
  const beamCenterY = beamBottomY + beamThickness / 2;

  return (
    <group position={[laneCenterX + obstacle.laneOffsetX, 0, obstacle.z]}>
      {/* Floor slide-threshold warning markers leaving full 0..minY clearance open */}
      <mesh position={[0, 0.02, 0]} material={WORLD_MATERIALS.stoneDark}>
        <boxGeometry args={[obstacle.width + 0.16, 0.04, obstacle.depth + 0.2]} />
      </mesh>
      <mesh position={[0, 0.045, 0]} material={WORLD_MATERIALS.cyanSeamBright}>
        <boxGeometry args={[obstacle.width - 0.15, 0.015, 0.12]} />
      </mesh>

      {/* Left & Right Heavy Gantry Supports */}
      <mesh
        position={[-postOffsetX, obstacle.height / 2, 0]}
        material={WORLD_MATERIALS.stoneMid}
      >
        <boxGeometry args={[0.2, obstacle.height, 0.26]} />
      </mesh>
      <mesh
        position={[postOffsetX, obstacle.height / 2, 0]}
        material={WORLD_MATERIALS.stoneMid}
      >
        <boxGeometry args={[0.2, obstacle.height, 0.26]} />
      </mesh>
      {/* Top canopy header */}
      <mesh
        position={[0, obstacle.height - 0.14, 0]}
        material={WORLD_MATERIALS.finishCheckDark}
      >
        <boxGeometry args={[obstacle.width + 0.42, 0.26, obstacle.depth + 0.12]} />
      </mesh>

      {/* Overhead Hanging Strike Beam (solid across [minY..height], clear underneath) */}
      <mesh position={[0, beamCenterY, 0]} material={WORLD_MATERIALS.hurdleBody}>
        <boxGeometry args={[obstacle.width + 0.12, beamThickness, obstacle.depth]} />
      </mesh>
      <mesh
        position={[0, beamBottomY + 0.1, 0]}
        material={WORLD_MATERIALS.movingCrimson}
      >
        <boxGeometry args={[obstacle.width + 0.14, 0.2, obstacle.depth + 0.04]} />
      </mesh>
      <mesh
        position={[0, beamBottomY + 0.01, 0]}
        material={WORLD_MATERIALS.cyanSeamSoft}
      >
        <boxGeometry args={[obstacle.width + 0.16, 0.04, obstacle.depth + 0.06]} />
      </mesh>
    </group>
  );
}

export function TrackObstacles({ track }: { readonly track: TrackConfig }) {
  const lanes: readonly [number, 'p1' | 'p2'][] = [
    [track.laneCenters.player1, 'p1'],
    [track.laneCenters.player2, 'p2'],
  ];

  return (
    <group>
      {lanes.map(([laneCenterX, laneKey]) =>
        track.obstacles.map((obstacle) =>
          obstacle.kind === 'MOVING_BARRIER' ? (
            <MovingBarrier
              key={`${laneKey}-${obstacle.id}`}
              obstacle={obstacle}
              laneCenterX={laneCenterX}
              laneHalfWidth={track.laneHalfWidth}
            />
          ) : obstacle.kind === 'OVERHEAD_BARRIER' ? (
            <OverheadBarrier
              key={`${laneKey}-${obstacle.id}`}
              obstacle={obstacle}
              laneCenterX={laneCenterX}
            />
          ) : (
            <StaticHurdle
              key={`${laneKey}-${obstacle.id}`}
              obstacle={obstacle}
              laneCenterX={laneCenterX}
            />
          ),
        ),
      )}
    </group>
  );
}
