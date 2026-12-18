import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { matchStore } from '../bridge/matchStore';
import type { PlayerId } from '../engine';
import { SHARED_MATERIALS } from './materials';

export interface PlayerAvatarProps {
  readonly playerId: PlayerId;
}

export function PlayerAvatar({ playerId }: PlayerAvatarProps) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyGroupRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const landingRingRef = useRef<THREE.Mesh>(null);
  const hitRingRef = useRef<THREE.Mesh>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const markerRef = useRef<THREE.Mesh>(null);
  const stridePhaseRef = useRef(0);

  const isPlayer1 = playerId === 'player1';
  const bodyMat = isPlayer1 ? SHARED_MATERIALS.p1Body : SHARED_MATERIALS.p2Body;
  const pantsMat = isPlayer1 ? SHARED_MATERIALS.p1Pants : SHARED_MATERIALS.p2Pants;
  const badgeMat = isPlayer1
    ? SHARED_MATERIALS.lane1Light
    : SHARED_MATERIALS.lane2Light;
  const markerMat = isPlayer1
    ? SHARED_MATERIALS.lane1Accent
    : SHARED_MATERIALS.lane2Accent;

  useFrame((state, delta) => {
    const render = matchStore.renderRef.current;
    const player = render.players[playerId];
    if (!rootRef.current) {
      return;
    }

    const isStaggered = player.staggerRemainingSeconds > 0;
    const staggerShakeX = isStaggered
      ? Math.sin(render.elapsedSeconds * 48) * 0.09
      : 0;

    rootRef.current.position.set(
      player.position.x + staggerShakeX,
      player.position.y,
      player.position.z,
    );

    // Keep contact shadow grounded at y = 0.02 regardless of jump altitude
    if (shadowRef.current) {
      shadowRef.current.position.y = 0.02 - player.position.y;
      const shadowScale = Math.max(0.45, 1 - player.position.y * 0.28);
      shadowRef.current.scale.set(shadowScale, shadowScale, 1);
    }

    const speed = Math.abs(player.velocityZ);
    const isAirborne = !player.isGrounded;
    const isMoving = player.status === 'RACING' && speed > 0.1 && !isAirborne;
    const isFinished = player.status === 'FINISHED';

    if (isMoving) {
      stridePhaseRef.current += delta * 12;
    }

    const damp = 1 - Math.exp(-14 * Math.min(delta, 0.05));

    // Leg & arm poses: jumping tuck vs running stride vs idle
    const targetLeftLeg = isAirborne
      ? 0.42
      : isMoving
        ? Math.sin(stridePhaseRef.current) * 0.65
        : 0;
    const targetRightLeg = isAirborne
      ? -0.35
      : isMoving
        ? -Math.sin(stridePhaseRef.current) * 0.65
        : 0;
    const targetLeftArm = isAirborne
      ? -0.85
      : isMoving
        ? -Math.sin(stridePhaseRef.current) * 0.55
        : 0;
    const targetRightArm = isAirborne
      ? -0.85
      : isMoving
        ? Math.sin(stridePhaseRef.current) * 0.55
        : 0;

    if (leftLegRef.current && rightLegRef.current) {
      leftLegRef.current.rotation.x = THREE.MathUtils.lerp(
        leftLegRef.current.rotation.x,
        targetLeftLeg,
        damp,
      );
      rightLegRef.current.rotation.x = THREE.MathUtils.lerp(
        rightLegRef.current.rotation.x,
        targetRightLeg,
        damp,
      );
    }

    if (leftArmRef.current && rightArmRef.current) {
      leftArmRef.current.rotation.x = THREE.MathUtils.lerp(
        leftArmRef.current.rotation.x,
        targetLeftArm,
        damp,
      );
      rightArmRef.current.rotation.x = THREE.MathUtils.lerp(
        rightArmRef.current.rotation.x,
        targetRightArm,
        damp,
      );
    }

    if (bodyGroupRef.current) {
      let targetBob = 0;
      if (isMoving) {
        targetBob = Math.abs(Math.sin(stridePhaseRef.current)) * 0.08;
      } else if (isFinished) {
        targetBob = Math.abs(Math.sin(state.clock.elapsedTime * 7)) * 0.28;
      }
      bodyGroupRef.current.position.y = THREE.MathUtils.lerp(
        bodyGroupRef.current.position.y,
        targetBob,
        damp,
      );

      // Brief landing squash + stagger tilt
      const timeSinceLand =
        player.lastLandedAtSeconds !== null
          ? render.elapsedSeconds - player.lastLandedAtSeconds
          : 99;
      const squashAmount =
        timeSinceLand >= 0 && timeSinceLand < 0.22
          ? (1 - timeSinceLand / 0.22) * 0.16
          : 0;

      const targetScaleY = isAirborne ? 1.07 : 1 - squashAmount;
      const targetScaleXZ = isAirborne ? 0.95 : 1 + squashAmount * 0.6;
      bodyGroupRef.current.scale.set(targetScaleXZ, targetScaleY, targetScaleXZ);
      bodyGroupRef.current.rotation.x = THREE.MathUtils.lerp(
        bodyGroupRef.current.rotation.x,
        isStaggered ? 0.22 : isAirborne ? -0.1 : 0,
        damp,
      );
    }

    // Ground landing pulse ring
    if (landingRingRef.current) {
      const timeSinceLand =
        player.lastLandedAtSeconds !== null
          ? render.elapsedSeconds - player.lastLandedAtSeconds
          : 99;
      const showRing = timeSinceLand >= 0 && timeSinceLand < 0.28;
      landingRingRef.current.visible = showRing;
      if (showRing) {
        const t = timeSinceLand / 0.28;
        const ringScale = 0.7 + t * 1.15;
        landingRingRef.current.position.y = 0.03 - player.position.y;
        landingRingRef.current.scale.set(ringScale, ringScale, 1);
      }
    }

    // Obstacle collision impact ring during stagger
    if (hitRingRef.current) {
      hitRingRef.current.visible = isStaggered;
      if (isStaggered) {
        const pulse = 1 + Math.sin(render.elapsedSeconds * 30) * 0.18;
        hitRingRef.current.position.y = 0.04 - player.position.y;
        hitRingRef.current.scale.set(pulse, pulse, 1);
      }
    }

    if (markerRef.current) {
      markerRef.current.rotation.y += delta * 1.8;
      markerRef.current.position.y =
        2.65 + Math.sin(state.clock.elapsedTime * 3.5 + (isPlayer1 ? 0 : 1.5)) * 0.08;
    }
  });

  const initialPos = matchStore.renderRef.current.players[playerId].position;

  return (
    <group ref={rootRef} position={[initialPos.x, initialPos.y, initialPos.z]}>
      {/* Ground-locked contact shadow disc */}
      <mesh
        ref={shadowRef}
        position={[0, 0.02, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={SHARED_MATERIALS.shadowDisc}
      >
        <circleGeometry args={[0.62, 16]} />
      </mesh>

      {/* Landing shockwave ring */}
      <mesh
        ref={landingRingRef}
        visible={false}
        position={[0, 0.03, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={SHARED_MATERIALS.landingRing}
      >
        <ringGeometry args={[0.52, 0.74, 16]} />
      </mesh>

      {/* Collision stagger feedback ring */}
      <mesh
        ref={hitRingRef}
        visible={false}
        position={[0, 0.04, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={SHARED_MATERIALS.hitRing}
      >
        <ringGeometry args={[0.65, 0.92, 16]} />
      </mesh>

      {/* Blocky Roblox-inspired character rig facing -Z */}
      <group ref={bodyGroupRef}>
        {/* Left Leg */}
        <group ref={leftLegRef} position={[-0.22, 0.72, 0]}>
          <mesh position={[0, -0.36, 0]} material={pantsMat}>
            <boxGeometry args={[0.36, 0.72, 0.4]} />
          </mesh>
        </group>

        {/* Right Leg */}
        <group ref={rightLegRef} position={[0.22, 0.72, 0]}>
          <mesh position={[0, -0.36, 0]} material={pantsMat}>
            <boxGeometry args={[0.36, 0.72, 0.4]} />
          </mesh>
        </group>

        {/* Torso */}
        <mesh position={[0, 1.16, 0]} material={bodyMat}>
          <boxGeometry args={[0.88, 0.88, 0.48]} />
        </mesh>

        {/* Back & Chest Jersey Accent */}
        <mesh position={[0, 1.18, 0.25]} material={badgeMat}>
          <boxGeometry args={[0.46, 0.42, 0.04]} />
        </mesh>
        <mesh position={[0, 1.18, -0.25]} material={badgeMat}>
          <boxGeometry args={[0.46, 0.42, 0.04]} />
        </mesh>

        {/* Left Arm */}
        <group ref={leftArmRef} position={[-0.62, 1.5, 0]}>
          <mesh position={[0, -0.34, 0]} material={bodyMat}>
            <boxGeometry args={[0.3, 0.76, 0.36]} />
          </mesh>
          <mesh position={[0, -0.76, 0]} material={SHARED_MATERIALS.skin}>
            <boxGeometry args={[0.26, 0.16, 0.3]} />
          </mesh>
        </group>

        {/* Right Arm */}
        <group ref={rightArmRef} position={[0.62, 1.5, 0]}>
          <mesh position={[0, -0.34, 0]} material={bodyMat}>
            <boxGeometry args={[0.3, 0.76, 0.36]} />
          </mesh>
          <mesh position={[0, -0.76, 0]} material={SHARED_MATERIALS.skin}>
            <boxGeometry args={[0.26, 0.16, 0.3]} />
          </mesh>
        </group>

        {/* Head */}
        <mesh position={[0, 1.9, 0]} material={SHARED_MATERIALS.skin}>
          <boxGeometry args={[0.62, 0.58, 0.58]} />
        </mesh>

        {/* Forward Visor (-Z) + Cap Accent */}
        <mesh position={[0, 1.92, -0.29]} material={SHARED_MATERIALS.visor}>
          <boxGeometry args={[0.46, 0.16, 0.05]} />
        </mesh>
        <mesh position={[0, 2.22, -0.02]} material={bodyMat}>
          <boxGeometry args={[0.66, 0.12, 0.64]} />
        </mesh>
      </group>

      {/* Floating low-poly diamond beacon for clear visibility across lane distance */}
      <mesh
        ref={markerRef}
        position={[0, 2.65, 0]}
        rotation={[0, 0, Math.PI / 4]}
        material={markerMat}
      >
        <octahedronGeometry args={[0.22, 0]} />
      </mesh>
    </group>
  );
}
