import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { matchStore } from '../bridge/matchStore';
import { getObstacleLaneOffsetX } from '@dsa-arena/shared';
import type { PlayerId, TrackConfig, TrackObstacle } from '@dsa-arena/shared';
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
      {/* Weighted hurdle base feet */}
      <mesh position={[-postOffsetX, 0.06, 0]} material={SHARED_MATERIALS.finishDark}>
        <boxGeometry args={[0.34, 0.12, obstacle.depth * 1.15]} />
      </mesh>
      <mesh position={[postOffsetX, 0.06, 0]} material={SHARED_MATERIALS.finishDark}>
        <boxGeometry args={[0.34, 0.12, obstacle.depth * 1.15]} />
      </mesh>
      {/* Uprights */}
      <mesh
        position={[-postOffsetX, obstacle.height / 2, 0]}
        material={SHARED_MATERIALS.hurdlePost}
      >
        <boxGeometry args={[0.24, obstacle.height, obstacle.depth * 0.72]} />
      </mesh>
      <mesh
        position={[postOffsetX, obstacle.height / 2, 0]}
        material={SHARED_MATERIALS.hurdlePost}
      >
        <boxGeometry args={[0.24, obstacle.height, obstacle.depth * 0.72]} />
      </mesh>
      {/* Crossbar with hazard stripes & crisp top sight edge */}
      <mesh position={[0, barY, 0]} material={SHARED_MATERIALS.hurdleBar}>
        <boxGeometry args={[obstacle.width, barHeight, obstacle.depth]} />
      </mesh>
      <mesh position={[-obstacle.width * 0.25, barY, 0]} material={SHARED_MATERIALS.finishDark}>
        <boxGeometry args={[obstacle.width * 0.16, barHeight + 0.02, obstacle.depth + 0.03]} />
      </mesh>
      <mesh position={[obstacle.width * 0.25, barY, 0]} material={SHARED_MATERIALS.finishDark}>
        <boxGeometry args={[obstacle.width * 0.16, barHeight + 0.02, obstacle.depth + 0.03]} />
      </mesh>
      <mesh position={[0, obstacle.height - 0.03, 0]} material={SHARED_MATERIALS.dividerStripe}>
        <boxGeometry args={[obstacle.width + 0.02, 0.06, obstacle.depth + 0.02]} />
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

      {/* Armored sweeping barrier drone matching obstacle dimensions */}
      <group ref={barrierRef} position={[obstacle.laneOffsetX, 0, 0]}>
        <mesh
          position={[0, obstacle.height * 0.48, 0]}
          material={SHARED_MATERIALS.movingBarrier}
        >
          <boxGeometry args={[obstacle.width, obstacle.height * 0.88, obstacle.depth]} />
        </mesh>
        <mesh
          position={[0, obstacle.height * 0.92, 0]}
          material={SHARED_MATERIALS.finishDark}
        >
          <boxGeometry args={[obstacle.width * 0.94, obstacle.height * 0.16, obstacle.depth * 0.92]} />
        </mesh>
        <mesh
          position={[0, obstacle.height * 0.52, 0]}
          material={SHARED_MATERIALS.dividerStripe}
        >
          <boxGeometry args={[obstacle.width + 0.05, 0.22, obstacle.depth + 0.05]} />
        </mesh>
        <mesh
          position={[-(obstacle.width / 2), obstacle.height * 0.5, 0]}
          material={SHARED_MATERIALS.gateTrim}
        >
          <boxGeometry args={[0.14, obstacle.height * 0.75, obstacle.depth + 0.1]} />
        </mesh>
        <mesh
          position={[obstacle.width / 2, obstacle.height * 0.5, 0]}
          material={SHARED_MATERIALS.gateTrim}
        >
          <boxGeometry args={[0.14, obstacle.height * 0.75, obstacle.depth + 0.1]} />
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
