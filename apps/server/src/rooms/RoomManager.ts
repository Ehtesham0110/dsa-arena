import crypto from 'node:crypto';
import type { Difficulty, PlayerId } from '@dsa-arena/shared';
import type { AppearanceSubdoc } from '../models/User';
import { AppError } from '../security/errors';

export const MAX_ROOM_CAPACITY = 2;

export type RoomStatus = 'OPEN' | 'READY';

export interface RoomUserProfile {
  readonly userId: string;
  readonly username: string;
  readonly friendCode: string;
  readonly level: number;
  readonly appearance: AppearanceSubdoc;
}

export interface RoomParticipant {
  readonly userId: string;
  readonly username: string;
  readonly friendCode: string;
  readonly level: number;
  readonly appearance: AppearanceSubdoc;
  readonly slot: PlayerId;
  readonly isHost: boolean;
  readonly isReady: boolean;
}

export interface RoomSnapshot {
  readonly roomId: string;
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly difficulty: Difficulty;
  readonly status: RoomStatus;
  readonly capacity: number;
  readonly participants: readonly RoomParticipant[];
  readonly slots: {
    readonly player1: RoomParticipant | null;
    readonly player2: RoomParticipant | null;
  };
}

interface MutableRoom {
  readonly roomId: string;
  readonly roomCode: string;
  readonly hostUserId: string;
  difficulty: Difficulty;
  status: RoomStatus;
  slots: {
    player1: RoomParticipant | null;
    player2: RoomParticipant | null;
  };
}

export interface LeaveRoomOutcome {
  readonly leftRoomId: string | null;
  readonly closed: boolean;
  readonly affectedUserIds: readonly string[];
  readonly roomSnapshot: RoomSnapshot | null;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

function cloneParticipant(p: RoomParticipant): RoomParticipant {
  return {
    ...p,
    appearance: { ...p.appearance },
  };
}

function computeRoomStatus(room: MutableRoom): RoomStatus {
  const p1 = room.slots.player1;
  const p2 = room.slots.player2;
  if (p1 && p2 && p1.isReady && p2.isReady) {
    return 'READY';
  }
  return 'OPEN';
}

function toSnapshot(room: MutableRoom): RoomSnapshot {
  const p1 = room.slots.player1 ? cloneParticipant(room.slots.player1) : null;
  const p2 = room.slots.player2 ? cloneParticipant(room.slots.player2) : null;
  const participants: RoomParticipant[] = [];
  if (p1) participants.push(p1);
  if (p2) participants.push(p2);

  return {
    roomId: room.roomId,
    roomCode: room.roomCode,
    hostUserId: room.hostUserId,
    difficulty: room.difficulty,
    status: room.status,
    capacity: MAX_ROOM_CAPACITY,
    participants,
    slots: {
      player1: p1,
      player2: p2,
    },
  };
}

/**
 * Pure in-memory 1v1 room state manager. Keeps live room coordination
 * out of MongoDB and strictly enforces 2-player capacity and host rules.
 */
export class RoomManager {
  private readonly roomsById = new Map<string, MutableRoom>();
  private readonly roomIdByCode = new Map<string, string>();
  private readonly roomIdByUser = new Map<string, string>();

  createRoom(
    hostProfile: RoomUserProfile,
    difficulty: Difficulty = 'medium',
  ): { readonly room: RoomSnapshot; readonly previousLeave: LeaveRoomOutcome } {
    const previousLeave = this.leaveRoom(hostProfile.userId);

    const roomId = crypto.randomUUID();
    let roomCode = generateRoomCode();
    while (this.roomIdByCode.has(roomCode)) {
      roomCode = generateRoomCode();
    }

    const hostParticipant: RoomParticipant = {
      ...hostProfile,
      appearance: { ...hostProfile.appearance },
      slot: 'player1',
      isHost: true,
      isReady: true,
    };

    const room: MutableRoom = {
      roomId,
      roomCode,
      hostUserId: hostProfile.userId,
      difficulty,
      status: 'OPEN',
      slots: {
        player1: hostParticipant,
        player2: null,
      },
    };

    this.roomsById.set(roomId, room);
    this.roomIdByCode.set(roomCode, roomId);
    this.roomIdByUser.set(hostProfile.userId, roomId);

    return { room: toSnapshot(room), previousLeave };
  }

  joinRoomByCode(
    rawRoomCode: string,
    guestProfile: RoomUserProfile,
  ): { readonly room: RoomSnapshot; readonly previousLeave: LeaveRoomOutcome } {
    const normalized = rawRoomCode.trim().toUpperCase();
    const roomId = this.roomIdByCode.get(normalized);
    if (!roomId) {
      throw new AppError(404, 'ROOM_NOT_FOUND', `No active room found for code "${normalized}".`);
    }
    return this.joinRoomById(roomId, guestProfile);
  }

  joinRoomById(
    roomId: string,
    guestProfile: RoomUserProfile,
  ): { readonly room: RoomSnapshot; readonly previousLeave: LeaveRoomOutcome } {
    const room = this.roomsById.get(roomId);
    if (!room) {
      throw new AppError(404, 'ROOM_NOT_FOUND', 'Room no longer exists.');
    }

    // Idempotent rejoin if already seated in this room
    if (
      room.slots.player1?.userId === guestProfile.userId ||
      room.slots.player2?.userId === guestProfile.userId
    ) {
      return {
        room: toSnapshot(room),
        previousLeave: {
          leftRoomId: null,
          closed: false,
          affectedUserIds: [],
          roomSnapshot: null,
        },
      };
    }

    if (room.slots.player1 && room.slots.player2) {
      throw new AppError(409, 'ROOM_FULL', 'Room is already full (2/2 players).');
    }

    const previousLeave = this.leaveRoom(guestProfile.userId);

    const slot: PlayerId = room.slots.player1 === null ? 'player1' : 'player2';
    room.slots[slot] = {
      ...guestProfile,
      appearance: { ...guestProfile.appearance },
      slot,
      isHost: false,
      isReady: false,
    };
    room.status = computeRoomStatus(room);
    this.roomIdByUser.set(guestProfile.userId, room.roomId);

    return { room: toSnapshot(room), previousLeave };
  }

  setPlayerReady(userId: string, ready: boolean): RoomSnapshot {
    const room = this.requireRoomForUser(userId);
    if (room.slots.player1?.userId === userId) {
      room.slots.player1 = { ...room.slots.player1, isReady: ready };
    } else if (room.slots.player2?.userId === userId) {
      room.slots.player2 = { ...room.slots.player2, isReady: ready };
    }
    room.status = computeRoomStatus(room);
    return toSnapshot(room);
  }

  setDifficulty(userId: string, difficulty: Difficulty): RoomSnapshot {
    const room = this.requireRoomForUser(userId);
    if (room.hostUserId !== userId) {
      throw new AppError(403, 'HOST_ONLY', 'Only the room host can change match difficulty.');
    }
    room.difficulty = difficulty;
    if (room.slots.player2) {
      room.slots.player2 = { ...room.slots.player2, isReady: false };
    }
    room.status = computeRoomStatus(room);
    return toSnapshot(room);
  }

  syncUserProfile(profile: RoomUserProfile): RoomSnapshot | null {
    const roomId = this.roomIdByUser.get(profile.userId);
    if (!roomId) return null;
    const room = this.roomsById.get(roomId);
    if (!room) return null;

    if (room.slots.player1?.userId === profile.userId) {
      room.slots.player1 = {
        ...room.slots.player1,
        username: profile.username,
        level: profile.level,
        appearance: { ...profile.appearance },
      };
    } else if (room.slots.player2?.userId === profile.userId) {
      room.slots.player2 = {
        ...room.slots.player2,
        username: profile.username,
        level: profile.level,
        appearance: { ...profile.appearance },
      };
    }
    return toSnapshot(room);
  }

  syncUserLevel(userId: string, level: number): RoomSnapshot | null {
    const roomId = this.roomIdByUser.get(userId);
    if (!roomId) return null;
    const room = this.roomsById.get(roomId);
    if (!room) return null;

    if (room.slots.player1?.userId === userId) {
      room.slots.player1 = {
        ...room.slots.player1,
        level,
      };
    } else if (room.slots.player2?.userId === userId) {
      room.slots.player2 = {
        ...room.slots.player2,
        level,
      };
    }
    return toSnapshot(room);
  }

  leaveRoom(userId: string): LeaveRoomOutcome {
    const roomId = this.roomIdByUser.get(userId);
    if (!roomId) {
      return {
        leftRoomId: null,
        closed: false,
        affectedUserIds: [],
        roomSnapshot: null,
      };
    }

    const room = this.roomsById.get(roomId);
    this.roomIdByUser.delete(userId);
    if (!room) {
      return {
        leftRoomId: roomId,
        closed: true,
        affectedUserIds: [],
        roomSnapshot: null,
      };
    }

    // Host leaving closes the 1v1 room and frees remaining guest
    if (room.hostUserId === userId) {
      const affected: string[] = [];
      for (const participant of [room.slots.player1, room.slots.player2]) {
        if (participant && participant.userId !== userId) {
          this.roomIdByUser.delete(participant.userId);
          affected.push(participant.userId);
        }
      }
      this.roomsById.delete(room.roomId);
      this.roomIdByCode.delete(room.roomCode);
      return {
        leftRoomId: room.roomId,
        closed: true,
        affectedUserIds: affected,
        roomSnapshot: null,
      };
    }

    if (room.slots.player2?.userId === userId) {
      room.slots.player2 = null;
    } else if (room.slots.player1?.userId === userId) {
      room.slots.player1 = null;
    }

    if (!room.slots.player1 && !room.slots.player2) {
      this.roomsById.delete(room.roomId);
      this.roomIdByCode.delete(room.roomCode);
      return {
        leftRoomId: room.roomId,
        closed: true,
        affectedUserIds: [],
        roomSnapshot: null,
      };
    }

    room.status = 'OPEN';
    const remaining = room.slots.player1 ?? room.slots.player2;
    return {
      leftRoomId: room.roomId,
      closed: false,
      affectedUserIds: remaining ? [remaining.userId] : [],
      roomSnapshot: toSnapshot(room),
    };
  }

  isUserInRoom(userId: string): boolean {
    return this.roomIdByUser.has(userId);
  }

  getRoomForUser(userId: string): RoomSnapshot | null {
    const roomId = this.roomIdByUser.get(userId);
    if (!roomId) return null;
    const room = this.roomsById.get(roomId);
    return room ? toSnapshot(room) : null;
  }

  getRoomById(roomId: string): RoomSnapshot | null {
    const room = this.roomsById.get(roomId);
    return room ? toSnapshot(room) : null;
  }

  getRoomCount(): number {
    return this.roomsById.size;
  }

  /**
   * Silently removes a room and clears participant-to-room mappings once a match
   * terminates via disconnect forfeit without emitting pre-match leave side effects.
   */
  cleanupMatchRoom(roomId: string): readonly string[] {
    const room = this.roomsById.get(roomId);
    if (!room) {
      return [];
    }
    const userIds: string[] = [];
    for (const participant of [room.slots.player1, room.slots.player2]) {
      if (participant) {
        this.roomIdByUser.delete(participant.userId);
        userIds.push(participant.userId);
      }
    }
    this.roomsById.delete(room.roomId);
    this.roomIdByCode.delete(room.roomCode);
    return userIds;
  }

  clear(): void {
    this.roomsById.clear();
    this.roomIdByCode.clear();
    this.roomIdByUser.clear();
  }

  private requireRoomForUser(userId: string): MutableRoom {
    const roomId = this.roomIdByUser.get(userId);
    if (!roomId) {
      throw new AppError(403, 'NOT_IN_ROOM', 'You are not currently in a room.');
    }
    const room = this.roomsById.get(roomId);
    if (!room) {
      this.roomIdByUser.delete(userId);
      throw new AppError(404, 'ROOM_NOT_FOUND', 'Room no longer exists.');
    }
    return room;
  }
}
