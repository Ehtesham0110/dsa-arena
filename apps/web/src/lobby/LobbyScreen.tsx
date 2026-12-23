import { LobbyCanvas } from './LobbyCanvas';
import { LobbyUI } from './LobbyUI';
import './lobby.css';

export interface LobbyScreenProps {
  readonly onPlay: () => void;
}

export function LobbyScreen({ onPlay }: LobbyScreenProps) {
  return (
    <main className="lobby-root" data-testid="lobby-screen">
      <LobbyCanvas />
      <LobbyUI onPlay={onPlay} />
    </main>
  );
}
