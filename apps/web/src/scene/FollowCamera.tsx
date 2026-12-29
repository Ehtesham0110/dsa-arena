import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { evaluateCourseFrame } from '@dsa-arena/shared';
import type { PlayerId } from '@dsa-arena/shared';
import { getOpponentPlayerId } from '../bridge/matchStore';
import type { MatchRenderSnapshot } from '../bridge/matchStore';
import { getActiveRaceRenderSnapshot } from '../bridge/raceSessionSource';
import {
  BASE_CAMERA_FOV,
  createCameraMotionState,
  stepCinematicCameraState,
} from './cinematicFeedback';
import type { CameraMotionState } from './cinematicFeedback';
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
 * Pure perspective camera baseline calculation anchored to `render.localPlayerId`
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

  const cameraPosition = evaluateCourseFrame(
    render.track,
    localPos.z + 9.4 + extraBack,
    localPos.x * 0.48,
    5.4 + extraUp,
  ).worldPosition;
  const lookAt = evaluateCourseFrame(
    render.track,
    localPos.z - 8.5 - aheadBias,
    localPos.x * 0.35 + opponentPos.x * 0.15,
    1.35,
  ).worldPosition;

  return {
    localPlayerId,
    opponentId,
    cameraPosition,
    lookAt,
    zDelta,
  };
}

/**
 * Smooth cinematic follow camera (Single-player `AUTO_RIVAL` & `LOCAL_2_PLAYER`):
 * responds smoothly to velocity, lateral dodging, checkpoint puzzles, gate unlocks,
 * and obstacle collisions while keeping opponent visibility clear in both modes.
 */
export function FollowCamera() {
  const { camera } = useThree();
  const motionStateRef = useRef<CameraMotionState>(createCameraMotionState());
  const currentLookAtRef = useRef(new THREE.Vector3(0, 1.2, -10));
  const currentFovRef = useRef(BASE_CAMERA_FOV);
  const currentBankRef = useRef(0);
  const behindIndicatorRef = useRef<THREE.Group>(null);
  const aheadIndicatorRef = useRef<THREE.Group>(null);
  const behindConeRef = useRef<THREE.Mesh>(null);
  const behindTailRef = useRef<THREE.Mesh>(null);
  const aheadConeRef = useRef<THREE.Mesh>(null);
  const aheadTailRef = useRef<THREE.Mesh>(null);

  useFrame((state, delta) => {
    const render = getActiveRaceRenderSnapshot();
    const clampedDt = Math.min(delta, 0.05);
    const { nextState, targets } = stepCinematicCameraState(
      motionStateRef.current,
      render,
      clampedDt,
      state.clock.elapsedTime,
    );
    motionStateRef.current = nextState;

    const { localPlayerId, opponentId, shouldSnap, zDelta, targetFov, bankRadians } = targets;
    const localPos = render.players[localPlayerId].position;
    const opponentPos = render.players[opponentId].position;

    TEMP_TARGET_POS.set(
      targets.cameraPosition.x,
      targets.cameraPosition.y,
      targets.cameraPosition.z,
    );
    TEMP_TARGET_LOOK.set(targets.lookAt.x, targets.lookAt.y, targets.lookAt.z);

    if (shouldSnap) {
      camera.position.copy(TEMP_TARGET_POS);
      currentLookAtRef.current.copy(TEMP_TARGET_LOOK);
      currentFovRef.current = targetFov;
      currentBankRef.current = bankRadians;
      if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
        const persp = camera as THREE.PerspectiveCamera;
        persp.fov = targetFov;
        persp.updateProjectionMatrix();
      }
      camera.lookAt(currentLookAtRef.current);
      if (Math.abs(currentBankRef.current) > 0.0005) {
        camera.rotateZ(currentBankRef.current);
      }
    } else {
      const smooth = 1 - Math.exp(-7.2 * clampedDt);
      camera.position.lerp(TEMP_TARGET_POS, smooth);
      currentLookAtRef.current.lerp(TEMP_TARGET_LOOK, smooth);
      camera.lookAt(currentLookAtRef.current);

      currentBankRef.current = THREE.MathUtils.lerp(
        currentBankRef.current,
        bankRadians,
        1 - Math.exp(-6.5 * clampedDt),
      );
      if (Math.abs(currentBankRef.current) > 0.0005) {
        camera.rotateZ(currentBankRef.current);
      }

      const fovSmooth = 1 - Math.exp(-4.8 * clampedDt);
      const nextFov = THREE.MathUtils.lerp(currentFovRef.current, targetFov, fovSmooth);
      if (
        Math.abs(nextFov - currentFovRef.current) > 0.015 &&
        (camera as THREE.PerspectiveCamera).isPerspectiveCamera
      ) {
        currentFovRef.current = nextFov;
        const persp = camera as THREE.PerspectiveCamera;
        persp.fov = nextFov;
        persp.updateProjectionMatrix();
      }
    }

    const pulse = Math.sin(state.clock.elapsedTime * 5) * 0.22;
    const isLocalTwoPlayer = render.player2Mode === 'LOCAL_HUMAN';
    const focusTargetId: PlayerId = isLocalTwoPlayer
      ? render.players.player1.position.z < render.players.player2.position.z
        ? 'player1'
        : 'player2'
      : opponentId;
    const focusRefPos = isLocalTwoPlayer
      ? render.players[focusTargetId].position
      : opponentPos;

    const opponentAccent =
      focusTargetId === 'player1' ? SHARED_MATERIALS.lane1Accent : SHARED_MATERIALS.lane2Accent;
    const opponentLight =
      focusTargetId === 'player1' ? SHARED_MATERIALS.lane1Light : SHARED_MATERIALS.lane2Light;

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

    // Show a compact 3D arrow indicator whenever the non-focused racer falls behind camera sight
    if (behindIndicatorRef.current) {
      const trailingId: PlayerId =
        render.players.player1.position.z >= render.players.player2.position.z
          ? 'player1'
          : 'player2';
      const behindPos = isLocalTwoPlayer ? render.players[trailingId].position : opponentPos;
      const behindLane = isLocalTwoPlayer ? trailingId : opponentId;
      const refArcZ = isLocalTwoPlayer ? focusRefPos.z : localPos.z;
      const isRivalBehindCamera = behindPos.z > refArcZ + 8.2;
      behindIndicatorRef.current.visible = isRivalBehindCamera;
      if (isRivalBehindCamera) {
        const bf = evaluateCourseFrame(
          render.track,
          refArcZ - 4.2 + pulse,
          render.track.laneCenters[behindLane],
          1.45,
        );
        behindIndicatorRef.current.position.set(
          bf.worldPosition.x,
          bf.worldPosition.y,
          bf.worldPosition.z,
        );
        behindIndicatorRef.current.rotation.y = bf.headingRadians;
      }
    }

    // Show a forward-pointing indicator when opponent pulls far ahead along the curve
    if (aheadIndicatorRef.current) {
      const isRivalFarAhead = !isLocalTwoPlayer && zDelta > 34;
      aheadIndicatorRef.current.visible = isRivalFarAhead;
      if (isRivalFarAhead) {
        const af = evaluateCourseFrame(
          render.track,
          localPos.z - 16 - pulse,
          render.track.laneCenters[opponentId],
          2.2,
        );
        aheadIndicatorRef.current.position.set(
          af.worldPosition.x,
          af.worldPosition.y,
          af.worldPosition.z,
        );
        aheadIndicatorRef.current.rotation.y = af.headingRadians;
      }
    }
  });

  return (
    <>
      <group ref={behindIndicatorRef} visible={false}>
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
