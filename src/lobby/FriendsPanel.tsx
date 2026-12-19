import {
  MAX_PARTY_SIZE,
  filterMockFriends,
  getPartyReadinessSummary,
  hasPendingInvitationForFriend,
  isPartyMember,
} from './partyState';
import { partyStore, usePartyState } from './partyStore';

const STATUS_LABELS = {
  ONLINE: 'ONLINE',
  IN_PARTY: 'IN PARTY',
  OFFLINE: 'OFFLINE',
} as const;

export function FriendsPanel() {
  const party = usePartyState();
  const readiness = getPartyReadinessSummary(party);
  const filteredFriends = filterMockFriends(party.friends, party.searchQuery);

  return (
    <aside
      className={`friends-drawer ${party.isFriendsPanelOpen ? 'is-open' : ''}`}
      aria-label="Friends and invitations panel"
      aria-hidden={!party.isFriendsPanelOpen}
      data-testid="friends-panel"
    >
      <div className="friends-drawer-header">
        <div>
          <div className="friends-title-row">
            <h2 className="friends-title">FRIENDS</h2>
            <span className="friends-demo-badge">LOCAL DEMO</span>
          </div>
          <p className="friends-subtitle">
            Squad {readiness.memberCount}/{MAX_PARTY_SIZE} · Simulated local roster
          </p>
        </div>

        <button
          type="button"
          className="friends-close-btn"
          onClick={() => partyStore.closeFriendsPanel()}
          aria-label="Close friends panel"
          data-testid="friends-panel-close"
        >
          ×
        </button>
      </div>

      <div className="friends-search-wrap">
        <input
          type="search"
          className="friends-search-input"
          placeholder="Search mock friends..."
          value={party.searchQuery}
          onChange={(e) => partyStore.setSearchQuery(e.target.value)}
          aria-label="Search friends"
          data-testid="friends-search-input"
        />
      </div>

      <div className="friends-drawer-body">
        {/* Pending Invitations Section */}
        <section className="friends-section" aria-label="Pending invitations">
          <div className="friends-section-header">
            <span>PENDING INVITATIONS</span>
            <span className="friends-section-count">
              {party.pendingInvitations.length}
            </span>
          </div>

          {party.pendingInvitations.length === 0 ? (
            <div className="friends-empty-note" data-testid="pending-empty">
              No pending invitations.
            </div>
          ) : (
            <div className="friends-list">
              {party.pendingInvitations.map((inv) => {
                const isIncoming = inv.direction === 'INCOMING';
                return (
                  <div
                    key={inv.id}
                    className={`friend-row is-invite ${isIncoming ? 'is-incoming' : 'is-outgoing'}`}
                    data-testid={`pending-invite-${inv.friendId}`}
                    data-direction={inv.direction}
                  >
                    <span className="friend-avatar">{inv.friendInitials}</span>
                    <div className="friend-meta">
                      <span className="friend-name">{inv.friendName}</span>
                      <div className="friend-status-line">
                        <span
                          className={`friend-dir-tag ${isIncoming ? 'is-incoming' : 'is-outgoing'}`}
                          data-testid={`invite-direction-${inv.friendId}`}
                        >
                          {isIncoming ? 'INCOMING' : 'OUTGOING'}
                        </span>
                        <span className="friend-sub">{inv.label}</span>
                      </div>
                    </div>
                    {isIncoming ? (
                      <div className="friend-invite-actions">
                        <button
                          type="button"
                          className="friend-btn friend-btn--accept"
                          disabled={readiness.isFull}
                          onClick={() => partyStore.acceptInvitation(inv.id)}
                          data-testid={`accept-invite-${inv.friendId}`}
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          className="friend-btn friend-btn--decline"
                          onClick={() => partyStore.declineInvitation(inv.id)}
                          data-testid={`decline-invite-${inv.friendId}`}
                        >
                          Decline
                        </button>
                      </div>
                    ) : (
                      <span
                        className="friend-pending-badge"
                        data-testid={`outgoing-pending-${inv.friendId}`}
                      >
                        Pending
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Mock Friends Roster */}
        <section className="friends-section" aria-label="Mock friends list">
          <div className="friends-section-header">
            <span>ROSTER</span>
            <span className="friends-section-count">{filteredFriends.length}</span>
          </div>

          {filteredFriends.length === 0 ? (
            <div className="friends-empty-note">No friends match "{party.searchQuery}".</div>
          ) : (
            <div className="friends-list">
              {filteredFriends.map((friend) => {
                const alreadyInSquad = isPartyMember(party, friend.id);
                const hasPendingInvite = hasPendingInvitationForFriend(party, friend.id);
                const isAvailable = friend.status === 'ONLINE';
                const canInvite =
                  !alreadyInSquad &&
                  isAvailable &&
                  !hasPendingInvite &&
                  !readiness.isFull;

                let actionLabel = 'Invite';
                if (alreadyInSquad) actionLabel = 'Joined';
                else if (!isAvailable) actionLabel = 'Unavailable';
                else if (hasPendingInvite) actionLabel = 'Pending';
                else if (readiness.isFull) actionLabel = 'Full';

                return (
                  <div
                    key={friend.id}
                    className="friend-row"
                    data-testid={`friend-row-${friend.id}`}
                  >
                    <span
                      className="friend-avatar"
                      style={{ backgroundColor: friend.accentColor }}
                    >
                      {friend.initials}
                    </span>

                    <div className="friend-meta">
                      <div className="friend-name-line">
                        <span className="friend-name">{friend.name}</span>
                        <span className="friend-lvl">LV {friend.level}</span>
                      </div>
                      <div className="friend-status-line">
                        <span
                          className={`friend-status-dot is-${friend.status.toLowerCase()}`}
                        />
                        <span className="friend-sub">
                          {STATUS_LABELS[friend.status]}
                          {friend.status === 'ONLINE'
                            ? friend.simulatedReady
                              ? ' · Sim Ready'
                              : ' · Sim Standby'
                            : ''}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="friend-btn friend-btn--invite"
                      disabled={!canInvite}
                      onClick={() => partyStore.sendInvitation(friend.id)}
                      data-testid={`invite-friend-${friend.id}`}
                    >
                      {actionLabel}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
