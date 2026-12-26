import { useState } from 'react';
import { useOnlineState } from '../online/onlineStore';
import { usePlayerProfile } from '../profile';
import { useProgressionSnapshot } from '../progression';
import { FriendsPanel } from './FriendsPanel';
import { MatchHistoryDrawer } from './MatchHistoryDrawer';
import { createDefaultMatchConfig, getMatchSummary } from './matchConfig';
import type { SelectedMatchConfig } from './matchConfig';
import { MAX_PARTY_SIZE, getPartyReadinessSummary } from './partyState';
import { partyStore, usePartyState } from './partyStore';

type LobbyNavTab = 'HOME' | 'GARAGE' | 'LEADERBOARD' | 'OPTIONS';

const NAV_TABS: ReadonlyArray<{ readonly id: LobbyNavTab; readonly label: string }> = [
  { id: 'HOME', label: 'HOME' },
  { id: 'GARAGE', label: 'GARAGE' },
  { id: 'LEADERBOARD', label: 'LEADERBOARD' },
  { id: 'OPTIONS', label: 'SETTINGS' },
];

const PLACEHOLDER_MESSAGES: Readonly<Record<'LEADERBOARD' | 'OPTIONS', string>> = {
  LEADERBOARD: 'Global seasonal leaderboards will unlock with online services in a later phase.',
  OPTIONS: 'Audio, keybind remapping, and graphics presets are planned for a later milestone.',
};

export interface LobbyUIProps {
  readonly onPlay: () => void;
  readonly onOpenGarage?: () => void;
  readonly matchConfig?: SelectedMatchConfig;
}

export function LobbyUI({ onPlay, onOpenGarage, matchConfig }: LobbyUIProps) {
  const [activeTab, setActiveTab] = useState<LobbyNavTab>('HOME');
  const [historyOpen, setHistoryOpen] = useState(false);
  const party = usePartyState();
  const online = useOnlineState();
  const profile = usePlayerProfile();
  const progression = useProgressionSnapshot();
  const { levelProgress, persistence } = progression;
  const { stats } = progression.state;
  const accuracyDisplay = stats.accuracyPercent === null ? '—' : `${stats.accuracyPercent}%`;
  const isSessionOnly = !persistence.persisted || persistence.storageUnavailable;
  const readiness = getPartyReadinessSummary(party);
  const isOnlineConnected = online.status === 'CONNECTED' && online.user !== null;
  const pendingInviteBadgeCount = isOnlineConnected
    ? online.incomingRequests.length +
      online.roomInvitations.filter((inv) => inv.direction === 'INCOMING').length
    : party.pendingInvitations.length;
  const activeMatchSummary = getMatchSummary(
    matchConfig ?? createDefaultMatchConfig(),
    profile.username,
  );

  const handleNavClick = (tabId: LobbyNavTab) => {
    if (tabId === 'GARAGE' && onOpenGarage) {
      onOpenGarage();
      return;
    }
    setActiveTab(tabId);
  };

  const emptySlotNumbers = Array.from(
    { length: readiness.availableSlots },
    (_, idx) => readiness.memberCount + idx + 1,
  );

  return (
    <div className="lobby-hud" data-testid="lobby-ui">
      {/* Top Game Bar: Centered Stylized Logo + Clean Navigation */}
      <header className="lobby-topbar">
        <nav className="lobby-nav" aria-label="Lobby navigation">
          {NAV_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`lobby-nav-btn ${activeTab === tab.id ? 'is-active' : ''}`}
              onClick={() => handleNavClick(tab.id)}
              data-testid={`lobby-nav-${tab.id.toLowerCase()}`}
            >
              {tab.label}
            </button>
          ))}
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
            data-testid="topbar-history-btn"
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
              <span className="lobby-invite-pill">{pendingInviteBadgeCount}</span>
            ) : null}
          </button>
        </div>
      </header>

      {/* Secondary Modal/Banner when selecting Leaderboard or Settings */}
      {activeTab === 'LEADERBOARD' || activeTab === 'OPTIONS' ? (
        <div
          className="lobby-placeholder-banner"
          role="status"
          data-testid="lobby-nav-placeholder"
        >
          <span className="lobby-placeholder-title">{activeTab}</span>
          <span className="lobby-placeholder-text">
            {PLACEHOLDER_MESSAGES[activeTab]}
          </span>
          <button
            type="button"
            className="lobby-placeholder-close"
            onClick={() => setActiveTab('HOME')}
          >
            Close
          </button>
        </div>
      ) : null}

      {/* Left Column: Compact Player Identity, Level & Genuine Profile Stats */}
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

        <div className="lobby-profile-actions">
          {onOpenGarage ? (
            <button
              type="button"
              className="lobby-secondary-btn"
              onClick={onOpenGarage}
              data-testid="lobby-profile-garage-btn"
            >
              Garage
            </button>
          ) : null}
          <button
            type="button"
            className="lobby-history-open-btn"
            onClick={() => setHistoryOpen(true)}
            data-testid="open-history-btn"
          >
            <span>Match History</span>
            <span className="lobby-history-pill">{progression.state.history.length}</span>
          </button>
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

      {/* Right / Lower-Right Launch Column: Party Squad + Mode Bar + Dominant PLAY CTA */}
      <div className="lobby-right-dock">
        <aside className="lobby-party-panel" aria-label="Party squad">
          <div className="lobby-party-header">
            <span>SQUAD</span>
            <span className="lobby-party-meta-badges">
              <span className="lobby-party-ready-pill" data-testid="party-readiness">
                {readiness.readyCount}/{readiness.memberCount} READY
              </span>
              <span className="lobby-party-count" data-testid="party-capacity">
                {readiness.memberCount} / {MAX_PARTY_SIZE}
              </span>
            </span>
          </div>

          <div className="lobby-party-slots">
            {party.members.map((member, index) => {
              const slotNum = index + 1;
              return (
                <div
                  key={member.id}
                  className={`lobby-party-slot is-filled ${
                    member.isHost ? 'is-host' : ''
                  }`}
                  data-testid={`party-slot-${slotNum}`}
                >
                  <span
                    className="lobby-slot-avatar"
                    style={{ backgroundColor: member.accentColor }}
                  >
                    {member.initials}
                  </span>

                  <div className="lobby-slot-info">
                    <div className="lobby-slot-name-row">
                      <span className="lobby-slot-name">
                        {member.isHost ? profile.username : member.name}
                      </span>
                      {member.isHost ? (
                        <span className="lobby-leader-tag" data-testid="party-leader-badge">
                          LEADER
                        </span>
                      ) : (
                        <span className="lobby-sim-tag">SIM</span>
                      )}
                    </div>
                    <span
                      className={`lobby-slot-status ${
                        member.isReady ? 'is-ready' : 'is-standby'
                      }`}
                      data-testid={`member-ready-${member.id}`}
                    >
                      {member.isReady ? 'READY' : 'NOT READY'}
                    </span>
                  </div>

                  <div className="lobby-slot-actions">
                    {member.isHost ? (
                      <button
                        type="button"
                        className={`lobby-slot-action-btn ${
                          member.isReady ? 'is-active' : ''
                        }`}
                        onClick={() => partyStore.toggleHostReady()}
                        data-testid="host-ready-toggle"
                      >
                        {member.isReady ? 'Ready' : 'Standby'}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="lobby-slot-leave-btn"
                          onClick={() => partyStore.leaveMember(member.id)}
                          title={`Simulate ${member.name} leaving`}
                          data-testid={`leave-member-${member.id}`}
                        >
                          Leave
                        </button>
                        <button
                          type="button"
                          className="lobby-slot-remove-btn"
                          onClick={() => partyStore.removeMember(member.id)}
                          aria-label={`Remove ${member.name}`}
                          title={`Remove ${member.name}`}
                          data-testid={`remove-member-${member.id}`}
                        >
                          ×
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}

            {emptySlotNumbers.map((slot) => (
              <button
                key={slot}
                type="button"
                className="lobby-party-slot is-empty"
                onClick={() => partyStore.openFriendsPanel()}
                aria-label={`Invite player to slot ${slot}`}
                data-testid={`party-slot-${slot}`}
              >
                <span className="lobby-slot-plus">+</span>
                <span className="lobby-slot-invite">ADD FRIEND</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            className="lobby-friends-open-btn"
            onClick={() => partyStore.openFriendsPanel()}
            data-testid="open-friends-btn"
          >
            <span>Friends &amp; Invites</span>
            {pendingInviteBadgeCount > 0 ? (
              <span className="lobby-invite-pill" data-testid="pending-invite-count">
                {pendingInviteBadgeCount}
              </span>
            ) : null}
          </button>

          {party.statusNotice ? (
            <div
              className="lobby-party-notice"
              role="status"
              data-testid="lobby-party-notice"
            >
              <span>{party.statusNotice}</span>
              <button
                type="button"
                className="lobby-party-dismiss"
                onClick={() => partyStore.dismissNotice()}
                aria-label="Dismiss squad notice"
              >
                ×
              </button>
            </div>
          ) : null}
        </aside>

        {/* Bottom-Right Mode Selector Strip + Dominant Gold PLAY Button (Reference 1) */}
        <div className="lobby-launch-group">
          {readiness.memberCount > 1 ? (
            <div className="lobby-online-soon-note" data-testid="lobby-online-soon-note">
              Local demo squad ({readiness.memberCount}/4) · Online 4P racing coming later
            </div>
          ) : null}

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

          <div className="lobby-controls-tip">
            <span>
              <kbd>WASD</kbd> Move · <kbd>Space</kbd> Jump · <kbd>1–4</kbd> Solve
            </span>
          </div>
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
