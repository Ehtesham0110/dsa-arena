import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { TrackConfig } from '../engine';
import { SHARED_MATERIALS } from './materials';

export interface LowPolySceneryProps {
  readonly track: TrackConfig;
}

interface TreePlacement {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
}

const TEMP_OBJ = new THREE.Object3D();

export function LowPolyScenery({ track }: LowPolySceneryProps) {
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const foliageLowerRef = useRef<THREE.InstancedMesh>(null);
  const foliageUpperRef = useRef<THREE.InstancedMesh>(null);
  const pylonRef = useRef<THREE.InstancedMesh>(null);

  const trees = useMemo<readonly TreePlacement[]>(() => {
    const list: TreePlacement[] = [];
    let index = 0;
    for (let z = track.startZ + 6; z >= track.finishZ - 14; z -= 8) {
      const jitter = ((index % 3) - 1) * 1.4;
      const scaleA = 0.85 + (index % 4) * 0.14;
      const scaleB = 0.9 + ((index + 2) % 3) * 0.16;

      list.push({ x: -11.5 - (index % 2) * 3.5 + jitter, z, scale: scaleA });
      list.push({ x: 11.5 + ((index + 1) % 2) * 3.5 - jitter, z, scale: scaleB });
      index += 1;
    }
    return list;
  }, [track.finishZ, track.startZ]);

  const pylonPositions = useMemo(() => {
    const list: Array<[number, number]> = [];
    for (let z = track.startZ + 4; z >= track.finishZ - 8; z -= 10) {
      list.push([-7.6, z]);
      list.push([7.6, z]);
    }
    return list;
  }, [track.finishZ, track.startZ]);

  const clouds = useMemo(() => {
    const centerZ = (track.startZ + track.finishZ) / 2;
    return [
      { pos: [-22, 22, track.startZ - 12] as const, scale: [7, 1.8, 3.8] as const },
      { pos: [24, 25, centerZ] as const, scale: [8.5, 2.0, 4.2] as const },
      { pos: [-18, 24, track.finishZ + 8] as const, scale: [7.5, 1.7, 3.6] as const },
      { pos: [20, 21, track.finishZ - 18] as const, scale: [6.5, 1.6, 3.5] as const },
    ];
  }, [track.finishZ, track.startZ]);

  useLayoutEffect(() => {
    if (trunkRef.current && foliageLowerRef.current && foliageUpperRef.current) {
      trees.forEach((tree, idx) => {
        TEMP_OBJ.position.set(tree.x, 1.0 * tree.scale, tree.z);
        TEMP_OBJ.rotation.set(0, 0, 0);
        TEMP_OBJ.scale.set(tree.scale, tree.scale, tree.scale);
        TEMP_OBJ.updateMatrix();
        trunkRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);

        TEMP_OBJ.position.set(tree.x, 2.55 * tree.scale, tree.z);
        TEMP_OBJ.rotation.set(0, (idx % 4) * 0.4, 0);
        TEMP_OBJ.scale.set(tree.scale, tree.scale, tree.scale);
        TEMP_OBJ.updateMatrix();
        foliageLowerRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);

        TEMP_OBJ.position.set(tree.x, 3.85 * tree.scale, tree.z);
        TEMP_OBJ.rotation.set(0, (idx % 4) * 0.4 + 0.3, 0);
        TEMP_OBJ.scale.set(tree.scale * 0.72, tree.scale * 0.8, tree.scale * 0.72);
        TEMP_OBJ.updateMatrix();
        foliageUpperRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });

      trunkRef.current.instanceMatrix.needsUpdate = true;
      foliageLowerRef.current.instanceMatrix.needsUpdate = true;
      foliageUpperRef.current.instanceMatrix.needsUpdate = true;
    }

    if (pylonRef.current) {
      pylonPositions.forEach(([x, z], idx) => {
        TEMP_OBJ.position.set(x, 0.75, z);
        TEMP_OBJ.rotation.set(0, 0, 0);
        TEMP_OBJ.scale.set(1, 1, 1);
        TEMP_OBJ.updateMatrix();
        pylonRef.current!.setMatrixAt(idx, TEMP_OBJ.matrix);
      });
      pylonRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [pylonPositions, trees]);

  return (
    <group>
      {/* Instanced low-poly blocky trees (3 draw calls total) */}
      <instancedMesh
        ref={trunkRef}
        args={[undefined, undefined, trees.length]}
        material={SHARED_MATERIALS.trunk}
      >
        <boxGeometry args={[0.65, 2.0, 0.65]} />
      </instancedMesh>
      <instancedMesh
        ref={foliageLowerRef}
        args={[undefined, undefined, trees.length]}
        material={SHARED_MATERIALS.foliageA}
      >
        <coneGeometry args={[1.65, 2.2, 6]} />
      </instancedMesh>
      <instancedMesh
        ref={foliageUpperRef}
        args={[undefined, undefined, trees.length]}
        material={SHARED_MATERIALS.foliageB}
      >
        <coneGeometry args={[1.35, 1.9, 6]} />
      </instancedMesh>

      {/* Instanced outer arena pylons */}
      <instancedMesh
        ref={pylonRef}
        args={[undefined, undefined, pylonPositions.length]}
        material={SHARED_MATERIALS.gatePillar}
      >
        <boxGeometry args={[0.35, 1.5, 0.35]} />
      </instancedMesh>

      {/* Lightweight blocky clouds */}
      {clouds.map((cloud, idx) => (
        <mesh
          key={idx}
          position={cloud.pos}
          material={SHARED_MATERIALS.cloud}
        >
          <boxGeometry args={cloud.scale} />
        </mesh>
      ))}
    </group>
  );
}
