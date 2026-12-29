import { useEffect, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { collectFrameAudioEvents, soundEngine } from '../audio/soundEngine';
import type { MatchRenderSnapshot } from '../bridge/matchStore';
import {
  attachActiveRaceKeyboardListeners,
  getActiveRaceMode,
  getActiveRaceRenderSnapshot,
  getActiveRaceUiSnapshot,
  stepActiveRaceFrame,
  subscribeActiveRaceUi,
} from '../bridge/raceSessionSource';
import type { TrackConfig } from '@dsa-arena/shared';
import { FollowCamera } from './FollowCamera';
import { LowPolyScenery } from './LowPolyScenery';
import { RaceTrack } from './RaceTrack';
import { PlayerAvatar } from './PlayerAvatar';
import { getTrackRenderKey } from './raceAnimations';
import { WORLD_COLORS } from './worldMaterials';

function SimulationStepper() {
  const prevRenderRef = useRef<MatchRenderSnapshot | null>(null);

  useFrame((_, delta) => {
    const before = prevRenderRef.current ?? getActiveRaceRenderSnapshot();
    const after = stepActiveRaceFrame(delta);

    const cues = collectFrameAudioEvents(before, after);
    for (const cue of cues) {
      soundEngine.play(cue);
    }

    prevRenderRef.current = after;
  });
  return null;
}

export function syncTrackConfigIfChanged(
  prev: TrackConfig,
  next: TrackConfig,
): TrackConfig {
  return getTrackRenderKey(prev) === getTrackRenderKey(next) ? prev : next;
}

export function ArenaCanvas() {
  const [track, setTrack] = useState<TrackConfig>(
    () => getActiveRaceRenderSnapshot().track,
  );
  const [raceMode, setRaceMode] = useState(() => getActiveRaceMode());

  useEffect(() => {
    const unsubscribe = subscribeActiveRaceUi(() => {
      const nextUi = getActiveRaceUiSnapshot();
      setTrack((prev) => syncTrackConfigIfChanged(prev, nextUi.track));
      setRaceMode(getActiveRaceMode());
    });

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    return attachActiveRaceKeyboardListeners();
  }, [raceMode]);

  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [-1.7, 5.4, 9.4], fov: 55, near: 0.1, far: 980 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <color attach="background" args={[WORLD_COLORS.skyHorizon]} />
      <fog attach="fog" args={[WORLD_COLORS.fog, 170, 520]} />

      <hemisphereLight args={['#dff2ff', '#a89ec9', 1.15]} />
      <directionalLight position={[38, 52, 26]} intensity={1.38} color="#fff7e8" />
      <directionalLight position={[-30, 18, -40]} intensity={0.38} color="#c4b5fd" />

      <SimulationStepper />
      <RaceTrack track={track} />
      <LowPolyScenery track={track} />
      <PlayerAvatar playerId="player1" />
      <PlayerAvatar playerId="player2" />
      <FollowCamera />
    </Canvas>
  );
}
