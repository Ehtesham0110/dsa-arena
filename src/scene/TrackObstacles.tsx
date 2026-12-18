import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { matchStore } from '../bridge/matchStore';
import { getObstacleLaneOffsetX } from '../engine';
import type { PlayerId, TrackConfig, TrackObstacle } from '../engine';
import { SHARED_MATERIALS } from './materials';

function StaticHurdle({
  obstacle,
  laneCenterX,
}: {
  readonly obstacle: TrackObstacle;
  readonly laneCenterX: number;
}) {
  const x = laneCenterX + obstacle.laneOffsetX;
  const postOffsetX = obstacle.width / 2 - 0.14;
  const barHeight = 0.42;
  const barY = obstacle.height - barHeight / 2;

  return (
    <group position={[x, 0, obstacle.z]}>
      <mesh
        position={[-postOffsetX, obstacle.height / 2, 0]}
        material={SHARED_MATERIALS.hurdlePost}
      >
        <boxGeometry args={[0.24, obstacle.height, obstacle.depth * 0.75]} />
      </mesh>
      <mesh
        position={[postOffsetX, obstacle.height / 2, 0]}
        material={SHARED_MATERIALS.hurdlePost}
      >
        <boxGeometry args={[0.24, obstacle.height, obstacle.depth * 0.75]} />
      </mesh>
      <mesh position={[0, barY, 0]} material={SHARED_MATERIALS.hurdleBar}>
        <boxGeometry args={[obstacle.width, barHeight, obstacle.depth]} />
      </mesh>
      <mesh position={[0, barY, 0]} material={SHARED_MATERIALS.finishDark}>
        <boxGeometry args={[obstacle.width * 0.4, barHeight + 0.02, obstacle.depth + 0.03]} />
      </mesh>
    </group>
  );
}

function MovingBarrier({
  obstacle,
  laneCenterX,
  laneHalfWidth,
}: {
  readonly obstacle: TrackObstacle;
  readonly laneCenterX: number;
  readonly laneHalfWidth: number;
}) {
  const barrierRef = useRef<THREE.Group>(null);

  useFrame(() => {
    if (!barrierRef.current) {
      return;
    }
    const elapsed = matchStore.renderRef.current.elapsedSeconds;
    barrierRef.current.position.x = getObstacleLaneOffsetX(obstacle, elapsed);
  });

  return (
    <group position={[laneCenterX, 0, obstacle.z]}>
      {/* Low-profile floor guide rail showing sweep path */}
      <mesh position={[0, 0.02, 0]} material={SHARED_MATERIALS.movingTrackRail}>
        <boxGeometry args={[laneHalfWidth * 1.9, 0.03, 0.36]} />
      </mesh>

      <group ref={barrierRef} position={[obstacle.laneOffsetX, 0, 0]}>
        <mesh
          position={[0, obstacle.height / 2, 0]}
          material={SHARED_MATERIALS.movingBarrier}
        >
          <boxGeometry args={[obstacle.width, obstacle.height, obstacle.depth]} />
        </mesh>
        <mesh
          position={[0, obstacle.height * 0.55, 0]}
          material={SHARED_MATERIALS.dividerStripe}
        >
          <boxGeometry args={[obstacle.width + 0.04, 0.24, obstacle.depth + 0.04]} />
        </mesh>
      </group>
    </group>
  );
}

export function TrackObstacles({ track }: { readonly track: TrackConfig }) {
  const laneIds: readonly PlayerId[] = ['player1', 'player2'];

  return (
    <group>
      {track.obstacles.map((obstacle) =>
        laneIds.map((playerId) => {
          const laneCenterX = track.laneCenters[playerId];
          const key = `${playerId}:${obstacle.id}`;

          if (obstacle.kind === 'MOVING_BARRIER') {
            return (
              <MovingBarrier
                key={key}
                obstacle={obstacle}
                laneCenterX={laneCenterX}
                laneHalfWidth={track.laneHalfWidth}
              />
            );
          }

          return (
            <StaticHurdle
              key={key}
              obstacle={obstacle}
              laneCenterX={laneCenterX}
            />
          );
        }),
      )}
    </group>
  );
}
