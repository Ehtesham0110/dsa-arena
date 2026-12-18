import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { TrackConfig } from '../engine';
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
  const finishWhiteRef = useRef<THREE.InstancedMesh>(null);
  const finishDarkRef = useRef<THREE.InstancedMesh>(null);

  const laneWidth = track.laneHalfWidth * 2;
  const trackStartZ = track.startZ + 8;
  const trackEndZ = track.finishZ - 12;
  const trackLength = trackStartZ - trackEndZ;
  const trackCenterZ = (trackStartZ + trackEndZ) / 2;

  const p1X = track.laneCenters.player1;
  const p2X = track.laneCenters.player2;
  const totalArenaWidth = Math.abs(p2X - p1X) + laneWidth + 3.2;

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
        TEMP_OBJ.position.set(0, 0.42, z);
        TEMP_OBJ.rotation.set(0, 0, 0);
        TEMP_OBJ.scale.set(1, 1, 1);
        TEMP_OBJ.updateMatrix();
        dividerPostRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      dividerPostRef.current.instanceMatrix.needsUpdate = true;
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
  }, [dashPositions, dividerPostZs, finishCheckers]);

  return (
    <group>
      {/* Wide low-poly grass terrain */}
      <mesh
        position={[0, -0.25, trackCenterZ]}
        material={SHARED_MATERIALS.grass}
      >
        <boxGeometry args={[160, 0.5, trackLength + 80]} />
      </mesh>

      {/* Main track base deck */}
      <mesh
        position={[0, -0.05, trackCenterZ]}
        material={SHARED_MATERIALS.trackBase}
      >
        <boxGeometry args={[totalArenaWidth, 0.12, trackLength]} />
      </mesh>

      {/* Player 1 & Player 2 parallel lanes */}
      <mesh
        position={[p1X, 0.01, trackCenterZ]}
        material={SHARED_MATERIALS.laneSurface}
      >
        <boxGeometry args={[laneWidth, 0.02, trackLength - 1]} />
      </mesh>
      <mesh
        position={[p2X, 0.01, trackCenterZ]}
        material={SHARED_MATERIALS.laneSurface}
      >
        <boxGeometry args={[laneWidth, 0.02, trackLength - 1]} />
      </mesh>

      {/* Distinct lane accent edge rails */}
      <mesh
        position={[p1X - track.laneHalfWidth - 0.15, 0.12, trackCenterZ]}
        material={SHARED_MATERIALS.lane1Accent}
      >
        <boxGeometry args={[0.3, 0.24, trackLength]} />
      </mesh>
      <mesh
        position={[p1X + track.laneHalfWidth + 0.15, 0.12, trackCenterZ]}
        material={SHARED_MATERIALS.lane1Accent}
      >
        <boxGeometry args={[0.3, 0.24, trackLength]} />
      </mesh>
      <mesh
        position={[p2X - track.laneHalfWidth - 0.15, 0.12, trackCenterZ]}
        material={SHARED_MATERIALS.lane2Accent}
      >
        <boxGeometry args={[0.3, 0.24, trackLength]} />
      </mesh>
      <mesh
        position={[p2X + track.laneHalfWidth + 0.15, 0.12, trackCenterZ]}
        material={SHARED_MATERIALS.lane2Accent}
      >
        <boxGeometry args={[0.3, 0.24, trackLength]} />
      </mesh>

      {/* Center median barrier separating Lane 1 and Lane 2 */}
      <mesh
        position={[0, 0.22, trackCenterZ]}
        material={SHARED_MATERIALS.dividerBody}
      >
        <boxGeometry args={[0.65, 0.44, trackLength]} />
      </mesh>
      <instancedMesh
        ref={dividerPostRef}
        args={[undefined, undefined, dividerPostZs.length]}
        material={SHARED_MATERIALS.dividerStripe}
      >
        <boxGeometry args={[0.42, 0.35, 0.42]} />
      </instancedMesh>

      {/* Instanced lane center dashes */}
      <instancedMesh
        ref={dashRef}
        args={[undefined, undefined, dashPositions.length]}
        material={SHARED_MATERIALS.dividerStripe}
      >
        <boxGeometry args={[0.24, 0.02, 1.5]} />
      </instancedMesh>

      {/* Starting area line & colored start pads */}
      <mesh
        position={[0, 0.025, track.startZ]}
        material={SHARED_MATERIALS.startLine}
      >
        <boxGeometry args={[totalArenaWidth - 0.4, 0.03, 0.8]} />
      </mesh>
      <mesh
        position={[p1X, 0.03, track.startZ + 1.2]}
        material={SHARED_MATERIALS.lane1Light}
      >
        <boxGeometry args={[laneWidth * 0.72, 0.04, 1.1]} />
      </mesh>
      <mesh
        position={[p2X, 0.03, track.startZ + 1.2]}
        material={SHARED_MATERIALS.lane2Light}
      >
        <boxGeometry args={[laneWidth * 0.72, 0.04, 1.1]} />
      </mesh>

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

      {/* Finish Line Arch spanning both lanes */}
      <group position={[0, 0, track.finishZ]}>
        <mesh
          position={[-(totalArenaWidth / 2 - 0.25), 2.6, 0]}
          material={SHARED_MATERIALS.finishArch}
        >
          <boxGeometry args={[0.65, 5.2, 0.65]} />
        </mesh>
        <mesh
          position={[totalArenaWidth / 2 - 0.25, 2.6, 0]}
          material={SHARED_MATERIALS.finishArch}
        >
          <boxGeometry args={[0.65, 5.2, 0.65]} />
        </mesh>
        <mesh
          position={[0, 5.1, 0]}
          material={SHARED_MATERIALS.finishArch}
        >
          <boxGeometry args={[totalArenaWidth + 0.4, 0.9, 0.8]} />
        </mesh>
        <mesh
          position={[0, 5.1, 0.43]}
          material={SHARED_MATERIALS.finishDark}
        >
          <boxGeometry args={[totalArenaWidth - 1.8, 0.45, 0.05]} />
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
