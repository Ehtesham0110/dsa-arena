import { useState } from 'react';
import { usePlayerProfile } from '../profile';
import { FriendsPanel } from './FriendsPanel';
import { MAX_PARTY_SIZE, getPartyReadinessSummary } from './partyState';
import { partyStore, usePartyState } from './partyStore';

type LobbyNavTab = 'HOME' | 'GARAGE' | 'LEADERBOARD' | 'OPTIONS';

const NAV_TABS: ReadonlyArray<{ readonly id: LobbyNavTab; readonly label: string }> = [
  { id: 'HOME', label: 'HOME' },
  { id: 'GARAGE', label: 'GARAGE' },
  { id: 'LEADERBOARD', label: 'LEADERBOARD' },
  { id: 'OPTIONS', label: 'OPTIONS' },
];

const PLACEHOLDER_MESSAGES: Readonly<Record<'LEADERBOARD' | 'OPTIONS', string>> = {
  LEADERBOARD: 'Global seasonal leaderboards will unlock with online services in a later phase.',
  OPTIONS: 'Audio, keybind remapping, and graphics presets are planned for a later milestone.',
};

export interface LobbyUIProps {
  readonly onPlay: () => void;
  readonly onOpenGarage?: () => void;
}

export function LobbyUI({ onPlay, onOpenGarage }: LobbyUIProps) {
  const [activeTab, setActiveTab] = useState<LobbyNavTab>('HOME');
  const party = usePartyState();
  const profile = usePlayerProfile();
  const readiness = getPartyReadinessSummary(party);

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
      {/* Top Navigation Bar */}
      <header className="lobby-topbar">
        <div className="lobby-brand" data-testid="lobby-brand">
          <span className="lobby-brand-mark" aria-hidden="true" />
          <span className="lobby-brand-text">DSA ARENA</span>
          <span className="lobby-brand-sub">HQ</span>
        </div>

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

        <div className="lobby-season-pill">
          <span className="lobby-dot" aria-hidden="true" />
          <span>CIRCUIT 5-GATE</span>
        </div>
      </header>

      {/* Optional compact notice when clicking placeholder nav tabs */}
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
            Back to Home
          </button>
        </div>
      ) : null}

      {/* Left Player Info Card */}
      <aside className="lobby-player-card" aria-label="Player profile">
        <div className="lobby-player-header">
          <span className="lobby-level-badge" data-testid="lobby-level">
            LVL {profile.level}
          </span>
          <div>
            <div className="lobby-player-name" data-testid="lobby-username">
              {profile.username}
            </div>
            <div className="lobby-player-rank">LOCAL RACER</div>
          </div>
        </div>

        <div className="lobby-stats-grid" title="Persistent race stats are not tracked yet">
          <div className="lobby-stat-item">
            <span className="lobby-stat-label">RACES</span>
            <strong className="lobby-stat-value">—</strong>
          </div>
          <div className="lobby-stat-item">
            <span className="lobby-stat-label">WINS</span>
            <strong className="lobby-stat-value">—</strong>
          </div>
          <div className="lobby-stat-item">
            <span className="lobby-stat-label">DSA ACC</span>
            <strong className="lobby-stat-value">—</strong>
          </div>
        </div>
      </aside>

      {/* Right Party Area (max 4 slots: host + up to 3 invited demo members) */}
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
          <span>Friends & Invites</span>
          {party.pendingInvitations.length > 0 ? (
            <span className="lobby-invite-pill" data-testid="pending-invite-count">
              {party.pendingInvitations.length}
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

      {/* Slide-in Friends & Pending Invitations Drawer */}
      <FriendsPanel />

      {/* Bottom Action Area */}
      <footer className="lobby-bottom-bar">
        {readiness.memberCount > 1 ? (
          <div className="lobby-online-soon-note" data-testid="lobby-online-soon-note">
            Local demo squad ({readiness.memberCount}/4) · Online 4P racing coming later
          </div>
        ) : null}

        <div className="lobby-controls-tip">
          <span>
            <kbd>WASD</kbd> Move · <kbd>Space</kbd> Jump · <kbd>1–4</kbd> Solve Gates
          </span>
        </div>

        <button
          type="button"
          className="lobby-play-btn"
          onClick={onPlay}
          data-testid="lobby-play-btn"
        >
          <span className="lobby-play-glow" aria-hidden="true" />
          <span className="lobby-play-label">PLAY</span>
        </button>
      </footer>
    </div>
  );
}
