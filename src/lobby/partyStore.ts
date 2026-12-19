import { useSyncExternalStore } from 'react';
import {
  acceptPendingInvitation,
  createInitialPartyState,
  createOutgoingInvitation,
  declinePendingInvitation,
  dismissPartyNotice,
  inviteFriendToParty,
  leavePartyMember,
  removePartyMember,
  setFriendSearchQuery,
  setFriendsPanelOpen,
  toggleHostReady,
} from './partyState';
import type { PartyState } from './partyState';

export type PartyStoreListener = (state: PartyState) => void;

export interface PartyStore {
  getState(): PartyState;
  subscribe(listener: PartyStoreListener): () => void;
  reset(): void;
  openFriendsPanel(): void;
  closeFriendsPanel(): void;
  setSearchQuery(query: string): void;
  dismissNotice(): void;
  toggleHostReady(): void;
  inviteFriend(friendId: string): void;
  sendInvitation(friendId: string): void;
  acceptInvitation(invitationId: string): void;
  declineInvitation(invitationId: string): void;
  removeMember(memberId: string): void;
  leaveMember(memberId: string): void;
}

export function createPartyStore(): PartyStore {
  let state = createInitialPartyState();
  const listeners = new Set<PartyStoreListener>();

  const update = (next: PartyState) => {
    if (next === state) {
      return;
    }
    state = next;
    for (const listener of [...listeners]) {
      listener(state);
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset: () => update(createInitialPartyState()),
    openFriendsPanel: () => update(setFriendsPanelOpen(state, true)),
    closeFriendsPanel: () => update(setFriendsPanelOpen(state, false)),
    setSearchQuery: (query) => update(setFriendSearchQuery(state, query)),
    dismissNotice: () => update(dismissPartyNotice(state)),
    toggleHostReady: () => update(toggleHostReady(state)),
    inviteFriend: (friendId) => update(inviteFriendToParty(state, friendId)),
    sendInvitation: (friendId) => update(createOutgoingInvitation(state, friendId)),
    acceptInvitation: (invitationId) =>
      update(acceptPendingInvitation(state, invitationId)),
    declineInvitation: (invitationId) =>
      update(declinePendingInvitation(state, invitationId)),
    removeMember: (memberId) => update(removePartyMember(state, memberId)),
    leaveMember: (memberId) => update(leavePartyMember(state, memberId)),
  };
}

export const partyStore: PartyStore = createPartyStore();

export function usePartyState(): PartyState {
  return useSyncExternalStore(
    partyStore.subscribe,
    partyStore.getState,
    partyStore.getState,
  );
}
