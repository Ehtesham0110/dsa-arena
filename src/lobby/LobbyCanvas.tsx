import { useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import type { CharacterAppearance } from '../profile';
import { LobbyCharacterPlatform } from './LobbyCharacter';
import {
  LOBBY_COLORS,
  LOBBY_MATERIALS,
  getHoloScreenMaterial,
} from './lobbyMaterials';

function LobbyCameraRig({ isGarageMode = false }: { readonly isGarageMode?: boolean }) {
  const { camera } = useThree();

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const targetX = isGarageMode ? 0.45 : Math.sin(t * 0.32) * 0.14;
    const targetY = isGarageMode ? 2.18 : 2.24 + Math.sin(t * 0.5) * 0.04;
    const targetZ = isGarageMode ? 5.75 : 6.15;
    camera.position.x += (targetX - camera.position.x) * 0.08;
    camera.position.y += (targetY - camera.position.y) * 0.08;
    camera.position.z += (targetZ - camera.position.z) * 0.08;
    camera.lookAt(isGarageMode ? 0.25 : 0, 1.48, 0);
  });

  return null;
}

const DISTANT_PYLON_ZS = [-15, -20, -25] as const;

function LobbyArchitecture() {
  const telemetryMat = useMemo(() => getHoloScreenMaterial('TELEMETRY'), []);
  const arenaFeedMat = useMemo(() => getHoloScreenMaterial('ARENA_FEED'), []);

  return (
    <group>
      {/* Main dark metallic HQ floor */}
      <mesh position={[0, -0.05, -2]} material={LOBBY_MATERIALS.floor}>
        <boxGeometry args={[40, 0.1, 34]} />
      </mesh>

      {/* Recessed metallic floor apron & decorative deck panels */}
      <mesh position={[0, 0.004, -0.4]} material={LOBBY_MATERIALS.floorPlate}>
        <boxGeometry args={[9.4, 0.012, 8.6]} />
      </mesh>
      <mesh position={[-5.4, 0.008, -0.4]} material={LOBBY_MATERIALS.floorSeam}>
        <boxGeometry args={[0.12, 0.015, 11]} />
      </mesh>
      <mesh position={[5.4, 0.008, -0.4]} material={LOBBY_MATERIALS.floorSeam}>
        <boxGeometry args={[0.12, 0.015, 11]} />
      </mesh>
      <mesh position={[0, 0.008, 3.8]} material={LOBBY_MATERIALS.floorSeam}>
        <boxGeometry args={[11, 0.015, 0.12]} />
      </mesh>

      {/* Glowing floor conduits leading into the central platform */}
      <mesh position={[-4.2, 0.012, 0.8]} material={LOBBY_MATERIALS.cyanGlow}>
        <boxGeometry args={[2.8, 0.02, 0.08]} />
      </mesh>
      <mesh position={[4.2, 0.012, 0.8]} material={LOBBY_MATERIALS.cyanGlow}>
        <boxGeometry args={[2.8, 0.02, 0.08]} />
      </mesh>
      <mesh position={[0, 0.012, -5.6]} material={LOBBY_MATERIALS.cyanGlow}>
        <boxGeometry args={[0.1, 0.02, 5.2]} />
      </mesh>
      <mesh position={[-2.2, 0.012, -4.1]} material={LOBBY_MATERIALS.orangeGlow}>
        <boxGeometry args={[0.07, 0.02, 3.4]} />
      </mesh>
      <mesh position={[2.2, 0.012, -4.1]} material={LOBBY_MATERIALS.orangeGlow}>
        <boxGeometry args={[0.07, 0.02, 3.4]} />
      </mesh>

      {/* Side Bulkhead Walls for architectural depth */}
      <group position={[-8.8, 0, -4.2]} rotation={[0, 0.22, 0]}>
        <mesh position={[0, 3.4, 0]} material={LOBBY_MATERIALS.metalDark}>
          <boxGeometry args={[0.8, 6.8, 12]} />
        </mesh>
        <mesh position={[0.45, 2.2, 0]} material={LOBBY_MATERIALS.metalTrim}>
          <boxGeometry args={[0.18, 0.35, 11.4]} />
        </mesh>
        <mesh position={[0.52, 2.2, 0]} material={LOBBY_MATERIALS.cyanSubtle}>
          <boxGeometry args={[0.06, 0.08, 11]} />
        </mesh>
      </group>
      <group position={[8.8, 0, -4.2]} rotation={[0, -0.22, 0]}>
        <mesh position={[0, 3.4, 0]} material={LOBBY_MATERIALS.metalDark}>
          <boxGeometry args={[0.8, 6.8, 12]} />
        </mesh>
        <mesh position={[-0.45, 2.2, 0]} material={LOBBY_MATERIALS.metalTrim}>
          <boxGeometry args={[0.18, 0.35, 11.4]} />
        </mesh>
        <mesh position={[-0.52, 2.2, 0]} material={LOBBY_MATERIALS.orangeGlow}>
          <boxGeometry args={[0.06, 0.08, 11]} />
        </mesh>
      </group>

      {/* Panoramic Arena Window Frame behind the platform */}
      <group position={[0, 0, -9.2]}>
        <mesh position={[0, 0.8, 0]} material={LOBBY_MATERIALS.metalDark}>
          <boxGeometry args={[26, 1.6, 0.9]} />
        </mesh>
        <mesh position={[0, 1.56, 0.3]} material={LOBBY_MATERIALS.metalTrim}>
          <boxGeometry args={[25, 0.22, 0.45]} />
        </mesh>
        <mesh position={[0, 7.1, 0]} material={LOBBY_MATERIALS.metalDark}>
          <boxGeometry args={[26, 1.2, 1.0]} />
        </mesh>
        {[-9, -4.5, 4.5, 9].map((x) => (
          <mesh key={x} position={[x, 4.0, 0]} material={LOBBY_MATERIALS.metalMid}>
            <boxGeometry args={[0.55, 6.2, 0.72]} />
          </mesh>
        ))}
        <mesh position={[0, 4.1, 0.1]} material={LOBBY_MATERIALS.windowGlass}>
          <planeGeometry args={[24, 5.2]} />
        </mesh>
        <mesh position={[0, 1.66, 0.5]} material={LOBBY_MATERIALS.cyanGlow}>
          <boxGeometry args={[24, 0.07, 0.06]} />
        </mesh>
      </group>

      {/* Distant stylized arena backdrop outside panoramic window */}
      <group position={[0, 0.3, -15]}>
        <mesh position={[0, 2.4, -12]} material={LOBBY_MATERIALS.horizonGlow}>
          <planeGeometry args={[54, 16]} />
        </mesh>
        {/* Distant arena deck */}
        <mesh position={[0, -0.45, -5]} material={LOBBY_MATERIALS.horizonDistantDeck}>
          <boxGeometry args={[24, 0.2, 18]} />
        </mesh>
        {/* Twin glowing racing lanes into the horizon */}
        <mesh position={[-1.4, -0.32, -4]} material={LOBBY_MATERIALS.cyanGlow}>
          <boxGeometry args={[0.14, 0.06, 16]} />
        </mesh>
        <mesh position={[1.4, -0.32, -4]} material={LOBBY_MATERIALS.orangeGlow}>
          <boxGeometry args={[0.14, 0.06, 16]} />
        </mesh>
        {/* Distant stadium pylons */}
        {DISTANT_PYLON_ZS.map((zOffset, idx) => (
          <group key={idx} position={[0, 0, zOffset + 12]}>
            <mesh position={[-5.2, 2.1, 0]} material={LOBBY_MATERIALS.metalMid}>
              <boxGeometry args={[0.45, 4.6, 0.45]} />
            </mesh>
            <mesh position={[-4.96, 3.3, 0]} material={LOBBY_MATERIALS.cyanSubtle}>
              <boxGeometry args={[0.06, 1.8, 0.12]} />
            </mesh>
            <mesh position={[5.2, 2.1, 0]} material={LOBBY_MATERIALS.metalMid}>
              <boxGeometry args={[0.45, 4.6, 0.45]} />
            </mesh>
            <mesh position={[4.96, 3.3, 0]} material={LOBBY_MATERIALS.orangeGlow}>
              <boxGeometry args={[0.06, 1.8, 0.12]} />
            </mesh>
          </group>
        ))}
        {/* Distant finish arch silhouette */}
        <mesh position={[-3.2, 1.6, -4]} material={LOBBY_MATERIALS.metalTrim}>
          <boxGeometry args={[0.38, 3.8, 0.38]} />
        </mesh>
        <mesh position={[3.2, 1.6, -4]} material={LOBBY_MATERIALS.metalTrim}>
          <boxGeometry args={[0.38, 3.8, 0.38]} />
        </mesh>
        <mesh position={[0, 3.4, -4]} material={LOBBY_MATERIALS.orangeGlow}>
          <boxGeometry args={[7.2, 0.36, 0.38]} />
        </mesh>
      </group>

      {/* Left & Right futuristic angled HQ structural pillars */}
      <group position={[-5.4, 0, -3.5]} rotation={[0, 0.28, 0]}>
        <mesh position={[0, 3.4, 0]} material={LOBBY_MATERIALS.metalDark}>
          <boxGeometry args={[0.92, 6.8, 0.92]} />
        </mesh>
        <mesh position={[0, 0.35, 0]} material={LOBBY_MATERIALS.metalTrim}>
          <boxGeometry args={[1.18, 0.7, 1.18]} />
        </mesh>
        <mesh position={[0.48, 3.2, 0]} material={LOBBY_MATERIALS.cyanGlow}>
          <boxGeometry args={[0.06, 5.2, 0.14]} />
        </mesh>
      </group>
      <group position={[5.4, 0, -3.5]} rotation={[0, -0.28, 0]}>
        <mesh position={[0, 3.4, 0]} material={LOBBY_MATERIALS.metalDark}>
          <boxGeometry args={[0.92, 6.8, 0.92]} />
        </mesh>
        <mesh position={[0, 0.35, 0]} material={LOBBY_MATERIALS.metalTrim}>
          <boxGeometry args={[1.18, 0.7, 1.18]} />
        </mesh>
        <mesh position={[-0.48, 3.2, 0]} material={LOBBY_MATERIALS.orangeGlow}>
          <boxGeometry args={[0.06, 5.2, 0.14]} />
        </mesh>
      </group>

      {/* Overhead gantry truss with dual accent lighting bars */}
      <group position={[0, 5.9, -3.5]}>
        <mesh material={LOBBY_MATERIALS.metalMid}>
          <boxGeometry args={[12.8, 0.48, 0.78]} />
        </mesh>
        <mesh position={[-2.6, -0.26, 0.36]} material={LOBBY_MATERIALS.cyanGlow}>
          <boxGeometry args={[4.2, 0.06, 0.06]} />
        </mesh>
        <mesh position={[2.6, -0.26, 0.36]} material={LOBBY_MATERIALS.orangeGlow}>
          <boxGeometry args={[4.2, 0.06, 0.06]} />
        </mesh>
      </group>

      {/* Integrated Holographic Telemetry Terminal (Left) */}
      <group position={[-2.65, 0, -3.4]} rotation={[0, 0.36, 0]}>
        <mesh position={[0, 0.55, 0]} material={LOBBY_MATERIALS.metalDark}>
          <boxGeometry args={[0.62, 1.1, 0.44]} />
        </mesh>
        <mesh position={[0, 1.14, 0]} material={LOBBY_MATERIALS.metalTrim}>
          <boxGeometry args={[1.86, 0.12, 0.34]} />
        </mesh>
        <mesh position={[0, 1.22, 0]} material={LOBBY_MATERIALS.cyanGlow}>
          <boxGeometry args={[1.65, 0.03, 0.08]} />
        </mesh>
        <mesh position={[0, 1.56, 0]} material={LOBBY_MATERIALS.holoBeamCyan}>
          <boxGeometry args={[1.7, 0.65, 0.02]} />
        </mesh>
        <mesh position={[0, 2.04, 0]} material={telemetryMat}>
          <planeGeometry args={[2.1, 1.05]} />
        </mesh>
      </group>

      {/* Integrated Holographic Arena Sector Terminal (Right) */}
      <group position={[2.65, 0, -3.4]} rotation={[0, -0.36, 0]}>
        <mesh position={[0, 0.55, 0]} material={LOBBY_MATERIALS.metalDark}>
          <boxGeometry args={[0.62, 1.1, 0.44]} />
        </mesh>
        <mesh position={[0, 1.14, 0]} material={LOBBY_MATERIALS.metalTrim}>
          <boxGeometry args={[1.86, 0.12, 0.34]} />
        </mesh>
        <mesh position={[0, 1.22, 0]} material={LOBBY_MATERIALS.orangeGlow}>
          <boxGeometry args={[1.65, 0.03, 0.08]} />
        </mesh>
        <mesh position={[0, 1.56, 0]} material={LOBBY_MATERIALS.holoBeamOrange}>
          <boxGeometry args={[1.7, 0.65, 0.02]} />
        </mesh>
        <mesh position={[0, 2.04, 0]} material={arenaFeedMat}>
          <planeGeometry args={[2.1, 1.05]} />
        </mesh>
      </group>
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
      camera={{ position: [0, 2.24, 6.15], fov: 46, near: 0.1, far: 90 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <color attach="background" args={[LOBBY_COLORS.bg]} />
      <fog attach="fog" args={[LOBBY_COLORS.fog, 15, 48]} />

      <hemisphereLight args={['#38bdf8', '#091124', 0.95]} />
      <directionalLight position={[3.5, 6.5, 6]} intensity={1.25} color="#e0f2fe" />
      <directionalLight position={[-5, 3.8, -1]} intensity={0.78} color="#22d3ee" />
      <directionalLight position={[5, 3.6, -1]} intensity={0.62} color="#f97316" />

      <LobbyCameraRig isGarageMode={isGarageMode} />
      <LobbyArchitecture />
      <LobbyCharacterPlatform
        appearance={appearance}
        autoRotate={autoRotate}
        manualRotationOffset={manualRotationOffset}
      />
    </Canvas>
  );
}
