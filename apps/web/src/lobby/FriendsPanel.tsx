import {
  MAX_PARTY_SIZE,
  filterMockFriends,
  getPartyReadinessSummary,
  hasPendingInvitationForFriend,
  isPartyMember,
} from './partyState';
import type { PendingInvitation } from './partyState';
import { partyStore, usePartyState } from './partyStore';

const STATUS_LABELS = {
  ONLINE: 'ONLINE',
  IN_PARTY: 'IN PARTY',
  OFFLINE: 'OFFLINE',
} as const;

interface InvitationRowProps {
  readonly inv: PendingInvitation;
  readonly isFull: boolean;
}

function InvitationRow({ inv, isFull }: InvitationRowProps) {
  const isIncoming = inv.direction === 'INCOMING';
  return (
    <div
      className={`friend-row is-invite ${isIncoming ? 'is-incoming' : 'is-outgoing'}`}
      data-testid={`pending-invite-${inv.friendId}`}
      data-direction={inv.direction}
    >
      <span className="friend-avatar friend-avatar--invite">{inv.friendInitials}</span>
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
            disabled={isFull}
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
}

export function FriendsPanel() {
  const party = usePartyState();
  const readiness = getPartyReadinessSummary(party);
  const filteredFriends = filterMockFriends(party.friends, party.searchQuery);
  const onlineCount = party.friends.filter((f) => f.status === 'ONLINE').length;
  const incomingInvites = party.pendingInvitations.filter(
    (inv) => inv.direction === 'INCOMING',
  );
  const outgoingInvites = party.pendingInvitations.filter(
    (inv) => inv.direction === 'OUTGOING',
  );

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
          <div className="friends-header-meta">
            <span className="friends-online-pill">
              <span className="friends-online-dot" aria-hidden="true" />
              ONLINE: {onlineCount}/{party.friends.length}
            </span>
            <span className="friends-squad-pill">
              SQUAD {readiness.memberCount}/{MAX_PARTY_SIZE}
            </span>
          </div>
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
          placeholder="Search friends by name or tag..."
          value={party.searchQuery}
          onChange={(e) => partyStore.setSearchQuery(e.target.value)}
          aria-label="Search friends"
          data-testid="friends-search-input"
        />
      </div>

      <div className="friends-drawer-body">
        {/* Invitations: Separate Incoming & Outgoing Sections */}
        <section className="friends-section" aria-label="Pending invitations">
          <div className="friends-section-header">
            <span>INVITATIONS</span>
            <span className="friends-section-count">
              {party.pendingInvitations.length}
            </span>
          </div>

          {party.pendingInvitations.length === 0 ? (
            <div className="friends-empty-note" data-testid="pending-empty">
              No pending invitations.
            </div>
          ) : (
            <div className="friends-invite-groups">
              {incomingInvites.length > 0 ? (
                <div className="friends-sub-group">
                  <div className="friends-sub-label">
                    INCOMING ({incomingInvites.length})
                  </div>
                  <div className="friends-list">
                    {incomingInvites.map((inv) => (
                      <InvitationRow
                        key={inv.id}
                        inv={inv}
                        isFull={readiness.isFull}
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              {outgoingInvites.length > 0 ? (
                <div className="friends-sub-group">
                  <div className="friends-sub-label">
                    OUTGOING ({outgoingInvites.length})
                  </div>
                  <div className="friends-list">
                    {outgoingInvites.map((inv) => (
                      <InvitationRow
                        key={inv.id}
                        inv={inv}
                        isFull={readiness.isFull}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </section>

        {/* Friends Roster */}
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
                let actionVariant = 'invite';
                if (alreadyInSquad) {
                  actionLabel = 'Joined';
                  actionVariant = 'joined';
                } else if (!isAvailable) {
                  actionLabel = 'Unavailable';
                  actionVariant = 'muted';
                } else if (hasPendingInvite) {
                  actionLabel = 'Pending';
                  actionVariant = 'pending';
                } else if (readiness.isFull) {
                  actionLabel = 'Full';
                  actionVariant = 'muted';
                }

                return (
                  <div
                    key={friend.id}
                    className={`friend-row is-${friend.status.toLowerCase()}`}
                    data-testid={`friend-row-${friend.id}`}
                  >
                    <div className="friend-avatar-wrap">
                      <span
                        className="friend-avatar"
                        style={{ backgroundColor: friend.accentColor }}
                      >
                        {friend.initials}
                      </span>
                      <span
                        className={`friend-avatar-status is-${friend.status.toLowerCase()}`}
                        aria-hidden="true"
                      />
                    </div>

                    <div className="friend-meta">
                      <div className="friend-name-line">
                        <span className="friend-lvl-crest">LV {friend.level}</span>
                        <span className="friend-name">{friend.name}</span>
                      </div>
                      <div className="friend-status-line">
                        <span
                          className={`friend-status-dot is-${friend.status.toLowerCase()}`}
                        />
                        <span className="friend-sub">
                          {STATUS_LABELS[friend.status]}
                          {friend.status === 'ONLINE'
                            ? friend.simulatedReady
                              ? ' · Ready to race'
                              : ' · Standby'
                            : friend.status === 'IN_PARTY'
                              ? ' · In another lobby'
                              : ' · Last seen earlier'}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className={`friend-btn friend-btn--${actionVariant}`}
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
