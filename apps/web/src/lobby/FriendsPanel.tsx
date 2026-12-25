import { useState } from 'react';
import { onlineStore, useOnlineState } from '../online/onlineStore';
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
  const online = useOnlineState();
  const [friendTarget, setFriendTarget] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const isOnline = online.status === 'CONNECTED' && online.user !== null;

  if (isOnline && online.user) {
    const query = party.searchQuery.trim().toLowerCase();
    const filteredOnlineFriends = online.friends.filter((f) => {
      if (!query) return true;
      return (
        f.username.toLowerCase().includes(query) ||
        f.friendCode.toLowerCase().includes(query)
      );
    });
    const onlineCount = online.friends.filter((f) => f.status !== 'OFFLINE').length;
    const room = online.activeRoom;
    const roomFull = room ? room.participants.length >= room.capacity : false;

    const handleSendFriendRequest = (e: React.FormEvent) => {
      e.preventDefault();
      const target = friendTarget.trim();
      if (!target) return;
      void onlineStore.sendFriendRequest(target).then((res) => {
        if (res.ok) setFriendTarget('');
      });
    };

    const handleJoinByCode = (e: React.FormEvent) => {
      e.preventDefault();
      const code = joinCodeInput.trim();
      if (!code) return;
      void onlineStore.joinRoomByCode(code).then((joined) => {
        if (joined) setJoinCodeInput('');
      });
    };

    return (
      <aside
        className={`friends-drawer ${party.isFriendsPanelOpen ? 'is-open' : ''}`}
        aria-label="Online friends and invitations panel"
        aria-hidden={!party.isFriendsPanelOpen}
        data-testid="friends-panel"
      >
        <div className="friends-drawer-header">
          <div>
            <div className="friends-title-row">
              <h2 className="friends-title">FRIENDS</h2>
              <span className="friends-online-badge" data-testid="friends-online-badge">
                ONLINE
              </span>
            </div>
            <div className="friends-header-meta">
              <span className="friends-online-pill">
                <span className="friends-online-dot" aria-hidden="true" />
                ONLINE: {onlineCount}/{online.friends.length}
              </span>
              <span className="friends-squad-pill" data-testid="online-friend-code">
                {online.user.friendCode}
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

        <div className="friends-search-wrap friends-online-forms">
          <form className="friends-inline-form" onSubmit={handleSendFriendRequest}>
            <input
              type="text"
              className="friends-search-input"
              placeholder="Add friend (DSA-XXXXXX or username)"
              value={friendTarget}
              onChange={(e) => setFriendTarget(e.target.value)}
              data-testid="online-add-friend-input"
            />
            <button
              type="submit"
              className="friend-btn friend-btn--accept"
              data-testid="online-add-friend-btn"
            >
              Add
            </button>
          </form>

          <form className="friends-inline-form" onSubmit={handleJoinByCode}>
            <input
              type="text"
              className="friends-search-input"
              placeholder="Join 1v1 room code..."
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              data-testid="online-room-code-input"
            />
            <button
              type="submit"
              className="friend-btn friend-btn--invite"
              data-testid="online-room-join-btn"
            >
              Join
            </button>
            <button
              type="button"
              className="friend-btn friend-btn--accept"
              onClick={() => void onlineStore.createRoom()}
              data-testid="online-room-create-btn"
            >
              New Room
            </button>
          </form>

          <input
            type="search"
            className="friends-search-input"
            placeholder="Filter friends..."
            value={party.searchQuery}
            onChange={(e) => partyStore.setSearchQuery(e.target.value)}
            aria-label="Search friends"
            data-testid="friends-search-input"
          />
        </div>

        {online.error || online.notice ? (
          <div
            className={`friends-status-banner ${online.error ? 'is-error' : ''}`}
            role="status"
            data-testid="online-friends-status"
          >
            <span>{online.error ?? online.notice}</span>
            <button
              type="button"
              className="friends-status-dismiss"
              onClick={() => onlineStore.clearFeedback()}
            >
              ×
            </button>
          </div>
        ) : null}

        {room ? (
          <div className="friends-room-pill-bar" data-testid="online-active-room-bar">
            <div>
              <strong>1v1 ROOM: {room.roomCode}</strong> · {room.participants.length}/
              {room.capacity} · {room.status}
            </div>
            <button
              type="button"
              className="friend-btn friend-btn--decline"
              onClick={() => void onlineStore.leaveRoom()}
              data-testid="online-room-leave-btn"
            >
              Leave
            </button>
          </div>
        ) : null}

        <div className="friends-drawer-body">
          {/* Incoming & Outgoing Room Invitations */}
          <section className="friends-section" aria-label="1v1 room invitations">
            <div className="friends-section-header">
              <span>ROOM INVITES</span>
              <span className="friends-section-count">{online.roomInvitations.length}</span>
            </div>
            {online.roomInvitations.length === 0 ? (
              <div className="friends-empty-note" data-testid="online-room-invites-empty">
                No active 1v1 room invitations.
              </div>
            ) : (
              <div className="friends-list">
                {online.roomInvitations.map((inv) => {
                  const isIncoming = inv.direction === 'INCOMING';
                  const peer = isIncoming ? inv.sender : inv.recipient;
                  return (
                    <div
                      key={inv.inviteId}
                      className={`friend-row is-invite ${isIncoming ? 'is-incoming' : 'is-outgoing'}`}
                      data-testid={`online-room-invite-${inv.inviteId}`}
                    >
                      <span
                        className="friend-avatar friend-avatar--invite"
                        style={{ backgroundColor: peer.appearance.primaryColor }}
                      >
                        {peer.username.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="friend-meta">
                        <span className="friend-name">{peer.username}</span>
                        <span className="friend-sub">
                          Room {inv.roomCode} · {inv.difficulty.toUpperCase()}
                        </span>
                      </div>
                      {isIncoming ? (
                        <div className="friend-invite-actions">
                          <button
                            type="button"
                            className="friend-btn friend-btn--accept"
                            onClick={() => void onlineStore.respondRoomInvite(inv.inviteId, 'ACCEPT')}
                            data-testid={`accept-room-invite-${inv.inviteId}`}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            className="friend-btn friend-btn--decline"
                            onClick={() => void onlineStore.respondRoomInvite(inv.inviteId, 'DECLINE')}
                            data-testid={`decline-room-invite-${inv.inviteId}`}
                          >
                            Decline
                          </button>
                        </div>
                      ) : (
                        <span className="friend-pending-badge">Sent</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Friend Requests */}
          {online.incomingRequests.length > 0 || online.outgoingRequests.length > 0 ? (
            <section className="friends-section" aria-label="Friend requests">
              <div className="friends-section-header">
                <span>FRIEND REQUESTS</span>
                <span className="friends-section-count">
                  {online.incomingRequests.length + online.outgoingRequests.length}
                </span>
              </div>
              <div className="friends-list">
                {online.incomingRequests.map((req) => (
                  <div
                    key={req.requesterId}
                    className="friend-row is-invite is-incoming"
                    data-testid={`online-friend-req-${req.requesterId}`}
                  >
                    <span
                      className="friend-avatar"
                      style={{ backgroundColor: req.friend.appearance.primaryColor }}
                    >
                      {req.friend.username.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="friend-meta">
                      <span className="friend-name">{req.friend.username}</span>
                      <span className="friend-sub">{req.friend.friendCode}</span>
                    </div>
                    <div className="friend-invite-actions">
                      <button
                        type="button"
                        className="friend-btn friend-btn--accept"
                        onClick={() =>
                          void onlineStore.respondFriendRequest(req.requesterId, 'ACCEPT')
                        }
                        data-testid={`accept-friend-req-${req.requesterId}`}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="friend-btn friend-btn--decline"
                        onClick={() =>
                          void onlineStore.respondFriendRequest(req.requesterId, 'DECLINE')
                        }
                        data-testid={`decline-friend-req-${req.requesterId}`}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
                {online.outgoingRequests.map((req) => (
                  <div key={req.recipientId} className="friend-row is-invite is-outgoing">
                    <span
                      className="friend-avatar"
                      style={{ backgroundColor: req.friend.appearance.primaryColor }}
                    >
                      {req.friend.username.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="friend-meta">
                      <span className="friend-name">{req.friend.username}</span>
                      <span className="friend-sub">Outgoing · {req.friend.friendCode}</span>
                    </div>
                    <span className="friend-pending-badge">Pending</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Online Roster */}
          <section className="friends-section" aria-label="Online friends list">
            <div className="friends-section-header">
              <span>ROSTER</span>
              <span className="friends-section-count">{filteredOnlineFriends.length}</span>
            </div>
            {filteredOnlineFriends.length === 0 ? (
              <div className="friends-empty-note" data-testid="online-friends-empty">
                Add friends with their DSA friend code to race 1v1!
              </div>
            ) : (
              <div className="friends-list">
                {filteredOnlineFriends.map((friend) => {
                  const alreadyInRoom =
                    room?.participants.some((p) => p.userId === friend.userId) ?? false;
                  const canInvite =
                    !alreadyInRoom && !roomFull && friend.status === 'ONLINE';
                  return (
                    <div
                      key={friend.userId}
                      className={`friend-row is-${friend.status.toLowerCase()}`}
                      data-testid={`online-friend-${friend.userId}`}
                    >
                      <div className="friend-avatar-wrap">
                        <span
                          className="friend-avatar"
                          style={{ backgroundColor: friend.appearance.primaryColor }}
                        >
                          {friend.username.slice(0, 2).toUpperCase()}
                        </span>
                        <span
                          className={`friend-avatar-status is-${friend.status.toLowerCase()}`}
                          aria-hidden="true"
                        />
                      </div>
                      <div className="friend-meta">
                        <div className="friend-name-line">
                          <span className="friend-lvl-crest">LV {friend.level}</span>
                          <span className="friend-name">{friend.username}</span>
                        </div>
                        <div className="friend-status-line">
                          <span className={`friend-status-dot is-${friend.status.toLowerCase()}`} />
                          <span className="friend-sub">
                            {STATUS_LABELS[friend.status]} · {friend.friendCode}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`friend-btn friend-btn--${
                          alreadyInRoom ? 'joined' : canInvite ? 'invite' : 'muted'
                        }`}
                        disabled={!canInvite}
                        onClick={() => void onlineStore.inviteFriendToRoom(friend.userId)}
                        data-testid={`online-invite-friend-${friend.userId}`}
                      >
                        {alreadyInRoom ? 'In Room' : roomFull ? '2/2 Full' : 'Invite'}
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
