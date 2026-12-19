export const MAX_PARTY_SIZE = 4;

export type FriendStatus = 'ONLINE' | 'IN_PARTY' | 'OFFLINE';

export interface MockFriend {
  readonly id: string;
  readonly name: string;
  readonly initials: string;
  readonly status: FriendStatus;
  readonly level: number;
  readonly simulatedReady: boolean;
  readonly accentColor: string;
}

export interface PartyMember {
  readonly id: string;
  readonly name: string;
  readonly initials: string;
  readonly isHost: boolean;
  readonly isReady: boolean;
  readonly isSimulated: boolean;
  readonly accentColor: string;
}

export interface PendingInvitation {
  readonly id: string;
  readonly friendId: string;
  readonly friendName: string;
  readonly friendInitials: string;
  readonly direction: 'INCOMING' | 'OUTGOING';
  readonly label: string;
}

export interface PartyReadinessSummary {
  readonly memberCount: number;
  readonly maxSize: number;
  readonly availableSlots: number;
  readonly readyCount: number;
  readonly allReady: boolean;
  readonly isFull: boolean;
}

export interface PartyState {
  readonly hostId: string;
  readonly members: readonly PartyMember[];
  readonly friends: readonly MockFriend[];
  readonly pendingInvitations: readonly PendingInvitation[];
  readonly isFriendsPanelOpen: boolean;
  readonly searchQuery: string;
  readonly statusNotice: string | null;
}

export const HOST_MEMBER: PartyMember = {
  id: 'local-host',
  name: 'RUNNER_01',
  initials: 'P1',
  isHost: true,
  isReady: true,
  isSimulated: false,
  accentColor: '#2563eb',
};

/**
 * Deterministic local prototype friends dataset (no live online users).
 */
export const MOCK_FRIENDS: readonly MockFriend[] = [
  {
    id: 'friend-kai',
    name: 'KAI_BYTE',
    initials: 'KB',
    status: 'ONLINE',
    level: 14,
    simulatedReady: true,
    accentColor: '#0891b2',
  },
  {
    id: 'friend-nova',
    name: 'NOVA_SORT',
    initials: 'NS',
    status: 'ONLINE',
    level: 11,
    simulatedReady: false,
    accentColor: '#ea580c',
  },
  {
    id: 'friend-rex',
    name: 'REX_HEAP',
    initials: 'RH',
    status: 'ONLINE',
    level: 16,
    simulatedReady: true,
    accentColor: '#7c3aed',
  },
  {
    id: 'friend-aria',
    name: 'ARIA_TRIE',
    initials: 'AT',
    status: 'ONLINE',
    level: 9,
    simulatedReady: true,
    accentColor: '#0d9488',
  },
  {
    id: 'friend-zed',
    name: 'ZED_GRAPH',
    initials: 'ZG',
    status: 'IN_PARTY',
    level: 15,
    simulatedReady: false,
    accentColor: '#d97706',
  },
  {
    id: 'friend-lyra',
    name: 'LYRA_DP',
    initials: 'LD',
    status: 'OFFLINE',
    level: 8,
    simulatedReady: false,
    accentColor: '#475569',
  },
];

export const INITIAL_DEMO_INVITATIONS: readonly PendingInvitation[] = [
  {
    id: 'inv-demo-nova',
    friendId: 'friend-nova',
    friendName: 'NOVA_SORT',
    friendInitials: 'NS',
    direction: 'INCOMING',
    label: 'Demo squad invite · Simulated',
  },
  {
    id: 'inv-demo-rex',
    friendId: 'friend-rex',
    friendName: 'REX_HEAP',
    friendInitials: 'RH',
    direction: 'INCOMING',
    label: 'Demo squad invite · Simulated',
  },
];

export function createInitialPartyState(
  friends: readonly MockFriend[] = MOCK_FRIENDS,
  pendingInvitations: readonly PendingInvitation[] = INITIAL_DEMO_INVITATIONS,
): PartyState {
  return {
    hostId: HOST_MEMBER.id,
    members: [{ ...HOST_MEMBER }],
    friends: friends.map((f) => ({ ...f })),
    pendingInvitations: pendingInvitations.map((inv) => ({ ...inv })),
    isFriendsPanelOpen: false,
    searchQuery: '',
    statusNotice: null,
  };
}

export function isPartyMember(state: PartyState, memberId: string): boolean {
  return state.members.some((m) => m.id === memberId);
}

export function hasPendingInvitationForFriend(
  state: PartyState,
  friendId: string,
): boolean {
  return state.pendingInvitations.some((inv) => inv.friendId === friendId);
}

export function getPartyReadinessSummary(state: PartyState): PartyReadinessSummary {
  const memberCount = state.members.length;
  const readyCount = state.members.filter((m) => m.isReady).length;
  return {
    memberCount,
    maxSize: MAX_PARTY_SIZE,
    availableSlots: Math.max(0, MAX_PARTY_SIZE - memberCount),
    readyCount,
    allReady: memberCount > 0 && readyCount === memberCount,
    isFull: memberCount >= MAX_PARTY_SIZE,
  };
}

export function filterMockFriends(
  friends: readonly MockFriend[],
  searchQuery: string,
): readonly MockFriend[] {
  const trimmed = searchQuery.trim().toLowerCase();
  if (!trimmed) {
    return friends;
  }
  return friends.filter(
    (friend) =>
      friend.name.toLowerCase().includes(trimmed) ||
      friend.initials.toLowerCase().includes(trimmed),
  );
}

export function setFriendsPanelOpen(
  state: PartyState,
  isOpen: boolean,
): PartyState {
  if (state.isFriendsPanelOpen === isOpen) {
    return state;
  }
  return {
    ...state,
    isFriendsPanelOpen: isOpen,
  };
}

export function setFriendSearchQuery(
  state: PartyState,
  searchQuery: string,
): PartyState {
  if (state.searchQuery === searchQuery) {
    return state;
  }
  return {
    ...state,
    searchQuery,
  };
}

export function dismissPartyNotice(state: PartyState): PartyState {
  if (state.statusNotice === null) {
    return state;
  }
  return {
    ...state,
    statusNotice: null,
  };
}

export function toggleHostReady(state: PartyState): PartyState {
  return {
    ...state,
    members: state.members.map((member) =>
      member.id === state.hostId
        ? { ...member, isReady: !member.isReady }
        : member,
    ),
    statusNotice: null,
  };
}

export function createOutgoingInvitation(
  state: PartyState,
  friendId: string,
): PartyState {
  if (state.members.length >= MAX_PARTY_SIZE) {
    return {
      ...state,
      statusNotice: `Squad is full (${MAX_PARTY_SIZE}/${MAX_PARTY_SIZE}).`,
    };
  }

  const friend = state.friends.find((f) => f.id === friendId);
  if (!friend) {
    return {
      ...state,
      statusNotice: 'Friend not found in local roster.',
    };
  }

  if (isPartyMember(state, friend.id)) {
    return {
      ...state,
      statusNotice: `${friend.name} is already in your squad.`,
    };
  }

  if (hasPendingInvitationForFriend(state, friend.id)) {
    return {
      ...state,
      statusNotice: `Invitation already pending for ${friend.name}.`,
    };
  }

  if (friend.status !== 'ONLINE') {
    return {
      ...state,
      statusNotice: `${friend.name} is ${friend.status === 'IN_PARTY' ? 'already in a party' : 'offline'}.`,
    };
  }

  const invitation: PendingInvitation = {
    id: `inv-out-${friend.id}`,
    friendId: friend.id,
    friendName: friend.name,
    friendInitials: friend.initials,
    direction: 'OUTGOING',
    label: 'Outgoing invite · Pending',
  };

  return {
    ...state,
    pendingInvitations: [...state.pendingInvitations, invitation],
    statusNotice: `Sent invitation to ${friend.name}.`,
  };
}

/**
 * Invites an available mock friend directly into an empty squad slot (local prototype flow).
 * Enforces 4-member capacity, online availability, and duplicate membership checks.
 */
export function inviteFriendToParty(
  state: PartyState,
  friendId: string,
): PartyState {
  if (state.members.length >= MAX_PARTY_SIZE) {
    return {
      ...state,
      statusNotice: `Squad is full (${MAX_PARTY_SIZE}/${MAX_PARTY_SIZE}).`,
    };
  }

  const friend = state.friends.find((f) => f.id === friendId);
  if (!friend) {
    return {
      ...state,
      statusNotice: 'Friend not found in local roster.',
    };
  }

  if (isPartyMember(state, friend.id)) {
    return {
      ...state,
      statusNotice: `${friend.name} is already in your squad.`,
    };
  }

  if (friend.status !== 'ONLINE') {
    return {
      ...state,
      statusNotice: `${friend.name} is ${friend.status === 'IN_PARTY' ? 'already in a party' : 'offline'}.`,
    };
  }

  const newMember: PartyMember = {
    id: friend.id,
    name: friend.name,
    initials: friend.initials,
    isHost: false,
    isReady: friend.simulatedReady,
    isSimulated: true,
    accentColor: friend.accentColor,
  };

  return {
    ...state,
    members: [...state.members, newMember],
    pendingInvitations: state.pendingInvitations.filter(
      (inv) => inv.friendId !== friend.id,
    ),
    statusNotice: `${friend.name} joined your local squad (simulated).`,
  };
}

export function acceptPendingInvitation(
  state: PartyState,
  invitationId: string,
): PartyState {
  const invitation = state.pendingInvitations.find((inv) => inv.id === invitationId);
  if (!invitation) {
    return state;
  }

  if (state.members.length >= MAX_PARTY_SIZE) {
    return {
      ...state,
      statusNotice: `Squad is full (${MAX_PARTY_SIZE}/${MAX_PARTY_SIZE}). Remove a member first.`,
    };
  }

  if (isPartyMember(state, invitation.friendId)) {
    return {
      ...state,
      pendingInvitations: state.pendingInvitations.filter(
        (inv) => inv.id !== invitationId,
      ),
      statusNotice: `${invitation.friendName} is already in your squad.`,
    };
  }

  const friend = state.friends.find((f) => f.id === invitation.friendId);
  const newMember: PartyMember = {
    id: invitation.friendId,
    name: invitation.friendName,
    initials: invitation.friendInitials,
    isHost: false,
    isReady: friend?.simulatedReady ?? false,
    isSimulated: true,
    accentColor: friend?.accentColor ?? '#0891b2',
  };

  return {
    ...state,
    members: [...state.members, newMember],
    pendingInvitations: state.pendingInvitations.filter(
      (inv) => inv.id !== invitationId,
    ),
    statusNotice: `Accepted ${invitation.friendName}'s invitation.`,
  };
}

export function declinePendingInvitation(
  state: PartyState,
  invitationId: string,
): PartyState {
  const invitation = state.pendingInvitations.find((inv) => inv.id === invitationId);
  if (!invitation) {
    return state;
  }

  return {
    ...state,
    pendingInvitations: state.pendingInvitations.filter(
      (inv) => inv.id !== invitationId,
    ),
    statusNotice: `Declined ${invitation.friendName}'s invitation.`,
  };
}

export function removePartyMember(
  state: PartyState,
  memberId: string,
): PartyState {
  if (memberId === state.hostId) {
    return {
      ...state,
      statusNotice: 'Host cannot be removed from the squad.',
    };
  }

  const target = state.members.find((m) => m.id === memberId);
  if (!target) {
    return state;
  }

  return {
    ...state,
    members: state.members.filter((m) => m.id !== memberId),
    statusNotice: `Removed ${target.name} from the squad.`,
  };
}

export function leavePartyMember(
  state: PartyState,
  memberId: string,
): PartyState {
  if (memberId === state.hostId) {
    return {
      ...state,
      statusNotice: 'Host cannot leave without disbanding the local lobby.',
    };
  }

  const target = state.members.find((m) => m.id === memberId);
  if (!target) {
    return state;
  }

  return {
    ...state,
    members: state.members.filter((m) => m.id !== memberId),
    statusNotice: `${target.name} left the squad.`,
  };
}
