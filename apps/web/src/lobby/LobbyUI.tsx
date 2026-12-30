import { useState } from 'react';
import { useOnlineState } from '../online/onlineStore';
import { usePlayerProfile } from '../profile';
import { useProgressionSnapshot } from '../progression';
import { FriendsPanel } from './FriendsPanel';
import { MatchHistoryDrawer } from './MatchHistoryDrawer';
import { createDefaultMatchConfig, getMatchSummary } from './matchConfig';
import type { SelectedMatchConfig } from './matchConfig';
import { partyStore } from './partyStore';

type LobbyNavTab = 'HOME' | 'GARAGE';

export interface LobbyUIProps {
  readonly onPlay: () => void;
  readonly onOpenGarage?: () => void;
  readonly matchConfig?: SelectedMatchConfig;
}

export function LobbyUI({ onPlay, onOpenGarage, matchConfig }: LobbyUIProps) {
  const [activeTab, setActiveTab] = useState<LobbyNavTab>('HOME');
  const [historyOpen, setHistoryOpen] = useState(false);
  const online = useOnlineState();
  const profile = usePlayerProfile();
  const progression = useProgressionSnapshot();
  const { levelProgress, persistence } = progression;
  const { stats } = progression.state;
  const accuracyDisplay = stats.accuracyPercent === null ? '—' : `${stats.accuracyPercent}%`;
  const isSessionOnly = !persistence.persisted || persistence.storageUnavailable;
  const isOnlineConnected = online.status === 'CONNECTED' && online.user !== null;
  const pendingInviteBadgeCount = isOnlineConnected
    ? online.incomingRequests.length +
      online.roomInvitations.filter((inv) => inv.direction === 'INCOMING').length
    : 0;
  const activeMatchSummary = getMatchSummary(
    matchConfig ?? createDefaultMatchConfig(),
    profile.username,
  );
  const activeRoom = isOnlineConnected ? online.activeRoom : null;

  const handleNavClick = (tabId: LobbyNavTab) => {
    if (tabId === 'GARAGE') {
      onOpenGarage?.();
      return;
    }
    setActiveTab(tabId);
  };

  return (
    <div className="lobby-hud" data-testid="lobby-ui">
      {/* Top Game Bar: Single Primary Navigation Entry per Feature */}
      <header className="lobby-topbar">
        <nav className="lobby-nav" aria-label="Lobby navigation">
          <button
            type="button"
            className={`lobby-nav-btn ${activeTab === 'HOME' ? 'is-active' : ''}`}
            onClick={() => handleNavClick('HOME')}
            data-testid="lobby-nav-home"
          >
            HOME
          </button>
          <button
            type="button"
            className="lobby-nav-btn"
            onClick={() => handleNavClick('GARAGE')}
            data-testid="lobby-nav-garage"
          >
            GARAGE
          </button>
        </nav>

        <div className="lobby-brand" data-testid="lobby-brand">
          <span className="lobby-brand-text">DSA ARENA</span>
          <span className="lobby-brand-sub">5-GATE</span>
        </div>

        <div className="lobby-topbar-actions">
          <button
            type="button"
            className="lobby-top-utility-btn"
            onClick={() => setHistoryOpen(true)}
            data-testid="open-history-btn"
          >
            History ({progression.state.history.length})
          </button>
          <button
            type="button"
            className="lobby-top-utility-btn"
            onClick={() => partyStore.openFriendsPanel()}
            data-testid="topbar-friends-btn"
          >
            Friends
            {pendingInviteBadgeCount > 0 ? (
              <span className="lobby-invite-pill" data-testid="pending-invite-count">
                {pendingInviteBadgeCount}
              </span>
            ) : null}
          </button>
        </div>
      </header>

      {/* Left Column: Genuine Player Identity, Level & Career Stats */}
      <aside className="lobby-player-card" aria-label="Player profile">
        <div className="lobby-player-header">
          <span className="lobby-level-badge" data-testid="lobby-level">
            LVL {levelProgress.level}
          </span>
          <div className="lobby-player-identity">
            <div className="lobby-player-name" data-testid="lobby-username">
              {profile.username}
            </div>
            <div className="lobby-player-rank" data-testid="lobby-total-xp-label">
              {levelProgress.totalXp} TOTAL XP
            </div>
          </div>
        </div>

        <div className="lobby-xp-section" data-testid="lobby-xp-progress">
          <div className="lobby-xp-row">
            <span className="lobby-xp-text">
              {levelProgress.xpIntoLevel} / {levelProgress.xpRequiredForNextLevel} XP
            </span>
            <span className="lobby-xp-next">
              {levelProgress.xpToNextLevel} to LVL {levelProgress.level + 1}
            </span>
          </div>
          <div
            className="lobby-xp-track"
            role="progressbar"
            aria-label="Level XP progress"
            aria-valuenow={levelProgress.progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="lobby-xp-fill"
              style={{ width: `${levelProgress.progressPercent}%` }}
            />
          </div>
        </div>

        <div className="lobby-stats-grid" data-testid="lobby-stats-grid">
          <div className="lobby-stat-item">
            <span className="lobby-stat-label">MATCHES</span>
            <strong className="lobby-stat-value" data-testid="lobby-stat-matches">
              {stats.totalMatches}
            </strong>
          </div>
          <div className="lobby-stat-item">
            <span className="lobby-stat-label">WINS</span>
            <strong className="lobby-stat-value" data-testid="lobby-stat-wins">
              {stats.wins}
            </strong>
          </div>
          <div className="lobby-stat-item">
            <span className="lobby-stat-label">LOSSES</span>
            <strong className="lobby-stat-value" data-testid="lobby-stat-losses">
              {stats.losses}
            </strong>
          </div>
          <div className="lobby-stat-item">
            <span className="lobby-stat-label">DRAWS</span>
            <strong className="lobby-stat-value" data-testid="lobby-stat-draws">
              {stats.draws}
            </strong>
          </div>
          <div className="lobby-stat-item">
            <span className="lobby-stat-label">DSA ACC</span>
            <strong className="lobby-stat-value" data-testid="lobby-stat-accuracy">
              {accuracyDisplay}
            </strong>
          </div>
          <div className="lobby-stat-item">
            <span className="lobby-stat-label">TOTAL XP</span>
            <strong className="lobby-stat-value" data-testid="lobby-stat-xp">
              {levelProgress.totalXp}
            </strong>
          </div>
        </div>

        {isSessionOnly ? (
          <div
            className="progression-session-notice"
            role="status"
            data-testid="progression-persistence-warning"
          >
            Session-only progress: browser storage is unavailable.
          </div>
        ) : null}
      </aside>

      {/* Right / Lower-Right Launch Column: Active 1v1 Room (when joined) + Mode Bar + PLAY CTA */}
      <div className="lobby-right-dock">
        {activeRoom ? (
          <aside className="lobby-party-panel" aria-label="Active online room">
            <div className="lobby-party-header">
              <span>1V1 ROOM · {activeRoom.roomCode}</span>
              <span className="lobby-party-meta-badges">
                <span className="lobby-party-ready-pill">
                  {activeRoom.participants.filter((p) => p.isReady).length}/
                  {activeRoom.participants.length} READY
                </span>
                <span className="lobby-party-count">
                  {activeRoom.participants.length} / {activeRoom.capacity}
                </span>
              </span>
            </div>

            <div className="lobby-party-slots">
              {activeRoom.participants.map((member) => (
                <div
                  key={member.userId}
                  className={`lobby-party-slot is-filled ${member.isHost ? 'is-host' : ''}`}
                >
                  <span
                    className="lobby-slot-avatar"
                    style={{ backgroundColor: member.appearance.primaryColor }}
                  >
                    {member.username.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="lobby-slot-info">
                    <div className="lobby-slot-name-row">
                      <span className="lobby-slot-name">{member.username}</span>
                      {member.isHost ? (
                        <span className="lobby-leader-tag">HOST</span>
                      ) : null}
                    </div>
                    <span
                      className={`lobby-slot-status ${
                        member.isReady ? 'is-ready' : 'is-standby'
                      }`}
                    >
                      {member.isReady ? 'READY' : 'NOT READY'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </aside>
        ) : null}

        <div className="lobby-launch-group">
          <button
            type="button"
            className="lobby-mode-bar"
            onClick={onPlay}
            data-testid="lobby-mode-bar"
          >
            <span className="lobby-mode-bar-arrow" aria-hidden="true">
              ▶
            </span>
            <span className="lobby-mode-bar-text">
              {activeMatchSummary.modeTitle} · {activeMatchSummary.difficultyLabel.toUpperCase()}
            </span>
          </button>

          <button
            type="button"
            className="lobby-play-btn"
            onClick={onPlay}
            data-testid="lobby-play-btn"
          >
            <span className="lobby-play-label">PLAY</span>
          </button>
        </div>
      </div>

      {/* Slide-in Match History Drawer */}
      <MatchHistoryDrawer
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
      />

      {/* Slide-in Friends & Pending Invitations Drawer */}
      <FriendsPanel />
    </div>
  );
}
