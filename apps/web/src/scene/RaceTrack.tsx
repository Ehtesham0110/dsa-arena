import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { TrackConfig } from '@dsa-arena/shared';
import { CheckpointGate } from './CheckpointGate';
import { TrackObstacles } from './TrackObstacles';
import { WORLD_MATERIALS } from './worldMaterials';

export interface RaceTrackProps {
  readonly track: TrackConfig;
}

/**
 * Floating sky-bridge racing track:
 * Preserves exact lane X coordinates, checkpoint Z stops, and finish line bounds
 * while replacing flat green ground + wooden fences with ancient elevated stone bridges,
 * arched viaduct ribs, glowing cyan floor grids, and integrated sanctuary terraces.
 */
export function RaceTrack({ track }: RaceTrackProps) {
  const p1X = track.laneCenters.player1;
  const p2X = track.laneCenters.player2;
  const laneWidth = track.laneHalfWidth * 2;
  const totalArenaWidth = Math.abs(p2X - p1X) + laneWidth + 3.4;

  const trackFrontZ = track.startZ + 12;
  const trackBackZ = track.finishZ - 14;
  const trackLength = trackFrontZ - trackBackZ;
  const trackMidZ = (trackFrontZ + trackBackZ) / 2;

  const outerParapetX = totalArenaWidth / 2 - 0.52;
  const borderWidth = 0.24;

  const dashPositionsZ = useMemo(() => {
    const items: number[] = [];
    for (let z = track.startZ - 2; z > track.finishZ + 2; z -= 4) {
      items.push(z);
    }
    return items;
  }, [track.finishZ, track.startZ]);

  const tilePositionsZ = useMemo(() => {
    const items: number[] = [];
    for (let z = track.startZ + 5; z >= track.finishZ - 4; z -= 2.6) {
      items.push(z);
    }
    return items;
  }, [track.finishZ, track.startZ]);

  const archPositionsZ = useMemo(() => {
    const items: number[] = [];
    for (let z = track.startZ + 8; z >= track.finishZ - 10; z -= 10) {
      items.push(z);
    }
    return items;
  }, [track.finishZ, track.startZ]);

  const medianRuneZ = useMemo(() => {
    const items: number[] = [];
    for (let z = track.startZ + 4; z >= track.finishZ - 6; z -= 6) {
      items.push(z);
    }
    return items;
  }, [track.finishZ, track.startZ]);

  const checkpointPads = useMemo(
    () => [
      { z: track.startZ - 1, width: totalArenaWidth + 6.5, depth: 10 },
      ...track.checkpoints.map((cp) => ({
        z: cp.z - 0.65,
        width: totalArenaWidth + 5.8,
        depth: 7.4,
      })),
      { z: track.finishZ - 2, width: totalArenaWidth + 9.0, depth: 14 },
    ],
    [totalArenaWidth, track.checkpoints, track.finishZ, track.startZ],
  );

  const dashRef = useRef<THREE.InstancedMesh>(null);
  const frostedTileRef = useRef<THREE.InstancedMesh>(null);
  const cyanCrossSeamRef = useRef<THREE.InstancedMesh>(null);
  const archStrutRef = useRef<THREE.InstancedMesh>(null);
  const archKeelRef = useRef<THREE.InstancedMesh>(null);
  const medianRuneRef = useRef<THREE.InstancedMesh>(null);
  const finishWhiteRef = useRef<THREE.InstancedMesh>(null);
  const finishDarkRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();

    if (dashRef.current) {
      let idx = 0;
      for (const z of dashPositionsZ) {
        dummy.position.set(p1X, 0.014, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        dashRef.current.setMatrixAt(idx++, dummy.matrix);

        dummy.position.set(p2X, 0.014, z);
        dummy.updateMatrix();
        dashRef.current.setMatrixAt(idx++, dummy.matrix);
      }
      dashRef.current.instanceMatrix.needsUpdate = true;
    }

    if (frostedTileRef.current && cyanCrossSeamRef.current) {
      let tileIdx = 0;
      let seamIdx = 0;
      for (const z of tilePositionsZ) {
        for (const laneX of [p1X, p2X]) {
          dummy.position.set(laneX, 0.005, z);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          frostedTileRef.current.setMatrixAt(tileIdx++, dummy.matrix);

          dummy.position.set(laneX, 0.008, z + 1.3);
          dummy.updateMatrix();
          cyanCrossSeamRef.current.setMatrixAt(seamIdx++, dummy.matrix);
        }
      }
      frostedTileRef.current.instanceMatrix.needsUpdate = true;
      cyanCrossSeamRef.current.instanceMatrix.needsUpdate = true;
    }

    if (archStrutRef.current && archKeelRef.current) {
      archPositionsZ.forEach((z, idx) => {
        // Horizontal stone rib underneath bridge deck
        dummy.position.set(0, -0.94, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        archStrutRef.current!.setMatrixAt(idx, dummy.matrix);

        // Deep corbel keel under median
        dummy.position.set(0, -1.75, z);
        dummy.updateMatrix();
        archKeelRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      archStrutRef.current.instanceMatrix.needsUpdate = true;
      archKeelRef.current.instanceMatrix.needsUpdate = true;
    }

    if (medianRuneRef.current) {
      medianRuneZ.forEach((z, idx) => {
        dummy.position.set(0, 0.145, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        medianRuneRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      medianRuneRef.current.instanceMatrix.needsUpdate = true;
    }

    if (finishWhiteRef.current && finishDarkRef.current) {
      const squareSize = 0.85;
      const cols = Math.floor((totalArenaWidth - 1.2) / squareSize);
      const startX = -((cols - 1) * squareSize) / 2;
      let wIdx = 0;
      let dIdx = 0;
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < cols; col++) {
          const cx = startX + col * squareSize;
          const cz = track.finishZ - 0.42 + row * squareSize;
          dummy.position.set(cx, 0.016, cz);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          if ((row + col) % 2 === 0) {
            finishWhiteRef.current.setMatrixAt(wIdx++, dummy.matrix);
          } else {
            finishDarkRef.current.setMatrixAt(dIdx++, dummy.matrix);
          }
        }
      }
      finishWhiteRef.current.count = wIdx;
      finishDarkRef.current.count = dIdx;
      finishWhiteRef.current.instanceMatrix.needsUpdate = true;
      finishDarkRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [
    archPositionsZ,
    dashPositionsZ,
    medianRuneZ,
    p1X,
    p2X,
    tilePositionsZ,
    totalArenaWidth,
    track.finishZ,
  ]);

  const finishColsCount =
    2 * Math.floor((totalArenaWidth - 1.2) / 0.85);

  return (
    <group>
      {/* Structural Under-Bridge Stone Spine & Continuous Viaduct Deck */}
      <mesh
        position={[0, -0.34, trackMidZ]}
        material={WORLD_MATERIALS.stoneDark}
      >
        <boxGeometry args={[totalArenaWidth + 0.3, 0.56, trackLength]} />
      </mesh>
      <mesh
        position={[0, -0.14, trackMidZ]}
        material={WORLD_MATERIALS.stoneMid}
      >
        <boxGeometry args={[totalArenaWidth, 0.24, trackLength]} />
      </mesh>

      {/* Player 1 & Player 2 Racing Lane Decks (flush top at y = 0) */}
      <mesh
        position={[p1X, -0.04, trackMidZ]}
        material={WORLD_MATERIALS.deckP1}
      >
        <boxGeometry args={[laneWidth + 0.65, 0.08, trackLength]} />
      </mesh>
      <mesh
        position={[p2X, -0.04, trackMidZ]}
        material={WORLD_MATERIALS.deckP2}
      >
        <boxGeometry args={[laneWidth + 0.65, 0.08, trackLength]} />
      </mesh>

      {/* Frosted Sky-Stone Tile Inlays & 2D Luminous Cyan Square Grid Seams */}
      <instancedMesh
        ref={frostedTileRef}
        args={[undefined, undefined, tilePositionsZ.length * 2]}
        material={WORLD_MATERIALS.deckTileInlay}
      >
        <boxGeometry args={[laneWidth - 0.54, 0.008, 2.28]} />
      </instancedMesh>
      <instancedMesh
        ref={cyanCrossSeamRef}
        args={[undefined, undefined, tilePositionsZ.length * 2]}
        material={WORLD_MATERIALS.cyanSeamSoft}
      >
        <boxGeometry args={[laneWidth - 0.38, 0.012, 0.08]} />
      </instancedMesh>
      {/* Longitudinal cyan square grid seams framing square tiles down each lane */}
      {[p1X - 0.92, p1X + 0.92, p2X - 0.92, p2X + 0.92].map((seamX, idx) => (
        <mesh
          key={`grid-seam-${idx}`}
          position={[seamX, 0.01, trackMidZ]}
          material={WORLD_MATERIALS.cyanSeamSoft}
        >
          <boxGeometry args={[0.06, 0.01, trackLength - 4]} />
        </mesh>
      ))}

      {/* Outer Sky-Bridge Stone Parapet Curbs (replacing old farm wood fences) */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * outerParapetX, 0, trackMidZ]}>
          <mesh position={[0, 0.14, 0]} material={WORLD_MATERIALS.stoneLight}>
            <boxGeometry args={[0.76, 0.36, trackLength]} />
          </mesh>
          <mesh
            position={[-side * 0.34, 0.35, 0]}
            material={WORLD_MATERIALS.stoneMid}
          >
            <boxGeometry args={[0.24, 0.12, trackLength]} />
          </mesh>
          {/* Thin recessed cyan outer guide line */}
          <mesh
            position={[-side * 0.39, 0.18, 0]}
            material={WORLD_MATERIALS.cyanSeamSoft}
          >
            <boxGeometry args={[0.04, 0.08, trackLength - 2]} />
          </mesh>
        </group>
      ))}

      {/* Player 1 Sapphire Borders & Player 2 Warm Coral Borders */}
      <mesh
        position={[p1X - track.laneHalfWidth - borderWidth / 2, 0.015, trackMidZ]}
        material={WORLD_MATERIALS.lane1Border}
      >
        <boxGeometry args={[borderWidth, 0.03, trackLength - 2]} />
      </mesh>
      <mesh
        position={[p1X + track.laneHalfWidth + borderWidth / 2, 0.015, trackMidZ]}
        material={WORLD_MATERIALS.lane1Border}
      >
        <boxGeometry args={[borderWidth, 0.03, trackLength - 2]} />
      </mesh>
      <mesh
        position={[p2X - track.laneHalfWidth - borderWidth / 2, 0.015, trackMidZ]}
        material={WORLD_MATERIALS.lane2Border}
      >
        <boxGeometry args={[borderWidth, 0.03, trackLength - 2]} />
      </mesh>
      <mesh
        position={[p2X + track.laneHalfWidth + borderWidth / 2, 0.015, trackMidZ]}
        material={WORLD_MATERIALS.lane2Border}
      >
        <boxGeometry args={[borderWidth, 0.03, trackLength - 2]} />
      </mesh>

      {/* Center Stone Median Divider with Luminous Cyan Spine */}
      <mesh position={[0, -0.02, trackMidZ]} material={WORLD_MATERIALS.stoneMid}>
        <boxGeometry args={[1.65, 0.3, trackLength]} />
      </mesh>
      <mesh position={[0, 0.11, trackMidZ]} material={WORLD_MATERIALS.stoneLight}>
        <boxGeometry args={[1.28, 0.08, trackLength]} />
      </mesh>
      <instancedMesh
        ref={medianRuneRef}
        args={[undefined, undefined, medianRuneZ.length]}
        material={WORLD_MATERIALS.cyanSeamBright}
      >
        <boxGeometry args={[0.26, 0.04, 1.4]} />
      </instancedMesh>

      {/* Lane Center Dashes */}
      <instancedMesh
        ref={dashRef}
        args={[undefined, undefined, dashPositionsZ.length * 2]}
        material={WORLD_MATERIALS.laneDash}
      >
        <boxGeometry args={[0.2, 0.016, 1.5]} />
      </instancedMesh>

      {/* Viaduct Underside Stone Ribs & Keels (gives real bridge depth from sky camera) */}
      <instancedMesh
        ref={archStrutRef}
        args={[undefined, undefined, archPositionsZ.length]}
        material={WORLD_MATERIALS.stoneMid}
      >
        <boxGeometry args={[totalArenaWidth + 0.9, 0.72, 1.25]} />
      </instancedMesh>
      <instancedMesh
        ref={archKeelRef}
        args={[undefined, undefined, archPositionsZ.length]}
        material={WORLD_MATERIALS.stoneDark}
      >
        <boxGeometry args={[3.4, 1.25, 1.65]} />
      </instancedMesh>

      {/* Checkpoint & Start/Finish Stepped Stone Terrace Platforms */}
      {checkpointPads.map((pad, idx) => (
        <mesh
          key={idx}
          position={[0, -0.38, pad.z]}
          material={WORLD_MATERIALS.stoneLight}
        >
          <boxGeometry args={[pad.width, 0.62, pad.depth]} />
        </mesh>
      ))}

      {/* Start Line Band & Ancient Stone Portal */}
      <group position={[0, 0, track.startZ]}>
        <mesh position={[0, 0.014, 0]} material={WORLD_MATERIALS.laneDash}>
          <boxGeometry args={[totalArenaWidth - 0.6, 0.02, 0.42]} />
        </mesh>
        {[-1, 1].map((side) => {
          const sx = side * (totalArenaWidth / 2 - 0.4);
          return (
            <group key={side} position={[sx, 0, 0]}>
              <mesh position={[0, 0.45, 0]} material={WORLD_MATERIALS.stoneDark}>
                <boxGeometry args={[0.92, 0.9, 0.92]} />
              </mesh>
              <mesh position={[0, 3.25, 0]} material={WORLD_MATERIALS.stoneLight}>
                <boxGeometry args={[0.68, 4.9, 0.68]} />
              </mesh>
              <mesh
                position={[0, 3.25, 0.36]}
                material={WORLD_MATERIALS.cyanSeamBright}
              >
                <boxGeometry args={[0.14, 4.2, 0.04]} />
              </mesh>
              <mesh position={[0, 5.88, 0]} material={WORLD_MATERIALS.stoneMid}>
                <boxGeometry args={[0.95, 0.38, 0.95]} />
              </mesh>
            </group>
          );
        })}
        <mesh position={[0, 5.55, 0]} material={WORLD_MATERIALS.stoneLight}>
          <boxGeometry args={[totalArenaWidth + 0.35, 0.64, 0.72]} />
        </mesh>
        <mesh position={[0, 6.18, 0]} material={WORLD_MATERIALS.stoneDeep}>
          <boxGeometry args={[3.4, 0.54, 0.72]} />
        </mesh>
        <mesh position={[-0.78, 6.18, 0.38]} material={WORLD_MATERIALS.gateLocked}>
          <boxGeometry args={[0.42, 0.28, 0.08]} />
        </mesh>
        <mesh position={[0, 6.18, 0.38]} material={WORLD_MATERIALS.hurdleAmber}>
          <boxGeometry args={[0.42, 0.28, 0.08]} />
        </mesh>
        <mesh position={[0.78, 6.18, 0.38]} material={WORLD_MATERIALS.gateUnlocked}>
          <boxGeometry args={[0.42, 0.28, 0.08]} />
        </mesh>
      </group>

      {/* Finish Line Checkered Pad & Citadel Victory Gate */}
      <instancedMesh
        ref={finishWhiteRef}
        args={[undefined, undefined, finishColsCount]}
        material={WORLD_MATERIALS.finishCheckWhite}
      >
        <boxGeometry args={[0.85, 0.022, 0.85]} />
      </instancedMesh>
      <instancedMesh
        ref={finishDarkRef}
        args={[undefined, undefined, finishColsCount]}
        material={WORLD_MATERIALS.finishCheckDark}
      >
        <boxGeometry args={[0.85, 0.022, 0.85]} />
      </instancedMesh>

      <group position={[0, 0, track.finishZ]}>
        {[-1, 1].map((side) => {
          const fx = side * (totalArenaWidth / 2 - 0.12);
          return (
            <group key={side} position={[fx, 0, 0]}>
              <mesh position={[0, 0.65, 0]} material={WORLD_MATERIALS.stoneDark}>
                <boxGeometry args={[1.38, 1.3, 1.38]} />
              </mesh>
              <mesh position={[0, 3.7, 0]} material={WORLD_MATERIALS.stoneLight}>
                <boxGeometry args={[1.05, 5.1, 1.05]} />
              </mesh>
              <mesh
                position={[0, 3.6, 0.54]}
                material={
                  side < 0
                    ? WORLD_MATERIALS.lane1Border
                    : WORLD_MATERIALS.lane2Border
                }
              >
                <boxGeometry args={[0.24, 4.3, 0.06]} />
              </mesh>
              <mesh position={[0, 6.45, 0]} material={WORLD_MATERIALS.stoneMid}>
                <boxGeometry args={[1.36, 0.55, 1.36]} />
              </mesh>
              <mesh position={[0, 7.35, 0]} material={WORLD_MATERIALS.finishGold}>
                <octahedronGeometry args={[0.56, 0]} />
              </mesh>
            </group>
          );
        })}
        {/* Grand Stone Citadel Lintel */}
        <mesh position={[0, 6.1, 0]} material={WORLD_MATERIALS.stoneLight}>
          <boxGeometry args={[totalArenaWidth + 0.9, 1.05, 0.96]} />
        </mesh>
        <mesh position={[0, 6.74, 0]} material={WORLD_MATERIALS.finishGold}>
          <boxGeometry args={[totalArenaWidth - 2.6, 0.18, 1.06]} />
        </mesh>
        <mesh position={[0, 6.1, 0.52]} material={WORLD_MATERIALS.stoneDeep}>
          <boxGeometry args={[6.4, 0.68, 0.12]} />
        </mesh>
        <mesh position={[0, 6.1, 0.59]} material={WORLD_MATERIALS.cyanSeamBright}>
          <boxGeometry args={[4.8, 0.2, 0.06]} />
        </mesh>
      </group>

      {/* Obstacles along both lanes */}
      <TrackObstacles track={track} />

      {/* 5 Independent Checkpoint Gates per lane */}
      {track.checkpoints.map((checkpoint) => (
        <group key={checkpoint.index}>
          <CheckpointGate
            checkpoint={checkpoint}
            playerId="player1"
            laneCenterX={p1X}
            laneHalfWidth={track.laneHalfWidth}
          />
          <CheckpointGate
            checkpoint={checkpoint}
            playerId="player2"
            laneCenterX={p2X}
            laneHalfWidth={track.laneHalfWidth}
          />
        </group>
      ))}
    </group>
  );
}
