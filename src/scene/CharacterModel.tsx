import { useEffect, useMemo } from 'react';
import type { RefObject } from 'react';
import * as THREE from 'three';
import type { PlayerId } from '../engine';
import { getAccentEmissive, getVisorEmissive } from '../profile';
import type { CharacterAccessoryId, CharacterAppearance } from '../profile';
import { SHARED_MATERIALS } from './materials';

export interface CharacterModelProps {
  readonly playerId?: PlayerId;
  readonly appearance?: CharacterAppearance;
  readonly bodyGroupRef?: RefObject<THREE.Group | null>;
  readonly leftLegRef?: RefObject<THREE.Group | null>;
  readonly rightLegRef?: RefObject<THREE.Group | null>;
  readonly leftArmRef?: RefObject<THREE.Group | null>;
  readonly rightArmRef?: RefObject<THREE.Group | null>;
  readonly markerRef?: RefObject<THREE.Mesh | null>;
  readonly showMarker?: boolean;
}

interface CustomCharacterMaterials {
  readonly body: THREE.MeshStandardMaterial;
  readonly pants: THREE.MeshStandardMaterial;
  readonly neonTrim: THREE.MeshStandardMaterial;
  readonly visor: THREE.MeshStandardMaterial;
  readonly badge: THREE.MeshStandardMaterial;
}

function createCustomCharacterMaterials(): CustomCharacterMaterials {
  return {
    body: new THREE.MeshStandardMaterial({ roughness: 0.48, metalness: 0.18 }),
    pants: new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.1 }),
    neonTrim: new THREE.MeshStandardMaterial({
      emissiveIntensity: 0.75,
      roughness: 0.3,
      metalness: 0.2,
    }),
    visor: new THREE.MeshStandardMaterial({
      emissiveIntensity: 0.3,
      roughness: 0.2,
      metalness: 0.5,
    }),
    badge: new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.1 }),
  };
}

function applyAppearanceToMaterials(
  mats: CustomCharacterMaterials,
  appearance: CharacterAppearance,
): void {
  mats.body.color.set(appearance.primaryColor);
  mats.pants.color.set(appearance.primaryColor).multiplyScalar(0.62);
  mats.neonTrim.color.set(appearance.accentColor);
  mats.neonTrim.emissive.set(getAccentEmissive(appearance.accentColor));
  mats.visor.color.set(appearance.visorColor);
  mats.visor.emissive.set(getVisorEmissive(appearance.visorColor));
  mats.badge.color.set(appearance.accentColor);
}

function disposeCustomMaterials(mats: CustomCharacterMaterials): void {
  mats.body.dispose();
  mats.pants.dispose();
  mats.neonTrim.dispose();
  mats.visor.dispose();
  mats.badge.dispose();
}

function CharacterAccessory({
  accessory,
  bodyMat,
  neonTrimMat,
}: {
  readonly accessory: CharacterAccessoryId;
  readonly bodyMat: THREE.MeshStandardMaterial;
  readonly neonTrimMat: THREE.MeshStandardMaterial;
}) {
  if (accessory === 'fin') {
    return (
      <group>
        <mesh position={[0, 2.34, 0.04]} material={bodyMat}>
          <boxGeometry args={[0.1, 0.18, 0.56]} />
        </mesh>
        <mesh position={[0, 2.42, 0.06]} material={neonTrimMat}>
          <boxGeometry args={[0.06, 0.05, 0.44]} />
        </mesh>
      </group>
    );
  }

  if (accessory === 'jetpack') {
    return (
      <group position={[0, 1.24, 0.38]}>
        <mesh material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.62, 0.56, 0.24]} />
        </mesh>
        <mesh position={[-0.18, -0.26, 0]} material={neonTrimMat}>
          <boxGeometry args={[0.16, 0.14, 0.16]} />
        </mesh>
        <mesh position={[0.18, -0.26, 0]} material={neonTrimMat}>
          <boxGeometry args={[0.16, 0.14, 0.16]} />
        </mesh>
      </group>
    );
  }

  if (accessory === 'antenna') {
    return (
      <group position={[0.36, 2.18, 0.12]}>
        <mesh material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.1, 0.14, 0.14]} />
        </mesh>
        <mesh position={[0.02, 0.28, 0]} material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.04, 0.46, 0.04]} />
        </mesh>
        <mesh position={[0.02, 0.53, 0]} material={neonTrimMat}>
          <boxGeometry args={[0.09, 0.09, 0.09]} />
        </mesh>
      </group>
    );
  }

  if (accessory === 'winglet') {
    return (
      <group position={[0, 1.32, 0.32]}>
        <mesh material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.42, 0.34, 0.12]} />
        </mesh>
        <mesh position={[-0.46, 0.08, 0.08]} rotation={[0, 0.25, 0.35]} material={bodyMat}>
          <boxGeometry args={[0.56, 0.18, 0.05]} />
        </mesh>
        <mesh position={[0.46, 0.08, 0.08]} rotation={[0, -0.25, -0.35]} material={bodyMat}>
          <boxGeometry args={[0.56, 0.18, 0.05]} />
        </mesh>
        <mesh position={[-0.58, 0.12, 0.08]} rotation={[0, 0.25, 0.35]} material={neonTrimMat}>
          <boxGeometry args={[0.26, 0.04, 0.06]} />
        </mesh>
        <mesh position={[0.58, 0.12, 0.08]} rotation={[0, -0.25, -0.35]} material={neonTrimMat}>
          <boxGeometry args={[0.26, 0.04, 0.06]} />
        </mesh>
      </group>
    );
  }

  return null;
}

/**
 * Reusable blocky low-poly futuristic racer rig shared by the racing arena and 3D lobby.
 * When `appearance` is supplied, isolated player-specific materials are used so
 * global `SHARED_MATERIALS` are never mutated and Player 2 stays unaffected.
 */
export function CharacterModel({
  playerId = 'player1',
  appearance,
  bodyGroupRef,
  leftLegRef,
  rightLegRef,
  leftArmRef,
  rightArmRef,
  markerRef,
  showMarker = true,
}: CharacterModelProps) {
  const isPlayer1 = playerId === 'player1';
  const useCustom = appearance !== undefined;

  const customMaterials = useMemo(
    () => (useCustom ? createCustomCharacterMaterials() : null),
    [useCustom],
  );

  // Sync colors onto isolated material instances without re-allocating on each tweak
  useMemo(() => {
    if (customMaterials && appearance) {
      applyAppearanceToMaterials(customMaterials, appearance);
    }
  }, [customMaterials, appearance]);

  useEffect(() => {
    if (!customMaterials) {
      return;
    }
    return () => {
      disposeCustomMaterials(customMaterials);
    };
  }, [customMaterials]);

  const bodyMat = customMaterials
    ? customMaterials.body
    : isPlayer1
      ? SHARED_MATERIALS.p1Body
      : SHARED_MATERIALS.p2Body;
  const pantsMat = customMaterials
    ? customMaterials.pants
    : isPlayer1
      ? SHARED_MATERIALS.p1Pants
      : SHARED_MATERIALS.p2Pants;
  const badgeMat = customMaterials
    ? customMaterials.badge
    : isPlayer1
      ? SHARED_MATERIALS.lane1Light
      : SHARED_MATERIALS.lane2Light;
  const neonTrimMat = customMaterials
    ? customMaterials.neonTrim
    : isPlayer1
      ? SHARED_MATERIALS.p1NeonTrim
      : SHARED_MATERIALS.p2NeonTrim;
  const visorMat = customMaterials ? customMaterials.visor : SHARED_MATERIALS.visor;
  const markerMat = isPlayer1
    ? SHARED_MATERIALS.lane1Accent
    : SHARED_MATERIALS.lane2Accent;
  const accessory: CharacterAccessoryId = appearance?.accessory ?? 'none';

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
        <mesh position={[0, 1.92, -0.285]} material={visorMat}>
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

        {/* Optional lightweight primitive accessory */}
        <CharacterAccessory
          accessory={accessory}
          bodyMat={bodyMat}
          neonTrimMat={neonTrimMat}
        />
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
