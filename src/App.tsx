import { useState } from 'react';
import { matchStore } from './bridge/matchStore';
import type { Difficulty } from './engine';
import {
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
import './lobby/lobby.css';
import { ArenaCanvas } from './scene';
import { FloatingPuzzlePanel, RaceHUD, VictoryOverlay } from './ui';

type AppScreen = 'LOBBY' | 'MODE_SELECT' | 'RACE_PREP' | 'RACE';

export function App() {
  const [screen, setScreen] = useState<AppScreen>('LOBBY');
  const [matchConfig, setMatchConfig] = useState<SelectedMatchConfig>(() =>
    createDefaultMatchConfig(),
  );

  const handleSelectMode = (modeId: GameModeId) => {
    setMatchConfig((prev) => selectGameMode(prev, modeId));
  };

  const handleSelectDifficulty = (difficulty: Difficulty) => {
    setMatchConfig((prev) => selectDifficulty(prev, difficulty));
  };

  const handleConfirmRace = () => {
    const options = toCreateMatchOptions(matchConfig);
    if (!options) {
      return;
    }
    matchStore.initialize(options);
    setScreen('RACE');
  };

  const handleReturnToLobby = () => {
    matchStore.clearInputs();
    setScreen('LOBBY');
  };

  if (screen !== 'RACE') {
    return (
      <main
        className="lobby-root"
        data-testid={screen === 'LOBBY' ? 'lobby-screen' : undefined}
      >
        <LobbyCanvas />

        {screen === 'LOBBY' ? (
          <LobbyUI onPlay={() => setScreen('MODE_SELECT')} />
        ) : null}

        {screen === 'MODE_SELECT' ? (
          <ModeSelectScreen
            config={matchConfig}
            onSelectMode={handleSelectMode}
            onSelectDifficulty={handleSelectDifficulty}
            onContinue={() => setScreen('RACE_PREP')}
            onBackToLobby={() => setScreen('LOBBY')}
          />
        ) : null}

        {screen === 'RACE_PREP' ? (
          <RacePrepScreen
            config={matchConfig}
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
