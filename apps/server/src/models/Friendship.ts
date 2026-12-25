import mongoose, { Schema } from 'mongoose';
import type { HydratedDocument, Model } from 'mongoose';

export type FriendshipStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED';

export interface FriendshipDocument {
  pairKey: string;
  requesterId: string;
  recipientId: string;
  status: FriendshipStatus;
  createdAt: Date;
  updatedAt: Date;
}

export type FriendshipHydratedDoc = HydratedDocument<FriendshipDocument>;

export function makeFriendPairKey(userA: string, userB: string): string {
  return userA < userB ? `${userA}:${userB}` : `${userB}:${userA}`;
}

const FriendshipSchema = new Schema<FriendshipDocument>(
  {
    pairKey: { type: String, required: true, unique: true, index: true },
    requesterId: { type: String, required: true, index: true },
    recipientId: { type: String, required: true, index: true },
    status: {
      type: String,
      required: true,
      enum: ['PENDING', 'ACCEPTED', 'DECLINED'],
      default: 'PENDING',
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

FriendshipSchema.index({ requesterId: 1, status: 1 });
FriendshipSchema.index({ recipientId: 1, status: 1 });

export const FriendshipModel: Model<FriendshipDocument> =
  (mongoose.models.Friendship as Model<FriendshipDocument> | undefined) ??
  mongoose.model<FriendshipDocument>('Friendship', FriendshipSchema);
