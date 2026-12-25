import type { Difficulty, PlayerId } from '@dsa-arena/shared';
import type { CharacterAppearance } from '../profile';

export type OnlineFriendStatus = 'ONLINE' | 'IN_PARTY' | 'OFFLINE';

export type OnlineConnectionStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'UNAVAILABLE';

export interface OnlineUserProfile {
  readonly userId: string;
  readonly username: string;
  readonly friendCode: string;
  readonly level: number;
  readonly totalXp: number;
  readonly appearance: CharacterAppearance;
}

export interface OnlineFriendSummary extends OnlineUserProfile {
  readonly status: OnlineFriendStatus;
}

export interface OnlineFriendRequest {
  readonly requesterId: string;
  readonly recipientId: string;
  readonly friend: OnlineUserProfile;
  readonly direction: 'INCOMING' | 'OUTGOING';
  readonly createdAt: string;
}

export interface OnlineRoomInvitation {
  readonly inviteId: string;
  readonly roomId: string;
  readonly roomCode: string;
  readonly senderId: string;
  readonly recipientId: string;
  readonly sender: OnlineUserProfile;
  readonly recipient: OnlineUserProfile;
  readonly difficulty: Difficulty;
  readonly direction: 'INCOMING' | 'OUTGOING';
  readonly expiresAt: string;
}

export interface OnlineRoomParticipant {
  readonly userId: string;
  readonly username: string;
  readonly friendCode: string;
  readonly level: number;
  readonly appearance: CharacterAppearance;
  readonly slot: PlayerId;
  readonly isHost: boolean;
  readonly isReady: boolean;
}

export interface OnlineRoomSnapshot {
  readonly roomId: string;
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly difficulty: Difficulty;
  readonly status: 'OPEN' | 'READY';
  readonly capacity: number;
  readonly participants: readonly OnlineRoomParticipant[];
  readonly slots: {
    readonly player1: OnlineRoomParticipant | null;
    readonly player2: OnlineRoomParticipant | null;
  };
}

export interface OnlineState {
  readonly status: OnlineConnectionStatus;
  readonly user: OnlineUserProfile | null;
  readonly friends: readonly OnlineFriendSummary[];
  readonly incomingRequests: readonly OnlineFriendRequest[];
  readonly outgoingRequests: readonly OnlineFriendRequest[];
  readonly roomInvitations: readonly OnlineRoomInvitation[];
  readonly activeRoom: OnlineRoomSnapshot | null;
  readonly notice: string | null;
  readonly error: string | null;
}
