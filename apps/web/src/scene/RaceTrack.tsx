import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { TrackConfig } from '@dsa-arena/shared';
import { CheckpointGate } from './CheckpointGate';
import { TrackObstacles } from './TrackObstacles';
import { SHARED_MATERIALS } from './materials';

export interface RaceTrackProps {
  readonly track: TrackConfig;
}

const TEMP_OBJ = new THREE.Object3D();

export function RaceTrack({ track }: RaceTrackProps) {
  const dashRef = useRef<THREE.InstancedMesh>(null);
  const dividerPostRef = useRef<THREE.InstancedMesh>(null);
  const fencePostRef = useRef<THREE.InstancedMesh>(null);
  const fenceRailRef = useRef<THREE.InstancedMesh>(null);
  const finishWhiteRef = useRef<THREE.InstancedMesh>(null);
  const finishDarkRef = useRef<THREE.InstancedMesh>(null);

  const laneWidth = track.laneHalfWidth * 2;
  const trackStartZ = track.startZ + 8;
  const trackEndZ = track.finishZ - 14;
  const trackLength = trackStartZ - trackEndZ;
  const trackCenterZ = (trackStartZ + trackEndZ) / 2;

  const p1X = track.laneCenters.player1;
  const p2X = track.laneCenters.player2;
  const totalArenaWidth = Math.abs(p2X - p1X) + laneWidth + 3.4;
  const fenceX = totalArenaWidth / 2 + 0.55;

  const dashPositions = useMemo(() => {
    const positions: Array<[number, number]> = [];
    for (let z = track.startZ - 2; z >= track.finishZ + 2; z -= 4) {
      positions.push([p1X, z]);
      positions.push([p2X, z]);
    }
    return positions;
  }, [p1X, p2X, track.finishZ, track.startZ]);

  const dividerPostZs = useMemo(() => {
    const zs: number[] = [];
    for (let z = trackStartZ - 2; z >= trackEndZ + 2; z -= 5) {
      zs.push(z);
    }
    return zs;
  }, [trackEndZ, trackStartZ]);

  const fencePostZs = useMemo(() => {
    const zs: number[] = [];
    for (let z = trackStartZ - 1.5; z >= trackEndZ + 1.5; z -= 4.5) {
      zs.push(z);
    }
    return zs;
  }, [trackEndZ, trackStartZ]);

  const finishCheckers = useMemo(() => {
    const white: Array<[number, number]> = [];
    const dark: Array<[number, number]> = [];
    const tileSize = 0.75;
    const cols = Math.floor(totalArenaWidth / tileSize);
    const startX = -((cols - 1) * tileSize) / 2;

    for (let row = 0; row < 2; row += 1) {
      const z = track.finishZ + (row - 0.5) * tileSize;
      for (let col = 0; col < cols; col += 1) {
        const x = startX + col * tileSize;
        if ((row + col) % 2 === 0) {
          white.push([x, z]);
        } else {
          dark.push([x, z]);
        }
      }
    }
    return { white, dark };
  }, [totalArenaWidth, track.finishZ]);

  useLayoutEffect(() => {
    if (dashRef.current) {
      dashPositions.forEach(([x, z], idx) => {
        TEMP_OBJ.position.set(x, 0.025, z);
        TEMP_OBJ.rotation.set(0, 0, 0);
        TEMP_OBJ.scale.set(1, 1, 1);
        TEMP_OBJ.updateMatrix();
        dashRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      dashRef.current.instanceMatrix.needsUpdate = true;
    }

    if (dividerPostRef.current) {
      dividerPostZs.forEach((z, idx) => {
        TEMP_OBJ.position.set(0, 0.44, z);
        TEMP_OBJ.rotation.set(0, 0, 0);
        TEMP_OBJ.scale.set(1, 1, 1);
        TEMP_OBJ.updateMatrix();
        dividerPostRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      dividerPostRef.current.instanceMatrix.needsUpdate = true;
    }

    if (fencePostRef.current) {
      fencePostZs.forEach((z, idx) => {
        const base = idx * 2;
        TEMP_OBJ.position.set(-fenceX, 0.56, z);
        TEMP_OBJ.rotation.set(0, 0, 0);
        TEMP_OBJ.scale.set(1, 1, 1);
        TEMP_OBJ.updateMatrix();
        fencePostRef.current!.setMatrixAt(base, TEMP_OBJ.matrix);

        TEMP_OBJ.position.set(fenceX, 0.56, z);
        TEMP_OBJ.updateMatrix();
        fencePostRef.current!.setMatrixAt(base + 1, TEMP_OBJ.matrix);
      });
      fencePostRef.current.instanceMatrix.needsUpdate = true;
    }

    if (fenceRailRef.current) {
      const sideXs = [-fenceX, fenceX];
      const railYs = [0.42, 0.82];
      let railIdx = 0;
      for (const sx of sideXs) {
        for (const ry of railYs) {
          TEMP_OBJ.position.set(sx, ry, trackCenterZ);
          TEMP_OBJ.rotation.set(0, 0, 0);
          TEMP_OBJ.scale.set(1, 1, trackLength - 1);
          TEMP_OBJ.updateMatrix();
          fenceRailRef.current.setMatrixAt(railIdx++, TEMP_OBJ.matrix);
        }
      }
      fenceRailRef.current.instanceMatrix.needsUpdate = true;
    }

    if (finishWhiteRef.current) {
      finishCheckers.white.forEach(([x, z], idx) => {
        TEMP_OBJ.position.set(x, 0.03, z);
        TEMP_OBJ.rotation.set(0, 0, 0);
        TEMP_OBJ.scale.set(1, 1, 1);
        TEMP_OBJ.updateMatrix();
        finishWhiteRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      finishWhiteRef.current.instanceMatrix.needsUpdate = true;
    }

    if (finishDarkRef.current) {
      finishCheckers.dark.forEach(([x, z], idx) => {
        TEMP_OBJ.position.set(x, 0.03, z);
        TEMP_OBJ.rotation.set(0, 0, 0);
        TEMP_OBJ.scale.set(1, 1, 1);
        TEMP_OBJ.updateMatrix();
        finishDarkRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      finishDarkRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [dashPositions, dividerPostZs, fencePostZs, fenceX, finishCheckers, trackCenterZ, trackLength]);

  return (
    <group>
      {/* Expansive valley grass base */}
      <mesh
        position={[0, -0.3, trackCenterZ - 20]}
        material={SHARED_MATERIALS.grass}
      >
        <boxGeometry args={[260, 0.6, trackLength + 160]} />
      </mesh>

      {/* Raised crisp roadbed & light concrete shoulder aprons (strict Y stacking -> zero z-fighting) */}
      <mesh
        position={[0, -0.09, trackCenterZ]}
        material={SHARED_MATERIALS.roadShoulder}
      >
        <boxGeometry args={[totalArenaWidth + 1.0, 0.12, trackLength + 0.6]} />
      </mesh>
      <mesh
        position={[0, -0.06, trackCenterZ]}
        material={SHARED_MATERIALS.trackBase}
      >
        <boxGeometry args={[totalArenaWidth, 0.12, trackLength]} />
      </mesh>

      {/* Player 1 & Player 2 parallel asphalt lanes */}
      <mesh
        position={[p1X, 0.014, trackCenterZ]}
        material={SHARED_MATERIALS.laneSurface}
      >
        <boxGeometry args={[laneWidth, 0.024, trackLength - 1]} />
      </mesh>
      <mesh
        position={[p2X, 0.014, trackCenterZ]}
        material={SHARED_MATERIALS.laneSurface}
      >
        <boxGeometry args={[laneWidth, 0.024, trackLength - 1]} />
      </mesh>

      {/* Crisp lane identity curbs (Electric Blue vs Coral Orange) with raised shoulders */}
      <mesh
        position={[p1X - track.laneHalfWidth - 0.18, 0.11, trackCenterZ]}
        material={SHARED_MATERIALS.lane1Accent}
      >
        <boxGeometry args={[0.36, 0.22, trackLength]} />
      </mesh>
      <mesh
        position={[p1X - track.laneHalfWidth - 0.18, 0.23, trackCenterZ]}
        material={SHARED_MATERIALS.lane1Light}
      >
        <boxGeometry args={[0.16, 0.04, trackLength]} />
      </mesh>
      <mesh
        position={[p1X + track.laneHalfWidth + 0.18, 0.11, trackCenterZ]}
        material={SHARED_MATERIALS.lane1Accent}
      >
        <boxGeometry args={[0.36, 0.22, trackLength]} />
      </mesh>
      <mesh
        position={[p2X - track.laneHalfWidth - 0.18, 0.11, trackCenterZ]}
        material={SHARED_MATERIALS.lane2Accent}
      >
        <boxGeometry args={[0.36, 0.22, trackLength]} />
      </mesh>
      <mesh
        position={[p2X + track.laneHalfWidth + 0.18, 0.11, trackCenterZ]}
        material={SHARED_MATERIALS.lane2Accent}
      >
        <boxGeometry args={[0.36, 0.22, trackLength]} />
      </mesh>
      <mesh
        position={[p2X + track.laneHalfWidth + 0.18, 0.23, trackCenterZ]}
        material={SHARED_MATERIALS.lane2Light}
      >
        <boxGeometry args={[0.16, 0.04, trackLength]} />
      </mesh>

      {/* Chunky Roblox-style wooden trackside fence framing outer circuit edges */}
      <instancedMesh
        ref={fencePostRef}
        args={[undefined, undefined, fencePostZs.length * 2]}
        material={SHARED_MATERIALS.woodPost}
      >
        <boxGeometry args={[0.34, 1.12, 0.34]} />
      </instancedMesh>
      <instancedMesh
        ref={fenceRailRef}
        args={[undefined, undefined, 4]}
        material={SHARED_MATERIALS.woodRail}
      >
        <boxGeometry args={[0.16, 0.18, 1]} />
      </instancedMesh>

      {/* Center median barrier separating Lane 1 and Lane 2 */}
      <mesh
        position={[0, 0.22, trackCenterZ]}
        material={SHARED_MATERIALS.dividerBody}
      >
        <boxGeometry args={[0.7, 0.44, trackLength]} />
      </mesh>
      <mesh
        position={[0, 0.455, trackCenterZ]}
        material={SHARED_MATERIALS.roadCurbAlt}
      >
        <boxGeometry args={[0.52, 0.04, trackLength]} />
      </mesh>
      <instancedMesh
        ref={dividerPostRef}
        args={[undefined, undefined, dividerPostZs.length]}
        material={SHARED_MATERIALS.dividerStripe}
      >
        <boxGeometry args={[0.42, 0.32, 0.42]} />
      </instancedMesh>

      {/* Instanced lane center dashes */}
      <instancedMesh
        ref={dashRef}
        args={[undefined, undefined, dashPositions.length]}
        material={SHARED_MATERIALS.dividerStripe}
      >
        <boxGeometry args={[0.24, 0.025, 1.55]} />
      </instancedMesh>

      {/* Starting area line, bordered grid boxes & Traffic Light Start Arch */}
      <mesh
        position={[0, 0.038, track.startZ]}
        material={SHARED_MATERIALS.startLine}
      >
        <boxGeometry args={[totalArenaWidth - 0.5, 0.025, 0.85]} />
      </mesh>
      <mesh
        position={[p1X, 0.038, track.startZ + 1.25]}
        material={SHARED_MATERIALS.lane1Accent}
      >
        <boxGeometry args={[laneWidth * 0.78, 0.025, 1.3]} />
      </mesh>
      <mesh
        position={[p1X, 0.056, track.startZ + 1.25]}
        material={SHARED_MATERIALS.lane1Light}
      >
        <boxGeometry args={[laneWidth * 0.64, 0.02, 1.05]} />
      </mesh>
      <mesh
        position={[p2X, 0.038, track.startZ + 1.25]}
        material={SHARED_MATERIALS.lane2Accent}
      >
        <boxGeometry args={[laneWidth * 0.78, 0.025, 1.3]} />
      </mesh>
      <mesh
        position={[p2X, 0.056, track.startZ + 1.25]}
        material={SHARED_MATERIALS.lane2Light}
      >
        <boxGeometry args={[laneWidth * 0.64, 0.02, 1.05]} />
      </mesh>

      {/* Start Line Arch with 3-Light Racing Signal (raised clearance above Gate 1 sightline) */}
      <group position={[0, 0, track.startZ + 0.15]}>
        <mesh position={[-(totalArenaWidth / 2 - 0.15), 0.35, 0]} material={SHARED_MATERIALS.gateTrim}>
          <boxGeometry args={[0.92, 0.7, 0.92]} />
        </mesh>
        <mesh position={[totalArenaWidth / 2 - 0.15, 0.35, 0]} material={SHARED_MATERIALS.gateTrim}>
          <boxGeometry args={[0.92, 0.7, 0.92]} />
        </mesh>
        <mesh position={[-(totalArenaWidth / 2 - 0.15), 3.65, 0]} material={SHARED_MATERIALS.gatePillar}>
          <boxGeometry args={[0.58, 6.2, 0.58]} />
        </mesh>
        <mesh position={[totalArenaWidth / 2 - 0.15, 3.65, 0]} material={SHARED_MATERIALS.gatePillar}>
          <boxGeometry args={[0.58, 6.2, 0.58]} />
        </mesh>
        {/* Top truss crossbeam */}
        <mesh position={[0, 6.65, 0]} material={SHARED_MATERIALS.gatePillar}>
          <boxGeometry args={[totalArenaWidth + 0.5, 0.44, 0.62]} />
        </mesh>
        <mesh position={[0, 6.3, 0]} material={SHARED_MATERIALS.gateTrim}>
          <boxGeometry args={[totalArenaWidth - 0.5, 0.2, 0.46]} />
        </mesh>
        {/* Central Race Traffic Signal Box */}
        <mesh position={[0, 6.36, 0.14]} material={SHARED_MATERIALS.gateTrim}>
          <boxGeometry args={[2.55, 0.82, 0.44]} />
        </mesh>
        <mesh position={[-0.72, 6.36, 0.34]} rotation={[Math.PI / 2, 0, 0]} material={SHARED_MATERIALS.trafficRed}>
          <cylinderGeometry args={[0.24, 0.24, 0.14, 12]} />
        </mesh>
        <mesh position={[0, 6.36, 0.34]} rotation={[Math.PI / 2, 0, 0]} material={SHARED_MATERIALS.trafficAmber}>
          <cylinderGeometry args={[0.24, 0.24, 0.14, 12]} />
        </mesh>
        <mesh position={[0.72, 6.36, 0.34]} rotation={[Math.PI / 2, 0, 0]} material={SHARED_MATERIALS.trafficGreen}>
          <cylinderGeometry args={[0.24, 0.24, 0.14, 12]} />
        </mesh>
      </group>

      {/* Checkered finish line (2 instanced meshes) */}
      <instancedMesh
        ref={finishWhiteRef}
        args={[undefined, undefined, finishCheckers.white.length]}
        material={SHARED_MATERIALS.finishWhite}
      >
        <boxGeometry args={[0.75, 0.04, 0.75]} />
      </instancedMesh>
      <instancedMesh
        ref={finishDarkRef}
        args={[undefined, undefined, finishCheckers.dark.length]}
        material={SHARED_MATERIALS.finishDark}
      >
        <boxGeometry args={[0.75, 0.04, 0.75]} />
      </instancedMesh>

      {/* Grand Finish Line Stadium Arch */}
      <group position={[0, 0, track.finishZ]}>
        {/* Heavy tower plinths & columns */}
        <mesh position={[-(totalArenaWidth / 2 - 0.15), 0.45, 0]} material={SHARED_MATERIALS.finishDark}>
          <boxGeometry args={[1.15, 0.9, 1.15]} />
        </mesh>
        <mesh position={[totalArenaWidth / 2 - 0.15, 0.45, 0]} material={SHARED_MATERIALS.finishDark}>
          <boxGeometry args={[1.15, 0.9, 1.15]} />
        </mesh>
        <mesh position={[-(totalArenaWidth / 2 - 0.15), 3.15, 0]} material={SHARED_MATERIALS.finishArch}>
          <boxGeometry args={[0.76, 5.4, 0.76]} />
        </mesh>
        <mesh position={[totalArenaWidth / 2 - 0.15, 3.15, 0]} material={SHARED_MATERIALS.finishArch}>
          <boxGeometry args={[0.76, 5.4, 0.76]} />
        </mesh>
        {/* Glowing lane trims facing approaching racers */}
        <mesh position={[-(totalArenaWidth / 2 - 0.15), 3.0, 0.41]} material={SHARED_MATERIALS.lane1Accent}>
          <boxGeometry args={[0.26, 4.4, 0.06]} />
        </mesh>
        <mesh position={[totalArenaWidth / 2 - 0.15, 3.0, 0.41]} material={SHARED_MATERIALS.lane2Accent}>
          <boxGeometry args={[0.26, 4.4, 0.06]} />
        </mesh>
        {/* Tower trophy crowns */}
        <mesh position={[-(totalArenaWidth / 2 - 0.15), 6.45, 0]} rotation={[0, Math.PI / 4, 0]} material={SHARED_MATERIALS.finishArch}>
          <octahedronGeometry args={[0.56, 0]} />
        </mesh>
        <mesh position={[totalArenaWidth / 2 - 0.15, 6.45, 0]} rotation={[0, Math.PI / 4, 0]} material={SHARED_MATERIALS.finishArch}>
          <octahedronGeometry args={[0.56, 0]} />
        </mesh>
        {/* Overhead grand banner */}
        <mesh position={[0, 5.75, 0]} material={SHARED_MATERIALS.finishArch}>
          <boxGeometry args={[totalArenaWidth + 0.9, 1.15, 0.92]} />
        </mesh>
        <mesh position={[0, 5.75, 0.48]} material={SHARED_MATERIALS.finishDark}>
          <boxGeometry args={[totalArenaWidth - 1.3, 0.68, 0.06]} />
        </mesh>
        <mesh position={[0, 5.75, 0.52]} material={SHARED_MATERIALS.finishWhite}>
          <boxGeometry args={[totalArenaWidth - 2.0, 0.24, 0.04]} />
        </mesh>
      </group>

      {/* Lane-symmetric static hurdles & synchronized moving barriers */}
      <TrackObstacles track={track} />

      {/* Per-lane independent checkpoint gates driven by engine TrackConfig */}
      {track.checkpoints.map((cp) => (
        <group key={cp.index}>
          <CheckpointGate
            checkpointIndex={cp.index}
            z={cp.z}
            playerId="player1"
            laneCenterX={p1X}
            laneHalfWidth={track.laneHalfWidth}
          />
          <CheckpointGate
            checkpointIndex={cp.index}
            z={cp.z}
            playerId="player2"
            laneCenterX={p2X}
            laneHalfWidth={track.laneHalfWidth}
          />
        </group>
      ))}
    </group>
  );
}
