import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { TrackConfig } from '@dsa-arena/shared';
import { SHARED_MATERIALS } from './materials';

export interface LowPolySceneryProps {
  readonly track: TrackConfig;
}

interface TreePlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly rotY: number;
}

interface CliffPlacement {
  readonly x: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly rotY: number;
}

interface MountainPlacement {
  readonly x: number;
  readonly z: number;
  readonly radiusScale: number;
  readonly heightScale: number;
  readonly rotY: number;
  readonly hasSnowCap: boolean;
}

interface SimplePropPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly rotY: number;
}

const TEMP_OBJ = new THREE.Object3D();

/** Deterministic pseudo-random helper in [0, 1) so scenery layout is stable across renders. */
function seeded(index: number, salt = 0): number {
  const n = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * Instanced low-poly racing valley inspired by vibrant Roblox obstacle courses:
 * terraced cliffs, distant faceted mountain range, mixed pine and broadleaf trees,
 * trackside crates, boulders, shrubs, and clustered low-poly clouds.
 */
export function LowPolyScenery({ track }: LowPolySceneryProps) {
  const cliffDirtRef = useRef<THREE.InstancedMesh>(null);
  const cliffGrassRef = useRef<THREE.InstancedMesh>(null);
  const mountainRef = useRef<THREE.InstancedMesh>(null);
  const mountainCapRef = useRef<THREE.InstancedMesh>(null);

  const pineTrunkRef = useRef<THREE.InstancedMesh>(null);
  const pineLowerRef = useRef<THREE.InstancedMesh>(null);
  const pineMidRef = useRef<THREE.InstancedMesh>(null);
  const pineTopRef = useRef<THREE.InstancedMesh>(null);

  const broadTrunkRef = useRef<THREE.InstancedMesh>(null);
  const broadCrownRef = useRef<THREE.InstancedMesh>(null);

  const boulderRef = useRef<THREE.InstancedMesh>(null);
  const shrubRef = useRef<THREE.InstancedMesh>(null);
  const crateRef = useRef<THREE.InstancedMesh>(null);
  const cloudPuffRef = useRef<THREE.InstancedMesh>(null);

  const cliffs = useMemo<readonly CliffPlacement[]>(() => {
    const list: CliffPlacement[] = [];
    let i = 0;
    for (let z = track.startZ + 12; z >= track.finishZ - 26; z -= 18) {
      for (const side of [-1, 1] as const) {
        const s1 = seeded(i, 1);
        const s2 = seeded(i, 2);
        const dist = 27 + s1 * 11;
        const heightScale = 0.7 + s2 * 1.1;
        list.push({
          x: side * dist,
          z: z + (s1 - 0.5) * 4,
          sx: 0.9 + s2 * 0.45,
          sy: heightScale,
          sz: 0.95 + s1 * 0.45,
          rotY: (s1 - 0.5) * 0.35,
        });
        i += 1;
      }
    }
    return list;
  }, [track.finishZ, track.startZ]);

  const mountains = useMemo<readonly MountainPlacement[]>(() => {
    const list: MountainPlacement[] = [];
    let i = 0;
    // Left and right valley walls
    for (let z = track.startZ + 20; z >= track.finishZ - 55; z -= 24) {
      for (const side of [-1, 1] as const) {
        const r = seeded(i, 5);
        const h = seeded(i, 6);
        list.push({
          x: side * (54 + r * 20),
          z: z + (h - 0.5) * 8,
          radiusScale: 0.85 + r * 0.65,
          heightScale: 0.8 + h * 0.95,
          rotY: r * Math.PI,
          hasSnowCap: h > 0.35,
        });
        i += 1;
      }
    }
    // Distant horizon mountain backdrop behind Finish Line
    for (let x = -68; x <= 68; x += 17) {
      const r = seeded(i, 9);
      const h = seeded(i, 10);
      list.push({
        x: x + (r - 0.5) * 5,
        z: track.finishZ - 46 - r * 22,
        radiusScale: 0.95 + r * 0.55,
        heightScale: 0.9 + h * 0.9,
        rotY: r * Math.PI,
        hasSnowCap: true,
      });
      i += 1;
    }
    return list;
  }, [track.finishZ, track.startZ]);

  const { pineTrees, broadTrees, boulders, shrubs, crates } = useMemo(() => {
    const pines: TreePlacement[] = [];
    const broads: TreePlacement[] = [];
    const rocks: SimplePropPlacement[] = [];
    const bushes: SimplePropPlacement[] = [];
    const boxCrates: SimplePropPlacement[] = [];

    let i = 0;
    for (let z = track.startZ + 8; z >= track.finishZ - 20; z -= 7) {
      for (const side of [-1, 1] as const) {
        const s1 = seeded(i, 11);
        const s2 = seeded(i, 12);
        const s3 = seeded(i, 13);

        // Place either a multi-tier pine or polyhedral broadleaf tree safely outside road deck
        const treeDist = 11.2 + s1 * 7.2;
        const treeZ = z + (s2 - 0.5) * 3.0;
        const scale = 0.88 + s3 * 0.58;

        if ((i + (side > 0 ? 1 : 0)) % 3 === 0) {
          broads.push({
            x: side * treeDist,
            y: 0,
            z: treeZ,
            scale: scale * 0.95,
            rotY: s1 * Math.PI * 2,
          });
        } else {
          pines.push({
            x: side * treeDist,
            y: 0,
            z: treeZ,
            scale,
            rotY: s2 * Math.PI * 2,
          });
        }

        // Occasional hilltop pine perched near cliffs for strong silhouette depth
        if (i % 4 === 0) {
          pines.push({
            x: side * (23 + s2 * 7),
            y: 4.1 + s3 * 1.4,
            z: z - 2,
            scale: 1.05 + s1 * 0.45,
            rotY: s3 * Math.PI,
          });
        }

        // Low-poly trackside rocks & shrubs between fence and forest
        if (i % 2 === 0) {
          rocks.push({
            x: side * (8.4 + s1 * 3.2),
            y: 0.35 * (0.65 + s2 * 0.55),
            z: z + 1.5,
            sx: 0.7 + s1 * 0.65,
            sy: 0.5 + s2 * 0.45,
            sz: 0.7 + s3 * 0.65,
            rotY: s2 * Math.PI,
          });
        }

        bushes.push({
          x: side * (7.9 + s2 * 2.8),
          y: 0.36,
          z: z - 1.2,
          sx: 0.65 + s3 * 0.55,
          sy: 0.55 + s1 * 0.4,
          sz: 0.65 + s2 * 0.55,
          rotY: s1 * Math.PI,
        });

        i += 1;
      }
    }

    // Scenic wooden crate stacks near the Start paddock & near Finish stadium
    const crateAnchors: ReadonlyArray<readonly [number, number]> = [
      [-8.4, track.startZ + 3.2],
      [8.4, track.startZ + 2.8],
      [-8.6, track.finishZ + 4.5],
      [8.6, track.finishZ + 4.2],
    ];
    for (const [cx, cz] of crateAnchors) {
      boxCrates.push({ x: cx, y: 0.44, z: cz, sx: 1, sy: 1, sz: 1, rotY: 0.15 });
      boxCrates.push({
        x: cx + (cx < 0 ? -0.95 : 0.95),
        y: 0.44,
        z: cz + 0.2,
        sx: 1,
        sy: 1,
        sz: 1,
        rotY: -0.25,
      });
      boxCrates.push({
        x: cx + (cx < 0 ? -0.45 : 0.45),
        y: 1.3,
        z: cz + 0.1,
        sx: 0.95,
        sy: 0.95,
        sz: 0.95,
        rotY: 0.4,
      });
    }

    return {
      pineTrees: pines,
      broadTrees: broads,
      boulders: rocks,
      shrubs: bushes,
      crates: boxCrates,
    };
  }, [track.finishZ, track.startZ]);

  const cloudPuffs = useMemo<readonly SimplePropPlacement[]>(() => {
    const clusters: ReadonlyArray<readonly [number, number, number, number]> = [
      [-26, 26, track.startZ - 16, 1.0],
      [28, 29, track.startZ - 48, 1.15],
      [-30, 27, track.startZ - 92, 1.2],
      [26, 30, track.startZ - 132, 1.05],
      [-22, 28, track.finishZ - 10, 1.25],
      [24, 26, track.finishZ - 26, 1.1],
    ];
    const puffs: SimplePropPlacement[] = [];
    clusters.forEach(([cx, cy, cz, s], idx) => {
      puffs.push({ x: cx, y: cy, z: cz, sx: 3.4 * s, sy: 1.5 * s, sz: 2.3 * s, rotY: idx * 0.4 });
      puffs.push({
        x: cx - 2.3 * s,
        y: cy - 0.3 * s,
        z: cz + 0.4 * s,
        sx: 2.3 * s,
        sy: 1.1 * s,
        sz: 1.8 * s,
        rotY: idx * 0.7,
      });
      puffs.push({
        x: cx + 2.4 * s,
        y: cy - 0.25 * s,
        z: cz - 0.3 * s,
        sx: 2.5 * s,
        sy: 1.2 * s,
        sz: 1.9 * s,
        rotY: idx * 0.9,
      });
    });
    return puffs;
  }, [track.finishZ, track.startZ]);

  const snowMountainList = useMemo(
    () => mountains.filter((m) => m.hasSnowCap),
    [mountains],
  );

  useLayoutEffect(() => {
    if (cliffDirtRef.current && cliffGrassRef.current) {
      cliffs.forEach((c, idx) => {
        const cliffH = 4.6 * c.sy;
        TEMP_OBJ.position.set(c.x, cliffH / 2 - 0.3, c.z);
        TEMP_OBJ.rotation.set(0, c.rotY, 0);
        TEMP_OBJ.scale.set(c.sx, c.sy, c.sz);
        TEMP_OBJ.updateMatrix();
        cliffDirtRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);

        TEMP_OBJ.position.set(c.x, cliffH + 0.2, c.z);
        TEMP_OBJ.rotation.set(0, c.rotY, 0);
        TEMP_OBJ.scale.set(c.sx * 1.04, 1, c.sz * 1.04);
        TEMP_OBJ.updateMatrix();
        cliffGrassRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      cliffDirtRef.current.instanceMatrix.needsUpdate = true;
      cliffGrassRef.current.instanceMatrix.needsUpdate = true;
    }

    if (mountainRef.current) {
      mountains.forEach((m, idx) => {
        const h = 34 * m.heightScale;
        TEMP_OBJ.position.set(m.x, h / 2 - 1, m.z);
        TEMP_OBJ.rotation.set(0, m.rotY, 0);
        TEMP_OBJ.scale.set(m.radiusScale, m.heightScale, m.radiusScale);
        TEMP_OBJ.updateMatrix();
        mountainRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      mountainRef.current.instanceMatrix.needsUpdate = true;
    }

    if (mountainCapRef.current) {
      snowMountainList.forEach((m, idx) => {
        const fullH = 34 * m.heightScale;
        const capH = 10.5 * m.heightScale;
        TEMP_OBJ.position.set(m.x, fullH - capH / 2 - 0.9, m.z);
        TEMP_OBJ.rotation.set(0, m.rotY, 0);
        TEMP_OBJ.scale.set(m.radiusScale * 0.32, m.heightScale * 0.31, m.radiusScale * 0.32);
        TEMP_OBJ.updateMatrix();
        mountainCapRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      mountainCapRef.current.instanceMatrix.needsUpdate = true;
    }

    if (
      pineTrunkRef.current &&
      pineLowerRef.current &&
      pineMidRef.current &&
      pineTopRef.current
    ) {
      pineTrees.forEach((t, idx) => {
        TEMP_OBJ.position.set(t.x, t.y + 0.95 * t.scale, t.z);
        TEMP_OBJ.rotation.set(0, t.rotY, 0);
        TEMP_OBJ.scale.set(t.scale, t.scale, t.scale);
        TEMP_OBJ.updateMatrix();
        pineTrunkRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);

        TEMP_OBJ.position.set(t.x, t.y + 2.35 * t.scale, t.z);
        TEMP_OBJ.rotation.set(0, t.rotY + 0.15, 0);
        TEMP_OBJ.scale.set(t.scale, t.scale, t.scale);
        TEMP_OBJ.updateMatrix();
        pineLowerRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);

        TEMP_OBJ.position.set(t.x, t.y + 3.55 * t.scale, t.z);
        TEMP_OBJ.rotation.set(0, t.rotY + 0.55, 0);
        TEMP_OBJ.scale.set(t.scale * 0.78, t.scale * 0.85, t.scale * 0.78);
        TEMP_OBJ.updateMatrix();
        pineMidRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);

        TEMP_OBJ.position.set(t.x, t.y + 4.55 * t.scale, t.z);
        TEMP_OBJ.rotation.set(0, t.rotY + 0.95, 0);
        TEMP_OBJ.scale.set(t.scale * 0.55, t.scale * 0.7, t.scale * 0.55);
        TEMP_OBJ.updateMatrix();
        pineTopRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      pineTrunkRef.current.instanceMatrix.needsUpdate = true;
      pineLowerRef.current.instanceMatrix.needsUpdate = true;
      pineMidRef.current.instanceMatrix.needsUpdate = true;
      pineTopRef.current.instanceMatrix.needsUpdate = true;
    }

    if (broadTrunkRef.current && broadCrownRef.current) {
      broadTrees.forEach((t, idx) => {
        TEMP_OBJ.position.set(t.x, t.y + 1.15 * t.scale, t.z);
        TEMP_OBJ.rotation.set(0, t.rotY, 0);
        TEMP_OBJ.scale.set(t.scale, t.scale, t.scale);
        TEMP_OBJ.updateMatrix();
        broadTrunkRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);

        TEMP_OBJ.position.set(t.x, t.y + 2.95 * t.scale, t.z);
        TEMP_OBJ.rotation.set(0.15, t.rotY, 0.1);
        TEMP_OBJ.scale.set(t.scale * 1.15, t.scale * 0.95, t.scale * 1.15);
        TEMP_OBJ.updateMatrix();
        broadCrownRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      broadTrunkRef.current.instanceMatrix.needsUpdate = true;
      broadCrownRef.current.instanceMatrix.needsUpdate = true;
    }

    const applySimple = (
      mesh: THREE.InstancedMesh | null,
      items: readonly SimplePropPlacement[],
    ) => {
      if (!mesh) return;
      items.forEach((item, idx) => {
        TEMP_OBJ.position.set(item.x, item.y, item.z);
        TEMP_OBJ.rotation.set(0, item.rotY, 0);
        TEMP_OBJ.scale.set(item.sx, item.sy, item.sz);
        TEMP_OBJ.updateMatrix();
        mesh.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };

    applySimple(boulderRef.current, boulders);
    applySimple(shrubRef.current, shrubs);
    applySimple(crateRef.current, crates);
    applySimple(cloudPuffRef.current, cloudPuffs);
  }, [boulders, broadTrees, cliffs, cloudPuffs, crates, mountains, pineTrees, shrubs, snowMountainList]);

  return (
    <group>
      {/* Terraced Valley Cliffs & Rolling Green Tops */}
      <instancedMesh
        ref={cliffDirtRef}
        args={[undefined, undefined, cliffs.length]}
        material={SHARED_MATERIALS.cliffDirt}
      >
        <boxGeometry args={[14, 4.6, 17]} />
      </instancedMesh>
      <instancedMesh
        ref={cliffGrassRef}
        args={[undefined, undefined, cliffs.length]}
        material={SHARED_MATERIALS.grassHill}
      >
        <boxGeometry args={[14.5, 1.0, 17.5]} />
      </instancedMesh>

      {/* Distant Faceted Mountain Range + Snow Caps */}
      <instancedMesh
        ref={mountainRef}
        args={[undefined, undefined, mountains.length]}
        material={SHARED_MATERIALS.mountainFar}
      >
        <coneGeometry args={[16, 34, 5]} />
      </instancedMesh>
      <instancedMesh
        ref={mountainCapRef}
        args={[undefined, undefined, snowMountainList.length]}
        material={SHARED_MATERIALS.mountainPeak}
      >
        <coneGeometry args={[16.1, 34, 5]} />
      </instancedMesh>

      {/* Mixed 3-Tier Stylized Pine Trees */}
      <instancedMesh
        ref={pineTrunkRef}
        args={[undefined, undefined, pineTrees.length]}
        material={SHARED_MATERIALS.trunk}
      >
        <cylinderGeometry args={[0.26, 0.36, 1.9, 6]} />
      </instancedMesh>
      <instancedMesh
        ref={pineLowerRef}
        args={[undefined, undefined, pineTrees.length]}
        material={SHARED_MATERIALS.foliageA}
      >
        <coneGeometry args={[1.8, 2.2, 6]} />
      </instancedMesh>
      <instancedMesh
        ref={pineMidRef}
        args={[undefined, undefined, pineTrees.length]}
        material={SHARED_MATERIALS.foliageB}
      >
        <coneGeometry args={[1.7, 2.0, 6]} />
      </instancedMesh>
      <instancedMesh
        ref={pineTopRef}
        args={[undefined, undefined, pineTrees.length]}
        material={SHARED_MATERIALS.foliageBright}
      >
        <coneGeometry args={[1.45, 1.8, 6]} />
      </instancedMesh>

      {/* Polyhedral Broadleaf Trees */}
      <instancedMesh
        ref={broadTrunkRef}
        args={[undefined, undefined, broadTrees.length]}
        material={SHARED_MATERIALS.trunk}
      >
        <cylinderGeometry args={[0.24, 0.34, 2.3, 6]} />
      </instancedMesh>
      <instancedMesh
        ref={broadCrownRef}
        args={[undefined, undefined, broadTrees.length]}
        material={SHARED_MATERIALS.foliageBroad}
      >
        <dodecahedronGeometry args={[1.45, 0]} />
      </instancedMesh>

      {/* Low-Poly Boulders, Trackside Shrubs & Crate Props */}
      <instancedMesh
        ref={boulderRef}
        args={[undefined, undefined, boulders.length]}
        material={SHARED_MATERIALS.cliffRock}
      >
        <dodecahedronGeometry args={[0.9, 0]} />
      </instancedMesh>
      <instancedMesh
        ref={shrubRef}
        args={[undefined, undefined, shrubs.length]}
        material={SHARED_MATERIALS.foliageBright}
      >
        <icosahedronGeometry args={[0.68, 0]} />
      </instancedMesh>
      <instancedMesh
        ref={crateRef}
        args={[undefined, undefined, crates.length]}
        material={SHARED_MATERIALS.crateWood}
      >
        <boxGeometry args={[0.88, 0.88, 0.88]} />
      </instancedMesh>

      {/* Sculpted Multi-Puff Low-Poly Clouds */}
      <instancedMesh
        ref={cloudPuffRef}
        args={[undefined, undefined, cloudPuffs.length]}
        material={SHARED_MATERIALS.cloud}
      >
        <icosahedronGeometry args={[1.0, 0]} />
      </instancedMesh>
    </group>
  );
}
