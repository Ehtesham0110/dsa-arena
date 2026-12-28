import { useEffect, useRef, useState } from 'react';
import {
  collectUiMatchAudioEvents,
  soundEngine,
} from './audio/soundEngine';
import { matchStore } from './bridge/matchStore';
import type { MatchUiSnapshot } from './bridge/matchStore';
import type { Difficulty } from '@dsa-arena/shared';
import {
  GarageScreen,
  LobbyCanvas,
  LobbyUI,
  ModeSelectScreen,
  RacePrepScreen,
  createDefaultMatchConfig,
  selectDifficulty,
  selectGameMode,
  toCreateMatchOptions,
} from './lobby';
import type { GameModeId, SelectedMatchConfig } from './lobby';
import { OFFLINE_AI_PUZZLES } from './data/offlineAiPuzzles';
import './lobby/lobby.css';
import { onlineStore, useOnlineState } from './online/onlineStore';
import { profileStore, usePlayerProfile } from './profile';
import type { CharacterAppearance } from './profile';
import { progressionStore } from './progression';
import { ArenaCanvas } from './scene';
import { FloatingPuzzlePanel, RaceHUD, VictoryOverlay } from './ui';

type AppScreen = 'LOBBY' | 'GARAGE' | 'MODE_SELECT' | 'RACE_PREP' | 'RACE';

export function App() {
  const profile = usePlayerProfile();
  const online = useOnlineState();
  const [screen, setScreen] = useState<AppScreen>('LOBBY');
  const [matchConfig, setMatchConfig] = useState<SelectedMatchConfig>(() =>
    createDefaultMatchConfig(),
  );
  const [garageDraftAppearance, setGarageDraftAppearance] =
    useState<CharacterAppearance>(() => ({ ...profile.appearance }));
  const [garageAutoRotate, setGarageAutoRotate] = useState(true);
  const [garageRotationOffset, setGarageRotationOffset] = useState(0);

  const prevSnapshotRef = useRef<MatchUiSnapshot>(matchStore.getUiSnapshot());
  const screenRef = useRef<AppScreen>(screen);
  screenRef.current = screen;

  // Record genuinely completed matches exactly once, connect online session, and trigger SFX cues
  useEffect(() => {
    const detachAudio = soundEngine.attachGestureUnlocker();
    if (typeof window !== 'undefined') {
      void onlineStore.bootstrapSession({
        username: profile.username,
        appearance: profile.appearance,
      });
    }
    const initial = matchStore.getUiSnapshot();
    prevSnapshotRef.current = initial;
    if (initial.status === 'FINISHED') {
      progressionStore.recordMatchSnapshot(initial, initial.localPlayerId);
    }
    const unsubscribe = matchStore.subscribe((snapshot) => {
      if (snapshot.status === 'FINISHED') {
        progressionStore.recordMatchSnapshot(snapshot, snapshot.localPlayerId);
      }
      if (screenRef.current === 'RACE') {
        const cues = collectUiMatchAudioEvents(prevSnapshotRef.current, snapshot);
        for (const cue of cues) {
          soundEngine.play(cue);
        }
      }
      prevSnapshotRef.current = snapshot;
    });
    return () => {
      detachAudio();
      unsubscribe();
    };
  }, []);

  const handleOpenGarage = () => {
    setGarageDraftAppearance({ ...profile.appearance });
    setGarageRotationOffset(0);
    setGarageAutoRotate(true);
    setScreen('GARAGE');
  };

  const handleGarageSave = (username: string, appearance: CharacterAppearance) => {
    const result = profileStore.saveChanges(username, appearance);
    if (result.ok) {
      setGarageDraftAppearance({ ...result.profile.appearance });
      void onlineStore.syncProfile({
        username: result.profile.username,
        appearance: result.profile.appearance,
      });
    }
    return { ok: result.ok, persisted: result.persisted, error: result.error };
  };

  const handleGarageResetAppearance = () => {
    const next = profileStore.resetAppearance();
    setGarageDraftAppearance({ ...next.appearance });
    void onlineStore.syncProfile({ appearance: next.appearance });
  };

  const handleSelectMode = (modeId: GameModeId) => {
    setMatchConfig((prev) =>
      selectGameMode(prev, modeId, {
        allowFriendsRace: online.status === 'CONNECTED',
      }),
    );
  };

  const handleSelectDifficulty = (difficulty: Difficulty) => {
    setMatchConfig((prev) => selectDifficulty(prev, difficulty));
  };

  const handleConfirmRace = () => {
    const options = toCreateMatchOptions(matchConfig);
    if (!options) {
      return;
    }
    const searchParams =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : null;
    const perspectiveParam = searchParams?.get('localPlayer') ?? null;
    const courseParam = searchParams?.get('course') ?? null;
    const localPlayerId =
      perspectiveParam === 'player2' && options.player2Mode !== 'LOCAL_HUMAN'
        ? 'player2'
        : 'player1';
    const courseProfile = courseParam === 'compact' ? 'compact' : 'full';
    matchStore.initialize({
      ...options,
      puzzlePool: OFFLINE_AI_PUZZLES,
      localPlayerId,
      courseProfile,
    });
    soundEngine.unlockFromGesture();
    soundEngine.play('race_start');
    setScreen('RACE');
  };

  const handleReturnToLobby = () => {
    matchStore.clearInputs();
    setScreen('LOBBY');
  };

  if (screen !== 'RACE') {
    const isGarage = screen === 'GARAGE';
    return (
      <main
        className="lobby-root"
        data-testid={screen === 'LOBBY' ? 'lobby-screen' : undefined}
      >
        <LobbyCanvas
          appearance={isGarage ? garageDraftAppearance : profile.appearance}
          autoRotate={isGarage ? garageAutoRotate : true}
          manualRotationOffset={isGarage ? garageRotationOffset : 0}
          isGarageMode={isGarage}
        />

        {screen === 'LOBBY' ? (
          <LobbyUI
            onPlay={() => setScreen('MODE_SELECT')}
            onOpenGarage={handleOpenGarage}
            matchConfig={matchConfig}
          />
        ) : null}

        {screen === 'GARAGE' ? (
          <GarageScreen
            savedProfile={profile}
            draftAppearance={garageDraftAppearance}
            autoRotate={garageAutoRotate}
            onChangeDraftAppearance={setGarageDraftAppearance}
            onRotateLeft={() => {
              setGarageAutoRotate(false);
              setGarageRotationOffset((v) => v - Math.PI / 4);
            }}
            onRotateRight={() => {
              setGarageAutoRotate(false);
              setGarageRotationOffset((v) => v + Math.PI / 4);
            }}
            onToggleAutoRotate={() => setGarageAutoRotate((v) => !v)}
            onSave={handleGarageSave}
            onResetAppearance={handleGarageResetAppearance}
            onBackToLobby={() => setScreen('LOBBY')}
          />
        ) : null}

        {screen === 'MODE_SELECT' ? (
          <ModeSelectScreen
            config={matchConfig}
            playerName={profile.username}
            onlineAvailable={online.status === 'CONNECTED'}
            onSelectMode={handleSelectMode}
            onSelectDifficulty={handleSelectDifficulty}
            onContinue={() => setScreen('RACE_PREP')}
            onBackToLobby={() => setScreen('LOBBY')}
          />
        ) : null}

        {screen === 'RACE_PREP' ? (
          <RacePrepScreen
            config={matchConfig}
            playerName={profile.username}
            onConfirmRace={handleConfirmRace}
            onBackToModeSelect={() => setScreen('MODE_SELECT')}
            onBackToLobby={() => setScreen('LOBBY')}
          />
        ) : null}
      </main>
    );
  }

  return (
    <div className="arena-root">
      <ArenaCanvas />
      <RaceHUD onReturnToLobby={handleReturnToLobby} />
      <FloatingPuzzlePanel />
      <VictoryOverlay onReturnToLobby={handleReturnToLobby} />
    </div>
  );
}
