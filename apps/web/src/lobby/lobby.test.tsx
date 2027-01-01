import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { LobbyUI } from './LobbyUI';
import {
  MAX_PARTY_SIZE,
  acceptPendingInvitation,
  createInitialPartyState,
  createOutgoingInvitation,
  declinePendingInvitation,
  filterMockFriends,
  getPartyReadinessSummary,
  inviteFriendToParty,
  leavePartyMember,
  removePartyMember,
  toggleHostReady,
} from './partyState';
import { partyStore } from './partyStore';

describe('Milestone 3.2: Local Party & Friends State', () => {
  it('starts with only the local host in slot 1 and accurate host identification', () => {
    const state = createInitialPartyState();
    const summary = getPartyReadinessSummary(state);

    expect(state.members).toHaveLength(1);
    expect(state.members[0].id).toBe(state.hostId);
    expect(state.members[0].isHost).toBe(true);
    expect(state.members[0].name).toBe('RUNNER_01');
    expect(summary).toEqual({
      memberCount: 1,
      maxSize: 4,
      availableSlots: 3,
      readyCount: 1,
      allReady: true,
      isFull: false,
    });
  });

  it('adds an available mock friend and updates readiness and capacity immediately', () => {
    let state = createInitialPartyState();
    state = inviteFriendToParty(state, 'friend-kai');

    expect(state.members.map((m) => m.name)).toEqual(['RUNNER_01', 'KAI_BYTE']);
    const summary = getPartyReadinessSummary(state);
    expect(summary.memberCount).toBe(2);
    expect(summary.availableSlots).toBe(2);
    expect(summary.readyCount).toBe(2);
    expect(summary.allReady).toBe(true);

    // Search filter matches by name or initials
    expect(filterMockFriends(state.friends, 'nova').map((f) => f.id)).toEqual([
      'friend-nova',
    ]);
    expect(filterMockFriends(state.friends, 'KB').map((f) => f.id)).toEqual([
      'friend-kai',
    ]);
  });

  it('accepts and declines pending invitations properly', () => {
    let state = createInitialPartyState();
    expect(state.pendingInvitations.map((i) => i.id)).toEqual([
      'inv-demo-nova',
      'inv-demo-rex',
    ]);

    // Accept NOVA_SORT (simulatedReady: false) -> joins squad and removes pending invite
    state = acceptPendingInvitation(state, 'inv-demo-nova');
    expect(state.members.map((m) => m.id)).toEqual(['local-host', 'friend-nova']);
    expect(state.pendingInvitations.map((i) => i.id)).toEqual(['inv-demo-rex']);
    expect(getPartyReadinessSummary(state)).toMatchObject({
      memberCount: 2,
      readyCount: 1,
      allReady: false,
    });

    // Decline REX_HEAP -> removes pending invite without adding member
    state = declinePendingInvitation(state, 'inv-demo-rex');
    expect(state.members.map((m) => m.id)).toEqual(['local-host', 'friend-nova']);
    expect(state.pendingInvitations).toHaveLength(0);
  });

  it('prevents duplicate invitations and duplicate party membership', () => {
    let state = createInitialPartyState();

    // Outgoing invite to KAI_BYTE succeeds once; repeating it is rejected
    state = createOutgoingInvitation(state, 'friend-kai');
    const countAfterFirst = state.pendingInvitations.length;
    const dupInvite = createOutgoingInvitation(state, 'friend-kai');
    expect(dupInvite.pendingInvitations).toHaveLength(countAfterFirst);
    expect(dupInvite.statusNotice).toContain('already pending');

    // Also cannot send duplicate invite to friend who already has an incoming invite
    const dupIncoming = createOutgoingInvitation(state, 'friend-nova');
    expect(dupIncoming.pendingInvitations).toHaveLength(countAfterFirst);
    expect(dupIncoming.statusNotice).toContain('already pending');

    // Accepting/adding KAI_BYTE prevents duplicate membership
    state = inviteFriendToParty(state, 'friend-kai');
    const dupMember = inviteFriendToParty(state, 'friend-kai');
    expect(dupMember.members).toHaveLength(2);
    expect(dupMember.statusNotice).toContain('already in your squad');

    // Offline or already-in-party friends cannot be invited
    const offlineTry = inviteFriendToParty(state, 'friend-lyra');
    expect(offlineTry.members).toHaveLength(2);
    const busyTry = inviteFriendToParty(state, 'friend-zed');
    expect(busyTry.members).toHaveLength(2);
  });

  it('enforces the four-member capacity limit and restores capacity when members leave or are removed', () => {
    let state = createInitialPartyState();
    state = inviteFriendToParty(state, 'friend-kai');
    state = acceptPendingInvitation(state, 'inv-demo-nova');
    state = inviteFriendToParty(state, 'friend-aria');

    expect(state.members).toHaveLength(MAX_PARTY_SIZE);
    expect(getPartyReadinessSummary(state)).toMatchObject({
      memberCount: 4,
      availableSlots: 0,
      isFull: true,
    });

    // Attempting to add a 5th member via invite or pending accept is blocked
    const overInvite = inviteFriendToParty(state, 'friend-rex');
    expect(overInvite.members).toHaveLength(4);
    expect(overInvite.statusNotice).toContain('4/4');

    const overAccept = acceptPendingInvitation(state, 'inv-demo-rex');
    expect(overAccept.members).toHaveLength(4);
    expect(overAccept.pendingInvitations).toHaveLength(1);

    // Host removes NOVA_SORT -> capacity drops to 3/4, readiness updates
    state = removePartyMember(state, 'friend-nova');
    expect(state.members.map((m) => m.id)).toEqual([
      'local-host',
      'friend-kai',
      'friend-aria',
    ]);
    expect(getPartyReadinessSummary(state)).toMatchObject({
      memberCount: 3,
      availableSlots: 1,
      readyCount: 3,
      allReady: true,
      isFull: false,
    });

    // Non-host member leaves -> capacity drops to 2/4
    state = leavePartyMember(state, 'friend-aria');
    expect(state.members.map((m) => m.id)).toEqual(['local-host', 'friend-kai']);
    expect(getPartyReadinessSummary(state).availableSlots).toBe(2);

    // Host cannot be removed or leave via non-host leave
    const removeHost = removePartyMember(state, state.hostId);
    expect(removeHost.members).toHaveLength(2);
    const leaveHost = leavePartyMember(state, state.hostId);
    expect(leaveHost.members).toHaveLength(2);

    // Freed slots can be refilled up to 4
    state = acceptPendingInvitation(state, 'inv-demo-rex');
    expect(state.members).toHaveLength(3);
  });

  it('toggles host readiness and reflects overall squad readiness accurately', () => {
    let state = createInitialPartyState();
    state = inviteFriendToParty(state, 'friend-kai'); // ready: true
    expect(getPartyReadinessSummary(state)).toMatchObject({
      readyCount: 2,
      memberCount: 2,
      allReady: true,
    });

    state = toggleHostReady(state);
    expect(state.members[0].isReady).toBe(false);
    expect(getPartyReadinessSummary(state)).toMatchObject({
      readyCount: 1,
      memberCount: 2,
      allReady: false,
    });

    state = toggleHostReady(state);
    expect(state.members[0].isReady).toBe(true);
    expect(getPartyReadinessSummary(state).allReady).toBe(true);
  });
});

describe('Milestone 3.2 / M4.7.7A: Clean Lobby & Real Online Friends Panel Integration', () => {
  beforeEach(() => {
    partyStore.reset();
  });

  it('renders LobbyUI with single primary entries for Garage, History, and Friends without placeholder tabs or demo squad', () => {
    const html = renderToStaticMarkup(<LobbyUI onPlay={() => {}} onOpenGarage={() => {}} />);

    expect(html).toContain('DSA ARENA');
    expect(html).toContain('JOIN A ROOM');
    expect(html.match(/data-testid="online-room-code-input"/g)).toHaveLength(1);
    expect(html).toContain('data-testid="online-room-join-btn"');
    expect(html).toContain('data-testid="lobby-nav-home"');
    expect(html).toContain('data-testid="lobby-nav-garage"');
    expect(html).not.toContain('data-testid="lobby-nav-leaderboard"');
    expect(html).not.toContain('data-testid="lobby-nav-options"');
    expect(html).not.toContain('data-testid="lobby-profile-garage-btn"');
    expect(html).not.toContain('data-testid="open-friends-btn"');
    expect(html).toContain('data-testid="open-history-btn"');
    expect(html).toContain('data-testid="topbar-friends-btn"');

    // No fabricated demo friends/invitations or demo squad in production UI
    expect(html).not.toContain('KAI_BYTE');
    expect(html).not.toContain('NOVA_SORT');
    expect(html).not.toContain('LOCAL DEMO');
    expect(html).not.toContain('1 / 4');

    expect(html).toContain('RUNNER_01');
    expect(html).toContain('LVL 1');
    expect(html).toContain('data-testid="friends-panel"');
    expect(html).toContain('data-testid="friends-offline-empty"');
    expect(html).toContain('data-testid="lobby-play-btn"');
    expect(html).toContain('PLAY');
  });

  it('opens Friends drawer cleanly when partyStore opens without falling back to demo friends', () => {
    partyStore.openFriendsPanel();
    const html = renderToStaticMarkup(<LobbyUI onPlay={() => {}} />);
    expect(html).toContain('aria-hidden="false"');
    expect(html).toContain('data-testid="friends-offline-badge"');
    expect(html).toContain('ONLINE: 0/0');
    expect(html).not.toContain('KAI_BYTE');
  });

  it('boots App onto the Lobby screen by default without rendering race HUD', () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toContain('data-testid="lobby-screen"');
    expect(html).toContain('data-testid="lobby-play-btn"');
    expect(html).not.toContain('data-testid="hud-player1"');
  });
});
