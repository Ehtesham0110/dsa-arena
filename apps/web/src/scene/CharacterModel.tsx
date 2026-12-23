import { useEffect, useMemo } from 'react';
import type { RefObject } from 'react';
import * as THREE from 'three';
import type { PlayerId } from '@dsa-arena/shared';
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
    body: new THREE.MeshStandardMaterial({ roughness: 0.46, metalness: 0.16 }),
    pants: new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.08 }),
    neonTrim: new THREE.MeshStandardMaterial({
      emissiveIntensity: 0.65,
      roughness: 0.32,
      metalness: 0.18,
    }),
    visor: new THREE.MeshStandardMaterial({
      emissiveIntensity: 0.38,
      roughness: 0.18,
      metalness: 0.55,
    }),
    badge: new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.12 }),
  };
}

function applyAppearanceToMaterials(
  mats: CustomCharacterMaterials,
  appearance: CharacterAppearance,
): void {
  mats.body.color.set(appearance.primaryColor);
  // Deepen primary color into balanced cargo-trouser shade so jacket & pants separate cleanly
  mats.pants.color.set(appearance.primaryColor).multiplyScalar(0.45);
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
        <mesh position={[0, 2.34, 0.02]} rotation={[-0.18, 0, 0]} material={bodyMat}>
          <boxGeometry args={[0.1, 0.22, 0.54]} />
        </mesh>
        <mesh position={[0, 2.43, 0.04]} rotation={[-0.18, 0, 0]} material={neonTrimMat}>
          <boxGeometry args={[0.05, 0.06, 0.44]} />
        </mesh>
      </group>
    );
  }

  if (accessory === 'jetpack') {
    return (
      <group position={[0, 1.24, 0.37]}>
        <mesh material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.58, 0.54, 0.22]} />
        </mesh>
        <mesh position={[-0.18, 0.04, 0.04]} material={bodyMat}>
          <cylinderGeometry args={[0.1, 0.11, 0.5, 8]} />
        </mesh>
        <mesh position={[0.18, 0.04, 0.04]} material={bodyMat}>
          <cylinderGeometry args={[0.1, 0.11, 0.5, 8]} />
        </mesh>
        <mesh position={[-0.18, -0.25, 0.04]} material={neonTrimMat}>
          <cylinderGeometry args={[0.07, 0.1, 0.14, 8]} />
        </mesh>
        <mesh position={[0.18, -0.25, 0.04]} material={neonTrimMat}>
          <cylinderGeometry args={[0.07, 0.1, 0.14, 8]} />
        </mesh>
      </group>
    );
  }

  if (accessory === 'antenna') {
    return (
      <group position={[0.35, 2.12, 0.1]}>
        <mesh material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.1, 0.14, 0.14]} />
        </mesh>
        <mesh position={[0.02, 0.28, 0]} material={SHARED_MATERIALS.racerArmor}>
          <cylinderGeometry args={[0.02, 0.028, 0.48, 6]} />
        </mesh>
        <mesh position={[0.02, 0.54, 0]} material={neonTrimMat}>
          <octahedronGeometry args={[0.075, 0]} />
        </mesh>
      </group>
    );
  }

  if (accessory === 'winglet') {
    return (
      <group position={[0, 1.3, 0.32]}>
        <mesh material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.42, 0.36, 0.12]} />
        </mesh>
        <mesh position={[-0.48, 0.08, 0.08]} rotation={[0, 0.28, 0.38]} material={bodyMat}>
          <boxGeometry args={[0.58, 0.18, 0.05]} />
        </mesh>
        <mesh position={[0.48, 0.08, 0.08]} rotation={[0, -0.28, -0.38]} material={bodyMat}>
          <boxGeometry args={[0.58, 0.18, 0.05]} />
        </mesh>
        <mesh position={[-0.6, 0.13, 0.08]} rotation={[0, 0.28, 0.38]} material={neonTrimMat}>
          <boxGeometry args={[0.28, 0.045, 0.06]} />
        </mesh>
        <mesh position={[0.6, 0.13, 0.08]} rotation={[0, -0.28, -0.38]} material={neonTrimMat}>
          <boxGeometry args={[0.28, 0.045, 0.06]} />
        </mesh>
      </group>
    );
  }

  return null;
}

function RacerLeg({
  side,
  pantsMat,
  neonTrimMat,
}: {
  readonly side: 'left' | 'right';
  readonly pantsMat: THREE.MeshStandardMaterial;
  readonly neonTrimMat: THREE.MeshStandardMaterial;
}) {
  const isLeft = side === 'left';
  const sign = isLeft ? -1 : 1;

  return (
    <group>
      {/* Upper cargo thigh */}
      <mesh position={[0, -0.18, 0]} material={pantsMat}>
        <boxGeometry args={[0.36, 0.34, 0.4]} />
      </mesh>
      {/* Side cargo pocket + strap */}
      <mesh position={[sign * 0.2, -0.21, 0.02]} material={SHARED_MATERIALS.jacketDark}>
        <boxGeometry args={[0.05, 0.18, 0.22]} />
      </mesh>
      <mesh position={[sign * 0.19, -0.16, -0.02]} material={neonTrimMat}>
        <boxGeometry args={[0.03, 0.28, 0.07]} />
      </mesh>
      {/* Knee trim */}
      <mesh position={[0, -0.33, -0.19]} material={neonTrimMat}>
        <boxGeometry args={[0.32, 0.045, 0.03]} />
      </mesh>
      {/* Tapered lower pant & ankle cuff */}
      <mesh position={[0, -0.44, 0]} material={pantsMat}>
        <boxGeometry args={[0.33, 0.21, 0.36]} />
      </mesh>
      <mesh position={[0, -0.535, 0]} material={SHARED_MATERIALS.jacketDark}>
        <boxGeometry args={[0.35, 0.065, 0.38]} />
      </mesh>

      {/* Layered High-Top Sneaker */}
      <group position={[0, -0.635, -0.04]}>
        {/* Upper sneaker body */}
        <mesh position={[0, 0.04, 0.02]} material={SHARED_MATERIALS.racerBoots}>
          <boxGeometry args={[0.36, 0.125, 0.46]} />
        </mesh>
        {/* Ankle strap */}
        <mesh position={[0, 0.08, -0.12]} material={neonTrimMat}>
          <boxGeometry args={[0.37, 0.04, 0.14]} />
        </mesh>
        {/* White midsole */}
        <mesh position={[0, -0.035, 0]} material={SHARED_MATERIALS.shirtHem}>
          <boxGeometry args={[0.38, 0.045, 0.5]} />
        </mesh>
        {/* Accent outsole */}
        <mesh position={[0, -0.072, 0]} material={neonTrimMat}>
          <boxGeometry args={[0.39, 0.032, 0.51]} />
        </mesh>
      </group>
    </group>
  );
}

function RacerArm({
  side,
  bodyMat,
  neonTrimMat,
}: {
  readonly side: 'left' | 'right';
  readonly bodyMat: THREE.MeshStandardMaterial;
  readonly neonTrimMat: THREE.MeshStandardMaterial;
}) {
  const sign = side === 'left' ? -1 : 1;

  return (
    <group>
      {/* Layered shoulder pad */}
      <mesh position={[0, -0.01, 0]} rotation={[0, 0, sign * -0.12]} material={bodyMat}>
        <boxGeometry args={[0.38, 0.24, 0.43]} />
      </mesh>
      <mesh position={[sign * 0.04, 0.1, 0]} rotation={[0, 0, sign * -0.12]} material={neonTrimMat}>
        <boxGeometry args={[0.26, 0.04, 0.24]} />
      </mesh>

      {/* Jacket sleeve + vertical racing stripe */}
      <mesh position={[0, -0.27, 0]} material={bodyMat}>
        <boxGeometry args={[0.31, 0.38, 0.36]} />
      </mesh>
      <mesh position={[sign * 0.16, -0.26, 0]} material={neonTrimMat}>
        <boxGeometry args={[0.025, 0.34, 0.1]} />
      </mesh>
      {/* Sleeve cuff + bare forearm */}
      <mesh position={[0, -0.46, 0]} material={SHARED_MATERIALS.jacketDark}>
        <boxGeometry args={[0.32, 0.07, 0.37]} />
      </mesh>
      <mesh position={[0, -0.55, 0]} material={SHARED_MATERIALS.skin}>
        <boxGeometry args={[0.24, 0.13, 0.27]} />
      </mesh>

      {/* Fingerless racing glove + wrist guard */}
      <mesh position={[0, -0.63, 0]} material={SHARED_MATERIALS.gloveDark}>
        <boxGeometry args={[0.28, 0.13, 0.31]} />
      </mesh>
      <mesh position={[sign * 0.145, -0.62, 0]} material={neonTrimMat}>
        <boxGeometry args={[0.025, 0.08, 0.18]} />
      </mesh>
      {/* Knuckles/fingers */}
      <mesh position={[0, -0.72, -0.02]} material={SHARED_MATERIALS.skin}>
        <boxGeometry args={[0.23, 0.09, 0.24]} />
      </mesh>
    </group>
  );
}

/**
 * Stylized low-poly Roblox-inspired racer avatar shared across Main Lobby,
 * Garage, and Racing Lanes. When `appearance` is supplied, isolated per-player
 * materials ensure Player 1 customization never leaks onto Player 2.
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
        {/* Left & Right Articulated Legs + Cargo Pants + Layered Sneakers */}
        <group ref={leftLegRef} position={[-0.22, 0.73, 0]}>
          <RacerLeg side="left" pantsMat={pantsMat} neonTrimMat={neonTrimMat} />
        </group>
        <group ref={rightLegRef} position={[0.22, 0.73, 0]}>
          <RacerLeg side="right" pantsMat={pantsMat} neonTrimMat={neonTrimMat} />
        </group>

        {/* Torso: Inner Tee + Clean White Hem below Belt + Open-Front Zipped Racing Jacket */}
        <mesh position={[0, 1.19, 0.01]} material={SHARED_MATERIALS.shirtInner}>
          <boxGeometry args={[0.8, 0.72, 0.42]} />
        </mesh>
        <mesh position={[0, 0.745, -0.02]} material={SHARED_MATERIALS.shirtHem}>
          <boxGeometry args={[0.84, 0.055, 0.46]} />
        </mesh>

        {/* Jacket Back & Side Panels */}
        <mesh position={[0, 1.21, 0.07]} material={bodyMat}>
          <boxGeometry args={[0.92, 0.74, 0.36]} />
        </mesh>
        {/* Left & Right Open-Front Jacket Flaps revealing Inner Tee */}
        <mesh position={[-0.3, 1.21, -0.14]} material={bodyMat}>
          <boxGeometry args={[0.32, 0.74, 0.2]} />
        </mesh>
        <mesh position={[0.3, 1.21, -0.14]} material={bodyMat}>
          <boxGeometry args={[0.32, 0.74, 0.2]} />
        </mesh>
        {/* Front Zipper Trim Lines */}
        <mesh position={[-0.145, 1.21, -0.242]} material={neonTrimMat}>
          <boxGeometry args={[0.035, 0.72, 0.03]} />
        </mesh>
        <mesh position={[0.145, 1.21, -0.242]} material={neonTrimMat}>
          <boxGeometry args={[0.035, 0.72, 0.03]} />
        </mesh>

        {/* Raised Jacket Collar */}
        <mesh position={[0, 1.61, 0.14]} material={bodyMat}>
          <boxGeometry args={[0.7, 0.13, 0.2]} />
        </mesh>
        <mesh position={[-0.32, 1.61, -0.01]} material={bodyMat}>
          <boxGeometry args={[0.12, 0.13, 0.34]} />
        </mesh>
        <mesh position={[0.32, 1.61, -0.01]} material={bodyMat}>
          <boxGeometry args={[0.12, 0.13, 0.34]} />
        </mesh>
        <mesh position={[0, 1.685, 0.14]} material={neonTrimMat}>
          <boxGeometry args={[0.66, 0.032, 0.18]} />
        </mesh>

        {/* Waist Belt + Buckle */}
        <mesh position={[0, 0.815, 0]} material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.94, 0.09, 0.51]} />
        </mesh>
        <mesh position={[0, 0.815, -0.262]} material={neonTrimMat}>
          <boxGeometry args={[0.2, 0.075, 0.03]} />
        </mesh>

        {/* Chest Tag & Back Reactor Crest */}
        <mesh position={[0.28, 1.38, -0.248]} material={neonTrimMat}>
          <boxGeometry args={[0.14, 0.06, 0.03]} />
        </mesh>
        <mesh position={[0, 1.23, 0.262]} material={SHARED_MATERIALS.racerArmor}>
          <boxGeometry args={[0.5, 0.42, 0.05]} />
        </mesh>
        <mesh position={[0, 1.23, 0.292]} material={badgeMat}>
          <boxGeometry args={[0.28, 0.16, 0.03]} />
        </mesh>

        {/* Left & Right Layered Arms + Fingerless Gloves */}
        <group ref={leftArmRef} position={[-0.63, 1.49, 0]}>
          <RacerArm side="left" bodyMat={bodyMat} neonTrimMat={neonTrimMat} />
        </group>
        <group ref={rightArmRef} position={[0.63, 1.49, 0]}>
          <RacerArm side="right" bodyMat={bodyMat} neonTrimMat={neonTrimMat} />
        </group>

        {/* Neck */}
        <mesh position={[0, 1.63, 0]} material={SHARED_MATERIALS.skin}>
          <cylinderGeometry args={[0.14, 0.16, 0.16, 8]} />
        </mesh>

        {/* Head, Ears, Stylized Spiky Hair + Accent Streak, and Wrap-Around Visor */}
        <group position={[0, 1.94, 0]}>
          {/* Main head block + clean lower jaw */}
          <mesh position={[0, 0, 0]} material={SHARED_MATERIALS.skin}>
            <boxGeometry args={[0.56, 0.5, 0.52]} />
          </mesh>
          <mesh position={[0, -0.22, -0.02]} material={SHARED_MATERIALS.skin}>
            <boxGeometry args={[0.46, 0.1, 0.46]} />
          </mesh>
          {/* Ears */}
          <mesh position={[-0.3, -0.02, 0.02]} material={SHARED_MATERIALS.skin}>
            <boxGeometry args={[0.07, 0.15, 0.12]} />
          </mesh>
          <mesh position={[0.3, -0.02, 0.02]} material={SHARED_MATERIALS.skin}>
            <boxGeometry args={[0.07, 0.15, 0.12]} />
          </mesh>

          {/* Futuristic Wrap-Around Visor + Temple Arms */}
          <mesh position={[0, 0.04, -0.265]} material={SHARED_MATERIALS.racerArmor}>
            <boxGeometry args={[0.59, 0.21, 0.07]} />
          </mesh>
          <mesh position={[-0.285, 0.04, -0.11]} material={SHARED_MATERIALS.racerArmor}>
            <boxGeometry args={[0.04, 0.09, 0.28]} />
          </mesh>
          <mesh position={[0.285, 0.04, -0.11]} material={SHARED_MATERIALS.racerArmor}>
            <boxGeometry args={[0.04, 0.09, 0.28]} />
          </mesh>
          <mesh position={[0, 0.04, -0.29]} material={visorMat}>
            <boxGeometry args={[0.5, 0.15, 0.04]} />
          </mesh>
          {/* Confident mouth/grin detail */}
          <mesh position={[0, -0.145, -0.268]} material={SHARED_MATERIALS.shirtHem}>
            <boxGeometry args={[0.17, 0.038, 0.02]} />
          </mesh>

          {/* Stylized Layered Low-Poly Hair Crown, Sideburns & Spikes (zero face z-fighting) */}
          <mesh position={[0, 0.29, 0.02]} material={SHARED_MATERIALS.hairBase}>
            <boxGeometry args={[0.62, 0.14, 0.58]} />
          </mesh>
          {/* Back hair sweep */}
          <mesh position={[0, 0.05, 0.275]} material={SHARED_MATERIALS.hairBase}>
            <boxGeometry args={[0.6, 0.42, 0.09]} />
          </mesh>
          {/* Temple sideburns framing head in side & 3/4 views */}
          <mesh position={[-0.29, 0.14, 0.12]} material={SHARED_MATERIALS.hairBase}>
            <boxGeometry args={[0.05, 0.24, 0.3]} />
          </mesh>
          <mesh position={[0.29, 0.14, 0.12]} material={SHARED_MATERIALS.hairBase}>
            <boxGeometry args={[0.05, 0.24, 0.3]} />
          </mesh>
          {/* Dynamic angled hair spikes */}
          <mesh position={[-0.17, 0.38, -0.06]} rotation={[0.22, 0, 0.38]} material={SHARED_MATERIALS.hairBase}>
            <coneGeometry args={[0.14, 0.32, 4]} />
          </mesh>
          <mesh position={[0.17, 0.39, -0.04]} rotation={[0.16, 0, -0.34]} material={SHARED_MATERIALS.hairBase}>
            <coneGeometry args={[0.15, 0.34, 4]} />
          </mesh>
          <mesh position={[0, 0.41, 0.1]} rotation={[-0.24, 0, 0]} material={SHARED_MATERIALS.hairBase}>
            <coneGeometry args={[0.17, 0.32, 4]} />
          </mesh>
          {/* Bold Signature Front Accent Streak (tracks player Accent Color!) */}
          <mesh position={[0.06, 0.3, -0.24]} rotation={[-0.7, 0.15, -0.14]} material={neonTrimMat}>
            <boxGeometry args={[0.11, 0.26, 0.11]} />
          </mesh>
          <mesh position={[0.07, 0.39, -0.16]} rotation={[-0.35, 0.15, -0.14]} material={neonTrimMat}>
            <coneGeometry args={[0.085, 0.24, 4]} />
          </mesh>
        </group>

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
          position={[0, 2.72, 0]}
          rotation={[0, 0, Math.PI / 4]}
          material={markerMat}
        >
          <octahedronGeometry args={[0.21, 0]} />
        </mesh>
      ) : null}
    </>
  );
}
