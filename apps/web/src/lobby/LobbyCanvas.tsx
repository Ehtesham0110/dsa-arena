import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { CharacterAppearance } from '../profile';
import { LobbyCharacterPlatform } from './LobbyCharacter';
import { LOBBY_COLORS, LOBBY_MATERIALS } from './lobbyMaterials';

const LOOK_AT_TARGET = new THREE.Vector3();

function LobbyCameraRig({ isGarageMode = false }: { readonly isGarageMode?: boolean }) {
  const { camera } = useThree();

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    // In Garage mode, shift lookAt left so the character stands cleanly on the right-center
    // beside the scenic low-poly camp props, leaving the left side open for swatches.
    const targetX = isGarageMode ? -0.68 : Math.sin(t * 0.28) * 0.1;
    const targetY = isGarageMode ? 1.82 : 1.96 + Math.sin(t * 0.45) * 0.03;
    const targetZ = isGarageMode ? 5.15 : 5.45;
    camera.position.x += (targetX - camera.position.x) * 0.08;
    camera.position.y += (targetY - camera.position.y) * 0.08;
    camera.position.z += (targetZ - camera.position.z) * 0.08;

    LOOK_AT_TARGET.set(isGarageMode ? -0.78 : 0, isGarageMode ? 1.25 : 1.38, 0);
    camera.lookAt(LOOK_AT_TARGET);
  });

  return null;
}

/**
 * Reference 1 (Kirka-inspired): Clean royal-blue game menu stage with a simple
 * stylized low-poly race arch silhouette in the distance — zero dashboard clutter.
 */
function LobbyStageBackdrop() {
  return (
    <group>
      {/* Smooth stage floor */}
      <mesh position={[0, -0.05, -2]} material={LOBBY_MATERIALS.lobbyFloor}>
        <boxGeometry args={[48, 0.1, 42]} />
      </mesh>

      {/* Soft studio backdrop disc behind the character */}
      <mesh position={[0, 2.6, -12]} material={LOBBY_MATERIALS.lobbyBackdropRing}>
        <circleGeometry args={[7.8, 32]} />
      </mesh>

      {/* Subtle distant racing track & tall finish arch framing behind the character */}
      <group position={[0, 0, -16]}>
        <mesh position={[0, 0.02, 0]} material={LOBBY_MATERIALS.distantTrack}>
          <boxGeometry args={[14, 0.08, 12]} />
        </mesh>
        <mesh position={[-1.9, 0.07, 0]} material={LOBBY_MATERIALS.podiumSky}>
          <boxGeometry args={[0.14, 0.04, 10]} />
        </mesh>
        <mesh position={[1.9, 0.07, 0]} material={LOBBY_MATERIALS.podiumCoral}>
          <boxGeometry args={[0.14, 0.04, 10]} />
        </mesh>

        {/* Tall low-poly finish arch so crossbar frames well above helmet */}
        <mesh position={[-4.2, 2.4, -2.5]} material={LOBBY_MATERIALS.podiumMid}>
          <boxGeometry args={[0.45, 4.8, 0.45]} />
        </mesh>
        <mesh position={[4.2, 2.4, -2.5]} material={LOBBY_MATERIALS.podiumMid}>
          <boxGeometry args={[0.45, 4.8, 0.45]} />
        </mesh>
        <mesh position={[0, 4.9, -2.5]} material={LOBBY_MATERIALS.podiumGold}>
          <boxGeometry args={[9.2, 0.42, 0.48]} />
        </mesh>
      </group>
    </group>
  );
}

interface LowPolyPineProps {
  readonly position: readonly [number, number, number];
  readonly scale?: number;
}

function LowPolyPine({ position, scale = 1 }: LowPolyPineProps) {
  return (
    <group position={[position[0], position[1], position[2]]} scale={scale}>
      <mesh position={[0, 0.4, 0]} material={LOBBY_MATERIALS.pineTrunk}>
        <cylinderGeometry args={[0.14, 0.19, 0.85, 6]} />
      </mesh>
      <mesh position={[0, 1.2, 0]} material={LOBBY_MATERIALS.pineGreen}>
        <coneGeometry args={[0.92, 1.3, 6]} />
      </mesh>
      <mesh position={[0, 1.95, 0]} material={LOBBY_MATERIALS.pineGreen}>
        <coneGeometry args={[0.7, 1.15, 6]} />
      </mesh>
      <mesh position={[0, 2.55, 0]} material={LOBBY_MATERIALS.pineSnow}>
        <coneGeometry args={[0.44, 0.78, 6]} />
      </mesh>
    </group>
  );
}

/**
 * Reference 2: Scenic low-poly alpine dusk environment for the Garage screen.
 * Lightweight flat-shaded geometry (< 35 draw calls, zero post-processing).
 */
function GarageScenicEnvironment() {
  return (
    <group>
      {/* Rolling snow ground */}
      <mesh
        position={[0, -0.06, -4]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={LOBBY_MATERIALS.snowGround}
      >
        <circleGeometry args={[32, 24]} />
      </mesh>
      <mesh
        position={[-2.4, -0.02, -3.5]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={LOBBY_MATERIALS.snowShadow}
      >
        <circleGeometry args={[7.5, 14]} />
      </mesh>

      {/* Soft dusk horizon band */}
      <mesh position={[-1, 5.2, -26]} material={LOBBY_MATERIALS.duskHorizon}>
        <planeGeometry args={[68, 12]} />
      </mesh>

      {/* Distant faceted low-poly mountain range */}
      <group position={[0, -0.1, -18]}>
        <mesh position={[-7.5, 4.4, -2]} rotation={[0, 0.4, 0]} material={LOBBY_MATERIALS.mountainRock}>
          <coneGeometry args={[7.2, 9.2, 5]} />
        </mesh>
        <mesh position={[-7.5, 7.1, -2]} rotation={[0, 0.4, 0]} material={LOBBY_MATERIALS.mountainCap}>
          <coneGeometry args={[2.9, 3.8, 5]} />
        </mesh>

        <mesh position={[-2.2, 2.8, -3.2]} rotation={[0, 0.9, 0]} material={LOBBY_MATERIALS.mountainDark}>
          <coneGeometry args={[4.8, 6.0, 5]} />
        </mesh>

        <mesh position={[5.8, 3.9, -2.5]} rotation={[0, 0.2, 0]} material={LOBBY_MATERIALS.mountainRock}>
          <coneGeometry args={[6.4, 8.2, 5]} />
        </mesh>
        <mesh position={[5.8, 6.3, -2.5]} rotation={[0, 0.2, 0]} material={LOBBY_MATERIALS.mountainCap}>
          <coneGeometry args={[2.5, 3.2, 5]} />
        </mesh>
      </group>

      {/* Low-poly rocks */}
      <mesh position={[-4.6, 0.22, -4.4]} rotation={[0.2, 0.5, 0.1]} material={LOBBY_MATERIALS.mountainDark}>
        <dodecahedronGeometry args={[0.72, 0]} />
      </mesh>
      <mesh position={[-3.7, 0.12, -3.9]} rotation={[0.3, 1.1, 0]} material={LOBBY_MATERIALS.mountainRock}>
        <dodecahedronGeometry args={[0.45, 0]} />
      </mesh>
      <mesh position={[3.6, 0.18, -3.2]} rotation={[0.1, 0.8, 0.2]} material={LOBBY_MATERIALS.mountainDark}>
        <dodecahedronGeometry args={[0.58, 0]} />
      </mesh>

      {/* Stylized alpine pine trees framing the scene */}
      <LowPolyPine position={[2.8, 0, -5.8]} scale={1.15} />
      <LowPolyPine position={[4.5, 0, -4.6]} scale={0.9} />
      <LowPolyPine position={[-5.4, 0, -6.5]} scale={1.05} />
      <LowPolyPine position={[-6.8, 0, -4.8]} scale={0.82} />
      <LowPolyPine position={[0.4, 0, -9.5]} scale={1.35} />

      {/* Racer Pit-Camp beside the character (right-center, inspired by Reference 2's tent + skis + pack) */}
      <group position={[2.25, 0, -1.1]} rotation={[0, -0.45, 0]}>
        {/* Low-poly 3-sided A-frame tent with clean triangular doorway */}
        <mesh position={[0, 0.95, 0]} rotation={[0, Math.PI, 0]} material={LOBBY_MATERIALS.tentCanvas}>
          <coneGeometry args={[1.65, 2.05, 4]} />
        </mesh>
        <mesh position={[0, 0.56, 0.68]} rotation={[-0.44, 0, 0]} material={LOBBY_MATERIALS.tentInterior}>
          <coneGeometry args={[0.56, 1.15, 3]} />
        </mesh>
        <mesh position={[0, 0.06, 0]} material={LOBBY_MATERIALS.tentTrim}>
          <boxGeometry args={[2.2, 0.12, 2.2]} />
        </mesh>

        {/* Leaning stylized race skis */}
        <group position={[-1.08, 1.05, 0.72]} rotation={[0.12, 0.22, -0.14]}>
          <mesh position={[-0.11, 0, 0]} material={LOBBY_MATERIALS.skiBoard}>
            <boxGeometry args={[0.16, 2.25, 0.06]} />
          </mesh>
          <mesh position={[0.11, 0, 0]} material={LOBBY_MATERIALS.skiBoard}>
            <boxGeometry args={[0.16, 2.25, 0.06]} />
          </mesh>
          <mesh position={[-0.11, -0.25, 0.04]} material={LOBBY_MATERIALS.skiGold}>
            <boxGeometry args={[0.17, 0.34, 0.04]} />
          </mesh>
          <mesh position={[0.11, -0.25, 0.04]} material={LOBBY_MATERIALS.skiGold}>
            <boxGeometry args={[0.17, 0.34, 0.04]} />
          </mesh>
        </group>

        {/* Blue racer backpack & supply crate */}
        <mesh position={[0.92, 0.34, 0.92]} rotation={[0, -0.3, 0]} material={LOBBY_MATERIALS.gearPack}>
          <boxGeometry args={[0.54, 0.68, 0.38]} />
        </mesh>
        <mesh position={[0.92, 0.72, 0.92]} rotation={[0, -0.3, 0]} material={LOBBY_MATERIALS.skiGold}>
          <boxGeometry args={[0.24, 0.09, 0.18]} />
        </mesh>
        <mesh position={[-0.95, 0.26, -0.75]} material={LOBBY_MATERIALS.crateWood}>
          <boxGeometry args={[0.64, 0.52, 0.52]} />
        </mesh>

        {/* Warm small lantern ember beside tent */}
        <mesh position={[-0.65, 0.14, 1.38]} material={LOBBY_MATERIALS.campfireGlow}>
          <dodecahedronGeometry args={[0.16, 0]} />
        </mesh>
      </group>

      {/* Small alpine shrub / flower accents */}
      <mesh position={[-3.3, 0.14, -3.5]} material={LOBBY_MATERIALS.alpineFlower}>
        <dodecahedronGeometry args={[0.16, 0]} />
      </mesh>
      <mesh position={[-1.4, 0.12, -2.8]} material={LOBBY_MATERIALS.alpineFlower}>
        <dodecahedronGeometry args={[0.13, 0]} />
      </mesh>
    </group>
  );
}

export interface LobbyCanvasProps {
  readonly appearance?: CharacterAppearance;
  readonly autoRotate?: boolean;
  readonly manualRotationOffset?: number;
  readonly isGarageMode?: boolean;
}

export function LobbyCanvas({
  appearance,
  autoRotate = true,
  manualRotationOffset = 0,
  isGarageMode = false,
}: LobbyCanvasProps = {}) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [0, 1.96, 5.45], fov: 46, near: 0.1, far: 95 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <color
        attach="background"
        args={[isGarageMode ? LOBBY_COLORS.garageBg : LOBBY_COLORS.bg]}
      />
      <fog
        attach="fog"
        args={[
          isGarageMode ? LOBBY_COLORS.garageFog : LOBBY_COLORS.fog,
          isGarageMode ? 16 : 16,
          isGarageMode ? 52 : 44,
        ]}
      />

      {isGarageMode ? (
        <>
          <hemisphereLight args={['#e0e7ff', '#64748b', 1.1]} />
          <directionalLight position={[5, 8, 6]} intensity={1.35} color="#fff7ed" />
          <directionalLight position={[-6, 4, -2]} intensity={0.45} color="#c7d2fe" />
        </>
      ) : (
        <>
          <hemisphereLight args={['#bae6fd', '#0f2866', 1.1]} />
          <directionalLight position={[4, 7, 6]} intensity={1.4} color="#ffffff" />
          <directionalLight position={[-5, 4, 2]} intensity={0.55} color="#60a5fa" />
        </>
      )}

      <LobbyCameraRig isGarageMode={isGarageMode} />
      {isGarageMode ? <GarageScenicEnvironment /> : <LobbyStageBackdrop />}
      <LobbyCharacterPlatform
        appearance={appearance}
        autoRotate={autoRotate}
        manualRotationOffset={manualRotationOffset}
        isGarageMode={isGarageMode}
      />
    </Canvas>
  );
}
