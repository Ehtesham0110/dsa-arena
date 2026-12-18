import { ArenaCanvas } from './scene';
import { FloatingPuzzlePanel, RaceHUD, VictoryOverlay } from './ui';

export function App() {
  return (
    <div className="arena-root">
      <ArenaCanvas />
      <RaceHUD />
      <FloatingPuzzlePanel />
      <VictoryOverlay />
    </div>
  );
}
