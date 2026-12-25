import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlayerId } from '@dsa-arena/shared';
import { getOpponentPlayerId, matchStore } from '../bridge/matchStore';
import type { MatchRenderSnapshot } from '../bridge/matchStore';
import { SHARED_MATERIALS } from './materials';

const TEMP_TARGET_POS = new THREE.Vector3();
const TEMP_TARGET_LOOK = new THREE.Vector3();

export interface FollowCameraTargets {
  readonly localPlayerId: PlayerId;
  readonly opponentId: PlayerId;
  readonly cameraPosition: { readonly x: number; readonly y: number; readonly z: number };
  readonly lookAt: { readonly x: number; readonly y: number; readonly z: number };
  readonly zDelta: number;
}

/**
 * Pure perspective camera target calculation anchored to `render.localPlayerId`
 * while framing the opponent lane (`getOpponentPlayerId(localPlayerId)`).
 */
export function computeFollowCameraTargets(render: MatchRenderSnapshot): FollowCameraTargets {
  const localPlayerId = render.localPlayerId;
  const opponentId = getOpponentPlayerId(localPlayerId);
  const localPos = render.players[localPlayerId].position;
  const opponentPos = render.players[opponentId].position;

  const zDelta = localPos.z - opponentPos.z; // > 0 when opponent is ahead (-Z)
  const absGap = Math.abs(zDelta);

  const extraBack =
    zDelta >= 0
      ? Math.min(absGap * 0.14, 3.8)
      : Math.min(absGap * 0.24, 6.2);
  const extraUp = Math.min(absGap * 0.09, 2.6);

  const aheadBias = zDelta > 0 ? Math.min(zDelta * 0.22, 5.5) : 0;

  return {
    localPlayerId,
    opponentId,
    cameraPosition: {
      x: localPos.x * 0.48,
      y: 5.4 + extraUp,
      z: localPos.z + 9.4 + extraBack,
    },
    lookAt: {
      x: localPos.x * 0.35 + opponentPos.x * 0.15,
      y: 1.35,
      z: localPos.z - 8.5 - aheadBias,
    },
    zDelta,
  };
}

/**
 * Smooth third-person follow camera anchored to `render.localPlayerId` while dynamically
 * adjusting framing to keep the opponent visible and displaying lane indicators.
 */
export function FollowCamera() {
  const { camera } = useThree();
  const initializedForPlayerRef = useRef<PlayerId | null>(null);
  const currentLookAtRef = useRef(new THREE.Vector3(0, 1.2, -10));
  const behindIndicatorRef = useRef<THREE.Group>(null);
  const aheadIndicatorRef = useRef<THREE.Group>(null);
  const behindConeRef = useRef<THREE.Mesh>(null);
  const behindTailRef = useRef<THREE.Mesh>(null);
  const aheadConeRef = useRef<THREE.Mesh>(null);
  const aheadTailRef = useRef<THREE.Mesh>(null);

  useFrame((state, delta) => {
    const render = matchStore.renderRef.current;
    const targets = computeFollowCameraTargets(render);
    const { localPlayerId, opponentId, zDelta } = targets;
    const localPos = render.players[localPlayerId].position;
    const opponentPos = render.players[opponentId].position;
    const clampedDt = Math.min(delta, 0.05);

    TEMP_TARGET_POS.set(
      targets.cameraPosition.x,
      targets.cameraPosition.y,
      targets.cameraPosition.z,
    );
    TEMP_TARGET_LOOK.set(targets.lookAt.x, targets.lookAt.y, targets.lookAt.z);

    if (initializedForPlayerRef.current !== localPlayerId) {
      camera.position.copy(TEMP_TARGET_POS);
      currentLookAtRef.current.copy(TEMP_TARGET_LOOK);
      camera.lookAt(currentLookAtRef.current);
      initializedForPlayerRef.current = localPlayerId;
    } else {
      const smooth = 1 - Math.exp(-6.5 * clampedDt);
      camera.position.lerp(TEMP_TARGET_POS, smooth);
      currentLookAtRef.current.lerp(TEMP_TARGET_LOOK, smooth);
      camera.lookAt(currentLookAtRef.current);
    }

    const pulse = Math.sin(state.clock.elapsedTime * 5) * 0.22;
    const opponentAccent =
      opponentId === 'player1' ? SHARED_MATERIALS.lane1Accent : SHARED_MATERIALS.lane2Accent;
    const opponentLight =
      opponentId === 'player1' ? SHARED_MATERIALS.lane1Light : SHARED_MATERIALS.lane2Light;

    if (behindConeRef.current && behindConeRef.current.material !== opponentAccent) {
      behindConeRef.current.material = opponentAccent;
    }
    if (behindTailRef.current && behindTailRef.current.material !== opponentLight) {
      behindTailRef.current.material = opponentLight;
    }
    if (aheadConeRef.current && aheadConeRef.current.material !== opponentAccent) {
      aheadConeRef.current.material = opponentAccent;
    }
    if (aheadTailRef.current && aheadTailRef.current.material !== opponentLight) {
      aheadTailRef.current.material = opponentLight;
    }

    // Show a compact 3D arrow indicator in the opponent lane whenever they fall behind the camera
    if (behindIndicatorRef.current) {
      const isRivalBehindCamera = opponentPos.z > camera.position.z - 1.2;
      behindIndicatorRef.current.visible = isRivalBehindCamera;
      if (isRivalBehindCamera) {
        behindIndicatorRef.current.position.set(
          render.track.laneCenters[opponentId],
          1.45,
          localPos.z - 4.2 + pulse,
        );
      }
    }

    // Show a forward-pointing indicator in the opponent lane when they pull far ahead
    if (aheadIndicatorRef.current) {
      const isRivalFarAhead = zDelta > 34;
      aheadIndicatorRef.current.visible = isRivalFarAhead;
      if (isRivalFarAhead) {
        aheadIndicatorRef.current.position.set(
          render.track.laneCenters[opponentId],
          2.2,
          localPos.z - 16 - pulse,
        );
      }
    }
  });

  return (
    <>
      <group ref={behindIndicatorRef} visible={false}>
        {/* Arrow pointing back (+Z) toward trailing opponent */}
        <mesh
          ref={behindConeRef}
          position={[0, 0, 0.35]}
          rotation={[Math.PI / 2, 0, 0]}
          material={SHARED_MATERIALS.lane2Accent}
        >
          <coneGeometry args={[0.42, 0.72, 4]} />
        </mesh>
        <mesh ref={behindTailRef} position={[0, 0, -0.25]} material={SHARED_MATERIALS.lane2Light}>
          <boxGeometry args={[0.26, 0.22, 0.6]} />
        </mesh>
      </group>

      <group ref={aheadIndicatorRef} visible={false}>
        {/* Arrow pointing forward (-Z) toward far-ahead opponent */}
        <mesh
          ref={aheadConeRef}
          position={[0, 0, -0.35]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={SHARED_MATERIALS.lane2Accent}
        >
          <coneGeometry args={[0.44, 0.76, 4]} />
        </mesh>
        <mesh ref={aheadTailRef} position={[0, 0, 0.25]} material={SHARED_MATERIALS.lane2Light}>
          <boxGeometry args={[0.26, 0.22, 0.6]} />
        </mesh>
      </group>
    </>
  );
}
