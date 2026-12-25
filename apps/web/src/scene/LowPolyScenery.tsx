import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { TrackConfig } from '@dsa-arena/shared';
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
  readonly far: boolean;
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

interface GrassTuftSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly rotY: number;
}

interface SanctuaryWingSpec {
  readonly x: number;
  readonly z: number;
  readonly topWidth: number;
  readonly topDepth: number;
  readonly underDepth: number;
  readonly ruinType: 'arch' | 'pillar' | 'none';
}

interface FloatingIslandSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
  readonly coneDepth: number;
  readonly hasRuins: boolean;
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Subtle ambient floating sky motes drifting gently along the canyon breeze (1 draw call).
 */
function AmbientSkyMotes({ track }: { readonly track: TrackConfig }) {
  const { geo, mat, basePositions } = useMemo(() => {
    const rand = seeded(6029);
    const count = 54;
    const positions = new Float32Array(count * 3);
    const base = new Float32Array(count * 3);
    const spanZ = Math.abs(track.finishZ - track.startZ) + 24;

    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (9.5 + rand() * 22);
      const y = 1.4 + rand() * 9.5;
      const z = track.startZ + 8 - rand() * spanZ;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      base[i * 3] = x;
      base[i * 3 + 1] = y;
      base[i * 3 + 2] = z;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.PointsMaterial({
      color: '#d8f6ff',
      size: 0.42,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });

    return { geo: geometry, mat: material, basePositions: base };
  }, [track.finishZ, track.startZ]);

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
 * Pastel sky-blue to lavender vertical gradient dome + delicate zenith star motes.
 */
function SkyAtmosphere() {
  const skyGeo = useMemo(() => {
    const geo = new THREE.SphereGeometry(430, 28, 18);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const top = new THREE.Color(WORLD_COLORS.skyTop);
    const mid = new THREE.Color(WORLD_COLORS.skyMid);
    const horizon = new THREE.Color(WORLD_COLORS.skyHorizon);
    const nadir = new THREE.Color('#cfb9ec');
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const yNorm = THREE.MathUtils.clamp(pos.getY(i) / 430, -1, 1);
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
    const count = 110;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = rand() * Math.PI * 2;
      // Concentrate twinkling stars inside camera's upper-sky band (~8deg to ~45deg elevation)
      const phi = 0.72 + rand() * 0.68;
      const r = 385;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta) - 85;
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

  return (
    <group>
      <mesh geometry={skyGeo} material={skyMat} renderOrder={-2} />
      <points geometry={starGeo} material={starMat} renderOrder={-1} />
    </group>
  );
}

function MountainRingAndAbyss() {
  const { nearPeaks, farPeaks } = useMemo(() => {
    const rand = seeded(8821);
    const near: PeakSpec[] = [];
    const far: PeakSpec[] = [];
    const centerZ = -95;

    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      const dist = 265 + rand() * 28;
      near.push({
        x: Math.cos(angle) * dist,
        y: -30,
        z: centerZ + Math.sin(angle) * dist,
        radius: 68 + rand() * 30,
        height: 36 + rand() * 18,
        rotY: rand() * Math.PI,
        far: false,
      });
    }

    for (let i = 0; i < 26; i++) {
      const angle = ((i + 0.5) / 26) * Math.PI * 2;
      const dist = 330 + rand() * 32;
      far.push({
        x: Math.cos(angle) * dist,
        y: -32,
        z: centerZ + Math.sin(angle) * dist,
        radius: 86 + rand() * 34,
        height: 46 + rand() * 22,
        rotY: rand() * Math.PI,
        far: true,
      });
    }

    return { nearPeaks: near, farPeaks: far };
  }, []);

  const nearRef = useRef<THREE.InstancedMesh>(null);
  const farRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();

    if (nearRef.current) {
      nearPeaks.forEach((p, idx) => {
        dummy.position.set(p.x, p.y + p.height * 0.35, p.z);
        dummy.rotation.set(0, p.rotY, 0);
        dummy.scale.set(p.radius, p.height, p.radius * 0.72);
        dummy.updateMatrix();
        nearRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      nearRef.current.instanceMatrix.needsUpdate = true;
    }

    if (farRef.current) {
      farPeaks.forEach((p, idx) => {
        dummy.position.set(p.x, p.y + p.height * 0.35, p.z);
        dummy.rotation.set(0, p.rotY, 0);
        dummy.scale.set(p.radius, p.height, p.radius * 0.72);
        dummy.updateMatrix();
        farRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      farRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [farPeaks, nearPeaks]);

  // Subtle colossal sunken ruin buttresses down in the lower mist sea
  const abyssButtresses = useMemo(
    () => [
      { x: -125, y: -42, z: -70, w: 66, h: 52, d: 14, rotY: 0.25 },
      { x: -118, y: -46, z: -155, w: 72, h: 58, d: 14, rotY: -0.18 },
      { x: 124, y: -42, z: -85, w: 68, h: 52, d: 14, rotY: -0.22 },
      { x: 118, y: -46, z: -170, w: 74, h: 58, d: 14, rotY: 0.16 },
      { x: 0, y: -48, z: -268, w: 125, h: 54, d: 16, rotY: 0 },
    ],
    [],
  );

  return (
    <group>
      {/* Broad soft rolling pastel mountain ridges matching floating-world horizon */}
      <instancedMesh
        ref={nearRef}
        args={[undefined, undefined, nearPeaks.length]}
        material={WORLD_MATERIALS.mountainNear}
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

      {abyssButtresses.map((wall, idx) => (
        <mesh
          key={idx}
          position={[wall.x, wall.y, wall.z]}
          rotation={[0, wall.rotY, 0]}
          material={WORLD_MATERIALS.ruinMist}
        >
          <boxGeometry args={[wall.w, wall.h, wall.d]} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Gently bobbing low-poly rune spire crystal hovering above sanctuary ruins.
 */
function FloatingSanctuaryCrystal({
  x,
  baseY,
  z,
  phase,
}: {
  readonly x: number;
  readonly baseY: number;
  readonly z: number;
  readonly phase: number;
}) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!ref.current) return;
    const t = state.clock.elapsedTime;
    ref.current.position.y = baseY + Math.sin(t * 1.25 + phase) * 0.24;
    ref.current.rotation.y = t * 0.65 + phase;
  });
  return (
    <mesh ref={ref} position={[x, baseY, z]} material={WORLD_MATERIALS.cyanSeamBright}>
      <octahedronGeometry args={[0.38, 0]} />
    </mesh>
  );
}

/**
 * Anchors Start, Checkpoints 1-5, and the Finish Citadel Keep onto sculpted
 * floating grassy island terraces directly flanking the bridge wings.
 */
function TrackSanctuaryIslands({ track }: { readonly track: TrackConfig }) {
  const wings = useMemo<readonly SanctuaryWingSpec[]>(() => {
    const items: SanctuaryWingSpec[] = [
      // Start Sanctuary twin wings
      { x: -13.2, z: track.startZ - 1, topWidth: 9.2, topDepth: 11.5, underDepth: 10.5, ruinType: 'pillar' },
      { x: 13.2, z: track.startZ - 1, topWidth: 9.2, topDepth: 11.5, underDepth: 10.5, ruinType: 'none' },
    ];

    // Alternate heroic checkpoint terraces + opposite balancing rock clusters
    track.checkpoints.forEach((cp, idx) => {
      const heroLeft = idx % 2 === 0;
      const heroSign = heroLeft ? -1 : 1;
      items.push({
        x: heroSign * 13.6,
        z: cp.z - 0.65,
        topWidth: 9.8,
        topDepth: 10.2,
        underDepth: 11.8 + idx * 0.7,
        ruinType: idx % 3 === 1 ? 'arch' : 'pillar',
      });
      items.push({
        x: -heroSign * 12.1,
        z: cp.z - 0.65,
        topWidth: 6.4,
        topDepth: 7.4,
        underDepth: 8.6,
        ruinType: 'none',
      });
    });

    // Grand Finish Citadel Wings
    items.push(
      { x: -15.4, z: track.finishZ - 3.5, topWidth: 11.6, topDepth: 16.5, underDepth: 15.5, ruinType: 'arch' },
      { x: 15.4, z: track.finishZ - 3.5, topWidth: 11.6, topDepth: 16.5, underDepth: 15.5, ruinType: 'pillar' },
    );

    return items;
  }, [track.checkpoints, track.finishZ, track.startZ]);

  return (
    <group>
      {wings.map((wing, idx) => {
        const outerSign = wing.x < 0 ? -1 : 1;
        const radiusTop = Math.max(wing.topWidth, wing.topDepth) * 0.52;
        return (
          <group key={idx} position={[wing.x, 0, wing.z]}>
            {/* Sculpted faceted polygonal chartreuse-moss island terrace */}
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

            {/* Layered faceted floating stone underbelly */}
            <mesh
              position={[0, -2.2, 0]}
              rotation={[0, (idx * 0.45) % Math.PI, 0]}
              material={WORLD_MATERIALS.islandRockTop}
            >
              <cylinderGeometry
                args={[radiusTop * 0.9, radiusTop * 0.66, 2.7, 7]}
              />
            </mesh>
            <mesh
              position={[outerSign * 0.35, -wing.underDepth * 0.48 - 2.6, 0.2]}
              rotation={[Math.PI, 0.55 + idx * 0.3, 0]}
              material={WORLD_MATERIALS.islandRockDeep}
            >
              <coneGeometry args={[radiusTop * 0.72, wing.underDepth, 6]} />
            </mesh>

            {/* Carved stone terrace retaining rim block */}
            <mesh
              position={[outerSign * (radiusTop * 0.56), -0.04, 0]}
              material={WORLD_MATERIALS.stoneLight}
            >
              <boxGeometry args={[0.9, 0.26, wing.topDepth * 0.52]} />
            </mesh>

            {/* Subtle stone sanctuary ruins beside checkpoint terraces */}
            {wing.ruinType === 'pillar' ? (
              <group position={[outerSign * 1.4, 0, 0]}>
                <mesh position={[0, 1.35, -1.3]} material={WORLD_MATERIALS.ruinStone}>
                  <boxGeometry args={[1.05, 2.7, 1.05]} />
                </mesh>
                <mesh position={[0.45, 0.9, 1.4]} material={WORLD_MATERIALS.stoneMid}>
                  <boxGeometry args={[0.9, 1.8, 0.9]} />
                </mesh>
                <FloatingSanctuaryCrystal x={0} baseY={3.45} z={-1.3} phase={idx * 1.1} />
              </group>
            ) : wing.ruinType === 'arch' ? (
              <group position={[outerSign * 1.5, 0, 0]}>
                <mesh position={[0, 1.9, -1.5]} material={WORLD_MATERIALS.ruinStone}>
                  <boxGeometry args={[0.92, 3.8, 0.92]} />
                </mesh>
                <mesh position={[0, 1.9, 1.5]} material={WORLD_MATERIALS.ruinStone}>
                  <boxGeometry args={[0.92, 3.8, 0.92]} />
                </mesh>
                <mesh position={[0, 3.95, 0]} material={WORLD_MATERIALS.stoneLight}>
                  <boxGeometry args={[1.15, 0.7, 4.1]} />
                </mesh>
                <FloatingSanctuaryCrystal x={0} baseY={4.95} z={0} phase={idx * 1.3} />
              </group>
            ) : null}
          </group>
        );
      })}

      {/* Hero Sky Keep Watchtower beyond Finish Citadel (mirrors reference watchtower) */}
      <group position={[18, 0, track.finishZ - 17]}>
        {/* Supporting rocky base island extending back */}
        <mesh position={[0, -0.35, 0]} material={WORLD_MATERIALS.islandGrass}>
          <boxGeometry args={[16, 0.7, 16]} />
        </mesh>
        <mesh
          position={[0, -4.6, 0]}
          rotation={[Math.PI, 0.35, 0]}
          material={WORLD_MATERIALS.islandRockMid}
        >
          <coneGeometry args={[9.2, 8.8, 6]} />
        </mesh>

        {/* Watchtower Plinth & Main Stone Keep */}
        <mesh position={[0, 2.2, 0]} material={WORLD_MATERIALS.stoneDark}>
          <boxGeometry args={[9.2, 4.4, 9.2]} />
        </mesh>
        <mesh position={[0, 7.6, 0]} material={WORLD_MATERIALS.stoneMid}>
          <boxGeometry args={[7.4, 6.8, 7.4]} />
        </mesh>
        <mesh position={[0, 11.4, 0]} material={WORLD_MATERIALS.stoneLight}>
          <boxGeometry args={[8.4, 1.1, 8.4]} />
        </mesh>
        {/* Corner Crenellations */}
        {[
          [-3.4, -3.4],
          [3.4, -3.4],
          [-3.4, 3.4],
          [3.4, 3.4],
        ].map(([cx, cz], idx) => (
          <mesh
            key={idx}
            position={[cx, 12.6, cz]}
            material={WORLD_MATERIALS.stoneLight}
          >
            <boxGeometry args={[1.55, 1.5, 1.55]} />
          </mesh>
        ))}
        {/* Glowing Cyan Citadel Slit Windows facing down-track */}
        <mesh position={[0, 8.1, 3.76]} material={WORLD_MATERIALS.cyanSeamBright}>
          <boxGeometry args={[0.9, 2.8, 0.14]} />
        </mesh>
        <mesh position={[0, 3.1, 4.68]} material={WORLD_MATERIALS.cyanSeamSoft}>
          <boxGeometry args={[2.1, 3.0, 0.16]} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Curated mid-distance scenic floating islands, autumn broadleaf trees, grass tufts,
 * and soft puffy clouds (zero track intrusion, instanced for laptop efficiency).
 */
function ScenicIslandsFloraAndClouds({ track }: { readonly track: TrackConfig }) {
  const heroIslands = useMemo<readonly FloatingIslandSpec[]>(
    () => [
      { x: -34, y: 1.5, z: -18, rx: 10, rz: 8.5, coneDepth: 14, hasRuins: true },
      { x: 38, y: 3.5, z: -36, rx: 11, rz: 9, coneDepth: 16, hasRuins: false },
      { x: -46, y: 6.2, z: -64, rx: 13.5, rz: 11, coneDepth: 19, hasRuins: true },
      { x: 42, y: -2.0, z: -84, rx: 10.5, rz: 9, coneDepth: 14, hasRuins: false },
      { x: -36, y: -1.5, z: -112, rx: 11.5, rz: 9.5, coneDepth: 15, hasRuins: false },
      { x: 48, y: 5.8, z: -124, rx: 13, rz: 11, coneDepth: 18, hasRuins: true },
      { x: -52, y: 3.2, z: -148, rx: 12, rz: 10, coneDepth: 17, hasRuins: false },
      { x: 36, y: 2.0, z: -162, rx: 10.5, rz: 8.5, coneDepth: 14, hasRuins: false },
      { x: -32, y: 8.5, z: -214, rx: 14, rz: 11, coneDepth: 19, hasRuins: true },
      { x: 54, y: 7.5, z: -222, rx: 13, rz: 10.5, coneDepth: 18, hasRuins: false },
    ],
    [],
  );

  const { trees, tufts, clouds } = useMemo(() => {
    const rand = seeded(9317);
    const treeList: TreeSpec[] = [];
    const tuftList: GrassTuftSpec[] = [];
    const cloudList: CloudPuffSpec[] = [];

    const tints: readonly TreeSpec['tint'][] = ['gold', 'amber', 'rust'];

    // Autumn trees & grass tufts on Start, Checkpoint terraces, and Finish islands
    const sanctuarySpots: readonly { x: number; z: number }[] = [
      { x: -14.8, z: track.startZ + 1.5 },
      { x: 14.5, z: track.startZ - 2.2 },
      ...track.checkpoints.flatMap((cp, idx) => {
        const heroSign = idx % 2 === 0 ? -1 : 1;
        return [
          { x: heroSign * 15.6, z: cp.z + 1.6 },
          { x: heroSign * 14.0, z: cp.z - 3.4 },
          { x: -heroSign * 13.0, z: cp.z - 1.2 },
        ];
      }),
      { x: -16.8, z: track.finishZ - 2.0 },
      { x: -14.4, z: track.finishZ - 7.8 },
      { x: 16.5, z: track.finishZ - 1.5 },
    ];

    sanctuarySpots.forEach((spot, idx) => {
      treeList.push({
        x: spot.x,
        y: -0.02,
        z: spot.z,
        scale: 0.92 + rand() * 0.45,
        rotY: rand() * Math.PI * 2,
        tint: tints[idx % tints.length],
      });
      for (let g = 0; g < 3; g++) {
        tuftList.push({
          x: spot.x + (rand() - 0.5) * 4.2,
          y: 0.02,
          z: spot.z + (rand() - 0.5) * 4.2,
          scale: 0.75 + rand() * 0.55,
          rotY: rand() * Math.PI,
        });
      }
    });

    // Autumn trees & cloud cushions cradling each scenic floating island
    heroIslands.forEach((isl, idx) => {
      const topY = isl.y + 0.55;
      treeList.push({
        x: isl.x + (rand() - 0.5) * isl.rx * 0.6,
        y: topY,
        z: isl.z + (rand() - 0.5) * isl.rz * 0.6,
        scale: 1.05 + rand() * 0.48,
        rotY: rand() * Math.PI * 2,
        tint: tints[(idx + 1) % tints.length],
      });
      treeList.push({
        x: isl.x + (rand() - 0.5) * isl.rx * 0.75,
        y: topY,
        z: isl.z + (rand() - 0.5) * isl.rz * 0.75,
        scale: 0.78 + rand() * 0.35,
        rotY: rand() * Math.PI * 2,
        tint: tints[(idx + 2) % tints.length],
      });

      // Soft multi-puff cloud bank nested neatly beneath scenic island ledges
      const baseCloudY = isl.y - isl.coneDepth * 0.52;
      for (let p = 0; p < 5; p++) {
        const angle = (p / 5) * Math.PI * 2 + rand() * 0.4;
        const spread = p === 0 ? 0 : 4.2 + rand() * 2.8;
        cloudList.push({
          x: isl.x + Math.cos(angle) * spread,
          y: baseCloudY + (p % 2 === 0 ? 0.9 : -0.6) + (rand() - 0.5) * 0.8,
          z: isl.z + Math.sin(angle) * spread,
          sx: (p === 0 ? 6.8 : 4.4) + rand() * 2.4,
          sy: (p === 0 ? 3.1 : 2.3) + rand() * 1.1,
          sz: (p === 0 ? 6.2 : 4.2) + rand() * 2.2,
          soft: p >= 3,
        });
      }
    });

    // Drift cloud clusters beneath bridge gaps (visible through canyon abyss!)
    for (let z = -15; z >= -195; z -= 30) {
      const side = (Math.abs(z) / 30) % 2 === 0 ? -1 : 1;
      for (let p = 0; p < 3; p++) {
        cloudList.push({
          x: side * (16 + p * 6) + (rand() - 0.5) * 4,
          y: -11.5 - rand() * 4,
          z: z + (rand() - 0.5) * 8,
          sx: 7.5 + rand() * 4.5,
          sy: 2.9 + rand() * 1.5,
          sz: 6.5 + rand() * 3.5,
          soft: p === 2,
        });
      }
    }

    // Horizon & lower valley cloud sea cushioning distant lavender mountains
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      const r = 135 + rand() * 95;
      cloudList.push({
        x: Math.cos(angle) * r,
        y: -19 - rand() * 9,
        z: -95 + Math.sin(angle) * r,
        sx: 22 + rand() * 16,
        sy: 5.2 + rand() * 3.6,
        sz: 16 + rand() * 12,
        soft: i % 2 === 0,
      });
    }

    return { trees: treeList, tufts: tuftList, clouds: cloudList };
  }, [heroIslands, track.checkpoints, track.finishZ, track.startZ]);

  const goldTrees = useMemo(() => trees.filter((t) => t.tint === 'gold'), [trees]);
  const amberTrees = useMemo(() => trees.filter((t) => t.tint === 'amber'), [trees]);
  const rustTrees = useMemo(() => trees.filter((t) => t.tint === 'rust'), [trees]);
  const brightClouds = useMemo(() => clouds.filter((c) => !c.soft), [clouds]);
  const softClouds = useMemo(() => clouds.filter((c) => c.soft), [clouds]);

  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const goldCanopyRef = useRef<THREE.InstancedMesh>(null);
  const amberCanopyRef = useRef<THREE.InstancedMesh>(null);
  const rustCanopyRef = useRef<THREE.InstancedMesh>(null);
  const tuftRef = useRef<THREE.InstancedMesh>(null);
  const brightCloudRef = useRef<THREE.InstancedMesh>(null);
  const softCloudRef = useRef<THREE.InstancedMesh>(null);
  const animDummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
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

    const populateCanopies = (
      mesh: THREE.InstancedMesh | null,
      list: readonly TreeSpec[],
    ) => {
      if (!mesh) return;
      let idx = 0;
      for (const t of list) {
        // Main upper rounded autumn crown
        dummy.position.set(t.x, t.y + 3.65 * t.scale, t.z);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(1.45 * t.scale, 1.32 * t.scale, 1.45 * t.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx++, dummy.matrix);

        // Secondary shoulder puff for organic low-poly broadleaf volume
        dummy.position.set(
          t.x + Math.cos(t.rotY) * 0.72 * t.scale,
          t.y + 3.05 * t.scale,
          t.z + Math.sin(t.rotY) * 0.72 * t.scale,
        );
        dummy.scale.set(1.02 * t.scale, 0.96 * t.scale, 1.02 * t.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx++, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    populateCanopies(goldCanopyRef.current, goldTrees);
    populateCanopies(amberCanopyRef.current, amberTrees);
    populateCanopies(rustCanopyRef.current, rustTrees);

    if (tuftRef.current) {
      tufts.forEach((tuft, idx) => {
        dummy.position.set(tuft.x, tuft.y + 0.14 * tuft.scale, tuft.z);
        dummy.rotation.set(0, tuft.rotY, 0);
        dummy.scale.set(tuft.scale, tuft.scale, tuft.scale);
        dummy.updateMatrix();
        tuftRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      tuftRef.current.instanceMatrix.needsUpdate = true;
    }

    if (brightCloudRef.current) {
      brightClouds.forEach((c, idx) => {
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, idx * 0.35, 0);
        dummy.scale.set(c.sx, c.sy, c.sz);
        dummy.updateMatrix();
        brightCloudRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      brightCloudRef.current.instanceMatrix.needsUpdate = true;
    }

    if (softCloudRef.current) {
      softClouds.forEach((c, idx) => {
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, idx * 0.42, 0);
        dummy.scale.set(c.sx, c.sy, c.sz);
        dummy.updateMatrix();
        softCloudRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      softCloudRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [amberTrees, brightClouds, goldTrees, rustTrees, softClouds, trees, tufts]);

  return (
    <group>
      {/* Mid-distance Scenic Floating Islands */}
      {heroIslands.map((isl, idx) => (
        <group key={idx} position={[isl.x, isl.y, isl.z]}>
          {/* Vibrant chartreuse-moss top cap */}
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
          {isl.hasRuins ? (
            <group position={[0, 0.65, 0]}>
              <mesh position={[-1.4, 1.6, 0]} material={WORLD_MATERIALS.ruinStone}>
                <boxGeometry args={[1.1, 3.2, 1.1]} />
              </mesh>
              <mesh position={[1.4, 1.2, 0.8]} material={WORLD_MATERIALS.stoneMid}>
                <boxGeometry args={[1.0, 2.4, 1.0]} />
              </mesh>
            </group>
          ) : null}
        </group>
      ))}

      {/* Instanced Autumn Broadleaf Trees */}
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

      {/* Instanced Grass Tufts */}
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
      <MountainRingAndAbyss />
      <TrackSanctuaryIslands track={track} />
      <ScenicIslandsFloraAndClouds track={track} />
      <AmbientSkyMotes track={track} />
    </group>
  );
}
