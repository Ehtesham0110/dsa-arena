import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { matchStore } from '../bridge/matchStore';
import type { PlayerAppearanceMap } from '../bridge/matchStore';
import type { PlayerId } from '@dsa-arena/shared';
import { usePlayerProfile } from '../profile';
import type { CharacterAppearance } from '../profile';
import { useMatchSnapshot } from '../ui/useMatchSnapshot';
import { CharacterModel } from './CharacterModel';
import { SHARED_MATERIALS } from './materials';

export interface PlayerAvatarProps {
  readonly playerId: PlayerId;
}

/**
 * Resolves the character appearance for an avatar slot:
 * - The local human player always receives their assigned override or saved profile appearance.
 * - The opponent receives their assigned remote appearance (if provided), otherwise `undefined`
 *   so `CharacterModel` uses slot-distinct shared lane defaults without color leakage.
 */
export function resolvePlayerAvatarAppearance(
  playerId: PlayerId,
  localPlayerId: PlayerId,
  localSavedAppearance: CharacterAppearance,
  playerAppearances?: PlayerAppearanceMap,
): CharacterAppearance | undefined {
  const assigned = playerAppearances?.[playerId];
  if (assigned) {
    return assigned;
  }
  return playerId === localPlayerId ? localSavedAppearance : undefined;
}

export function PlayerAvatar({ playerId }: PlayerAvatarProps) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyGroupRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const landingRingRef = useRef<THREE.Mesh>(null);
  const hitRingRef = useRef<THREE.Mesh>(null);
  const recoveryRingRef = useRef<THREE.Mesh>(null);
  const unlockAuraRef = useRef<THREE.Mesh>(null);
  const hitSparksRef = useRef<THREE.InstancedMesh>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const markerRef = useRef<THREE.Mesh>(null);
  const stridePhaseRef = useRef(0);
  const prevUnlockedCountRef = useRef(0);
  const unlockAuraRemainingRef = useRef(0);
  const hitElapsedRef = useRef(0);
  const prevHitAtRef = useRef<number | null>(null);
  const prevElapsedRef = useRef(0);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const isPlayer1 = playerId === 'player1';
  const profile = usePlayerProfile();
  const snapshot = useMatchSnapshot();
  const appearance = resolvePlayerAvatarAppearance(
    playerId,
    snapshot.localPlayerId,
    profile.appearance,
    snapshot.playerAppearances,
  );

  const feedbackMats = useMemo(() => {
    const recoveryMat = new THREE.MeshBasicMaterial({
      color: isPlayer1 ? '#38bdf8' : '#fb923c',
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const unlockMat = new THREE.MeshBasicMaterial({
      color: '#4ade80',
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const sparkMat = new THREE.MeshBasicMaterial({
      color: '#fb7185',
    });
    return { recoveryMat, unlockMat, sparkMat };
  }, [isPlayer1]);

  useEffect(() => {
    return () => {
      feedbackMats.recoveryMat.dispose();
      feedbackMats.unlockMat.dispose();
      feedbackMats.sparkMat.dispose();
    };
  }, [feedbackMats]);

  useFrame((state, delta) => {
    const render = matchStore.renderRef.current;
    const player = render.players[playerId];
    if (!rootRef.current) {
      return;
    }

    const isStaggered = player.staggerRemainingSeconds > 0;
    const isRecovering = !isStaggered && player.invulnerableRemainingSeconds > 0;
    const clampedDt = Math.min(delta, 0.05);

    if (render.elapsedSeconds < prevElapsedRef.current - 0.05) {
      prevUnlockedCountRef.current = 0;
      unlockAuraRemainingRef.current = 0;
      prevHitAtRef.current = null;
      hitElapsedRef.current = 0;
    }
    prevElapsedRef.current = render.elapsedSeconds;

    let unlockedCount = 0;
    for (const s of player.checkpointStatuses) {
      if (s === 'UNLOCKED') unlockedCount += 1;
    }
    if (unlockedCount > prevUnlockedCountRef.current) {
      unlockAuraRemainingRef.current = 0.6;
    }
    prevUnlockedCountRef.current = unlockedCount;
    unlockAuraRemainingRef.current = Math.max(
      0,
      unlockAuraRemainingRef.current - clampedDt,
    );

    if (player.lastHitAtSeconds !== null && player.lastHitAtSeconds !== prevHitAtRef.current) {
      prevHitAtRef.current = player.lastHitAtSeconds;
      hitElapsedRef.current = 0;
    } else if (isStaggered) {
      hitElapsedRef.current += clampedDt;
    }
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
    const isEliminated = player.status === 'ELIMINATED';
    const isSliding = !isEliminated && player.status === 'RACING' && player.slideRemainingSeconds > 0;
    const isMoving = !isEliminated && !isSliding && player.status === 'RACING' && speed > 0.1 && !isAirborne;
    const isFinished = player.status === 'FINISHED';

    if (isMoving) {
      stridePhaseRef.current += delta * 12;
    }

    const damp = 1 - Math.exp(-14 * Math.min(delta, 0.05));

    // Leg & arm poses: eliminated sprawl vs low slide vs jumping tuck vs running stride
    const targetLeftLeg = isEliminated
      ? 0.25
      : isSliding
        ? 0.72
        : isAirborne
          ? 0.42
          : isMoving
            ? Math.sin(stridePhaseRef.current) * 0.65
            : 0;
    const targetRightLeg = isEliminated
      ? -0.2
      : isSliding
        ? 0.35
        : isAirborne
          ? -0.35
          : isMoving
            ? -Math.sin(stridePhaseRef.current) * 0.65
            : 0;
    const targetLeftArm = isEliminated
      ? -0.4
      : isSliding
        ? -0.68
        : isAirborne
          ? -0.85
          : isMoving
            ? -Math.sin(stridePhaseRef.current) * 0.55
            : 0;
    const targetRightArm = isEliminated
      ? 0.35
      : isSliding
        ? -0.48
        : isAirborne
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
      if (isEliminated) {
        targetBob = 0.28;
      } else if (isSliding) {
        targetBob = 0.04;
      } else if (isMoving) {
        targetBob = Math.abs(Math.sin(stridePhaseRef.current)) * 0.08;
      } else if (isFinished) {
        targetBob = Math.abs(Math.sin(state.clock.elapsedTime * 7)) * 0.28;
      }
      bodyGroupRef.current.position.y = THREE.MathUtils.lerp(
        bodyGroupRef.current.position.y,
        targetBob,
        damp,
      );

      // Brief landing squash + crouch slide compression + stagger tilt + elimination topple
      const timeSinceLand =
        player.lastLandedAtSeconds !== null
          ? render.elapsedSeconds - player.lastLandedAtSeconds
          : 99;
      const squashAmount =
        timeSinceLand >= 0 && timeSinceLand < 0.22
          ? (1 - timeSinceLand / 0.22) * 0.16
          : 0;

      const targetScaleY = isSliding ? 0.56 : isAirborne ? 1.07 : 1 - squashAmount;
      const targetScaleXZ = isSliding ? 1.04 : isAirborne ? 0.95 : 1 + squashAmount * 0.6;
      bodyGroupRef.current.scale.set(targetScaleXZ, targetScaleY, targetScaleXZ);
      bodyGroupRef.current.rotation.x = THREE.MathUtils.lerp(
        bodyGroupRef.current.rotation.x,
        isEliminated ? 0.2 : isSliding ? 0.78 : isStaggered ? 0.22 : isAirborne ? -0.1 : 0,
        damp,
      );
      bodyGroupRef.current.rotation.z = THREE.MathUtils.lerp(
        bodyGroupRef.current.rotation.z,
        isEliminated ? (isPlayer1 ? 1.48 : -1.48) : 0,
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

    // Obstacle collision impact ring + radial sparks during stagger
    if (hitRingRef.current) {
      hitRingRef.current.visible = isStaggered;
      if (isStaggered) {
        const pulse = 1 + Math.sin(render.elapsedSeconds * 30) * 0.18;
        hitRingRef.current.position.y = 0.04 - player.position.y;
        hitRingRef.current.scale.set(pulse, pulse, 1);
      }
    }

    if (hitSparksRef.current) {
      hitSparksRef.current.visible = isStaggered;
      if (isStaggered) {
        const sparkT = Math.min(1, hitElapsedRef.current / 0.45);
        for (let i = 0; i < 6; i++) {
          const angle = (i / 6) * Math.PI * 2 + hitElapsedRef.current * 4;
          const dist = 0.55 + sparkT * 0.75;
          const s = Math.max(0.02, 0.14 * (1 - sparkT * 0.7));
          dummy.position.set(
            Math.cos(angle) * dist,
            0.35 + Math.sin(sparkT * Math.PI) * 0.55,
            Math.sin(angle) * dist,
          );
          dummy.rotation.set(sparkT * 6, angle, 0);
          dummy.scale.set(s, s, s);
          dummy.updateMatrix();
          hitSparksRef.current.setMatrixAt(i, dummy.matrix);
        }
        hitSparksRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    // Recovery shield ring after obstacle stagger ends (`invulnerableRemainingSeconds > 0`)
    if (recoveryRingRef.current) {
      recoveryRingRef.current.visible = isRecovering;
      if (isRecovering) {
        const pulse = 1.05 + Math.sin(state.clock.elapsedTime * 14) * 0.12;
        recoveryRingRef.current.position.y = 0.05 - player.position.y;
        recoveryRingRef.current.scale.set(pulse, pulse, 1);
        feedbackMats.recoveryMat.opacity =
          0.35 + 0.25 * (0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 14));
      }
    }

    // Gate unlock sprint boost aura
    if (unlockAuraRef.current) {
      const activeAura = unlockAuraRemainingRef.current > 0;
      unlockAuraRef.current.visible = activeAura;
      if (activeAura) {
        const t = 1 - unlockAuraRemainingRef.current / 0.6;
        const ringScale = 0.75 + t * 2.1;
        unlockAuraRef.current.position.y = 0.06 - player.position.y;
        unlockAuraRef.current.scale.set(ringScale, ringScale, 1);
        feedbackMats.unlockMat.opacity = Math.max(0, 0.78 * (1 - t));
      }
    }

    if (markerRef.current) {
      markerRef.current.visible = !isEliminated;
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

      {/* Post-collision recovery shield ring */}
      <mesh
        ref={recoveryRingRef}
        visible={false}
        position={[0, 0.05, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={feedbackMats.recoveryMat}
      >
        <ringGeometry args={[0.68, 0.88, 20]} />
      </mesh>

      {/* Gate unlock burst ring */}
      <mesh
        ref={unlockAuraRef}
        visible={false}
        position={[0, 0.06, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={feedbackMats.unlockMat}
      >
        <ringGeometry args={[0.55, 0.86, 20]} />
      </mesh>

      {/* Collision stagger sparks (hidden unless staggered) */}
      <instancedMesh
        ref={hitSparksRef}
        visible={false}
        args={[undefined, undefined, 6]}
        material={feedbackMats.sparkMat}
      >
        <octahedronGeometry args={[1, 0]} />
      </instancedMesh>

      {/* Blocky Roblox-inspired character rig facing -Z */}
      <CharacterModel
        playerId={playerId}
        appearance={appearance}
        bodyGroupRef={bodyGroupRef}
        leftLegRef={leftLegRef}
        rightLegRef={rightLegRef}
        leftArmRef={leftArmRef}
        rightArmRef={rightArmRef}
        markerRef={markerRef}
      />
    </group>
  );
}
