import { useEffect, useRef, useState } from 'react';
import {
  collectUiMatchAudioEvents,
  soundEngine,
} from './audio/soundEngine';
import { matchStore } from './bridge/matchStore';
import type { MatchUiSnapshot } from './bridge/matchStore';
import { getActiveRaceMode, setActiveRaceMode } from './bridge/raceSessionSource';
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
import { onlineRaceRuntime } from './online/onlineRaceRuntime';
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
  const prevOnlineSnapshotRef = useRef<MatchUiSnapshot>(
    onlineRaceRuntime.getUiSnapshot(),
  );
  const lastLaunchedOnlineMatchIdRef = useRef<string | null>(null);
  const wasInOnlineRaceRef = useRef(false);
  const screenRef = useRef<AppScreen>(screen);
  screenRef.current = screen;

  // Record genuinely completed matches exactly once, connect online session, and trigger SFX cues
  useEffect(() => {
    const detachAudio = soundEngine.attachGestureUnlocker();
    const syncOnlineLifecycle = (nextOnline: ReturnType<typeof onlineStore.getState>) => {
      const activeMatch = nextOnline.activeMatch;
      if (
        activeMatch.matchId &&
        (activeMatch.phase === 'COUNTDOWN' || activeMatch.phase === 'RACING')
      ) {
        onlineRaceRuntime.syncFromOnlineState(nextOnline);
        setActiveRaceMode('ONLINE');
        wasInOnlineRaceRef.current = true;
        if (lastLaunchedOnlineMatchIdRef.current !== activeMatch.matchId) {
          lastLaunchedOnlineMatchIdRef.current = activeMatch.matchId;
          soundEngine.unlockFromGesture();
          soundEngine.play(activeMatch.phase === 'COUNTDOWN' ? 'countdown_tick' : 'race_start');
        }
        if (screenRef.current !== 'RACE') {
          setScreen('RACE');
        }
        return;
      }

      if (activeMatch.phase === 'IDLE') {
        lastLaunchedOnlineMatchIdRef.current = null;
        if (wasInOnlineRaceRef.current && !activeMatch.reconnecting) {
          if (activeMatch.error) {
            // Keep screen in RACE so RaceHUD surfaces the exact recovery/grace failure banner
            return;
          }
          wasInOnlineRaceRef.current = false;
          onlineRaceRuntime.resetRuntime();
          if (screenRef.current === 'RACE' && getActiveRaceMode() === 'ONLINE') {
            setActiveRaceMode('OFFLINE');
            setScreen('LOBBY');
          }
        }
      }
    };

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
    syncOnlineLifecycle(onlineStore.getState());
    const unsubscribeOffline = matchStore.subscribe((snapshot) => {
      if (snapshot.status === 'FINISHED') {
        progressionStore.recordMatchSnapshot(snapshot, snapshot.localPlayerId);
      }
      if (screenRef.current === 'RACE' && getActiveRaceMode() === 'OFFLINE') {
        const cues = collectUiMatchAudioEvents(prevSnapshotRef.current, snapshot);
        for (const cue of cues) {
          soundEngine.play(cue);
        }
      }
      prevSnapshotRef.current = snapshot;
    });
    const unsubscribeOnlineUi = onlineRaceRuntime.subscribe((snapshot) => {
      if (screenRef.current === 'RACE' && getActiveRaceMode() === 'ONLINE') {
        const cues = collectUiMatchAudioEvents(prevOnlineSnapshotRef.current, snapshot);
        for (const cue of cues) {
          soundEngine.play(cue);
        }
      }
      prevOnlineSnapshotRef.current = snapshot;
    });
    const unsubscribeOnlineStore = onlineStore.subscribe(syncOnlineLifecycle);
    return () => {
      detachAudio();
      unsubscribeOffline();
      unsubscribeOnlineUi();
      unsubscribeOnlineStore();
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
    setActiveRaceMode('OFFLINE');
    matchStore.initialize({
      ...options,
      puzzlePool: OFFLINE_AI_PUZZLES,
      localPlayerId,
      courseProfile,
      countdownSeconds: 3,
    });
    soundEngine.unlockFromGesture();
    soundEngine.play('countdown_tick');
    setScreen('RACE');
  };

  const handleReturnToLobby = () => {
    if (getActiveRaceMode() === 'ONLINE' || online.activeMatch.phase !== 'IDLE') {
      wasInOnlineRaceRef.current = false;
      lastLaunchedOnlineMatchIdRef.current = null;
      onlineStore.clearActiveMatch();
      if (online.activeRoom) {
        void onlineStore.leaveRoom();
      }
      onlineRaceRuntime.resetRuntime();
    }
    setActiveRaceMode('OFFLINE');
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
            onlineAvailable={online.status === 'CONNECTED' && online.user !== null}
            onlineConnecting={online.status === 'CONNECTING'}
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
