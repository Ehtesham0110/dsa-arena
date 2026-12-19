import type { RefObject } from 'react';
import * as THREE from 'three';
import type { PlayerId } from '../engine';
import { SHARED_MATERIALS } from './materials';

export interface CharacterModelProps {
  readonly playerId?: PlayerId;
  readonly bodyGroupRef?: RefObject<THREE.Group | null>;
  readonly leftLegRef?: RefObject<THREE.Group | null>;
  readonly rightLegRef?: RefObject<THREE.Group | null>;
  readonly leftArmRef?: RefObject<THREE.Group | null>;
  readonly rightArmRef?: RefObject<THREE.Group | null>;
  readonly markerRef?: RefObject<THREE.Mesh | null>;
  readonly showMarker?: boolean;
}

/**
 * Reusable blocky low-poly futuristic racer rig shared by the racing arena and 3D lobby.
 */
export function CharacterModel({
  playerId = 'player1',
  bodyGroupRef,
  leftLegRef,
  rightLegRef,
  leftArmRef,
  rightArmRef,
  markerRef,
  showMarker = true,
}: CharacterModelProps) {
  const isPlayer1 = playerId === 'player1';
  const bodyMat = isPlayer1 ? SHARED_MATERIALS.p1Body : SHARED_MATERIALS.p2Body;
  const pantsMat = isPlayer1 ? SHARED_MATERIALS.p1Pants : SHARED_MATERIALS.p2Pants;
  const badgeMat = isPlayer1
    ? SHARED_MATERIALS.lane1Light
    : SHARED_MATERIALS.lane2Light;
  const neonTrimMat = isPlayer1
    ? SHARED_MATERIALS.p1NeonTrim
    : SHARED_MATERIALS.p2NeonTrim;
  const markerMat = isPlayer1
    ? SHARED_MATERIALS.lane1Accent
    : SHARED_MATERIALS.lane2Accent;

  return (
    <>
      <group ref={bodyGroupRef}>
        {/* Left Leg + Racer Boot */}
        <group ref={leftLegRef} position={[-0.22, 0.72, 0]}>
          <mesh position={[0, -0.26, 0]} material={pantsMat}>
            <boxGeometry args={[0.35, 0.52, 0.39]} />
          </mesh>
          <mesh position={[0, -0.61, -0.02]} material={SHARED_MATERIALS.racerBoots}>
            <boxGeometry args={[0.37, 0.2, 0.44]} />
          </mesh>
          <mesh position={[0, -0.53, -0.23]} material={neonTrimMat}>
            <boxGeometry args={[0.26, 0.04, 0.03]} />
          </mesh>
        </group>

        {/* Right Leg + Racer Boot */}
        <group ref={rightLegRef} position={[0.22, 0.72, 0]}>
          <mesh position={[0, -0.26, 0]} material={pantsMat}>
            <boxGeometry args={[0.35, 0.52, 0.39]} />
          </mesh>
          <mesh position={[0, -0.61, -0.02]} material={SHARED_MATERIALS.racerBoots}>
            <boxGeometry args={[0.37, 0.2, 0.44]} />
          </mesh>
          <mesh position={[0, -0.53, -0.23]} material={neonTrimMat}>
            <boxGeometry args={[0.26, 0.04, 0.03]} />
          </mesh>
        </group>

        {/* Torso + Tech Belt + Chest Harness */}
        <mesh position={[0, 1.18, 0]} material={bodyMat}>
          <boxGeometry args={[0.9, 0.84, 0.48]} />
        </mesh>
        {/* Waist Belt */}
        <mesh position={[0, 0.78, 0]} material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.92, 0.12, 0.51]} />
        </mesh>
        <mesh position={[0, 0.78, -0.26]} material={neonTrimMat}>
          <boxGeometry args={[0.22, 0.07, 0.03]} />
        </mesh>
        {/* Chest & Back Reactor Plate */}
        <mesh position={[0, 1.24, -0.25]} material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.56, 0.42, 0.05]} />
        </mesh>
        <mesh position={[0, 1.24, -0.28]} material={neonTrimMat}>
          <boxGeometry args={[0.28, 0.12, 0.03]} />
        </mesh>
        <mesh position={[0, 1.22, 0.25]} material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.52, 0.46, 0.05]} />
        </mesh>
        <mesh position={[0, 1.22, 0.28]} material={badgeMat}>
          <boxGeometry args={[0.3, 0.18, 0.03]} />
        </mesh>

        {/* Left Arm + Shoulder Pauldron + Forearm Bracer */}
        <group ref={leftArmRef} position={[-0.63, 1.5, 0]}>
          <mesh position={[0, -0.02, 0]} material={SHARED_MATERIALS.racerArmor}>
            <boxGeometry args={[0.35, 0.22, 0.42]} />
          </mesh>
          <mesh position={[0, -0.34, 0]} material={bodyMat}>
            <boxGeometry args={[0.29, 0.68, 0.34]} />
          </mesh>
          <mesh position={[0, -0.52, 0]} material={SHARED_MATERIALS.racerArmor}>
            <boxGeometry args={[0.31, 0.22, 0.36]} />
          </mesh>
          <mesh position={[-0.15, -0.52, 0]} material={neonTrimMat}>
            <boxGeometry args={[0.03, 0.14, 0.2]} />
          </mesh>
          <mesh position={[0, -0.74, 0]} material={SHARED_MATERIALS.skin}>
            <boxGeometry args={[0.25, 0.15, 0.28]} />
          </mesh>
        </group>

        {/* Right Arm + Shoulder Pauldron + Forearm Bracer */}
        <group ref={rightArmRef} position={[0.63, 1.5, 0]}>
          <mesh position={[0, -0.02, 0]} material={SHARED_MATERIALS.racerArmor}>
            <boxGeometry args={[0.35, 0.22, 0.42]} />
          </mesh>
          <mesh position={[0, -0.34, 0]} material={bodyMat}>
            <boxGeometry args={[0.29, 0.68, 0.34]} />
          </mesh>
          <mesh position={[0, -0.52, 0]} material={SHARED_MATERIALS.racerArmor}>
            <boxGeometry args={[0.31, 0.22, 0.36]} />
          </mesh>
          <mesh position={[0.15, -0.52, 0]} material={neonTrimMat}>
            <boxGeometry args={[0.03, 0.14, 0.2]} />
          </mesh>
          <mesh position={[0, -0.74, 0]} material={SHARED_MATERIALS.skin}>
            <boxGeometry args={[0.25, 0.15, 0.28]} />
          </mesh>
        </group>

        {/* Head */}
        <mesh position={[0, 1.9, 0]} material={SHARED_MATERIALS.skin}>
          <boxGeometry args={[0.6, 0.56, 0.56]} />
        </mesh>

        {/* Sleek Visor (-Z) + Racer Cap/Helmet Crown & Brim */}
        <mesh position={[0, 1.92, -0.285]} material={SHARED_MATERIALS.visor}>
          <boxGeometry args={[0.48, 0.17, 0.05]} />
        </mesh>
        <mesh position={[0, 2.21, 0.01]} material={bodyMat}>
          <boxGeometry args={[0.65, 0.14, 0.62]} />
        </mesh>
        <mesh position={[0, 2.15, -0.32]} material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.62, 0.07, 0.14]} />
        </mesh>
        <mesh position={[0, 2.23, -0.29]} material={neonTrimMat}>
          <boxGeometry args={[0.34, 0.04, 0.03]} />
        </mesh>
      </group>

      {showMarker ? (
        <mesh
          ref={markerRef}
          position={[0, 2.65, 0]}
          rotation={[0, 0, Math.PI / 4]}
          material={markerMat}
        >
          <octahedronGeometry args={[0.22, 0]} />
        </mesh>
      ) : null}
    </>
  );
}
