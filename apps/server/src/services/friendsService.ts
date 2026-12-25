import crypto from 'node:crypto';
import type { Difficulty } from '@dsa-arena/shared';
import { FriendshipModel, makeFriendPairKey } from '../models/Friendship';
import { InvitationModel } from '../models/Invitation';
import { UserModel } from '../models/User';
import type { PresenceRegistry } from '../presence/PresenceRegistry';
import type { RoomManager } from '../rooms/RoomManager';
import { AppError } from '../security/errors';
import { toPublicUserProfile } from './authService';
import type { PublicUserProfile } from './authService';

export type OnlineFriendStatus = 'ONLINE' | 'IN_PARTY' | 'OFFLINE';

export interface FriendSummary extends PublicUserProfile {
  readonly status: OnlineFriendStatus;
}

export interface FriendRequestEntry {
  readonly requesterId: string;
  readonly recipientId: string;
  readonly friend: PublicUserProfile;
  readonly direction: 'INCOMING' | 'OUTGOING';
  readonly createdAt: string;
}

export interface RoomInvitationSummary {
  readonly inviteId: string;
  readonly roomId: string;
  readonly roomCode: string;
  readonly senderId: string;
  readonly recipientId: string;
  readonly sender: PublicUserProfile;
  readonly recipient: PublicUserProfile;
  readonly difficulty: Difficulty;
  readonly direction: 'INCOMING' | 'OUTGOING';
  readonly expiresAt: string;
}

export interface FriendsOverview {
  readonly friends: readonly FriendSummary[];
  readonly incomingRequests: readonly FriendRequestEntry[];
  readonly outgoingRequests: readonly FriendRequestEntry[];
  readonly roomInvitations: readonly RoomInvitationSummary[];
}

const INVITE_TTL_MS = 5 * 60 * 1000;

export function resolveLivePresenceStatus(
  userId: string,
  presence: PresenceRegistry,
  roomManager: RoomManager,
): OnlineFriendStatus {
  if (!presence.isOnline(userId)) {
    return 'OFFLINE';
  }
  return roomManager.isUserInRoom(userId) ? 'IN_PARTY' : 'ONLINE';
}

export async function getAcceptedFriendIds(userId: string): Promise<string[]> {
  const docs = await FriendshipModel.find({
    status: 'ACCEPTED',
    $or: [{ requesterId: userId }, { recipientId: userId }],
  }).lean();

  return docs.map((doc) =>
    doc.requesterId === userId ? doc.recipientId : doc.requesterId,
  );
}

export async function areUsersFriends(userA: string, userB: string): Promise<boolean> {
  const pairKey = makeFriendPairKey(userA, userB);
  const found = await FriendshipModel.exists({ pairKey, status: 'ACCEPTED' });
  return Boolean(found);
}

export async function sendFriendRequest(
  senderId: string,
  rawTarget: string,
): Promise<{ readonly friendshipStatus: 'PENDING'; readonly recipient: PublicUserProfile }> {
  const trimmed = rawTarget.trim();
  const normalizedUpper = trimmed.toUpperCase();
  const normalizedLower = trimmed.toLowerCase();

  const target = await UserModel.findOne({
    $or: [{ friendCode: normalizedUpper }, { usernameLower: normalizedLower }],
  }).lean();

  if (!target) {
    throw new AppError(404, 'USER_NOT_FOUND', `No player found matching "${trimmed}".`);
  }
  if (target.userId === senderId) {
    throw new AppError(400, 'SELF_INVITE', 'You cannot add yourself as a friend.');
  }

  const pairKey = makeFriendPairKey(senderId, target.userId);
  const existing = await FriendshipModel.findOne({ pairKey });

  if (existing) {
    if (existing.status === 'ACCEPTED') {
      throw new AppError(409, 'ALREADY_FRIENDS', `${target.username} is already your friend.`);
    }
    if (existing.status === 'PENDING') {
      throw new AppError(
        409,
        'REQUEST_ALREADY_PENDING',
        `A friend request with ${target.username} is already pending.`,
      );
    }
    existing.requesterId = senderId;
    existing.recipientId = target.userId;
    existing.status = 'PENDING';
    await existing.save();
  } else {
    await FriendshipModel.create({
      pairKey,
      requesterId: senderId,
      recipientId: target.userId,
      status: 'PENDING',
    });
  }

  return {
    friendshipStatus: 'PENDING',
    recipient: toPublicUserProfile(target),
  };
}

export async function respondToFriendRequest(
  recipientId: string,
  requesterId: string,
  action: 'ACCEPT' | 'DECLINE',
): Promise<{ readonly status: 'ACCEPTED' | 'DECLINED'; readonly requesterId: string }> {
  const pairKey = makeFriendPairKey(recipientId, requesterId);
  const doc = await FriendshipModel.findOne({
    pairKey,
    requesterId,
    recipientId,
    status: 'PENDING',
  });

  if (!doc) {
    throw new AppError(404, 'REQUEST_NOT_FOUND', 'Pending friend request not found.');
  }

  doc.status = action === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
  await doc.save();

  return {
    status: doc.status,
    requesterId,
  };
}

export async function createRoomInvitation(input: {
  readonly senderId: string;
  readonly recipientId: string;
  readonly roomId: string;
  readonly roomCode: string;
  readonly difficulty: Difficulty;
}): Promise<RoomInvitationSummary> {
  if (input.senderId === input.recipientId) {
    throw new AppError(400, 'SELF_INVITE', 'Cannot invite yourself to a room.');
  }

  const friends = await areUsersFriends(input.senderId, input.recipientId);
  if (!friends) {
    throw new AppError(403, 'NOT_FRIENDS', 'You can only invite accepted friends to your room.');
  }

  const [sender, recipient] = await Promise.all([
    UserModel.findOne({ userId: input.senderId }).lean(),
    UserModel.findOne({ userId: input.recipientId }).lean(),
  ]);
  if (!sender || !recipient) {
    throw new AppError(404, 'USER_NOT_FOUND', 'Sender or recipient account no longer exists.');
  }

  const now = new Date();
  const existing = await InvitationModel.findOne({
    roomId: input.roomId,
    recipientId: input.recipientId,
    status: 'PENDING',
    expiresAt: { $gt: now },
  }).lean();
  if (existing) {
    throw new AppError(409, 'INVITE_ALREADY_PENDING', `An invitation to ${recipient.username} is already pending.`);
  }

  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  const inviteId = crypto.randomUUID();
  await InvitationModel.create({
    inviteId,
    kind: 'ROOM_INVITE',
    roomId: input.roomId,
    roomCode: input.roomCode,
    senderId: input.senderId,
    recipientId: input.recipientId,
    difficulty: input.difficulty,
    status: 'PENDING',
    expiresAt,
  });

  return {
    inviteId,
    roomId: input.roomId,
    roomCode: input.roomCode,
    senderId: input.senderId,
    recipientId: input.recipientId,
    sender: toPublicUserProfile(sender),
    recipient: toPublicUserProfile(recipient),
    difficulty: input.difficulty,
    direction: 'OUTGOING',
    expiresAt: expiresAt.toISOString(),
  };
}

export async function respondToRoomInvitation(
  userId: string,
  inviteId: string,
  action: 'ACCEPT' | 'DECLINE',
): Promise<{
  readonly inviteId: string;
  readonly roomId: string;
  readonly roomCode: string;
  readonly senderId: string;
  readonly recipientId: string;
  readonly status: 'ACCEPTED' | 'DECLINED';
}> {
  const doc = await InvitationModel.findOne({ inviteId, recipientId: userId, status: 'PENDING' });
  if (!doc) {
    throw new AppError(404, 'INVITE_NOT_FOUND', 'Pending room invitation not found.');
  }

  if (doc.expiresAt.getTime() <= Date.now()) {
    doc.status = 'EXPIRED';
    await doc.save();
    throw new AppError(410, 'INVITE_EXPIRED', 'This room invitation has expired.');
  }

  doc.status = action === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
  await doc.save();

  return {
    inviteId: doc.inviteId,
    roomId: doc.roomId,
    roomCode: doc.roomCode,
    senderId: doc.senderId,
    recipientId: doc.recipientId,
    status: doc.status,
  };
}

export async function cancelInvitationsForRoom(roomId: string): Promise<string[]> {
  const pending = await InvitationModel.find({ roomId, status: 'PENDING' }).lean();
  if (pending.length === 0) {
    return [];
  }
  await InvitationModel.updateMany(
    { roomId, status: 'PENDING' },
    { $set: { status: 'CANCELLED' } },
  );
  return pending.map((inv) => inv.recipientId);
}

export async function getFriendsOverview(
  userId: string,
  presence: PresenceRegistry,
  roomManager: RoomManager,
): Promise<FriendsOverview> {
  const now = new Date();
  const [friendships, roomInvites] = await Promise.all([
    FriendshipModel.find({
      status: { $in: ['ACCEPTED', 'PENDING'] },
      $or: [{ requesterId: userId }, { recipientId: userId }],
    })
      .sort({ updatedAt: -1 })
      .lean(),
    InvitationModel.find({
      status: 'PENDING',
      expiresAt: { $gt: now },
      $or: [{ senderId: userId }, { recipientId: userId }],
    })
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const relatedUserIds = new Set<string>();
  for (const f of friendships) {
    relatedUserIds.add(f.requesterId);
    relatedUserIds.add(f.recipientId);
  }
  for (const inv of roomInvites) {
    relatedUserIds.add(inv.senderId);
    relatedUserIds.add(inv.recipientId);
  }

  const users = relatedUserIds.size
    ? await UserModel.find({ userId: { $in: [...relatedUserIds] } }).lean()
    : [];
  const userMap = new Map(users.map((u) => [u.userId, toPublicUserProfile(u)]));

  const friends: FriendSummary[] = [];
  const incomingRequests: FriendRequestEntry[] = [];
  const outgoingRequests: FriendRequestEntry[] = [];

  for (const f of friendships) {
    const otherId = f.requesterId === userId ? f.recipientId : f.requesterId;
    const other = userMap.get(otherId);
    if (!other) continue;

    if (f.status === 'ACCEPTED') {
      friends.push({
        ...other,
        status: resolveLivePresenceStatus(otherId, presence, roomManager),
      });
    } else if (f.recipientId === userId) {
      incomingRequests.push({
        requesterId: f.requesterId,
        recipientId: f.recipientId,
        friend: other,
        direction: 'INCOMING',
        createdAt: f.createdAt.toISOString(),
      });
    } else {
      outgoingRequests.push({
        requesterId: f.requesterId,
        recipientId: f.recipientId,
        friend: other,
        direction: 'OUTGOING',
        createdAt: f.createdAt.toISOString(),
      });
    }
  }

  const roomInvitations: RoomInvitationSummary[] = [];
  for (const inv of roomInvites) {
    if (!roomManager.getRoomById(inv.roomId)) {
      continue;
    }
    const sender = userMap.get(inv.senderId);
    const recipient = userMap.get(inv.recipientId);
    if (!sender || !recipient) continue;
    roomInvitations.push({
      inviteId: inv.inviteId,
      roomId: inv.roomId,
      roomCode: inv.roomCode,
      senderId: inv.senderId,
      recipientId: inv.recipientId,
      sender,
      recipient,
      difficulty: inv.difficulty,
      direction: inv.recipientId === userId ? 'INCOMING' : 'OUTGOING',
      expiresAt: inv.expiresAt.toISOString(),
    });
  }

  return {
    friends,
    incomingRequests,
    outgoingRequests,
    roomInvitations,
  };
}
