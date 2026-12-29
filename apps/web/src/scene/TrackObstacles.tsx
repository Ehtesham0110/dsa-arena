import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  OVERHEAD_BARRIER_MIN_Y,
  evaluateCourseFrame,
  getObstacleLaneOffsetX,
  getRotatingSweeperState,
  resolvePlatformTopYAtZ,
} from '@dsa-arena/shared';
import type { TrackConfig } from '@dsa-arena/shared';
import { getActiveRaceRenderSnapshot } from '../bridge/raceSessionSource';
import { WORLD_MATERIALS } from './worldMaterials';

function StaticHurdle({
  obstacle,
  posX,
  posY,
  posZ,
  headingRadians,
  deckOffsetY,
}: {
  readonly obstacle: TrackConfig['obstacles'][number];
  readonly posX: number;
  readonly posY: number;
  readonly posZ: number;
  readonly headingRadians: number;
  readonly deckOffsetY: number;
}) {
  const localHeight = Math.max(0.5, obstacle.height - deckOffsetY);
  const postOffsetX = Math.max(0.25, obstacle.width / 2 - 0.12);
  const barY = localHeight - 0.16;

  return (
    <group position={[posX, posY, posZ]} rotation={[0, headingRadians, 0]}>
      {/* Stone base pedestals seated cleanly even on gentle ramps */}
      <mesh position={[-postOffsetX, 0.04, 0]} material={WORLD_MATERIALS.stoneDark}>
        <boxGeometry args={[0.26, 0.24, obstacle.depth + 0.18]} />
      </mesh>
      <mesh position={[postOffsetX, 0.04, 0]} material={WORLD_MATERIALS.stoneDark}>
        <boxGeometry args={[0.26, 0.24, obstacle.depth + 0.18]} />
      </mesh>

      {/* Uprights in chamfered sky-stone */}
      <mesh
        position={[-postOffsetX, localHeight / 2, 0]}
        material={WORLD_MATERIALS.stoneMid}
      >
        <boxGeometry args={[0.15, localHeight, 0.16]} />
      </mesh>
      <mesh
        position={[postOffsetX, localHeight / 2, 0]}
        material={WORLD_MATERIALS.stoneMid}
      >
        <boxGeometry args={[0.15, localHeight, 0.16]} />
      </mesh>

      {/* High-contrast amber strike beam */}
      <mesh position={[0, barY, 0]} material={WORLD_MATERIALS.hurdleAmber}>
        <boxGeometry args={[obstacle.width, 0.24, obstacle.depth]} />
      </mesh>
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
        position={[0, localHeight - 0.02, 0]}
        material={WORLD_MATERIALS.stoneLight}
      >
        <boxGeometry args={[obstacle.width + 0.04, 0.06, obstacle.depth + 0.03]} />
      </mesh>
    </group>
  );
}

function MovingBarrier({
  obstacle,
  posX,
  posY,
  posZ,
  headingRadians,
  laneHalfWidth,
  deckOffsetY,
}: {
  readonly obstacle: TrackConfig['obstacles'][number];
  readonly posX: number;
  readonly posY: number;
  readonly posZ: number;
  readonly headingRadians: number;
  readonly laneHalfWidth: number;
  readonly deckOffsetY: number;
}) {
  const sliderRef = useRef<THREE.Group>(null);
  const trackWidth = (laneHalfWidth - 0.1) * 2;
  const localHeight = Math.max(1.0, obstacle.height - deckOffsetY);

  useFrame(() => {
    if (!sliderRef.current) {
      return;
    }
    const elapsed = getActiveRaceRenderSnapshot().elapsedSeconds;
    sliderRef.current.position.x = getObstacleLaneOffsetX(obstacle, elapsed);
  });

  return (
    <group position={[posX, posY, posZ]} rotation={[0, headingRadians, 0]}>
      {/* Recessed stone guide rail & thin cyan pulse groove */}
      <mesh position={[0, 0.02, 0]} material={WORLD_MATERIALS.stoneDark}>
        <boxGeometry args={[trackWidth, 0.08, 0.28]} />
      </mesh>
      <mesh position={[0, 0.055, 0]} material={WORLD_MATERIALS.cyanSeamSoft}>
        <boxGeometry args={[trackWidth - 0.18, 0.02, 0.06]} />
      </mesh>

      <group ref={sliderRef} position={[obstacle.laneOffsetX, 0, 0]}>
        {/* Crimson barrier core */}
        <mesh
          position={[0, localHeight / 2, 0]}
          material={WORLD_MATERIALS.movingCrimson}
        >
          <boxGeometry args={[obstacle.width, localHeight, obstacle.depth]} />
        </mesh>
        {/* Top cap in dark alloy & front chevron strip */}
        <mesh
          position={[0, localHeight - 0.09, 0]}
          material={WORLD_MATERIALS.finishCheckDark}
        >
          <boxGeometry
            args={[obstacle.width + 0.04, 0.18, obstacle.depth + 0.03]}
          />
        </mesh>
        <mesh
          position={[0, localHeight * 0.48, 0]}
          material={WORLD_MATERIALS.stoneLight}
        >
          <boxGeometry args={[obstacle.width * 0.45, 0.14, obstacle.depth + 0.03]} />
        </mesh>
        {/* Sky-stone side bumper pods with cyan emitters */}
        {[-1, 1].map((side) => (
          <group key={side} position={[side * (obstacle.width / 2 - 0.06), 0, 0]}>
            <mesh
              position={[0, localHeight / 2, 0]}
              material={WORLD_MATERIALS.stoneLight}
            >
              <boxGeometry args={[0.16, localHeight + 0.08, obstacle.depth + 0.08]} />
            </mesh>
            <mesh
              position={[0, localHeight * 0.72, 0]}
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
  posX,
  posY,
  posZ,
  headingRadians,
  deckOffsetY,
}: {
  readonly obstacle: TrackConfig['obstacles'][number];
  readonly posX: number;
  readonly posY: number;
  readonly posZ: number;
  readonly headingRadians: number;
  readonly deckOffsetY: number;
}) {
  const localHeight = Math.max(1.8, obstacle.height - deckOffsetY);
  const beamBottomY = Math.max(0.95, (obstacle.minY ?? deckOffsetY + OVERHEAD_BARRIER_MIN_Y) - deckOffsetY);
  const beamThickness = Math.max(0.42, localHeight - beamBottomY - 0.55);
  const beamCenterY = beamBottomY + beamThickness / 2;
  const postOffsetX = Math.max(0.25, obstacle.width / 2 + 0.08);

  return (
    <group position={[posX, posY, posZ]} rotation={[0, headingRadians, 0]}>
      {/* Floor slide-threshold warning markers leaving full clearance open */}
      <mesh position={[0, 0.015, 0]} material={WORLD_MATERIALS.stoneDark}>
        <boxGeometry args={[obstacle.width + 0.16, 0.08, obstacle.depth + 0.2]} />
      </mesh>
      <mesh position={[0, 0.052, 0]} material={WORLD_MATERIALS.cyanSeamBright}>
        <boxGeometry args={[obstacle.width - 0.15, 0.016, 0.12]} />
      </mesh>

      {/* Left & Right Heavy Gantry Supports */}
      <mesh
        position={[-postOffsetX, localHeight / 2, 0]}
        material={WORLD_MATERIALS.stoneMid}
      >
        <boxGeometry args={[0.2, localHeight, 0.26]} />
      </mesh>
      <mesh
        position={[postOffsetX, localHeight / 2, 0]}
        material={WORLD_MATERIALS.stoneMid}
      >
        <boxGeometry args={[0.2, localHeight, 0.26]} />
      </mesh>
      {/* Top canopy header */}
      <mesh
        position={[0, localHeight - 0.14, 0]}
        material={WORLD_MATERIALS.finishCheckDark}
      >
        <boxGeometry args={[obstacle.width + 0.42, 0.26, obstacle.depth + 0.12]} />
      </mesh>

      {/* Overhead Hanging Strike Beam (solid above slide clearance) */}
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

/**
 * Deterministic Rotating Clock-Hand Sweeper driven every frame directly by
 * `getRotatingSweeperState(obstacle, elapsedSeconds)` in the shared lane-local tangent frame.
 */
function RotatingSweeper({
  obstacle,
  posX,
  posY,
  posZ,
  headingRadians,
  deckOffsetY,
}: {
  readonly obstacle: TrackConfig['obstacles'][number];
  readonly posX: number;
  readonly posY: number;
  readonly posZ: number;
  readonly headingRadians: number;
  readonly deckOffsetY: number;
}) {
  const rotorRef = useRef<THREE.Group>(null);
  const initialState = getRotatingSweeperState(obstacle, 0);
  const isGiantCenterClock = obstacle.sweeperSpace === 'COURSE_CENTER';
  const armCenterY = (initialState.armMinY + initialState.armMaxY) * 0.5 - deckOffsetY;
  const hubHeight = Math.max(0.75, initialState.hubTopY - deckOffsetY);
  const armLength = Math.max(0.4, initialState.radius - initialState.hubRadius * 0.45);
  const armMidOffset = initialState.hubRadius * 0.45 + armLength * 0.5;
  const armAngles = initialState.armAnglesRadians.length === 2 ? [0, Math.PI] : [0];
  const dialSegments = isGiantCenterClock ? 32 : 20;

  useFrame(() => {
    if (!rotorRef.current) {
      return;
    }
    const elapsed = getActiveRaceRenderSnapshot().elapsedSeconds;
    const runtime = getRotatingSweeperState(obstacle, elapsed);
    // Negative rotation around +Y maps local +X arm along (cos(angle), +sin(angle)) in lane XZ
    rotorRef.current.rotation.y = -runtime.baseAngleRadians;
  });

  return (
    <group position={[posX, posY, posZ]} rotation={[0, headingRadians, 0]}>
      {/* Recessed circular arena dial floor disc + outer cyan/amber halos */}
      {!isGiantCenterClock ? (
        <>
          <mesh position={[0, 0.014, 0]} material={WORLD_MATERIALS.stoneDeep}>
            <cylinderGeometry args={[initialState.radius, initialState.radius, 0.028, dialSegments]} />
          </mesh>
          <mesh position={[0, 0.029, 0]} rotation={[-Math.PI / 2, 0, 0]} material={WORLD_MATERIALS.cyanSeamSoft}>
            <ringGeometry args={[initialState.radius - 0.1, initialState.radius, dialSegments]} />
          </mesh>
        </>
      ) : null}
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} material={WORLD_MATERIALS.hurdleAmber}>
        <ringGeometry args={[initialState.hubRadius + 0.04, initialState.hubRadius + (isGiantCenterClock ? 0.26 : 0.12), dialSegments]} />
      </mesh>

      {/* Rotor Group: center hub bumper + 1 or 2 clock-hand strike beams */}
      <group ref={rotorRef} rotation={[0, -initialState.baseAngleRadians, 0]}>
        {/* Center Rotor Pedestal Drum */}
        <mesh position={[0, hubHeight * 0.45, 0]} material={WORLD_MATERIALS.stoneLight}>
          <cylinderGeometry args={[initialState.hubRadius, initialState.hubRadius * 1.06, hubHeight * 0.9, 14]} />
        </mesh>
        <mesh position={[0, hubHeight * 0.92, 0]} material={WORLD_MATERIALS.movingCrimson}>
          <cylinderGeometry args={[initialState.hubRadius * 1.05, initialState.hubRadius * 1.05, isGiantCenterClock ? 0.28 : 0.16, 14]} />
        </mesh>
        {isGiantCenterClock ? (
          <>
            <mesh position={[0, hubHeight * 0.52, 0]} material={WORLD_MATERIALS.cyanSeamBright}>
              <cylinderGeometry args={[initialState.hubRadius * 1.03, initialState.hubRadius * 1.03, 0.16, 14]} />
            </mesh>
            <mesh position={[0, hubHeight + 0.45, 0]} material={WORLD_MATERIALS.cyanSeamBright}>
              <octahedronGeometry args={[0.42, 0]} />
            </mesh>
          </>
        ) : null}
        <mesh position={[0, hubHeight + 0.03, 0]} material={WORLD_MATERIALS.hurdleAmber}>
          <cylinderGeometry args={[initialState.hubRadius * 0.48, initialState.hubRadius * 0.48, 0.06, 10]} />
        </mesh>

        {/* Sweeping Clock-Hand Arm(s) */}
        {armAngles.map((armRot, idx) => (
          <group key={idx} rotation={[0, -armRot, 0]}>
            <mesh
              position={[armMidOffset, armCenterY, 0]}
              rotation={[0, 0, Math.PI / 2]}
              material={WORLD_MATERIALS.movingCrimson}
            >
              <cylinderGeometry args={[initialState.armRadius, initialState.armRadius, armLength, 12]} />
            </mesh>
            {isGiantCenterClock ? (
              <>
                <mesh
                  position={[armMidOffset, armCenterY, 0]}
                  rotation={[0, 0, Math.PI / 2]}
                  material={WORLD_MATERIALS.hurdleAmber}
                >
                  <cylinderGeometry args={[initialState.armRadius * 1.04, initialState.armRadius * 1.04, armLength * 0.48, 12]} />
                </mesh>
                <mesh
                  position={[armMidOffset, armCenterY + initialState.armRadius + 0.02, 0]}
                  material={WORLD_MATERIALS.cyanSeamBright}
                >
                  <boxGeometry args={[armLength * 0.85, 0.05, 0.1]} />
                </mesh>
              </>
            ) : null}
            <mesh
              position={[initialState.radius - 0.08, armCenterY, 0]}
              rotation={[0, 0, Math.PI / 2]}
              material={WORLD_MATERIALS.hurdleAmber}
            >
              <cylinderGeometry args={[initialState.armRadius * 1.18, initialState.armRadius * 1.18, isGiantCenterClock ? 0.28 : 0.16, 12]} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

export function TrackObstacles({ track }: { readonly track: TrackConfig }) {
  const lanes: readonly [number, 'p1' | 'p2'][] = [
    [track.laneCenters.player1, 'p1'],
    [track.laneCenters.player2, 'p2'],
  ];
  const centerObstacles = track.obstacles.filter(
    (obstacle) => obstacle.sweeperSpace === 'COURSE_CENTER',
  );
  const laneObstacles = track.obstacles.filter(
    (obstacle) => obstacle.sweeperSpace !== 'COURSE_CENTER',
  );

  return (
    <group>
      {centerObstacles.map((obstacle) => {
        const deckY = resolvePlatformTopYAtZ(track, obstacle.z);
        const frame = evaluateCourseFrame(track, obstacle.z, obstacle.laneOffsetX, deckY);
        return (
          <RotatingSweeper
            key={`center-${obstacle.id}`}
            obstacle={obstacle}
            posX={frame.worldPosition.x}
            posY={frame.worldPosition.y}
            posZ={frame.worldPosition.z}
            headingRadians={frame.headingRadians}
            deckOffsetY={deckY}
          />
        );
      })}
      {lanes.map(([laneCenterX, laneKey]) =>
        laneObstacles.map((obstacle) => {
          const deckY = resolvePlatformTopYAtZ(track, obstacle.z);
          const lateralBase =
            obstacle.kind === 'MOVING_BARRIER'
              ? laneCenterX
              : laneCenterX + obstacle.laneOffsetX;
          const frame = evaluateCourseFrame(track, obstacle.z, lateralBase, deckY);
          const { x: posX, y: posY, z: posZ } = frame.worldPosition;

          if (obstacle.kind === 'MOVING_BARRIER') {
            return (
              <MovingBarrier
                key={`${laneKey}-${obstacle.id}`}
                obstacle={obstacle}
                posX={posX}
                posY={posY}
                posZ={posZ}
                headingRadians={frame.headingRadians}
                laneHalfWidth={track.laneHalfWidth}
                deckOffsetY={deckY}
              />
            );
          }
          if (obstacle.kind === 'OVERHEAD_BARRIER') {
            return (
              <OverheadBarrier
                key={`${laneKey}-${obstacle.id}`}
                obstacle={obstacle}
                posX={posX}
                posY={posY}
                posZ={posZ}
                headingRadians={frame.headingRadians}
                deckOffsetY={deckY}
              />
            );
          }
          if (obstacle.kind === 'ROTATING_SWEEPER') {
            return (
              <RotatingSweeper
                key={`${laneKey}-${obstacle.id}`}
                obstacle={obstacle}
                posX={posX}
                posY={posY}
                posZ={posZ}
                headingRadians={frame.headingRadians}
                deckOffsetY={deckY}
              />
            );
          }
          return (
            <StaticHurdle
              key={`${laneKey}-${obstacle.id}`}
              obstacle={obstacle}
              posX={posX}
              posY={posY}
              posZ={posZ}
              headingRadians={frame.headingRadians}
              deckOffsetY={deckY}
            />
          );
        }),
      )}
    </group>
  );
}
