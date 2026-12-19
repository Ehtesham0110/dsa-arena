import { useState } from 'react';
import { matchStore } from './bridge/matchStore';
import { LobbyScreen } from './lobby';
import { ArenaCanvas } from './scene';
import { FloatingPuzzlePanel, RaceHUD, VictoryOverlay } from './ui';

type AppScreen = 'LOBBY' | 'RACE';

export function App() {
  const [screen, setScreen] = useState<AppScreen>('LOBBY');

  const handleEnterRace = () => {
    matchStore.initialize();
    setScreen('RACE');
  };

  const handleReturnToLobby = () => {
    matchStore.clearInputs();
    setScreen('LOBBY');
  };

  if (screen === 'LOBBY') {
    return <LobbyScreen onPlay={handleEnterRace} />;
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
