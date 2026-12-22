import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CharacterAppearance } from '../profile';
import { CharacterModel, SHARED_MATERIALS } from '../scene';
import { LOBBY_MATERIALS } from './lobbyMaterials';

export interface LobbyCharacterPlatformProps {
  readonly appearance?: CharacterAppearance;
  readonly autoRotate?: boolean;
  readonly manualRotationOffset?: number;
  readonly isGarageMode?: boolean;
}

export function LobbyCharacterPlatform({
  appearance,
  autoRotate = true,
  manualRotationOffset = 0,
  isGarageMode = false,
}: LobbyCharacterPlatformProps = {}) {
  const turntableRef = useRef<THREE.Group>(null);
  const spinAngleRef = useRef(0);
  const bodyGroupRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const clampedDt = Math.min(delta, 0.05);

    if (turntableRef.current) {
      // Keep the character hero-facing forward toward the camera on load;
      // Auto-Spin performs a smooth showcase sway that keeps the visor & armor visible,
      // while manual Rotate Left/Right controls spin full 360 degrees to inspect back gear.
      const baseAngle = isGarageMode ? -0.24 : 0.12;
      const targetRotation = autoRotate
        ? baseAngle + Math.sin(t * 0.55) * (isGarageMode ? 0.42 : 0.18) + manualRotationOffset
        : baseAngle + manualRotationOffset;
      spinAngleRef.current = targetRotation;
      turntableRef.current.rotation.y = THREE.MathUtils.lerp(
        turntableRef.current.rotation.y,
        targetRotation,
        1 - Math.exp(-10 * clampedDt),
      );
    }

    // Relaxed character idle pose (subtle breathing, stance sway, arm swing)
    if (bodyGroupRef.current) {
      bodyGroupRef.current.position.y = Math.sin(t * 2.0) * 0.025;
      bodyGroupRef.current.rotation.y = Math.sin(t * 0.7) * 0.045;
      bodyGroupRef.current.rotation.z = Math.sin(t * 1.0) * 0.012;
    }

    if (leftArmRef.current && rightArmRef.current) {
      const sway = Math.sin(t * 2.0) * 0.065;
      leftArmRef.current.rotation.x = sway;
      rightArmRef.current.rotation.x = -sway;
      leftArmRef.current.rotation.z = 0.045 + Math.sin(t * 1.0) * 0.012;
      rightArmRef.current.rotation.z = -0.045 - Math.sin(t * 1.0) * 0.012;
    }

    if (leftLegRef.current && rightLegRef.current) {
      const legShift = Math.sin(t * 1.0) * 0.02;
      leftLegRef.current.rotation.x = legShift;
      rightLegRef.current.rotation.x = -legShift;
    }
  });

  const characterY = isGarageMode ? 0.02 : 0.26;

  return (
    <group position={[0, 0, 0]}>
      {/* Lobby uses a crisp low-poly game podium; Garage places the character directly on scenic snow */}
      {!isGarageMode ? (
        <group>
          <mesh position={[0, 0.06, 0]} material={LOBBY_MATERIALS.podiumDark}>
            <cylinderGeometry args={[2.15, 2.35, 0.12, 24]} />
          </mesh>
          <mesh position={[0, 0.17, 0]} material={LOBBY_MATERIALS.podiumMid}>
            <cylinderGeometry args={[1.78, 1.98, 0.11, 24]} />
          </mesh>
          <mesh position={[0, 0.24, 0]} material={LOBBY_MATERIALS.podiumTop}>
            <cylinderGeometry args={[1.66, 1.72, 0.04, 24]} />
          </mesh>
          {/* Subtle gold front trim bar */}
          <mesh position={[0, 0.255, 1.56]} material={LOBBY_MATERIALS.podiumGold}>
            <boxGeometry args={[0.85, 0.03, 0.1]} />
          </mesh>
        </group>
      ) : null}

      {/* Rotating character turntable */}
      <group ref={turntableRef}>
        <group position={[0, characterY, 0]} rotation={[0, Math.PI, 0]}>
          <mesh
            position={[0, 0.016, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            material={SHARED_MATERIALS.shadowDisc}
          >
            <circleGeometry args={[0.66, 18]} />
          </mesh>

          <CharacterModel
            playerId="player1"
            appearance={appearance}
            bodyGroupRef={bodyGroupRef}
            leftArmRef={leftArmRef}
            rightArmRef={rightArmRef}
            leftLegRef={leftLegRef}
            rightLegRef={rightLegRef}
            showMarker={false}
          />
        </group>
      </group>
    </group>
  );
}
