import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CharacterAppearance } from '../profile';
import { CharacterModel, SHARED_MATERIALS } from '../scene';
import { LOBBY_MATERIALS } from './lobbyMaterials';

const STABILIZER_ANGLES = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];

export interface LobbyCharacterPlatformProps {
  readonly appearance?: CharacterAppearance;
  readonly autoRotate?: boolean;
  readonly manualRotationOffset?: number;
}

export function LobbyCharacterPlatform({
  appearance,
  autoRotate = true,
  manualRotationOffset = 0,
}: LobbyCharacterPlatformProps = {}) {
  const turntableRef = useRef<THREE.Group>(null);
  const spinAngleRef = useRef(0);
  const outerRingRef = useRef<THREE.Mesh>(null);
  const bodyGroupRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const clampedDt = Math.min(delta, 0.05);

    // Subtle platform showcase rotation + optional manual garage preview angle
    if (turntableRef.current) {
      if (autoRotate) {
        spinAngleRef.current += clampedDt * 0.18;
      }
      turntableRef.current.rotation.y = THREE.MathUtils.lerp(
        turntableRef.current.rotation.y,
        spinAngleRef.current + manualRotationOffset,
        1 - Math.exp(-10 * clampedDt),
      );
    }

    if (outerRingRef.current) {
      outerRingRef.current.rotation.z -= clampedDt * 0.24;
    }

    // Lightweight character idle animation (breathing, relaxed stance shift, arm sway)
    if (bodyGroupRef.current) {
      bodyGroupRef.current.position.y = Math.sin(t * 2.1) * 0.028;
      bodyGroupRef.current.rotation.y = Math.sin(t * 0.75) * 0.055;
      bodyGroupRef.current.rotation.z = Math.sin(t * 1.05) * 0.015;
    }

    if (leftArmRef.current && rightArmRef.current) {
      const sway = Math.sin(t * 2.1) * 0.075;
      leftArmRef.current.rotation.x = sway;
      rightArmRef.current.rotation.x = -sway;
      leftArmRef.current.rotation.z = 0.04 + Math.sin(t * 1.05) * 0.015;
      rightArmRef.current.rotation.z = -0.04 - Math.sin(t * 1.05) * 0.015;
    }

    if (leftLegRef.current && rightLegRef.current) {
      const legShift = Math.sin(t * 1.05) * 0.025;
      leftLegRef.current.rotation.x = legShift;
      rightLegRef.current.rotation.x = -legShift;
    }
  });

  return (
    <group position={[0, 0, 0]}>
      {/* Outer holographic halo ring flush on HQ floor */}
      <mesh
        ref={outerRingRef}
        position={[0, 0.018, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={LOBBY_MATERIALS.platformRing}
      >
        <ringGeometry args={[2.76, 2.94, 48]} />
      </mesh>

      {/* Lower stepped metallic base */}
      <mesh position={[0, 0.07, 0]} material={LOBBY_MATERIALS.metalDark}>
        <cylinderGeometry args={[2.62, 2.78, 0.14, 36]} />
      </mesh>
      <mesh position={[0, 0.2, 0]} material={LOBBY_MATERIALS.metalMid}>
        <cylinderGeometry args={[2.32, 2.52, 0.14, 36]} />
      </mesh>

      {/* 4 stationary metallic stabilizer fins with subtle orange accents */}
      {STABILIZER_ANGLES.map((angle, idx) => (
        <group key={idx} rotation={[0, angle, 0]}>
          <mesh position={[0, 0.16, 2.5]} material={LOBBY_MATERIALS.metalTrim}>
            <boxGeometry args={[0.32, 0.18, 0.44]} />
          </mesh>
          <mesh position={[0, 0.255, 2.52]} material={LOBBY_MATERIALS.orangeGlow}>
            <boxGeometry args={[0.2, 0.025, 0.26]} />
          </mesh>
        </group>
      ))}

      {/* Rotating turntable + central character */}
      <group ref={turntableRef}>
        <mesh position={[0, 0.31, 0]} material={LOBBY_MATERIALS.metalDark}>
          <cylinderGeometry args={[2.12, 2.24, 0.1, 36]} />
        </mesh>
        <mesh position={[0, 0.365, 0]} material={LOBBY_MATERIALS.floorPlate}>
          <cylinderGeometry args={[1.86, 1.92, 0.02, 36]} />
        </mesh>

        {/* Refined glowing cyan turntable ring */}
        <mesh
          position={[0, 0.376, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={LOBBY_MATERIALS.cyanGlow}
        >
          <ringGeometry args={[1.92, 2.04, 36]} />
        </mesh>

        {/* Controlled orange cardinal alignment markers */}
        <mesh position={[0, 0.378, 1.48]} material={LOBBY_MATERIALS.orangeGlow}>
          <boxGeometry args={[0.62, 0.02, 0.14]} />
        </mesh>
        <mesh position={[0, 0.378, -1.48]} material={LOBBY_MATERIALS.orangeGlow}>
          <boxGeometry args={[0.62, 0.02, 0.14]} />
        </mesh>
        <mesh position={[1.48, 0.378, 0]} material={LOBBY_MATERIALS.cyanSubtle}>
          <boxGeometry args={[0.14, 0.02, 0.54]} />
        </mesh>
        <mesh position={[-1.48, 0.378, 0]} material={LOBBY_MATERIALS.cyanSubtle}>
          <boxGeometry args={[0.14, 0.02, 0.54]} />
        </mesh>

        {/* Central character elevated onto platform top (y = 0.37), facing forward (+Z) */}
        <group position={[0, 0.37, 0]} rotation={[0, Math.PI, 0]}>
          <mesh
            position={[0, 0.018, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            material={SHARED_MATERIALS.shadowDisc}
          >
            <circleGeometry args={[0.64, 16]} />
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
