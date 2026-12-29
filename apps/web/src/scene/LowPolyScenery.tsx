import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { evaluateCourseFrame, resolvePlatformTopYAtZ } from '@dsa-arena/shared';
import type { TrackConfig } from '@dsa-arena/shared';
import { getActiveRaceRenderSnapshot } from '../bridge/raceSessionSource';
import { WORLD_COLORS, WORLD_MATERIALS } from './worldMaterials';

export interface LowPolySceneryProps {
  readonly track: TrackConfig;
}

interface PeakSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly rotY: number;
}

interface CloudPuffSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly soft: boolean;
}

interface TreeSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly rotY: number;
  readonly tint: 'gold' | 'amber' | 'rust';
}

interface PropPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly rotY: number;
}

interface WaterfallSpec {
  readonly islandX: number;
  readonly topY: number;
  readonly fallDrop: number;
  readonly islandZ: number;
  readonly width: number;
  readonly facingRotY: number;
  readonly inwardX: number;
  readonly inwardZ: number;
}

interface SanctuaryWingSpec {
  readonly arcZ: number;
  readonly lateralX: number;
  readonly deckY: number;
  readonly topWidth: number;
  readonly topDepth: number;
  readonly underDepth: number;
  readonly ruinType: 'arch' | 'pillar' | 'none';
  readonly checkpointIndex: number | null;
}

interface FloatingIslandSpec {
  readonly arcZ: number;
  readonly lateralOffset: number;
  readonly worldPos: { readonly x: number; readonly y: number; readonly z: number };
  readonly headingRadians: number;
  readonly rx: number;
  readonly rz: number;
  readonly coneDepth: number;
  readonly ruinVariant: 'obelisk' | 'arch' | 'none';
  readonly hasWaterfall?: boolean;
  readonly waterfallSide?: number;
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Pure helper computing whether at least one racer has unlocked checkpoint `checkpointIndex`
 * so nearby sanctuary islands can react harmoniously without leaking puzzle info.
 */
export function isSanctuaryCheckpointActivated(
  p1Statuses: readonly string[],
  p2Statuses: readonly string[],
  checkpointIndex: number | null,
): boolean {
  if (checkpointIndex === null || checkpointIndex < 0) {
    return false;
  }
  return (
    p1Statuses[checkpointIndex] === 'UNLOCKED' ||
    p2Statuses[checkpointIndex] === 'UNLOCKED'
  );
}

/**
 * Subtle ambient floating sky motes drifting gently along the canyon breeze (1 draw call).
 */
function AmbientSkyMotes({ track }: { readonly track: TrackConfig }) {
  const { geo, mat, basePositions } = useMemo(() => {
    const rand = seeded(6029);
    const totalCourse = Math.max(40, Math.abs(track.finishZ - track.startZ));
    const count = Math.min(140, Math.max(64, Math.round(totalCourse * 0.19)));
    const positions = new Float32Array(count * 3);
    const base = new Float32Array(count * 3);
    const spanZ = totalCourse + 28;

    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const arcZ = track.startZ + 8 - rand() * spanZ;
      const lat = side * (11.5 + rand() * 24);
      const yOffset = 1.4 + rand() * 10.5;
      const frame = evaluateCourseFrame(track, arcZ, lat, yOffset);
      positions[i * 3] = frame.worldPosition.x;
      positions[i * 3 + 1] = frame.worldPosition.y;
      positions[i * 3 + 2] = frame.worldPosition.z;
      base[i * 3] = frame.worldPosition.x;
      base[i * 3 + 1] = frame.worldPosition.y;
      base[i * 3 + 2] = frame.worldPosition.z;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.PointsMaterial({
      color: '#d8f6ff',
      size: 0.44,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
    });

    return { geo: geometry, mat: material, basePositions: base };
  }, [track]);

  useEffect(() => {
    return () => {
      geo.dispose();
      mat.dispose();
    };
  }, [geo, mat]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const attr = geo.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const count = basePositions.length / 3;

    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      const phase = i * 0.73;
      arr[ix] = basePositions[ix] + Math.sin(t * 0.35 + phase) * 1.1;
      arr[ix + 1] = basePositions[ix + 1] + Math.sin(t * 0.68 + phase) * 0.55;
      arr[ix + 2] = basePositions[ix + 2] + Math.cos(t * 0.28 + phase) * 1.25;
    }
    attr.needsUpdate = true;
  });

  return <points geometry={geo} material={mat} />;
}

/**
 * Pastel sky-blue to lavender vertical gradient dome + zenith star motes.
 */
function SkyAtmosphere() {
  const skyAnchorRef = useRef<THREE.Group>(null);
  const skyRadius = 460;

  const skyGeo = useMemo(() => {
    const geo = new THREE.SphereGeometry(skyRadius, 28, 18);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const top = new THREE.Color(WORLD_COLORS.skyTop);
    const mid = new THREE.Color(WORLD_COLORS.skyMid);
    const horizon = new THREE.Color(WORLD_COLORS.skyHorizon);
    const nadir = new THREE.Color('#eeb8ed');
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const yNorm = THREE.MathUtils.clamp(pos.getY(i) / skyRadius, -1, 1);
      if (yNorm >= 0.32) {
        c.copy(top);
      } else if (yNorm >= 0.14) {
        c.lerpColors(mid, top, (yNorm - 0.14) / 0.18);
      } else if (yNorm >= 0.01) {
        c.lerpColors(horizon, mid, (yNorm - 0.01) / 0.13);
      } else {
        c.lerpColors(horizon, nadir, Math.min(1, -yNorm / 0.45));
      }
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }, []);

  const starGeo = useMemo(() => {
    const rand = seeded(4419);
    const count = 120;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = rand() * Math.PI * 2;
      const phi = 0.7 + rand() * 0.68;
      const r = 415;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);

  const skyMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    [],
  );

  const starMat = useMemo(
    () =>
      new THREE.PointsMaterial({
        color: '#f8fafc',
        size: 1.85,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.72,
        fog: false,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      skyGeo.dispose();
      starGeo.dispose();
      skyMat.dispose();
      starMat.dispose();
    };
  }, [skyGeo, skyMat, starGeo, starMat]);

  useFrame((state) => {
    if (skyAnchorRef.current) {
      skyAnchorRef.current.position.set(
        state.camera.position.x,
        0,
        state.camera.position.z,
      );
    }
  });

  return (
    <group ref={skyAnchorRef}>
      <mesh geometry={skyGeo} material={skyMat} renderOrder={-2} />
      <points geometry={starGeo} material={starMat} renderOrder={-1} />
    </group>
  );
}

/**
 * Three-layer periwinkle-blue & pastel lavender mountain skyline, sunken valley ruins,
 * and distant cloud shelves dynamically scaled around the full course bounds.
 */
function MountainRingAndAbyss({ track }: { readonly track: TrackConfig }) {
  const { nearPeaks, midPeaks, farPeaks, skySpires, abyssCloudShelves } = useMemo(() => {
    const rand = seeded(8821);
    const near: PeakSpec[] = [];
    const mid: PeakSpec[] = [];
    const far: PeakSpec[] = [];

    const startWorld = evaluateCourseFrame(track, track.startZ, 0, 0).centerPosition;
    const midWorld = evaluateCourseFrame(track, (track.startZ + track.finishZ) * 0.5, 0, 0).centerPosition;
    const finishWorld = evaluateCourseFrame(track, track.finishZ, 0, 0).centerPosition;
    const centerX = (startWorld.x + finishWorld.x) * 0.35 + midWorld.x * 0.3;
    const centerZ = (startWorld.z + finishWorld.z) * 0.5;
    const halfSpan = Math.max(
      95,
      Math.hypot(finishWorld.x - startWorld.x, finishWorld.z - startWorld.z) * 0.54,
    );
    const ringScale = halfSpan / 95;

    for (let i = 0; i < 28; i++) {
      const angle = (i / 28) * Math.PI * 2;
      const dist = halfSpan + 145 + rand() * 32;
      near.push({
        x: centerX + Math.cos(angle) * dist,
        y: -28 + (midWorld.y * 0.35),
        z: centerZ + Math.sin(angle) * dist,
        radius: (62 + rand() * 24) * Math.min(2.1, ringScale),
        height: (32 + rand() * 14) * Math.min(1.65, 0.75 + ringScale * 0.25),
        rotY: rand() * Math.PI,
      });
    }

    for (let i = 0; i < 28; i++) {
      const angle = ((i + 0.35) / 28) * Math.PI * 2;
      const dist = halfSpan + 195 + rand() * 34;
      mid.push({
        x: centerX + Math.cos(angle) * dist,
        y: -29 + (midWorld.y * 0.35),
        z: centerZ + Math.sin(angle) * dist,
        radius: (74 + rand() * 28) * Math.min(2.2, ringScale),
        height: (42 + rand() * 18) * Math.min(1.7, 0.75 + ringScale * 0.25),
        rotY: rand() * Math.PI,
      });
    }

    for (let i = 0; i < 30; i++) {
      const angle = ((i + 0.65) / 30) * Math.PI * 2;
      const dist = halfSpan + 245 + rand() * 38;
      far.push({
        x: centerX + Math.cos(angle) * dist,
        y: -30 + (midWorld.y * 0.35),
        z: centerZ + Math.sin(angle) * dist,
        radius: (90 + rand() * 34) * Math.min(2.3, ringScale),
        height: (54 + rand() * 22) * Math.min(1.75, 0.75 + ringScale * 0.25),
        rotY: rand() * Math.PI,
      });
    }

    const totalCourse = Math.abs(track.finishZ - track.startZ);
    const spireCount = Math.max(4, Math.round(totalCourse / 95));
    const spires = Array.from({ length: spireCount }, (_, i) => {
      const frac = (i + 0.5) / spireCount;
      const arcZ = track.startZ - frac * totalCourse;
      const side = i % 2 === 0 ? -1 : 1;
      const frame = evaluateCourseFrame(
        track,
        arcZ,
        side * (88 + (i % 3) * 18),
        14 + (i % 3) * 5,
      );
      return {
        x: frame.worldPosition.x,
        y: frame.worldPosition.y,
        z: frame.worldPosition.z,
        w: 6.5 + (i % 3) * 1.1,
        h: 36 + (i % 3) * 6,
        rotY: frame.headingRadians + (side > 0 ? -0.2 : 0.22),
      };
    });

    const shelfCount = Math.max(4, Math.round(totalCourse / 55));
    const shelves = Array.from({ length: shelfCount }, (_, i) => {
      const frac = (i + 0.3) / shelfCount;
      const arcZ = track.startZ - frac * totalCourse;
      const side = i % 2 === 0 ? -1 : 1;
      const frame = evaluateCourseFrame(
        track,
        arcZ,
        side * (75 + (i % 3) * 20),
        -24 - (i % 3) * 3,
      );
      return {
        x: frame.worldPosition.x,
        y: frame.worldPosition.y,
        z: frame.worldPosition.z,
        sx: 36 + (i % 3) * 6,
        sy: 6.5 + (i % 2) * 1.2,
        sz: 24 + (i % 2) * 4,
      };
    });

    return {
      nearPeaks: near,
      midPeaks: mid,
      farPeaks: far,
      skySpires: spires,
      abyssCloudShelves: shelves,
    };
  }, [track]);

  const nearRef = useRef<THREE.InstancedMesh>(null);
  const midRef = useRef<THREE.InstancedMesh>(null);
  const farRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    const fill = (mesh: THREE.InstancedMesh | null, list: readonly PeakSpec[]) => {
      if (!mesh) return;
      list.forEach((p, idx) => {
        dummy.position.set(p.x, p.y + p.height * 0.35, p.z);
        dummy.rotation.set(0, p.rotY, 0);
        dummy.scale.set(p.radius, p.height, p.radius * 0.72);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
    fill(nearRef.current, nearPeaks);
    fill(midRef.current, midPeaks);
    fill(farRef.current, farPeaks);
  }, [farPeaks, midPeaks, nearPeaks]);

  return (
    <group>
      <instancedMesh
        ref={nearRef}
        args={[undefined, undefined, nearPeaks.length]}
        material={WORLD_MATERIALS.mountainNear}
      >
        <icosahedronGeometry args={[1, 2]} />
      </instancedMesh>
      <instancedMesh
        ref={midRef}
        args={[undefined, undefined, midPeaks.length]}
        material={WORLD_MATERIALS.mountainMid}
      >
        <icosahedronGeometry args={[1, 2]} />
      </instancedMesh>
      <instancedMesh
        ref={farRef}
        args={[undefined, undefined, farPeaks.length]}
        material={WORLD_MATERIALS.mountainFar}
      >
        <icosahedronGeometry args={[1, 2]} />
      </instancedMesh>

      {/* Distant Floating Sky Monolith Ruins */}
      {skySpires.map((sp, idx) => (
        <group key={`spire-${idx}`} position={[sp.x, sp.y, sp.z]} rotation={[0, sp.rotY, 0]}>
          <mesh position={[0, 0, 0]} material={WORLD_MATERIALS.ruinMist}>
            <boxGeometry args={[sp.w, sp.h, sp.w]} />
          </mesh>
          <mesh position={[0, sp.h * 0.54, 0]} material={WORLD_MATERIALS.cyanSeamSoft}>
            <octahedronGeometry args={[sp.w * 0.48, 0]} />
          </mesh>
          <mesh position={[0, -sp.h * 0.56, 0]} rotation={[Math.PI, 0.4, 0]} material={WORLD_MATERIALS.mountainNear}>
            <coneGeometry args={[sp.w * 0.88, sp.w * 1.4, 5]} />
          </mesh>
        </group>
      ))}

      {/* Soft distant valley cloud shelves adding horizon aerial perspective */}
      {abyssCloudShelves.map((shelf, idx) => (
        <mesh
          key={`valley-cloud-${idx}`}
          position={[shelf.x, shelf.y, shelf.z]}
          scale={[shelf.sx, shelf.sy, shelf.sz]}
          material={WORLD_MATERIALS.cloudSoft}
        >
          <icosahedronGeometry args={[1, 1]} />
        </mesh>
      ))}
    </group>
  );
}

const CRYSTAL_IDLE_COLOR = new THREE.Color('#67e8f9');
const CRYSTAL_IDLE_EMISSIVE = new THREE.Color('#22d3ee');
const CRYSTAL_ACTIVE_COLOR = new THREE.Color('#6ee7b7');
const CRYSTAL_ACTIVE_EMISSIVE = new THREE.Color('#10b981');

/**
 * Floating rune spire crystal above sanctuary ruins; smoothly accelerates spin, bob, and emerald
 * luminescence when its associated checkpoint is unlocked by either racer.
 */
function FloatingSanctuaryCrystal({
  x,
  baseY,
  z,
  phase,
  checkpointIndex,
}: {
  readonly x: number;
  readonly baseY: number;
  readonly z: number;
  readonly phase: number;
  readonly checkpointIndex: number | null;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const animPhaseRef = useRef(phase);
  const blendRef = useRef(0);
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#67e8f9',
        emissive: '#22d3ee',
        emissiveIntensity: 0.78,
        roughness: 0.24,
        metalness: 0.22,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      mat.dispose();
    };
  }, [mat]);

  useFrame((state, delta) => {
    if (!ref.current) return;
    const clampedDt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const render = getActiveRaceRenderSnapshot();
    const activated = isSanctuaryCheckpointActivated(
      render.players.player1.checkpointStatuses,
      render.players.player2.checkpointStatuses,
      checkpointIndex,
    );

    const damp = 1 - Math.exp(-7 * clampedDt);
    const blend = THREE.MathUtils.lerp(blendRef.current, activated ? 1 : 0, damp);
    blendRef.current = blend;

    const speedMult = 1 + blend * 1.6;
    animPhaseRef.current += clampedDt * 1.25 * speedMult;

    ref.current.position.y =
      baseY + Math.sin(animPhaseRef.current) * (0.24 + blend * 0.1);
    ref.current.rotation.y = animPhaseRef.current * 0.55;
    ref.current.scale.setScalar(1 + blend * 0.32);

    mat.color.lerpColors(CRYSTAL_IDLE_COLOR, CRYSTAL_ACTIVE_COLOR, blend);
    mat.emissive.lerpColors(CRYSTAL_IDLE_EMISSIVE, CRYSTAL_ACTIVE_EMISSIVE, blend);
    mat.emissiveIntensity =
      0.78 + blend * (0.57 + Math.sin(t * 5) * 0.22);
  });

  return (
    <mesh ref={ref} position={[x, baseY, z]} material={mat}>
      <octahedronGeometry args={[0.42, 0]} />
    </mesh>
  );
}

/**
 * Anchors Start, Checkpoints 1-5, and the Finish Citadel Wings + Sky Keep Watchtower.
 */
function TrackSanctuaryIslands({ track }: { readonly track: TrackConfig }) {
  const wings = useMemo<readonly SanctuaryWingSpec[]>(() => {
    const items: SanctuaryWingSpec[] = [
      {
        arcZ: track.startZ - 1,
        lateralX: -14.0,
        deckY: resolvePlatformTopYAtZ(track, track.startZ - 1),
        topWidth: 9.2,
        topDepth: 11.5,
        underDepth: 10.5,
        ruinType: 'pillar',
        checkpointIndex: null,
      },
      {
        arcZ: track.startZ - 1,
        lateralX: 14.0,
        deckY: resolvePlatformTopYAtZ(track, track.startZ - 1),
        topWidth: 9.2,
        topDepth: 11.5,
        underDepth: 10.5,
        ruinType: 'none',
        checkpointIndex: null,
      },
    ];

    track.checkpoints.forEach((cp, idx) => {
      const heroLeft = idx % 2 === 0;
      const heroSign = heroLeft ? -1 : 1;
      const cpArcZ = cp.z - 0.65;
      const cpDeckY = resolvePlatformTopYAtZ(track, cpArcZ);
      items.push({
        arcZ: cpArcZ,
        lateralX: heroSign * 14.8,
        deckY: cpDeckY,
        topWidth: 10.6,
        topDepth: 10.4,
        underDepth: 11.8 + idx * 0.7,
        ruinType: idx % 3 === 1 ? 'arch' : 'pillar',
        checkpointIndex: cp.index,
      });
      items.push({
        arcZ: cpArcZ,
        lateralX: -heroSign * 13.0,
        deckY: cpDeckY,
        topWidth: 6.4,
        topDepth: 7.4,
        underDepth: 8.6,
        ruinType: 'none',
        checkpointIndex: cp.index,
      });
    });

    const finishDeckY = resolvePlatformTopYAtZ(track, track.finishZ);
    items.push(
      {
        arcZ: track.finishZ - 3.5,
        lateralX: -16.2,
        deckY: finishDeckY,
        topWidth: 11.6,
        topDepth: 16.5,
        underDepth: 15.5,
        ruinType: 'arch',
        checkpointIndex: track.checkpoints.length - 1,
      },
      {
        arcZ: track.finishZ - 3.5,
        lateralX: 16.2,
        deckY: finishDeckY,
        topWidth: 11.6,
        topDepth: 16.5,
        underDepth: 15.5,
        ruinType: 'pillar',
        checkpointIndex: track.checkpoints.length - 1,
      },
    );

    return items;
  }, [track]);

  const keepFrame = useMemo(
    () =>
      evaluateCourseFrame(
        track,
        track.finishZ - 20,
        22,
        resolvePlatformTopYAtZ(track, track.finishZ),
      ),
    [track],
  );

  return (
    <group>
      {wings.map((wing, idx) => {
        const frame = evaluateCourseFrame(track, wing.arcZ, wing.lateralX, wing.deckY);
        const outerSign = wing.lateralX < 0 ? -1 : 1;
        const radiusTop = Math.max(wing.topWidth, wing.topDepth) * 0.52;
        return (
          <group
            key={idx}
            position={[frame.worldPosition.x, frame.worldPosition.y, frame.worldPosition.z]}
            rotation={[0, frame.headingRadians, 0]}
          >
            <mesh
              position={[0, -0.36, 0]}
              rotation={[0, (idx * 0.45) % Math.PI, 0]}
              material={WORLD_MATERIALS.islandGrass}
            >
              <cylinderGeometry args={[radiusTop, radiusTop * 1.03, 0.68, 7]} />
            </mesh>
            <mesh
              position={[outerSign * 0.25, -0.78, 0]}
              rotation={[0, (idx * 0.45) % Math.PI, 0]}
              material={WORLD_MATERIALS.islandGrassRim}
            >
              <cylinderGeometry args={[radiusTop * 1.04, radiusTop * 0.94, 0.34, 7]} />
            </mesh>

            <mesh
              position={[0, -2.2, 0]}
              rotation={[0, (idx * 0.45) % Math.PI, 0]}
              material={WORLD_MATERIALS.islandRockTop}
            >
              <cylinderGeometry args={[radiusTop * 0.9, radiusTop * 0.66, 2.7, 7]} />
            </mesh>
            <mesh
              position={[outerSign * 0.35, -wing.underDepth * 0.48 - 2.6, 0.2]}
              rotation={[Math.PI, 0.55 + idx * 0.3, 0]}
              material={WORLD_MATERIALS.islandRockDeep}
            >
              <coneGeometry args={[radiusTop * 0.72, wing.underDepth, 6]} />
            </mesh>

            {/* Carved stone + metallic trim border along wing edge */}
            <mesh
              position={[outerSign * (radiusTop * 0.56), -0.04, 0]}
              material={WORLD_MATERIALS.stoneLight}
            >
              <boxGeometry args={[0.9, 0.26, wing.topDepth * 0.52]} />
            </mesh>
            <mesh
              position={[outerSign * (radiusTop * 0.56), 0.11, 0]}
              material={WORLD_MATERIALS.metalTrim}
            >
              <boxGeometry args={[0.45, 0.06, wing.topDepth * 0.46]} />
            </mesh>

            {wing.ruinType === 'pillar' ? (
              <group position={[outerSign * 2.45, 0, -0.4]}>
                <mesh position={[0, 0.36, 0]} material={WORLD_MATERIALS.stoneDark}>
                  <boxGeometry args={[1.3, 0.72, 1.3]} />
                </mesh>
                <mesh position={[0, 0.92, 0]} material={WORLD_MATERIALS.ruinStone}>
                  <boxGeometry args={[0.9, 0.42, 0.9]} />
                </mesh>
                <mesh position={[0, 1.18, 0]} material={WORLD_MATERIALS.metalBright}>
                  <boxGeometry args={[1.02, 0.1, 1.02]} />
                </mesh>
                <FloatingSanctuaryCrystal
                  x={0}
                  baseY={2.02}
                  z={0}
                  phase={idx * 1.1}
                  checkpointIndex={wing.checkpointIndex}
                />
              </group>
            ) : wing.ruinType === 'arch' ? (
              <group position={[outerSign * 2.2, 0, 0]}>
                <mesh position={[0, 1.9, -1.5]} material={WORLD_MATERIALS.ruinStone}>
                  <boxGeometry args={[0.92, 3.8, 0.92]} />
                </mesh>
                <mesh position={[0, 1.9, 1.5]} material={WORLD_MATERIALS.ruinStone}>
                  <boxGeometry args={[0.92, 3.8, 0.92]} />
                </mesh>
                <mesh position={[0, 3.95, 0]} material={WORLD_MATERIALS.stoneLight}>
                  <boxGeometry args={[1.15, 0.7, 4.1]} />
                </mesh>
                <mesh position={[0, 4.35, 0]} material={WORLD_MATERIALS.metalTrim}>
                  <boxGeometry args={[1.24, 0.14, 4.25]} />
                </mesh>
                <FloatingSanctuaryCrystal
                  x={0}
                  baseY={5.05}
                  z={0}
                  phase={idx * 1.3}
                  checkpointIndex={wing.checkpointIndex}
                />
              </group>
            ) : null}
          </group>
        );
      })}

      {/* Grand Sky Keep Watchtower beyond Finish Citadel */}
      <group
        position={[keepFrame.worldPosition.x, keepFrame.worldPosition.y, keepFrame.worldPosition.z]}
        rotation={[0, keepFrame.headingRadians, 0]}
      >
        <mesh position={[0, -0.35, 0]} material={WORLD_MATERIALS.islandGrass}>
          <boxGeometry args={[18, 0.7, 18]} />
        </mesh>
        <mesh
          position={[0, -5.2, 0]}
          rotation={[Math.PI, 0.35, 0]}
          material={WORLD_MATERIALS.islandRockMid}
        >
          <coneGeometry args={[10.4, 9.8, 6]} />
        </mesh>

        <mesh position={[0, 2.4, 0]} material={WORLD_MATERIALS.stoneDark}>
          <boxGeometry args={[10.2, 4.8, 10.2]} />
        </mesh>
        <mesh position={[0, 8.2, 0]} material={WORLD_MATERIALS.stoneMid}>
          <boxGeometry args={[8.0, 7.2, 8.0]} />
        </mesh>
        <mesh position={[0, 12.4, 0]} material={WORLD_MATERIALS.stoneLight}>
          <boxGeometry args={[9.2, 1.2, 9.2]} />
        </mesh>
        <mesh position={[0, 13.1, 0]} material={WORLD_MATERIALS.finishGold}>
          <boxGeometry args={[8.4, 0.2, 8.4]} />
        </mesh>
        {[
          [-3.7, -3.7],
          [3.7, -3.7],
          [-3.7, 3.7],
          [3.7, 3.7],
        ].map(([cx, cz], idx) => (
          <mesh key={idx} position={[cx, 13.8, cz]} material={WORLD_MATERIALS.stoneLight}>
            <boxGeometry args={[1.65, 1.6, 1.65]} />
          </mesh>
        ))}
        {/* Citadel Beacon Core atop Keep */}
        <mesh position={[0, 15.2, 0]} material={WORLD_MATERIALS.cyanSeamBright}>
          <octahedronGeometry args={[1.25, 0]} />
        </mesh>
        <mesh position={[0, 8.5, 4.08]} material={WORLD_MATERIALS.cyanSeamBright}>
          <boxGeometry args={[0.95, 3.0, 0.14]} />
        </mesh>
        <mesh position={[0, 3.2, 5.18]} material={WORLD_MATERIALS.cyanSeamSoft}>
          <boxGeometry args={[2.2, 3.2, 0.16]} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Curated mid-distance floating islands, animated waterfalls with splash clouds,
 * instanced autumn broadleaf trees with subtle canopy sway, boulders, shrubs,
 * grass tufts, and drifting clouds.
 */
function ScenicIslandsFloraAndClouds({ track }: { readonly track: TrackConfig }) {
  const heroIslands = useMemo<readonly FloatingIslandSpec[]>(() => {
    const rand = seeded(4109);
    const totalCourse = Math.max(120, Math.abs(track.finishZ - track.startZ));
    const count = Math.max(10, Math.min(22, Math.round(totalCourse / 31)));
    const variants: readonly FloatingIslandSpec['ruinVariant'][] = ['obelisk', 'none', 'arch', 'none', 'none'];
    const result: FloatingIslandSpec[] = [];

    for (let i = 0; i < count; i++) {
      const frac = (i + 0.45) / count;
      const arcZ = track.startZ - frac * (totalCourse + 26);
      const side = i % 2 === 0 ? -1 : 1;
      const lateralOffset = side * (36 + (i % 4) * 5.2 + rand() * 5.5);
      const rx = 10 + (i % 4) * 1.15;
      const rz = rx * 0.84;
      const coneDepth = 14 + (i % 4) * 1.65;
      const deckY = resolvePlatformTopYAtZ(track, arcZ);
      const elevationDelta = (i % 3 === 0 ? 4.8 : i % 3 === 1 ? -1.4 : 2.1) + rand() * 1.6;
      const frame = evaluateCourseFrame(track, arcZ, lateralOffset, deckY + elevationDelta);

      let wx = frame.worldPosition.x;
      const wy = frame.worldPosition.y;
      let wz = frame.worldPosition.z;

      // Ensure curved turns never let a scenic island clip into an adjacent bridge span
      if (track.curve) {
        const samples = track.curve.samples;
        let closestDistSq = Infinity;
        let closestX = wx;
        let closestZ = wz;
        for (let s = 0; s < samples.length; s++) {
          const sample = samples[s];
          const dx = wx - sample.x;
          const dz = wz - sample.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < closestDistSq) {
            closestDistSq = dSq;
            closestX = sample.x;
            closestZ = sample.z;
          }
        }
        const minClearance = rx + 22;
        const dist = Math.sqrt(closestDistSq);
        if (dist < minClearance) {
          const nx = dist > 0.01 ? (wx - closestX) / dist : side;
          const nz = dist > 0.01 ? (wz - closestZ) / dist : 0;
          wx = closestX + nx * minClearance;
          wz = closestZ + nz * minClearance;
        }
      }

      const hasWaterfall = i % 3 === 0;
      const ruinVariant = variants[i % variants.length];
      result.push({
        arcZ,
        lateralOffset,
        worldPos: { x: wx, y: wy, z: wz },
        headingRadians: frame.headingRadians,
        rx,
        rz,
        coneDepth,
        ruinVariant,
        hasWaterfall,
        waterfallSide: lateralOffset < 0 ? 1 : -1,
      });
    }
    return result;
  }, [track]);

  const waterfalls = useMemo<readonly WaterfallSpec[]>(() => {
    return heroIslands
      .filter((isl) => isl.hasWaterfall)
      .map((isl) => {
        const inwardSign = isl.waterfallSide ?? (isl.lateralOffset < 0 ? 1 : -1);
        const cosH = Math.cos(isl.headingRadians);
        const sinH = Math.sin(isl.headingRadians);
        const lx = inwardSign * (isl.rx * 0.985);
        const lz = isl.rx * 0.28;
        return {
          islandX: isl.worldPos.x + lx * cosH + lz * sinH,
          topY: isl.worldPos.y + 0.62,
          fallDrop: 10.8 + isl.coneDepth * 0.42,
          islandZ: isl.worldPos.z - lx * sinH + lz * cosH,
          width: 2.25,
          facingRotY: isl.headingRadians + (inwardSign > 0 ? -0.39 : 0.39),
          inwardX: inwardSign * cosH,
          inwardZ: -inwardSign * sinH,
        };
      });
  }, [heroIslands]);

  const { trees, tufts, shrubs, boulders, clouds } = useMemo(() => {
    const rand = seeded(9317);
    const treeList: TreeSpec[] = [];
    const tuftList: PropPlacement[] = [];
    const shrubList: PropPlacement[] = [];
    const boulderList: PropPlacement[] = [];
    const cloudList: CloudPuffSpec[] = [];

    const tints: readonly TreeSpec['tint'][] = ['gold', 'amber', 'rust'];

    const sanctuarySpots: readonly { arcZ: number; lateralX: number }[] = [
      { arcZ: track.startZ + 1.5, lateralX: -15.6 },
      { arcZ: track.startZ - 2.2, lateralX: 15.2 },
      ...track.checkpoints.flatMap((cp, idx) => {
        const heroSign = idx % 2 === 0 ? -1 : 1;
        return [
          { arcZ: cp.z + 1.6, lateralX: heroSign * 16.2 },
          { arcZ: cp.z - 3.4, lateralX: heroSign * 14.6 },
          { arcZ: cp.z - 1.2, lateralX: -heroSign * 13.8 },
        ];
      }),
      { arcZ: track.finishZ - 2.0, lateralX: -17.4 },
      { arcZ: track.finishZ - 7.8, lateralX: -15.2 },
      { arcZ: track.finishZ - 1.5, lateralX: 17.2 },
    ];

    sanctuarySpots.forEach((spot, idx) => {
      const deckY = resolvePlatformTopYAtZ(track, spot.arcZ);
      const frame = evaluateCourseFrame(track, spot.arcZ, spot.lateralX, deckY);
      const wx = frame.worldPosition.x;
      const wy = frame.worldPosition.y;
      const wz = frame.worldPosition.z;
      treeList.push({
        x: wx,
        y: wy - 0.02,
        z: wz,
        scale: 0.92 + rand() * 0.45,
        rotY: rand() * Math.PI * 2,
        tint: tints[idx % tints.length],
      });
      shrubList.push({
        x: wx + (rand() - 0.5) * 3.0,
        y: wy + 0.02,
        z: wz + (rand() - 0.5) * 3.0,
        scale: 0.72 + rand() * 0.42,
        rotY: rand() * Math.PI * 2,
      });
      if (idx % 2 === 0) {
        const sideShift = spot.lateralX < 0 ? -1.4 : 1.4;
        boulderList.push({
          x: wx + sideShift * Math.cos(frame.headingRadians),
          y: wy + 0.05,
          z: wz - sideShift * Math.sin(frame.headingRadians),
          scale: 0.75 + rand() * 0.48,
          rotY: rand() * Math.PI,
        });
      }
      for (let g = 0; g < 3; g++) {
        tuftList.push({
          x: wx + (rand() - 0.5) * 4.4,
          y: wy + 0.02,
          z: wz + (rand() - 0.5) * 4.4,
          scale: 0.78 + rand() * 0.55,
          rotY: rand() * Math.PI,
        });
      }
    });

    // Subtle trackside grass tufts & small autumn accents on FLOATING_ISLAND grassy margins
    track.platforms.forEach((plat, pIdx) => {
      if (plat.style !== 'FLOATING_ISLAND') return;
      const span = Math.abs(plat.endZ - plat.startZ);
      const count = Math.max(2, Math.floor(span / 10));
      for (let i = 0; i < count; i++) {
        const arcZ = plat.startZ - ((i + 0.5) / count) * span;
        const side = (i + pIdx) % 2 === 0 ? -1 : 1;
        const halfW = plat.halfWidth ?? track.laneHalfWidth;
        const frame = evaluateCourseFrame(
          track,
          arcZ,
          side * (halfW + 1.2 + rand() * 1.4),
          plat.topY,
        );
        tuftList.push({
          x: frame.worldPosition.x,
          y: frame.worldPosition.y + 0.02,
          z: frame.worldPosition.z,
          scale: 0.8 + rand() * 0.5,
          rotY: rand() * Math.PI,
        });
      }
    });

    heroIslands.forEach((isl, idx) => {
      const topY = isl.worldPos.y + 0.55;
      treeList.push({
        x: isl.worldPos.x + (rand() - 0.5) * isl.rx * 0.6,
        y: topY,
        z: isl.worldPos.z + (rand() - 0.5) * isl.rz * 0.6,
        scale: 1.05 + rand() * 0.48,
        rotY: rand() * Math.PI * 2,
        tint: tints[(idx + 1) % tints.length],
      });
      treeList.push({
        x: isl.worldPos.x + (rand() - 0.5) * isl.rx * 0.75,
        y: topY,
        z: isl.worldPos.z + (rand() - 0.5) * isl.rz * 0.75,
        scale: 0.78 + rand() * 0.35,
        rotY: rand() * Math.PI * 2,
        tint: tints[(idx + 2) % tints.length],
      });
      shrubList.push({
        x: isl.worldPos.x + (rand() - 0.5) * isl.rx * 0.85,
        y: topY + 0.05,
        z: isl.worldPos.z + (rand() - 0.5) * isl.rz * 0.85,
        scale: 0.9 + rand() * 0.55,
        rotY: rand() * Math.PI * 2,
      });
      boulderList.push({
        x: isl.worldPos.x + (rand() - 0.5) * isl.rx * 0.75,
        y: topY + 0.08,
        z: isl.worldPos.z + (rand() - 0.5) * isl.rz * 0.75,
        scale: 1.0 + rand() * 0.65,
        rotY: rand() * Math.PI,
      });

      const baseCloudY = isl.worldPos.y - isl.coneDepth * 0.52;
      for (let p = 0; p < 5; p++) {
        const angle = (p / 5) * Math.PI * 2 + rand() * 0.4;
        const spread = p === 0 ? 0 : 4.2 + rand() * 2.8;
        cloudList.push({
          x: isl.worldPos.x + Math.cos(angle) * spread,
          y: baseCloudY + (p % 2 === 0 ? 0.9 : -0.6) + (rand() - 0.5) * 0.8,
          z: isl.worldPos.z + Math.sin(angle) * spread,
          sx: (p === 0 ? 6.8 : 4.4) + rand() * 2.4,
          sy: (p === 0 ? 3.1 : 2.3) + rand() * 1.1,
          sz: (p === 0 ? 6.2 : 4.2) + rand() * 2.2,
          soft: p >= 3,
        });
      }
    });

    // Billowing corridor clouds below & beside the curved bridges across the entire course
    const totalCourse = Math.max(120, Math.abs(track.finishZ - track.startZ));
    const bandSteps = Math.max(7, Math.min(20, Math.round(totalCourse / 34)));
    for (let step = 0; step < bandSteps; step++) {
      const arcZ = track.startZ - 12 - (step / bandSteps) * (totalCourse + 12);
      const side = step % 2 === 0 ? -1 : 1;
      const deckY = resolvePlatformTopYAtZ(track, arcZ);
      for (let p = 0; p < 3; p++) {
        const frame = evaluateCourseFrame(
          track,
          arcZ + (rand() - 0.5) * 8,
          side * (19 + p * 7.5) + (rand() - 0.5) * 4,
          deckY - 11.5 - rand() * 4.5,
        );
        cloudList.push({
          x: frame.worldPosition.x,
          y: frame.worldPosition.y,
          z: frame.worldPosition.z,
          sx: 8.5 + rand() * 5.0,
          sy: 3.1 + rand() * 1.6,
          sz: 7.2 + rand() * 3.8,
          soft: p === 2,
        });
      }
    }

    const startWorld = evaluateCourseFrame(track, track.startZ, 0, 0).centerPosition;
    const finishWorld = evaluateCourseFrame(track, track.finishZ, 0, 0).centerPosition;
    const horizonCx = (startWorld.x + finishWorld.x) * 0.5;
    const horizonCz = (startWorld.z + finishWorld.z) * 0.5;
    const horizonSpan = Math.max(
      115,
      Math.hypot(finishWorld.x - startWorld.x, finishWorld.z - startWorld.z) * 0.55,
    );
    for (let i = 0; i < 28; i++) {
      const angle = (i / 28) * Math.PI * 2;
      const r = horizonSpan + 95 + rand() * 115;
      cloudList.push({
        x: horizonCx + Math.cos(angle) * r,
        y: -18 - rand() * 9,
        z: horizonCz + Math.sin(angle) * r,
        sx: 24 + rand() * 16,
        sy: 5.5 + rand() * 3.6,
        sz: 18 + rand() * 12,
        soft: i % 2 === 0,
      });
    }

    return {
      trees: treeList,
      tufts: tuftList,
      shrubs: shrubList,
      boulders: boulderList,
      clouds: cloudList,
    };
  }, [heroIslands, track]);

  const goldTrees = useMemo(() => trees.filter((t) => t.tint === 'gold'), [trees]);
  const amberTrees = useMemo(() => trees.filter((t) => t.tint === 'amber'), [trees]);
  const rustTrees = useMemo(() => trees.filter((t) => t.tint === 'rust'), [trees]);
  const brightClouds = useMemo(() => clouds.filter((c) => !c.soft), [clouds]);
  const softClouds = useMemo(() => clouds.filter((c) => c.soft), [clouds]);

  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const goldCanopyRef = useRef<THREE.InstancedMesh>(null);
  const amberCanopyRef = useRef<THREE.InstancedMesh>(null);
  const rustCanopyRef = useRef<THREE.InstancedMesh>(null);
  const shrubRef = useRef<THREE.InstancedMesh>(null);
  const boulderRef = useRef<THREE.InstancedMesh>(null);
  const tuftRef = useRef<THREE.InstancedMesh>(null);
  const brightCloudRef = useRef<THREE.InstancedMesh>(null);
  const softCloudRef = useRef<THREE.InstancedMesh>(null);
  const waterfallCurtainRef = useRef<THREE.InstancedMesh>(null);
  const waterfallDropRef = useRef<THREE.InstancedMesh>(null);
  const waterfallFoamRef = useRef<THREE.InstancedMesh>(null);
  const animDummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;

    // 1. Gentle multi-tier cloud breeze drift & bob
    if (brightCloudRef.current) {
      brightClouds.forEach((c, idx) => {
        const phase = idx * 0.48;
        const driftX = Math.sin(t * 0.085 + phase) * 2.4;
        const bobY = Math.sin(t * 0.24 + phase) * 0.26;
        animDummy.position.set(c.x + driftX, c.y + bobY, c.z);
        animDummy.rotation.set(0, idx * 0.35 + Math.sin(t * 0.04 + phase) * 0.05, 0);
        animDummy.scale.set(c.sx, c.sy, c.sz);
        animDummy.updateMatrix();
        brightCloudRef.current!.setMatrixAt(idx, animDummy.matrix);
      });
      brightCloudRef.current.instanceMatrix.needsUpdate = true;
    }

    if (softCloudRef.current) {
      softClouds.forEach((c, idx) => {
        const phase = idx * 0.52 + 1.4;
        const driftX = Math.cos(t * 0.07 + phase) * 2.2;
        const bobY = Math.cos(t * 0.21 + phase) * 0.24;
        animDummy.position.set(c.x + driftX, c.y + bobY, c.z);
        animDummy.rotation.set(0, idx * 0.42 - Math.sin(t * 0.035 + phase) * 0.05, 0);
        animDummy.scale.set(c.sx, c.sy, c.sz);
        animDummy.updateMatrix();
        softCloudRef.current!.setMatrixAt(idx, animDummy.matrix);
      });
      softCloudRef.current.instanceMatrix.needsUpdate = true;
    }

    // 2. Flowing waterfall foam streaks along the continuous aqua cascade + bottom splash mist
    if (waterfallDropRef.current && waterfallFoamRef.current) {
      let dropIdx = 0;
      let foamIdx = 0;
      waterfalls.forEach((wf, wIdx) => {
        for (let seg = 0; seg < 6; seg++) {
          const frac = ((t * 0.95 + seg / 6 + wIdx * 0.13) % 1);
          const py = wf.topY - frac * wf.fallDrop;
          const outward = 0.28 + Math.sin(frac * Math.PI * 0.5) * 0.3;
          const laneSpread = ((seg % 3) - 1) * (wf.width * 0.28);
          const swayX = wf.inwardX * outward - Math.sin(wf.facingRotY) * laneSpread;
          const swayZ = wf.inwardZ * outward + Math.cos(wf.facingRotY) * laneSpread;
          const scaleD = wf.width * (0.28 + (seg % 2) * 0.12);
          const fadeScaleY = 1.9 * Math.sin(Math.max(0.08, Math.min(0.92, frac)) * Math.PI);
          animDummy.position.set(wf.islandX + swayX, py, wf.islandZ + swayZ);
          animDummy.rotation.set(0, wf.facingRotY, 0);
          animDummy.scale.set(0.24, Math.max(0.65, fadeScaleY), scaleD);
          animDummy.updateMatrix();
          waterfallDropRef.current!.setMatrixAt(dropIdx++, animDummy.matrix);
        }

        // 3 billowing foam puffs where cascade meets the cloud mist
        for (let fp = 0; fp < 3; fp++) {
          const pulse = (t * 1.25 + fp / 3 + wIdx * 0.3) % 1;
          const r = 0.95 + pulse * 1.45;
          animDummy.position.set(
            wf.islandX + wf.inwardX * 0.42 - Math.sin(wf.facingRotY) * (fp - 1) * 0.72,
            wf.topY - wf.fallDrop + 0.25 + pulse * 0.6,
            wf.islandZ + wf.inwardZ * 0.42 + Math.cos(wf.facingRotY) * (fp - 1) * 0.72,
          );
          animDummy.rotation.set(0, wf.facingRotY + pulse * 2.1, 0);
          animDummy.scale.set(r, r * 0.55, r);
          animDummy.updateMatrix();
          waterfallFoamRef.current!.setMatrixAt(foamIdx++, animDummy.matrix);
        }
      });
      waterfallDropRef.current.instanceMatrix.needsUpdate = true;
      waterfallFoamRef.current.instanceMatrix.needsUpdate = true;
    }

    // 3. Subtle wind sway on instanced autumn canopies & grass tufts (zero allocations)
    const updateSwayCanopies = (
      mesh: THREE.InstancedMesh | null,
      list: readonly TreeSpec[],
      seedShift: number,
    ) => {
      if (!mesh) return;
      let idx = 0;
      for (let i = 0; i < list.length; i++) {
        const tr = list[i];
        const phase = i * 0.9 + seedShift;
        const swayX = Math.sin(t * 1.35 + phase) * 0.065 * tr.scale;
        const swayZ = Math.cos(t * 1.05 + phase) * 0.045 * tr.scale;

        animDummy.position.set(tr.x + swayX, tr.y + 3.65 * tr.scale, tr.z + swayZ);
        animDummy.rotation.set(swayZ * 0.4, tr.rotY, -swayX * 0.5);
        animDummy.scale.set(1.45 * tr.scale, 1.32 * tr.scale, 1.45 * tr.scale);
        animDummy.updateMatrix();
        mesh.setMatrixAt(idx++, animDummy.matrix);

        animDummy.position.set(
          tr.x + Math.cos(tr.rotY) * 0.72 * tr.scale + swayX * 0.85,
          tr.y + 3.05 * tr.scale,
          tr.z + Math.sin(tr.rotY) * 0.72 * tr.scale + swayZ * 0.85,
        );
        animDummy.rotation.set(swayZ * 0.35, tr.rotY, -swayX * 0.45);
        animDummy.scale.set(1.02 * tr.scale, 0.96 * tr.scale, 1.02 * tr.scale);
        animDummy.updateMatrix();
        mesh.setMatrixAt(idx++, animDummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    updateSwayCanopies(goldCanopyRef.current, goldTrees, 0.1);
    updateSwayCanopies(amberCanopyRef.current, amberTrees, 2.2);
    updateSwayCanopies(rustCanopyRef.current, rustTrees, 4.3);

    if (tuftRef.current) {
      for (let i = 0; i < tufts.length; i++) {
        const tuft = tufts[i];
        const bend = Math.sin(t * 2.1 + i * 0.65) * 0.14;
        animDummy.position.set(tuft.x, tuft.y + 0.14 * tuft.scale, tuft.z);
        animDummy.rotation.set(bend * 0.5, tuft.rotY, bend);
        animDummy.scale.set(tuft.scale, tuft.scale, tuft.scale);
        animDummy.updateMatrix();
        tuftRef.current.setMatrixAt(i, animDummy.matrix);
      }
      tuftRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();

    if (trunkRef.current) {
      trees.forEach((t, idx) => {
        dummy.position.set(t.x, t.y + 1.45 * t.scale, t.z);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(t.scale, t.scale, t.scale);
        dummy.updateMatrix();
        trunkRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      trunkRef.current.instanceMatrix.needsUpdate = true;
    }

    if (shrubRef.current) {
      shrubs.forEach((sh, idx) => {
        dummy.position.set(sh.x, sh.y + 0.34 * sh.scale, sh.z);
        dummy.rotation.set(0, sh.rotY, 0);
        dummy.scale.set(0.68 * sh.scale, 0.52 * sh.scale, 0.68 * sh.scale);
        dummy.updateMatrix();
        shrubRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      shrubRef.current.instanceMatrix.needsUpdate = true;
    }

    if (boulderRef.current) {
      boulders.forEach((b, idx) => {
        dummy.position.set(b.x, b.y + 0.25 * b.scale, b.z);
        dummy.rotation.set(0.2, b.rotY, 0.15);
        dummy.scale.set(0.85 * b.scale, 0.62 * b.scale, 0.72 * b.scale);
        dummy.updateMatrix();
        boulderRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      boulderRef.current.instanceMatrix.needsUpdate = true;
    }

    if (waterfallCurtainRef.current) {
      waterfalls.forEach((wf, idx) => {
        dummy.position.set(
          wf.islandX + wf.inwardX * 0.24,
          wf.topY - wf.fallDrop * 0.5,
          wf.islandZ + wf.inwardZ * 0.24,
        );
        dummy.rotation.set(0, wf.facingRotY, 0);
        dummy.scale.set(0.36, wf.fallDrop, wf.width);
        dummy.updateMatrix();
        waterfallCurtainRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      waterfallCurtainRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [boulders, shrubs, trees, waterfalls]);

  return (
    <group>
      {/* Mid-distance Scenic Floating Islands with Tiered Crags, Ruins & Waterfalls */}
      {heroIslands.map((isl, idx) => (
        <group
          key={idx}
          position={[isl.worldPos.x, isl.worldPos.y, isl.worldPos.z]}
          rotation={[0, isl.headingRadians, 0]}
        >
          <mesh position={[0, 0.2, 0]} material={WORLD_MATERIALS.islandGrass}>
            <cylinderGeometry args={[isl.rx, isl.rx * 1.04, 0.9, 8]} />
          </mesh>
          <mesh position={[0, -0.45, 0]} material={WORLD_MATERIALS.islandRockTop}>
            <cylinderGeometry args={[isl.rx * 0.98, isl.rx * 0.82, 1.3, 8]} />
          </mesh>
          <mesh
            position={[0, -isl.coneDepth * 0.5 - 1.0, 0]}
            rotation={[Math.PI, idx * 0.4, 0]}
            material={WORLD_MATERIALS.islandRockMid}
          >
            <coneGeometry args={[isl.rx * 0.88, isl.coneDepth, 7]} />
          </mesh>
          {/* Secondary rock crag shoulder for richer sculpted island silhouette */}
          <mesh
            position={[isl.rx * 0.35, -isl.coneDepth * 0.38 - 0.8, -isl.rz * 0.25]}
            rotation={[Math.PI, idx * 0.9, 0.12]}
            material={WORLD_MATERIALS.islandRockDeep}
          >
            <coneGeometry args={[isl.rx * 0.46, isl.coneDepth * 0.65, 5]} />
          </mesh>

          {isl.ruinVariant === 'obelisk' ? (
            <group position={[0, 0.65, 0]}>
              <mesh position={[-1.4, 1.6, 0]} material={WORLD_MATERIALS.ruinStone}>
                <boxGeometry args={[1.1, 3.2, 1.1]} />
              </mesh>
              <mesh position={[-1.4, 3.65, 0]} material={WORLD_MATERIALS.cyanSeamBright}>
                <octahedronGeometry args={[0.42, 0]} />
              </mesh>
              <mesh position={[1.4, 1.2, 0.8]} material={WORLD_MATERIALS.stoneMid}>
                <boxGeometry args={[1.0, 2.4, 1.0]} />
              </mesh>
            </group>
          ) : isl.ruinVariant === 'arch' ? (
            <group position={[0, 0.65, 0]}>
              <mesh position={[-1.8, 1.9, 0]} material={WORLD_MATERIALS.ruinStone}>
                <boxGeometry args={[0.95, 3.8, 0.95]} />
              </mesh>
              <mesh position={[1.8, 1.9, 0]} material={WORLD_MATERIALS.ruinStone}>
                <boxGeometry args={[0.95, 3.8, 0.95]} />
              </mesh>
              <mesh position={[0, 4.05, 0]} material={WORLD_MATERIALS.stoneLight}>
                <boxGeometry args={[5.0, 0.68, 1.2]} />
              </mesh>
              <mesh position={[0, 4.46, 0]} material={WORLD_MATERIALS.metalTrim}>
                <boxGeometry args={[4.4, 0.14, 1.0]} />
              </mesh>
            </group>
          ) : null}

          {isl.hasWaterfall ? (
            <group
              position={[
                (isl.waterfallSide ?? 1) * (isl.rx * 0.72),
                0.665,
                isl.rx * 0.22,
              ]}
              rotation={[0, (isl.waterfallSide ?? 1) > 0 ? -0.39 : 0.39, 0]}
            >
              <mesh rotation={[-Math.PI / 2, 0, 0]} material={WORLD_MATERIALS.waterPool}>
                <circleGeometry args={[1.85, 8]} />
              </mesh>
              <mesh
                position={[(isl.waterfallSide ?? 1) * (isl.rx * 0.18), -0.02, 0]}
                material={WORLD_MATERIALS.waterPool}
              >
                <boxGeometry args={[2.1, 0.12, 2.2]} />
              </mesh>
            </group>
          ) : null}
        </group>
      ))}

      {/* Continuous Animated Island Waterfalls, Shimmering Foam Streaks & Mist Splash Puffs */}
      <instancedMesh
        ref={waterfallCurtainRef}
        args={[undefined, undefined, waterfalls.length]}
        material={WORLD_MATERIALS.waterfallStream}
      >
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>
      <instancedMesh
        ref={waterfallDropRef}
        args={[undefined, undefined, waterfalls.length * 6]}
        material={WORLD_MATERIALS.waterfallFoam}
      >
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>
      <instancedMesh
        ref={waterfallFoamRef}
        args={[undefined, undefined, waterfalls.length * 3]}
        material={WORLD_MATERIALS.waterfallFoam}
      >
        <icosahedronGeometry args={[1, 1]} />
      </instancedMesh>

      {/* Instanced Autumn Broadleaf Trees (with gentle canopy wind sway) */}
      <instancedMesh
        ref={trunkRef}
        args={[undefined, undefined, trees.length]}
        material={WORLD_MATERIALS.treeTrunk}
      >
        <cylinderGeometry args={[0.14, 0.28, 2.9, 6]} />
      </instancedMesh>
      <instancedMesh
        ref={goldCanopyRef}
        args={[undefined, undefined, goldTrees.length * 2]}
        material={WORLD_MATERIALS.canopyGold}
      >
        <icosahedronGeometry args={[1, 1]} />
      </instancedMesh>
      <instancedMesh
        ref={amberCanopyRef}
        args={[undefined, undefined, amberTrees.length * 2]}
        material={WORLD_MATERIALS.canopyAmber}
      >
        <icosahedronGeometry args={[1, 1]} />
      </instancedMesh>
      <instancedMesh
        ref={rustCanopyRef}
        args={[undefined, undefined, rustTrees.length * 2]}
        material={WORLD_MATERIALS.canopyRust}
      >
        <icosahedronGeometry args={[1, 1]} />
      </instancedMesh>

      {/* Instanced Low-Poly Shrubs, Rocks & Grass Tufts */}
      <instancedMesh
        ref={shrubRef}
        args={[undefined, undefined, shrubs.length]}
        material={WORLD_MATERIALS.shrubLush}
      >
        <icosahedronGeometry args={[1, 1]} />
      </instancedMesh>
      <instancedMesh
        ref={boulderRef}
        args={[undefined, undefined, boulders.length]}
        material={WORLD_MATERIALS.rockBoulder}
      >
        <dodecahedronGeometry args={[1, 0]} />
      </instancedMesh>
      <instancedMesh
        ref={tuftRef}
        args={[undefined, undefined, tufts.length]}
        material={WORLD_MATERIALS.grassTuft}
      >
        <coneGeometry args={[0.24, 0.45, 5]} />
      </instancedMesh>

      {/* Instanced Soft Pillowy Clouds */}
      <instancedMesh
        ref={brightCloudRef}
        args={[undefined, undefined, brightClouds.length]}
        material={WORLD_MATERIALS.cloudBright}
      >
        <icosahedronGeometry args={[1, 2]} />
      </instancedMesh>
      <instancedMesh
        ref={softCloudRef}
        args={[undefined, undefined, softClouds.length]}
        material={WORLD_MATERIALS.cloudSoft}
      >
        <icosahedronGeometry args={[1, 2]} />
      </instancedMesh>
    </group>
  );
}

export function LowPolyScenery({ track }: LowPolySceneryProps) {
  return (
    <group>
      <SkyAtmosphere />
      <MountainRingAndAbyss track={track} />
      <TrackSanctuaryIslands track={track} />
      <ScenicIslandsFloraAndClouds track={track} />
      <AmbientSkyMotes track={track} />
    </group>
  );
}
