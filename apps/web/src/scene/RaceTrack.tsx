import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  evaluateCourseFrame,
  resolvePlatformTopYAtZ,
} from '@dsa-arena/shared';
import type { TrackConfig, TrackPlatform } from '@dsa-arena/shared';
import { getActiveRaceRenderSnapshot } from '../bridge/raceSessionSource';
import { CheckpointGate } from './CheckpointGate';
import { TrackObstacles } from './TrackObstacles';
import { buildMergedCurvedRibbonGeometry } from './curvedTrackGeometry';
import type { CurvedRibbonSpan } from './curvedTrackGeometry';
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

const SEAM_IDLE_COLOR = new THREE.Color('#38bdf8');
const SEAM_ACTIVE_COLOR = new THREE.Color('#67e8f9');
const SEAM_PEAK_COLOR = new THREE.Color('#a7f3d0');
const FINISH_SPARK_COUNT = 28;
const WAVE_SPARK_COUNT = 6;
const EULER_YXZ = new THREE.Euler(0, 0, 0, 'YXZ');

interface SparkSeed {
  readonly originX: number;
  readonly originY: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly scale: number;
  readonly isGold: boolean;
}

interface PlacedTrackMarker {
  readonly arcZ: number;
  readonly topY: number;
}

function getResolvedPlatforms(track: TrackConfig): readonly TrackPlatform[] {
  if (track.platforms.length > 0) {
    return track.platforms;
  }
  return [
    {
      id: 'plat-fallback',
      segmentIndex: 0,
      startZ: track.startZ,
      endZ: track.finishZ - 12,
      topY: 0,
      style: 'ANCHOR_ISLAND',
      hasGapBefore: false,
      hasGapAfter: false,
    },
  ];
}

/**
 * Curved floating-island & sky-bridge racing viaduct:
 * Extrudes every `TrackPlatform` along `track.curve` with exact open-sky gaps,
 * per-lane glowing cyan square-tile grids, grass island aprons & rocky undersides,
 * curved obstacles, and Finish Citadel celebrations.
 */
export function RaceTrack({ track }: RaceTrackProps) {
  const p1X = track.laneCenters.player1;
  const p2X = track.laneCenters.player2;
  const laneWidth = track.laneHalfWidth * 2;
  const totalArenaWidth = Math.abs(p2X - p1X) + laneWidth + 3.4;
  const borderWidth = 0.24;

  const platforms = useMemo(() => getResolvedPlatforms(track), [track]);
  const clockArenas = useMemo(
    () =>
      platforms.filter(
        (plat) => plat.shape === 'CIRCLE' || plat.style === 'CLOCK_ARENA',
      ),
    [platforms],
  );

  // Extend first and final visual deck aprons smoothly behind start and past finish
  const visualPlatforms = useMemo(() => {
    const sorted = [...platforms].sort((a, b) => b.startZ - a.startZ);
    return sorted
      .map((plat, idx) => {
        const startPad = idx === 0 ? 12 : 0;
        const endPad = idx === sorted.length - 1 ? 4 : 0;
        return {
          ...plat,
          startZ: plat.startZ + startPad,
          endZ: plat.endZ - endPad,
        };
      })
      .filter((plat) => plat.shape !== 'CIRCLE' && plat.style !== 'CLOCK_ARENA');
  }, [platforms]);

  // Merged curved geometries across all platforms (cuts draw calls dramatically on laptops)
  const deckGeometries = useMemo(() => {
    const spineDark: CurvedRibbonSpan[] = [];
    const spineMid: CurvedRibbonSpan[] = [];
    const deckP1: CurvedRibbonSpan[] = [];
    const deckP2: CurvedRibbonSpan[] = [];
    const borderP1: CurvedRibbonSpan[] = [];
    const borderP2: CurvedRibbonSpan[] = [];
    const grassWings: CurvedRibbonSpan[] = [];
    const stoneCurbMain: CurvedRibbonSpan[] = [];
    const stoneCurbLip: CurvedRibbonSpan[] = [];
    const metalTrim: CurvedRibbonSpan[] = [];
    const medianLower: CurvedRibbonSpan[] = [];
    const medianUpper: CurvedRibbonSpan[] = [];
    const gridSeams: CurvedRibbonSpan[] = [];

    for (const plat of visualPlatforms) {
      const platHalf = plat.halfWidth ?? track.laneHalfWidth;
      const isNarrow = platHalf < track.laneHalfWidth - 0.04;
      const laneEdgeLeft = p1X - platHalf;
      const laneEdgeRight = p2X + platHalf;
      const outerWingPad = isNarrow ? 0.62 : 1.05;
      const outerLeft = laneEdgeLeft - outerWingPad;
      const outerRight = laneEdgeRight + outerWingPad;
      const topY = plat.topY;

      spineDark.push({
        startZ: plat.startZ,
        endZ: plat.endZ,
        leftOffset: outerLeft - 0.15,
        rightOffset: outerRight + 0.15,
        topY: topY - 0.08,
        bottomY: topY - 0.62,
      });
      spineMid.push({
        startZ: plat.startZ,
        endZ: plat.endZ,
        leftOffset: outerLeft,
        rightOffset: outerRight,
        topY: topY - 0.02,
        bottomY: topY - 0.26,
      });

      deckP1.push({
        startZ: plat.startZ,
        endZ: plat.endZ,
        leftOffset: laneEdgeLeft - 0.28,
        rightOffset: p1X + platHalf + 0.28,
        topY,
        bottomY: topY - 0.08,
      });
      deckP2.push({
        startZ: plat.startZ,
        endZ: plat.endZ,
        leftOffset: p2X - platHalf - 0.28,
        rightOffset: laneEdgeRight + 0.28,
        topY,
        bottomY: topY - 0.08,
      });

      for (const bx of [laneEdgeLeft - borderWidth / 2, p1X + platHalf + borderWidth / 2]) {
        borderP1.push({
          startZ: plat.startZ,
          endZ: plat.endZ,
          leftOffset: bx - borderWidth / 2,
          rightOffset: bx + borderWidth / 2,
          topY: topY + 0.03,
          bottomY: topY - 0.01,
        });
      }
      for (const bx of [p2X - platHalf - borderWidth / 2, laneEdgeRight + borderWidth / 2]) {
        borderP2.push({
          startZ: plat.startZ,
          endZ: plat.endZ,
          leftOffset: bx - borderWidth / 2,
          rightOffset: bx + borderWidth / 2,
          topY: topY + 0.03,
          bottomY: topY - 0.01,
        });
      }

      // Grassy floating-island deck shoulders on anchor/grass island sections
      if (plat.style === 'FLOATING_ISLAND') {
        for (const [gL, gR] of [
          [outerLeft - 1.35, outerLeft - 0.1],
          [outerRight + 0.1, outerRight + 1.35],
        ]) {
          grassWings.push({
            startZ: plat.startZ,
            endZ: plat.endZ,
            leftOffset: gL,
            rightOffset: gR,
            topY: topY - 0.04,
            bottomY: topY - 0.56,
          });
        }
      }

      // Parapet curbs hugging outer edges
      const parapetHalf = isNarrow ? 0.26 : 0.36;
      for (const side of [-1, 1] as const) {
        const cx = side < 0 ? laneEdgeLeft - outerWingPad * 0.62 : laneEdgeRight + outerWingPad * 0.62;
        stoneCurbMain.push({
          startZ: plat.startZ,
          endZ: plat.endZ,
          leftOffset: cx - parapetHalf,
          rightOffset: cx + parapetHalf,
          topY: topY + 0.32,
          bottomY: topY - 0.04,
        });
        stoneCurbLip.push({
          startZ: plat.startZ,
          endZ: plat.endZ,
          leftOffset: cx - side * 0.24 - 0.1,
          rightOffset: cx - side * 0.24 + 0.1,
          topY: topY + 0.4,
          bottomY: topY + 0.28,
        });
        metalTrim.push({
          startZ: plat.startZ,
          endZ: plat.endZ,
          leftOffset: cx + side * 0.08 - 0.15,
          rightOffset: cx + side * 0.08 + 0.15,
          topY: topY + 0.37,
          bottomY: topY + 0.3,
        });
      }

      // Sleek stone center median
      medianLower.push({
        startZ: plat.startZ,
        endZ: plat.endZ,
        leftOffset: -0.78,
        rightOffset: 0.78,
        topY: topY + 0.13,
        bottomY: topY - 0.15,
      });
      medianUpper.push({
        startZ: plat.startZ,
        endZ: plat.endZ,
        leftOffset: -0.58,
        rightOffset: 0.58,
        topY: topY + 0.16,
        bottomY: topY + 0.08,
      });

      // Longitudinal cyan square-tile grid borders along both lanes
      const seamStep = platHalf * 0.52;
      for (const sx of [
        p1X - seamStep,
        p1X + seamStep,
        p2X - seamStep,
        p2X + seamStep,
      ]) {
        gridSeams.push({
          startZ: plat.startZ,
          endZ: plat.endZ,
          leftOffset: sx - 0.032,
          rightOffset: sx + 0.032,
          topY: topY + 0.015,
          bottomY: topY + 0.002,
        });
      }
    }

    return {
      spineDark: buildMergedCurvedRibbonGeometry(track, spineDark),
      spineMid: buildMergedCurvedRibbonGeometry(track, spineMid),
      deckP1: buildMergedCurvedRibbonGeometry(track, deckP1),
      deckP2: buildMergedCurvedRibbonGeometry(track, deckP2),
      borderP1: buildMergedCurvedRibbonGeometry(track, borderP1),
      borderP2: buildMergedCurvedRibbonGeometry(track, borderP2),
      grassWings: buildMergedCurvedRibbonGeometry(track, grassWings),
      stoneCurbMain: buildMergedCurvedRibbonGeometry(track, stoneCurbMain),
      stoneCurbLip: buildMergedCurvedRibbonGeometry(track, stoneCurbLip),
      metalTrim: buildMergedCurvedRibbonGeometry(track, metalTrim),
      medianLower: buildMergedCurvedRibbonGeometry(track, medianLower),
      medianUpper: buildMergedCurvedRibbonGeometry(track, medianUpper),
      gridSeams: buildMergedCurvedRibbonGeometry(track, gridSeams),
    };
  }, [p1X, p2X, track, visualPlatforms]);

  useEffect(() => {
    return () => {
      Object.values(deckGeometries).forEach((geo) => geo.dispose());
    };
  }, [deckGeometries]);

  const {
    tileMarkers,
    dashMarkers,
    medianRuneMarkers,
    archMarkers,
    gapLipMarkers,
    rockAnchorMarkers,
  } = useMemo(() => {
    const tiles: PlacedTrackMarker[] = [];
    const dashes: PlacedTrackMarker[] = [];
    const runes: PlacedTrackMarker[] = [];
    const arches: PlacedTrackMarker[] = [];
    const gapLips: PlacedTrackMarker[] = [];
    const rockAnchors: PlacedTrackMarker[] = [];

    for (const plat of visualPlatforms) {
      for (let z = plat.startZ - 1.3; z >= plat.endZ + 0.9; z -= 2.6) {
        tiles.push({ arcZ: z, topY: plat.topY });
      }
      for (let z = plat.startZ - 2; z >= plat.endZ + 1.5; z -= 4) {
        dashes.push({ arcZ: z, topY: plat.topY });
      }
      for (let z = plat.startZ - 3; z >= plat.endZ + 2; z -= 6.5) {
        runes.push({ arcZ: z, topY: plat.topY });
      }
      for (let z = plat.startZ - 4; z >= plat.endZ + 4; z -= 11) {
        arches.push({ arcZ: z, topY: plat.topY });
      }
      if (plat.hasGapAfter) {
        gapLips.push({ arcZ: plat.endZ + 0.28, topY: plat.topY });
      }
      if (plat.hasGapBefore) {
        gapLips.push({ arcZ: plat.startZ - 0.28, topY: plat.topY });
      }
      // Sculpted dark rocky undersides beneath curved bridge piers & floating island bases
      const midZ = (plat.startZ + plat.endZ) * 0.5;
      rockAnchors.push({ arcZ: midZ, topY: plat.topY });
      if (plat.startZ - plat.endZ > 36) {
        rockAnchors.push(
          { arcZ: plat.startZ - 12, topY: plat.topY },
          { arcZ: plat.endZ + 12, topY: plat.topY },
        );
      }
    }

    return {
      tileMarkers: tiles,
      dashMarkers: dashes,
      medianRuneMarkers: runes,
      archMarkers: arches,
      gapLipMarkers: gapLips,
      rockAnchorMarkers: rockAnchors,
    };
  }, [visualPlatforms]);

  const checkpointPads = useMemo(
    () => [
      { arcZ: track.startZ - 1, topY: resolvePlatformTopYAtZ(track, track.startZ), width: totalArenaWidth + 6.5, depth: 10 },
      ...track.checkpoints.map((cp) => ({
        arcZ: cp.z - 0.65,
        topY: resolvePlatformTopYAtZ(track, cp.z),
        width: totalArenaWidth + 5.8,
        depth: 7.4,
      })),
      { arcZ: track.finishZ - 2, topY: resolvePlatformTopYAtZ(track, track.finishZ), width: totalArenaWidth + 9.0, depth: 14 },
    ],
    [totalArenaWidth, track],
  );

  const startFrame = useMemo(
    () => evaluateCourseFrame(track, track.startZ, 0, resolvePlatformTopYAtZ(track, track.startZ)),
    [track],
  );
  const finishY = useMemo(() => resolvePlatformTopYAtZ(track, track.finishZ), [track]);
  const finishFrame = useMemo(
    () => evaluateCourseFrame(track, track.finishZ, 0, finishY),
    [finishY, track],
  );

  const obstacleLayoutKey = useMemo(() => getTrackRenderKey(track), [track]);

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
  const rockPodRef = useRef<THREE.InstancedMesh>(null);
  const medianRuneRef = useRef<THREE.InstancedMesh>(null);
  const gapLipRef = useRef<THREE.InstancedMesh>(null);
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
      const spreadAngle = (i / FINISH_SPARK_COUNT) * Math.PI * 2;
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
    const placeOnCurve = (
      arcZ: number,
      lateralX: number,
      deckOffsetY: number,
    ) => {
      const frame = evaluateCourseFrame(track, arcZ, lateralX, deckOffsetY);
      dummy.position.set(
        frame.worldPosition.x,
        frame.worldPosition.y,
        frame.worldPosition.z,
      );
      EULER_YXZ.set(frame.pitchRadians, frame.headingRadians, 0, 'YXZ');
      dummy.rotation.copy(EULER_YXZ);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
    };

    if (dashRef.current) {
      let idx = 0;
      for (const m of dashMarkers) {
        placeOnCurve(m.arcZ, p1X, m.topY + 0.015);
        dashRef.current.setMatrixAt(idx++, dummy.matrix);
        placeOnCurve(m.arcZ, p2X, m.topY + 0.015);
        dashRef.current.setMatrixAt(idx++, dummy.matrix);
      }
      dashRef.current.instanceMatrix.needsUpdate = true;
    }

    if (frostedTileRef.current) {
      let tileIdx = 0;
      for (const m of tileMarkers) {
        placeOnCurve(m.arcZ, p1X, m.topY + 0.006);
        frostedTileRef.current.setMatrixAt(tileIdx++, dummy.matrix);
        placeOnCurve(m.arcZ, p2X, m.topY + 0.006);
        frostedTileRef.current.setMatrixAt(tileIdx++, dummy.matrix);
      }
      frostedTileRef.current.instanceMatrix.needsUpdate = true;
    }

    if (p1SeamRef.current && p2SeamRef.current) {
      tileMarkers.forEach((m, idx) => {
        placeOnCurve(m.arcZ + 1.3, p1X, m.topY + 0.009);
        p1SeamRef.current!.setMatrixAt(idx, dummy.matrix);
        p1SeamRef.current!.setColorAt(idx, SEAM_IDLE_COLOR);

        placeOnCurve(m.arcZ + 1.3, p2X, m.topY + 0.009);
        p2SeamRef.current!.setMatrixAt(idx, dummy.matrix);
        p2SeamRef.current!.setColorAt(idx, SEAM_IDLE_COLOR);
      });
      p1SeamRef.current.instanceMatrix.needsUpdate = true;
      p2SeamRef.current.instanceMatrix.needsUpdate = true;
      if (p1SeamRef.current.instanceColor) p1SeamRef.current.instanceColor.needsUpdate = true;
      if (p2SeamRef.current.instanceColor) p2SeamRef.current.instanceColor.needsUpdate = true;
    }

    if (archStrutRef.current && archKeelRef.current) {
      archMarkers.forEach((m, idx) => {
        placeOnCurve(m.arcZ, 0, m.topY - 0.94);
        archStrutRef.current!.setMatrixAt(idx, dummy.matrix);
        placeOnCurve(m.arcZ, 0, m.topY - 1.75);
        archKeelRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      archStrutRef.current.instanceMatrix.needsUpdate = true;
      archKeelRef.current.instanceMatrix.needsUpdate = true;
    }

    if (rockPodRef.current) {
      rockAnchorMarkers.forEach((m, idx) => {
        const frame = evaluateCourseFrame(track, m.arcZ, 0, m.topY - 4.58);
        dummy.position.set(
          frame.worldPosition.x,
          frame.worldPosition.y,
          frame.worldPosition.z,
        );
        dummy.rotation.set(Math.PI, frame.headingRadians + idx * 0.65, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        rockPodRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      rockPodRef.current.instanceMatrix.needsUpdate = true;
    }

    if (medianRuneRef.current) {
      medianRuneMarkers.forEach((m, idx) => {
        placeOnCurve(m.arcZ, 0, m.topY + 0.165);
        medianRuneRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      medianRuneRef.current.instanceMatrix.needsUpdate = true;
    }

    if (gapLipRef.current) {
      let gIdx = 0;
      for (const m of gapLipMarkers) {
        placeOnCurve(m.arcZ, p1X, m.topY + 0.016);
        gapLipRef.current.setMatrixAt(gIdx++, dummy.matrix);
        placeOnCurve(m.arcZ, p2X, m.topY + 0.016);
        gapLipRef.current.setMatrixAt(gIdx++, dummy.matrix);
      }
      gapLipRef.current.instanceMatrix.needsUpdate = true;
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
          placeOnCurve(cz, cx, finishY + 0.016);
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
    archMarkers,
    dashMarkers,
    dummy,
    finishSparks,
    finishY,
    gapLipMarkers,
    medianRuneMarkers,
    p1X,
    p2X,
    rockAnchorMarkers,
    tileMarkers,
    totalArenaWidth,
    track,
  ]);

  useFrame((state, delta) => {
    const render = getActiveRaceRenderSnapshot();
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
        for (let idx = 0; idx < tileMarkers.length; idx++) {
          const seamZ = tileMarkers[idx].arcZ + 1.3;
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
          const topY = resolvePlatformTopYAtZ(track, activeWaveSeg.waveHeadZ);
          const waveFrame = evaluateCourseFrame(
            track,
            activeWaveSeg.waveHeadZ,
            laneX,
            topY + 0.055,
          );
          waveBeam.position.set(
            waveFrame.worldPosition.x,
            waveFrame.worldPosition.y,
            waveFrame.worldPosition.z,
          );
          waveBeam.rotation.set(waveFrame.pitchRadians, waveFrame.headingRadians, 0, 'YXZ');
        }
      }

      if (waveSparks) {
        waveSparks.visible = activeWaveSeg !== null;
        if (activeWaveSeg) {
          const fade = Math.sin(activeWaveSeg.waveProgress * Math.PI);
          const topY = resolvePlatformTopYAtZ(track, activeWaveSeg.waveHeadZ);
          for (let i = 0; i < WAVE_SPARK_COUNT; i++) {
            const frac = i / WAVE_SPARK_COUNT;
            const offsetX = ((i % 3) - 1) * (laneWidth * 0.34);
            const hopY = 0.25 + ((t * 3.8 + frac * 4) % 1) * 1.15;
            const trailZ = activeWaveSeg.waveHeadZ + (i % 2) * 1.15;
            const sf = evaluateCourseFrame(track, trailZ, laneX + offsetX, topY + hopY);
            const s = 0.11 * Math.max(0.2, fade);
            dummy.position.set(sf.worldPosition.x, sf.worldPosition.y, sf.worldPosition.z);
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

    // 2. Finish Citadel celebration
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
        const rf = evaluateCourseFrame(track, track.finishZ, focusX, finishY + 0.04);
        finishRingRef.current.position.set(
          rf.worldPosition.x,
          rf.worldPosition.y,
          rf.worldPosition.z,
        );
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
          const pz = sp.vz * elapsed;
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

  const finishColsCount = 2 * Math.floor((totalArenaWidth - 1.2) / 0.85);

  return (
    <group>
      {/* Merged Curved Viaduct Ribbons across all TrackPlatforms (open sky voids preserved at every gap) */}
      <mesh geometry={deckGeometries.spineDark} material={WORLD_MATERIALS.stoneDark} />
      <mesh geometry={deckGeometries.spineMid} material={WORLD_MATERIALS.stoneMid} />
      <mesh geometry={deckGeometries.deckP1} material={WORLD_MATERIALS.deckP1} />
      <mesh geometry={deckGeometries.deckP2} material={WORLD_MATERIALS.deckP2} />
      <mesh geometry={deckGeometries.borderP1} material={WORLD_MATERIALS.lane1Border} />
      <mesh geometry={deckGeometries.borderP2} material={WORLD_MATERIALS.lane2Border} />
      <mesh geometry={deckGeometries.grassWings} material={WORLD_MATERIALS.islandGrass} />
      <mesh geometry={deckGeometries.stoneCurbMain} material={WORLD_MATERIALS.stoneLight} />
      <mesh geometry={deckGeometries.stoneCurbLip} material={WORLD_MATERIALS.stoneMid} />
      <mesh geometry={deckGeometries.metalTrim} material={WORLD_MATERIALS.metalTrim} />
      <mesh geometry={deckGeometries.medianLower} material={WORLD_MATERIALS.stoneMid} />
      <mesh geometry={deckGeometries.medianUpper} material={WORLD_MATERIALS.stoneLight} />
      <mesh geometry={deckGeometries.gridSeams} material={WORLD_MATERIALS.cyanSeamSoft} />

      {/* Frosted Sky-Stone Tile Inlays & Per-Lane Luminous Cyan Square Grid Seams */}
      <instancedMesh
        ref={frostedTileRef}
        args={[undefined, undefined, tileMarkers.length * 2]}
        material={WORLD_MATERIALS.deckTileInlay}
      >
        <boxGeometry args={[laneWidth - 0.54, 0.008, 2.28]} />
      </instancedMesh>
      <instancedMesh
        ref={p1SeamRef}
        args={[undefined, undefined, tileMarkers.length]}
        material={dynamicMats.seamMat}
      >
        <boxGeometry args={[laneWidth - 0.38, 0.012, 0.08]} />
      </instancedMesh>
      <instancedMesh
        ref={p2SeamRef}
        args={[undefined, undefined, tileMarkers.length]}
        material={dynamicMats.seamMat}
      >
        <boxGeometry args={[laneWidth - 0.38, 0.012, 0.08]} />
      </instancedMesh>

      {/* Traveling Pathway Energy Pulse Bars & Activation Sparks */}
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

      {/* Median Runes, Lane Center Dashes, Gap Safety Threshold Lips & Bridge Underside Anchor Rocks */}
      <instancedMesh
        ref={medianRuneRef}
        args={[undefined, undefined, medianRuneMarkers.length]}
        material={WORLD_MATERIALS.cyanSeamBright}
      >
        <boxGeometry args={[0.26, 0.04, 1.4]} />
      </instancedMesh>
      <instancedMesh
        ref={dashRef}
        args={[undefined, undefined, dashMarkers.length * 2]}
        material={WORLD_MATERIALS.laneDash}
      >
        <boxGeometry args={[0.2, 0.016, 1.5]} />
      </instancedMesh>
      {gapLipMarkers.length > 0 ? (
        <instancedMesh
          ref={gapLipRef}
          args={[undefined, undefined, gapLipMarkers.length * 2]}
          material={WORLD_MATERIALS.hurdleAmber}
        >
          <boxGeometry args={[laneWidth - 0.25, 0.025, 0.45]} />
        </instancedMesh>
      ) : null}
      <instancedMesh
        ref={archStrutRef}
        args={[undefined, undefined, archMarkers.length]}
        material={WORLD_MATERIALS.stoneMid}
      >
        <boxGeometry args={[totalArenaWidth + 0.9, 0.72, 1.25]} />
      </instancedMesh>
      <instancedMesh
        ref={archKeelRef}
        args={[undefined, undefined, archMarkers.length]}
        material={WORLD_MATERIALS.stoneDark}
      >
        <boxGeometry args={[3.4, 1.25, 1.65]} />
      </instancedMesh>
      <instancedMesh
        ref={rockPodRef}
        args={[undefined, undefined, rockAnchorMarkers.length]}
        material={WORLD_MATERIALS.islandRockDeep}
      >
        <coneGeometry args={[5.4, 7.6, 6]} />
      </instancedMesh>

      {/* Checkpoint & Start/Finish Stepped Stone Terrace Platforms aligned along the curve */}
      {checkpointPads.map((pad, idx) => {
        const pf = evaluateCourseFrame(track, pad.arcZ, 0, pad.topY - 0.38);
        return (
          <mesh
            key={idx}
            position={[pf.worldPosition.x, pf.worldPosition.y, pf.worldPosition.z]}
            rotation={[pf.pitchRadians, pf.headingRadians, 0, 'YXZ']}
            material={WORLD_MATERIALS.stoneLight}
          >
            <boxGeometry args={[pad.width, 0.62, pad.depth]} />
          </mesh>
        );
      })}

      {/* Start Line Band & Ancient Stone Portal */}
      <group
        position={[
          startFrame.worldPosition.x,
          startFrame.worldPosition.y,
          startFrame.worldPosition.z,
        ]}
        rotation={[0, startFrame.headingRadians, 0]}
      >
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

      <group
        position={[
          finishFrame.worldPosition.x,
          finishFrame.worldPosition.y,
          finishFrame.worldPosition.z,
        ]}
        rotation={[0, finishFrame.headingRadians, 0]}
      >
        {[-1, 1].map((side) => {
          const fx = side * (totalArenaWidth / 2 - 0.12);
          const isLeft = side < 0;
          return (
            <group key={side} position={[fx, 0, 0]}>
              <mesh position={[0, 0.65, 0]} material={WORLD_MATERIALS.stoneDark}>
                <boxGeometry args={[1.55, 1.3, 1.55]} />
              </mesh>
              <mesh position={[side * 0.72, 1.1, 0]} material={WORLD_MATERIALS.metalTrim}>
                <boxGeometry args={[0.42, 2.2, 1.2]} />
              </mesh>
              <mesh position={[0, 3.85, 0]} material={WORLD_MATERIALS.stoneLight}>
                <boxGeometry args={[1.15, 5.4, 1.15]} />
              </mesh>
              <mesh position={[side * 0.56, 4.1, 0]} material={WORLD_MATERIALS.metalBright}>
                <boxGeometry args={[0.24, 4.8, 0.85]} />
              </mesh>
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
        <mesh position={[0, 6.25, 0]} material={WORLD_MATERIALS.stoneLight}>
          <boxGeometry args={[totalArenaWidth + 1.1, 1.1, 1.05]} />
        </mesh>
        <mesh position={[0, 6.95, 0]} material={WORLD_MATERIALS.metalTrim}>
          <boxGeometry args={[totalArenaWidth - 0.8, 0.36, 1.14]} />
        </mesh>
        <mesh position={[0, 7.25, 0]} material={WORLD_MATERIALS.finishGold}>
          <boxGeometry args={[totalArenaWidth - 3.0, 0.2, 1.18]} />
        </mesh>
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

        {/* Finish Celebration Victory Sparks (in finish portal frame) */}
        <instancedMesh
          ref={finishSparkRef}
          visible={false}
          args={[undefined, undefined, FINISH_SPARK_COUNT]}
          material={dynamicMats.finishSparkMat}
        >
          <octahedronGeometry args={[1, 0]} />
        </instancedMesh>
      </group>

      {/* Finish Celebration Shockwave Ring */}
      <mesh
        ref={finishRingRef}
        visible={false}
        position={[finishFrame.worldPosition.x, finishFrame.worldPosition.y + 0.04, finishFrame.worldPosition.z]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={dynamicMats.finishRingMat}
      >
        <ringGeometry args={[0.72, 1.05, 24]} />
      </mesh>

      {/* Giant Floating Circular Clock Arena Platform(s) inside broken-road gaps */}
      {clockArenas.map((arena) => {
        const radius = arena.circleRadius ?? 11.6;
        const centerZ = (arena.startZ + arena.endZ) * 0.5;
        const frame = evaluateCourseFrame(track, centerZ, 0, arena.topY);
        const rimX = Math.sqrt(Math.max(0, radius * radius - p1X * p1X));
        return (
          <group
            key={arena.id}
            position={[frame.worldPosition.x, frame.worldPosition.y, frame.worldPosition.z]}
            rotation={[frame.pitchRadians, frame.headingRadians, 0, 'YXZ']}
          >
            {/* Main circular slate clock face & beveled stone/cyan perimeter collar */}
            <mesh position={[0, -0.18, 0]} material={WORLD_MATERIALS.deckP1}>
              <cylinderGeometry args={[radius, radius * 0.99, 0.36, 36]} />
            </mesh>
            <mesh position={[0, -0.34, 0]} material={WORLD_MATERIALS.stoneLight}>
              <cylinderGeometry args={[radius + 0.36, radius + 0.16, 0.42, 36]} />
            </mesh>
            <mesh position={[0, -0.62, 0]} material={WORLD_MATERIALS.stoneDark}>
              <cylinderGeometry args={[radius + 0.18, radius * 0.84, 0.38, 36]} />
            </mesh>
            <mesh
              position={[0, -5.6, 0]}
              rotation={[Math.PI, 0.35, 0]}
              material={WORLD_MATERIALS.islandRockDeep}
            >
              <coneGeometry args={[radius * 0.82, 9.6, 10]} />
            </mesh>

            {/* Glowing cyan outer rim ring + danger crimson inner clock dial */}
            <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]} material={WORLD_MATERIALS.cyanSeamBright}>
              <ringGeometry args={[radius - 0.16, radius + 0.12, 40]} />
            </mesh>
            <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} material={WORLD_MATERIALS.deckTileInlay}>
              <ringGeometry args={[radius * 0.46, radius * 0.72, 36]} />
            </mesh>
            <mesh position={[0, 0.016, 0]} rotation={[-Math.PI / 2, 0, 0]} material={WORLD_MATERIALS.movingCrimson}>
              <ringGeometry args={[2.1, 2.38, 28]} />
            </mesh>

            {/* 12 Futuristic Clock-Face Hour Ticks */}
            {Array.from({ length: 12 }, (_, idx) => {
              const angle = (idx / 12) * Math.PI * 2;
              const dist = radius - 0.95;
              return (
                <mesh
                  key={idx}
                  position={[Math.sin(angle) * dist, 0.02, Math.cos(angle) * dist]}
                  rotation={[0, angle, 0]}
                  material={idx % 3 === 0 ? WORLD_MATERIALS.hurdleAmber : WORLD_MATERIALS.cyanSeamBright}
                >
                  <boxGeometry args={[idx % 3 === 0 ? 0.28 : 0.18, 0.024, idx % 3 === 0 ? 1.15 : 0.72]} />
                </mesh>
              );
            })}

            {/* Sapphire (P1) & Coral (P2) lane guide stripes & entry/exit warning jump edges */}
            {[
              { x: p1X, mat: WORLD_MATERIALS.lane1Border },
              { x: p2X, mat: WORLD_MATERIALS.lane2Border },
            ].map((lane, idx) => (
              <group key={idx}>
                <mesh position={[lane.x, 0.014, 0]} material={lane.mat}>
                  <boxGeometry args={[0.24, 0.02, rimX * 1.92]} />
                </mesh>
                <mesh position={[lane.x, 0.022, rimX - 0.28]} material={WORLD_MATERIALS.hurdleAmber}>
                  <boxGeometry args={[laneWidth - 0.35, 0.028, 0.45]} />
                </mesh>
                <mesh position={[lane.x, 0.022, -rimX + 0.28]} material={WORLD_MATERIALS.hurdleAmber}>
                  <boxGeometry args={[laneWidth - 0.35, 0.028, 0.45]} />
                </mesh>
              </group>
            ))}
          </group>
        );
      })}

      {/* Obstacles along both curved lanes */}
      <TrackObstacles key={obstacleLayoutKey} track={track} />

      {/* 5 Independent Checkpoint Gates aligned perpendicular to the curved road */}
      {track.checkpoints.map((checkpoint) => (
        <group key={checkpoint.index}>
          <CheckpointGate
            track={track}
            checkpoint={checkpoint}
            playerId="player1"
            laneCenterX={p1X}
            laneHalfWidth={track.laneHalfWidth}
          />
          <CheckpointGate
            track={track}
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
