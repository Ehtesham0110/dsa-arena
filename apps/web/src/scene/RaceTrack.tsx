import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { TrackConfig } from '@dsa-arena/shared';
import { matchStore } from '../bridge/matchStore';
import { CheckpointGate } from './CheckpointGate';
import { TrackObstacles } from './TrackObstacles';
import {
  createFinishCelebrationState,
  createLanePathwayState,
  evaluatePathwayGlowAtZ,
  getTrackRenderKey,
  stepFinishCelebrationState,
  stepLanePathwayState,
} from './raceAnimations';
import type { FinishCelebrationState, LanePathwayState } from './raceAnimations';
import { WORLD_MATERIALS } from './worldMaterials';

export interface RaceTrackProps {
  readonly track: TrackConfig;
}

const SEAM_IDLE_COLOR = new THREE.Color('#227494');
const SEAM_ACTIVE_COLOR = new THREE.Color('#67e8f9');
const SEAM_PEAK_COLOR = new THREE.Color('#a7f3d0');
const FINISH_SPARK_COUNT = 28;
const WAVE_SPARK_COUNT = 6;

interface SparkSeed {
  readonly originX: number;
  readonly originY: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly scale: number;
  readonly isGold: boolean;
}

/**
 * Floating sky-bridge racing track:
 * Preserves exact lane X coordinates, checkpoint Z stops, finish bounds, and obstacles
 * while adding per-lane pathway energy waves and Finish Citadel celebration animations.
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

  const obstacleLayoutKey = useMemo(() => getTrackRenderKey(track), [track]);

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

  // Pathway animation refs (per-player isolation)
  const p1PathwayRef = useRef<LanePathwayState>(
    createLanePathwayState('player1', track),
  );
  const p2PathwayRef = useRef<LanePathwayState>(
    createLanePathwayState('player2', track),
  );
  const finishAnimRef = useRef<FinishCelebrationState>(
    createFinishCelebrationState(),
  );

  const dashRef = useRef<THREE.InstancedMesh>(null);
  const frostedTileRef = useRef<THREE.InstancedMesh>(null);
  const p1SeamRef = useRef<THREE.InstancedMesh>(null);
  const p2SeamRef = useRef<THREE.InstancedMesh>(null);
  const p1WaveBeamRef = useRef<THREE.Mesh>(null);
  const p2WaveBeamRef = useRef<THREE.Mesh>(null);
  const p1WaveSparkRef = useRef<THREE.InstancedMesh>(null);
  const p2WaveSparkRef = useRef<THREE.InstancedMesh>(null);
  const archStrutRef = useRef<THREE.InstancedMesh>(null);
  const archKeelRef = useRef<THREE.InstancedMesh>(null);
  const medianRuneRef = useRef<THREE.InstancedMesh>(null);
  const finishWhiteRef = useRef<THREE.InstancedMesh>(null);
  const finishDarkRef = useRef<THREE.InstancedMesh>(null);

  // Finish Citadel animated refs
  const leftCitadelGemRef = useRef<THREE.Mesh>(null);
  const rightCitadelGemRef = useRef<THREE.Mesh>(null);
  const portalHaloRef = useRef<THREE.Mesh>(null);
  const finishRingRef = useRef<THREE.Mesh>(null);
  const finishSparkRef = useRef<THREE.InstancedMesh>(null);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tempColor = useMemo(() => new THREE.Color(), []);

  // Scoped materials so finish/pathway luminescence doesn't mutate shared UI/prop materials
  const dynamicMats = useMemo(() => {
    const seamMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const waveBeamMat = new THREE.MeshBasicMaterial({
      color: '#a7f3d0',
      transparent: true,
      opacity: 0.9,
    });
    const waveSparkMat = new THREE.MeshBasicMaterial({ color: '#67e8f9' });
    const finishLintelRune = new THREE.MeshStandardMaterial({
      color: '#67e8f9',
      emissive: '#22d3ee',
      emissiveIntensity: 0.78,
      roughness: 0.25,
      metalness: 0.18,
    });
    const finishRingMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    const finishSparkMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const finishP1GemMat = new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: '#ca8a04',
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.35,
    });
    const finishP2GemMat = finishP1GemMat.clone();

    return {
      seamMat,
      waveBeamMat,
      waveSparkMat,
      finishLintelRune,
      finishRingMat,
      finishSparkMat,
      finishP1GemMat,
      finishP2GemMat,
    };
  }, []);

  const finishSparks = useMemo<readonly SparkSeed[]>(() => {
    return Array.from({ length: FINISH_SPARK_COUNT }, (_, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      const spreadAngle = ((i / FINISH_SPARK_COUNT) * Math.PI * 2);
      return {
        originX: side * (totalArenaWidth * 0.22 + (i % 4) * 0.6),
        originY: i < 12 ? 6.6 : 1.1,
        vx: Math.cos(spreadAngle) * (1.8 + (i % 5) * 0.55),
        vy: 3.6 + (i % 6) * 0.85,
        vz: Math.sin(spreadAngle) * (1.6 + (i % 4) * 0.5),
        scale: 0.16 + (i % 3) * 0.05,
        isGold: i % 2 === 0,
      };
    });
  }, [totalArenaWidth]);

  useEffect(() => {
    p1PathwayRef.current = createLanePathwayState('player1', track);
    p2PathwayRef.current = createLanePathwayState('player2', track);
  }, [track]);

  useEffect(() => {
    return () => {
      Object.values(dynamicMats).forEach((mat) => mat.dispose());
    };
  }, [dynamicMats]);

  useLayoutEffect(() => {
    if (dashRef.current) {
      let idx = 0;
      for (const z of dashPositionsZ) {
        dummy.position.set(p1X, 0.014, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        dashRef.current.setMatrixAt(idx++, dummy.matrix);

        dummy.position.set(p2X, 0.014, z);
        dummy.updateMatrix();
        dashRef.current.setMatrixAt(idx++, dummy.matrix);
      }
      dashRef.current.instanceMatrix.needsUpdate = true;
    }

    if (frostedTileRef.current) {
      let tileIdx = 0;
      for (const z of tilePositionsZ) {
        for (const laneX of [p1X, p2X]) {
          dummy.position.set(laneX, 0.005, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          frostedTileRef.current.setMatrixAt(tileIdx++, dummy.matrix);
        }
      }
      frostedTileRef.current.instanceMatrix.needsUpdate = true;
    }

    if (p1SeamRef.current && p2SeamRef.current) {
      tilePositionsZ.forEach((z, idx) => {
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);

        dummy.position.set(p1X, 0.008, z + 1.3);
        dummy.updateMatrix();
        p1SeamRef.current!.setMatrixAt(idx, dummy.matrix);
        p1SeamRef.current!.setColorAt(idx, SEAM_IDLE_COLOR);

        dummy.position.set(p2X, 0.008, z + 1.3);
        dummy.updateMatrix();
        p2SeamRef.current!.setMatrixAt(idx, dummy.matrix);
        p2SeamRef.current!.setColorAt(idx, SEAM_IDLE_COLOR);
      });
      p1SeamRef.current.instanceMatrix.needsUpdate = true;
      p2SeamRef.current.instanceMatrix.needsUpdate = true;
      if (p1SeamRef.current.instanceColor) p1SeamRef.current.instanceColor.needsUpdate = true;
      if (p2SeamRef.current.instanceColor) p2SeamRef.current.instanceColor.needsUpdate = true;
    }

    if (archStrutRef.current && archKeelRef.current) {
      archPositionsZ.forEach((z, idx) => {
        dummy.position.set(0, -0.94, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        archStrutRef.current!.setMatrixAt(idx, dummy.matrix);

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
        dummy.rotation.set(0, 0, 0);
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
          dummy.rotation.set(0, 0, 0);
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

    if (finishSparkRef.current) {
      const goldColor = new THREE.Color('#fde047');
      const cyanColor = new THREE.Color('#67e8f9');
      finishSparks.forEach((sp, idx) => {
        finishSparkRef.current!.setColorAt(idx, sp.isGold ? goldColor : cyanColor);
      });
      if (finishSparkRef.current.instanceColor) {
        finishSparkRef.current.instanceColor.needsUpdate = true;
      }
    }
  }, [
    archPositionsZ,
    dashPositionsZ,
    dummy,
    finishSparks,
    medianRuneZ,
    p1X,
    p2X,
    tilePositionsZ,
    totalArenaWidth,
    track.finishZ,
  ]);

  useFrame((state, delta) => {
    const render = matchStore.renderRef.current;
    const t = state.clock.elapsedTime;
    const clampedDt = Math.min(delta, 0.05);

    // 1. Update independent Player 1 & Player 2 pathway waves
    p1PathwayRef.current = stepLanePathwayState(
      p1PathwayRef.current,
      render.players.player1.checkpointStatuses,
      clampedDt,
      t,
    );
    p2PathwayRef.current = stepLanePathwayState(
      p2PathwayRef.current,
      render.players.player2.checkpointStatuses,
      clampedDt,
      t,
    );

    const updateLaneVisuals = (
      laneState: LanePathwayState,
      laneX: number,
      seamMesh: THREE.InstancedMesh | null,
      waveBeam: THREE.Mesh | null,
      waveSparks: THREE.InstancedMesh | null,
    ) => {
      if (seamMesh) {
        for (let idx = 0; idx < tilePositionsZ.length; idx++) {
          const seamZ = tilePositionsZ[idx] + 1.3;
          const glow = evaluatePathwayGlowAtZ(laneState, seamZ);
          if (glow <= 0.01) {
            tempColor.copy(SEAM_IDLE_COLOR);
          } else if (glow <= 0.65) {
            tempColor.lerpColors(SEAM_IDLE_COLOR, SEAM_ACTIVE_COLOR, glow / 0.65);
          } else {
            tempColor.lerpColors(SEAM_ACTIVE_COLOR, SEAM_PEAK_COLOR, (glow - 0.65) / 0.35);
          }
          seamMesh.setColorAt(idx, tempColor);
        }
        if (seamMesh.instanceColor) {
          seamMesh.instanceColor.needsUpdate = true;
        }
      }

      // Find newest actively traveling pathway wave on this lane
      let activeWaveSeg = null;
      for (let s = laneState.segments.length - 1; s >= 0; s--) {
        const seg = laneState.segments[s];
        if (seg.activated && seg.waveProgress > 0 && seg.waveProgress < 1) {
          activeWaveSeg = seg;
          break;
        }
      }

      if (waveBeam) {
        waveBeam.visible = activeWaveSeg !== null;
        if (activeWaveSeg) {
          waveBeam.position.set(laneX, 0.055, activeWaveSeg.waveHeadZ);
        }
      }

      if (waveSparks) {
        waveSparks.visible = activeWaveSeg !== null;
        if (activeWaveSeg) {
          const fade = Math.sin(activeWaveSeg.waveProgress * Math.PI);
          for (let i = 0; i < WAVE_SPARK_COUNT; i++) {
            const frac = i / WAVE_SPARK_COUNT;
            const offsetX = ((i % 3) - 1) * (laneWidth * 0.34);
            const hopY = 0.25 + ((t * 3.8 + frac * 4) % 1) * 1.15;
            const trailZ = activeWaveSeg.waveHeadZ + (i % 2) * 1.15;
            const s = 0.11 * Math.max(0.2, fade);
            dummy.position.set(laneX + offsetX, hopY, trailZ);
            dummy.rotation.set(t * 4, t * 3 + i, 0);
            dummy.scale.set(s, s, s);
            dummy.updateMatrix();
            waveSparks.setMatrixAt(i, dummy.matrix);
          }
          waveSparks.instanceMatrix.needsUpdate = true;
        }
      }
    };

    updateLaneVisuals(
      p1PathwayRef.current,
      p1X,
      p1SeamRef.current,
      p1WaveBeamRef.current,
      p1WaveSparkRef.current,
    );
    updateLaneVisuals(
      p2PathwayRef.current,
      p2X,
      p2SeamRef.current,
      p2WaveBeamRef.current,
      p2WaveSparkRef.current,
    );

    // 2. Finish Citadel animation (runs smoothly on R3F clock even while match timer freezes)
    finishAnimRef.current = stepFinishCelebrationState(
      finishAnimRef.current,
      {
        matchStatus: render.status,
        winnerId: render.winnerId,
        player1Status: render.players.player1.status,
        player2Status: render.players.player2.status,
      },
      clampedDt,
    );

    const finAnim = finishAnimRef.current;
    const p1WonOrFinished = finAnim.player1Finished || finAnim.winnerId === 'player1';
    const p2WonOrFinished = finAnim.player2Finished || finAnim.winnerId === 'player2';

    if (leftCitadelGemRef.current) {
      leftCitadelGemRef.current.rotation.y += clampedDt * (p1WonOrFinished ? 3.8 : 0.7);
      const scale = p1WonOrFinished ? 1.25 + Math.sin(t * 5.2) * 0.1 : 1;
      leftCitadelGemRef.current.scale.set(scale, scale, scale);
      dynamicMats.finishP1GemMat.emissiveIntensity = p1WonOrFinished ? 1.25 : 0.45;
    }

    if (rightCitadelGemRef.current) {
      rightCitadelGemRef.current.rotation.y -= clampedDt * (p2WonOrFinished ? 3.8 : 0.7);
      const scale = p2WonOrFinished ? 1.25 + Math.sin(t * 5.2) * 0.1 : 1;
      rightCitadelGemRef.current.scale.set(scale, scale, scale);
      dynamicMats.finishP2GemMat.emissiveIntensity = p2WonOrFinished ? 1.25 : 0.45;
    }

    if (portalHaloRef.current) {
      portalHaloRef.current.rotation.z += clampedDt * (finAnim.celebrationActive ? 2.4 : 0.42);
      const haloScale = finAnim.celebrationActive ? 1.08 + Math.sin(t * 4.5) * 0.04 : 1.0;
      portalHaloRef.current.scale.set(haloScale, haloScale, 1);
    }

    dynamicMats.finishLintelRune.emissiveIntensity = finAnim.celebrationActive
      ? 1.1 + 0.5 * Math.sin(t * 6.0)
      : 0.78;
    dynamicMats.finishLintelRune.color.set(finAnim.celebrationActive ? '#fde047' : '#67e8f9');
    dynamicMats.finishLintelRune.emissive.set(finAnim.celebrationActive ? '#f59e0b' : '#22d3ee');

    if (finishRingRef.current) {
      const showRing = finAnim.celebrationActive && finAnim.celebrationProgress < 0.75;
      finishRingRef.current.visible = showRing;
      if (showRing) {
        const ringT = finAnim.celebrationProgress / 0.75;
        const focusX = finAnim.winnerId === 'player2' ? p2X : p1X;
        const ringScale = 0.8 + ringT * 5.8;
        finishRingRef.current.position.set(focusX, 0.04, track.finishZ);
        finishRingRef.current.scale.set(ringScale, ringScale, 1);
        dynamicMats.finishRingMat.opacity = Math.max(0, 0.85 * (1 - ringT));
      }
    }

    if (finishSparkRef.current) {
      const showSparks = finAnim.celebrationActive && finAnim.celebrationProgress < 1;
      finishSparkRef.current.visible = showSparks;
      if (showSparks) {
        const p = finAnim.celebrationProgress;
        const elapsed = finAnim.celebrationElapsedSeconds;
        const fade = Math.max(0, 1 - Math.pow(p, 1.8));
        finishSparks.forEach((sp, idx) => {
          const px = sp.originX + sp.vx * elapsed;
          const py = Math.max(0.2, sp.originY + sp.vy * elapsed - 2.6 * elapsed * elapsed);
          const pz = track.finishZ + sp.vz * elapsed;
          const s = sp.scale * fade * 1.25;
          dummy.position.set(px, py, pz);
          dummy.rotation.set(elapsed * 4 + idx, elapsed * 5, 0);
          dummy.scale.set(s, s, s);
          dummy.updateMatrix();
          finishSparkRef.current!.setMatrixAt(idx, dummy.matrix);
        });
        finishSparkRef.current.instanceMatrix.needsUpdate = true;
      }
    }
  });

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

      {/* Frosted Sky-Stone Tile Inlays & Per-Lane Luminous Cyan Square Grid Seams */}
      <instancedMesh
        ref={frostedTileRef}
        args={[undefined, undefined, tilePositionsZ.length * 2]}
        material={WORLD_MATERIALS.deckTileInlay}
      >
        <boxGeometry args={[laneWidth - 0.54, 0.008, 2.28]} />
      </instancedMesh>
      <instancedMesh
        ref={p1SeamRef}
        args={[undefined, undefined, tilePositionsZ.length]}
        material={dynamicMats.seamMat}
      >
        <boxGeometry args={[laneWidth - 0.38, 0.012, 0.08]} />
      </instancedMesh>
      <instancedMesh
        ref={p2SeamRef}
        args={[undefined, undefined, tilePositionsZ.length]}
        material={dynamicMats.seamMat}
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

      {/* Traveling Pathway Energy Pulse Bars & Activation Sparks (per player, hidden when idle) */}
      <mesh
        ref={p1WaveBeamRef}
        visible={false}
        position={[p1X, 0.055, track.startZ]}
        material={dynamicMats.waveBeamMat}
      >
        <boxGeometry args={[laneWidth - 0.16, 0.08, 0.85]} />
      </mesh>
      <mesh
        ref={p2WaveBeamRef}
        visible={false}
        position={[p2X, 0.055, track.startZ]}
        material={dynamicMats.waveBeamMat}
      >
        <boxGeometry args={[laneWidth - 0.16, 0.08, 0.85]} />
      </mesh>
      <instancedMesh
        ref={p1WaveSparkRef}
        visible={false}
        args={[undefined, undefined, WAVE_SPARK_COUNT]}
        material={dynamicMats.waveSparkMat}
      >
        <octahedronGeometry args={[1, 0]} />
      </instancedMesh>
      <instancedMesh
        ref={p2WaveSparkRef}
        visible={false}
        args={[undefined, undefined, WAVE_SPARK_COUNT]}
        material={dynamicMats.waveSparkMat}
      >
        <octahedronGeometry args={[1, 0]} />
      </instancedMesh>

      {/* Outer Sky-Bridge Stone Parapet Curbs + Metallic Trim Cap */}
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
          <mesh
            position={[side * 0.1, 0.34, 0]}
            material={WORLD_MATERIALS.metalTrim}
          >
            <boxGeometry args={[0.36, 0.06, trackLength]} />
          </mesh>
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

      {/* Viaduct Underside Stone Ribs & Keels */}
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
              <mesh position={[0, 3.55, 0]} material={WORLD_MATERIALS.stoneLight}>
                <boxGeometry args={[0.68, 5.5, 0.68]} />
              </mesh>
              <mesh
                position={[0, 3.55, 0.36]}
                material={WORLD_MATERIALS.cyanSeamBright}
              >
                <boxGeometry args={[0.14, 4.8, 0.04]} />
              </mesh>
              <mesh position={[0, 6.46, 0]} material={WORLD_MATERIALS.stoneMid}>
                <boxGeometry args={[0.95, 0.38, 0.95]} />
              </mesh>
            </group>
          );
        })}
        <mesh position={[0, 6.14, 0]} material={WORLD_MATERIALS.stoneLight}>
          <boxGeometry args={[totalArenaWidth + 0.35, 0.62, 0.72]} />
        </mesh>
        <mesh position={[0, 6.72, 0]} material={WORLD_MATERIALS.stoneDeep}>
          <boxGeometry args={[3.4, 0.52, 0.72]} />
        </mesh>
        <mesh position={[-0.78, 6.72, 0.38]} material={WORLD_MATERIALS.gateLocked}>
          <boxGeometry args={[0.42, 0.28, 0.08]} />
        </mesh>
        <mesh position={[0, 6.72, 0.38]} material={WORLD_MATERIALS.hurdleAmber}>
          <boxGeometry args={[0.42, 0.28, 0.08]} />
        </mesh>
        <mesh position={[0.78, 6.72, 0.38]} material={WORLD_MATERIALS.gateUnlocked}>
          <boxGeometry args={[0.42, 0.28, 0.08]} />
        </mesh>
      </group>

      {/* Finish Line Checkered Pad & Grand Sky Citadel Portal */}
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
          const isLeft = side < 0;
          return (
            <group key={side} position={[fx, 0, 0]}>
              {/* Monumental stepped temple stone plinth */}
              <mesh position={[0, 0.65, 0]} material={WORLD_MATERIALS.stoneDark}>
                <boxGeometry args={[1.55, 1.3, 1.55]} />
              </mesh>
              <mesh position={[side * 0.72, 1.1, 0]} material={WORLD_MATERIALS.metalTrim}>
                <boxGeometry args={[0.42, 2.2, 1.2]} />
              </mesh>
              {/* Main sky-stone pier + metallic alloy core rib */}
              <mesh position={[0, 3.85, 0]} material={WORLD_MATERIALS.stoneLight}>
                <boxGeometry args={[1.15, 5.4, 1.15]} />
              </mesh>
              <mesh position={[side * 0.56, 4.1, 0]} material={WORLD_MATERIALS.metalBright}>
                <boxGeometry args={[0.24, 4.8, 0.85]} />
              </mesh>
              {/* Outer winged obelisk spire */}
              <mesh position={[side * 1.1, 5.2, 0]} material={WORLD_MATERIALS.stoneMid}>
                <boxGeometry args={[0.58, 4.2, 0.78]} />
              </mesh>
              <mesh position={[side * 1.1, 7.65, 0]} material={WORLD_MATERIALS.finishGold}>
                <coneGeometry args={[0.44, 0.9, 4]} />
              </mesh>
              <mesh
                position={[0, 3.8, 0.59]}
                material={
                  isLeft ? WORLD_MATERIALS.lane1Border : WORLD_MATERIALS.lane2Border
                }
              >
                <boxGeometry args={[0.26, 4.5, 0.06]} />
              </mesh>
              <mesh position={[0, 6.72, 0]} material={WORLD_MATERIALS.stoneMid}>
                <boxGeometry args={[1.48, 0.58, 1.48]} />
              </mesh>
              <mesh
                ref={isLeft ? leftCitadelGemRef : rightCitadelGemRef}
                position={[0, 7.72, 0]}
                material={isLeft ? dynamicMats.finishP1GemMat : dynamicMats.finishP2GemMat}
              >
                <octahedronGeometry args={[0.64, 0]} />
              </mesh>
            </group>
          );
        })}
        {/* Grand Sky Citadel Crown Lintel & Futuristic Finish Portal */}
        <mesh position={[0, 6.25, 0]} material={WORLD_MATERIALS.stoneLight}>
          <boxGeometry args={[totalArenaWidth + 1.1, 1.1, 1.05]} />
        </mesh>
        <mesh position={[0, 6.95, 0]} material={WORLD_MATERIALS.metalTrim}>
          <boxGeometry args={[totalArenaWidth - 0.8, 0.36, 1.14]} />
        </mesh>
        <mesh position={[0, 7.25, 0]} material={WORLD_MATERIALS.finishGold}>
          <boxGeometry args={[totalArenaWidth - 3.0, 0.2, 1.18]} />
        </mesh>
        {/* Center Citadel Arch Crown & Rotating Holographic Halo */}
        <mesh position={[0, 7.82, 0]} material={WORLD_MATERIALS.stoneDeep}>
          <boxGeometry args={[4.4, 0.95, 0.9]} />
        </mesh>
        <mesh position={[0, 8.42, 0]} material={WORLD_MATERIALS.finishGold}>
          <boxGeometry args={[3.2, 0.24, 0.96]} />
        </mesh>
        <mesh
          ref={portalHaloRef}
          position={[0, 7.75, 0.52]}
          material={dynamicMats.finishLintelRune}
        >
          <torusGeometry args={[1.65, 0.09, 6, 16]} />
        </mesh>
        <mesh position={[0, 6.25, 0.56]} material={WORLD_MATERIALS.stoneDeep}>
          <boxGeometry args={[7.2, 0.72, 0.14]} />
        </mesh>
        <mesh position={[0, 6.25, 0.64]} material={dynamicMats.finishLintelRune}>
          <boxGeometry args={[5.4, 0.22, 0.06]} />
        </mesh>
      </group>

      {/* Finish Celebration Shockwave Ring & Victory Sparks (world space anchored) */}
      <mesh
        ref={finishRingRef}
        visible={false}
        position={[0, 0.04, track.finishZ]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={dynamicMats.finishRingMat}
      >
        <ringGeometry args={[0.72, 1.05, 24]} />
      </mesh>
      <instancedMesh
        ref={finishSparkRef}
        visible={false}
        args={[undefined, undefined, FINISH_SPARK_COUNT]}
        material={dynamicMats.finishSparkMat}
      >
        <octahedronGeometry args={[1, 0]} />
      </instancedMesh>

      {/* Obstacles along both lanes */}
      <TrackObstacles key={obstacleLayoutKey} track={track} />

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
