import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { matchStore } from '../bridge/matchStore';
import { SHARED_MATERIALS } from './materials';

const TEMP_TARGET_POS = new THREE.Vector3();
const TEMP_TARGET_LOOK = new THREE.Vector3();

/**
 * Smooth third-person follow camera anchored to Player 1 while dynamically
 * adjusting framing to keep Player 2 visible and displaying lightweight 3D
 * lane directional indicators when Player 2 is behind or far ahead.
 */
export function FollowCamera() {
  const { camera } = useThree();
  const initializedRef = useRef(false);
  const currentLookAtRef = useRef(new THREE.Vector3(0, 1.2, -10));
  const behindIndicatorRef = useRef<THREE.Group>(null);
  const aheadIndicatorRef = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    const render = matchStore.renderRef.current;
    const p1 = render.players.player1.position;
    const p2 = render.players.player2.position;
    const clampedDt = Math.min(delta, 0.05);

    const zDelta = p1.z - p2.z; // > 0 when Player 2 is ahead (-Z), < 0 when behind
    const absGap = Math.abs(zDelta);

    // Pull back slightly as players separate so both lanes remain readable
    const extraBack =
      zDelta >= 0
        ? Math.min(absGap * 0.14, 3.8)
        : Math.min(absGap * 0.24, 6.2);
    const extraUp = Math.min(absGap * 0.09, 2.6);

    // Offset slightly toward center (between Lane 1 at -3.5 and Lane 2 at +3.5)
    const desiredCamX = p1.x * 0.48;
    const desiredCamY = 5.4 + extraUp;
    const desiredCamZ = p1.z + 9.4 + extraBack;

    const aheadBias = zDelta > 0 ? Math.min(zDelta * 0.22, 5.5) : 0;
    const desiredLookX = p1.x * 0.35 + p2.x * 0.15;
    const desiredLookY = 1.35;
    const desiredLookZ = p1.z - 8.5 - aheadBias;

    TEMP_TARGET_POS.set(desiredCamX, desiredCamY, desiredCamZ);
    TEMP_TARGET_LOOK.set(desiredLookX, desiredLookY, desiredLookZ);

    if (!initializedRef.current) {
      camera.position.copy(TEMP_TARGET_POS);
      currentLookAtRef.current.copy(TEMP_TARGET_LOOK);
      camera.lookAt(currentLookAtRef.current);
      initializedRef.current = true;
    } else {
      const smooth = 1 - Math.exp(-6.5 * clampedDt);
      camera.position.lerp(TEMP_TARGET_POS, smooth);
      currentLookAtRef.current.lerp(TEMP_TARGET_LOOK, smooth);
      camera.lookAt(currentLookAtRef.current);
    }

    const pulse = Math.sin(state.clock.elapsedTime * 5) * 0.22;

    // Show a compact 3D arrow indicator in Lane 2 whenever Player 2 is behind the camera view
    if (behindIndicatorRef.current) {
      const isRivalBehindCamera = p2.z > camera.position.z - 1.2;
      behindIndicatorRef.current.visible = isRivalBehindCamera;
      if (isRivalBehindCamera) {
        behindIndicatorRef.current.position.set(
          render.track.laneCenters.player2,
          1.45,
          p1.z - 4.2 + pulse,
        );
      }
    }

    // Show a forward-pointing indicator in Lane 2 when Player 2 pulls far ahead down the 5-gate track
    if (aheadIndicatorRef.current) {
      const isRivalFarAhead = zDelta > 34;
      aheadIndicatorRef.current.visible = isRivalFarAhead;
      if (isRivalFarAhead) {
        aheadIndicatorRef.current.position.set(
          render.track.laneCenters.player2,
          2.2,
          p1.z - 16 - pulse,
        );
      }
    }
  });

  return (
    <>
      <group ref={behindIndicatorRef} visible={false}>
        {/* Arrow pointing back (+Z) toward trailing Player 2 */}
        <mesh
          position={[0, 0, 0.35]}
          rotation={[Math.PI / 2, 0, 0]}
          material={SHARED_MATERIALS.lane2Accent}
        >
          <coneGeometry args={[0.42, 0.72, 4]} />
        </mesh>
        <mesh position={[0, 0, -0.25]} material={SHARED_MATERIALS.lane2Light}>
          <boxGeometry args={[0.26, 0.22, 0.6]} />
        </mesh>
      </group>

      <group ref={aheadIndicatorRef} visible={false}>
        {/* Arrow pointing forward (-Z) toward far-ahead Player 2 */}
        <mesh
          position={[0, 0, -0.35]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={SHARED_MATERIALS.lane2Accent}
        >
          <coneGeometry args={[0.44, 0.76, 4]} />
        </mesh>
        <mesh position={[0, 0, 0.25]} material={SHARED_MATERIALS.lane2Light}>
          <boxGeometry args={[0.26, 0.22, 0.6]} />
        </mesh>
      </group>
    </>
  );
}
