import mongoose, { Schema } from 'mongoose';
import type { Difficulty } from '@dsa-arena/shared';
import type { HydratedDocument, Model } from 'mongoose';

export type InvitationKind = 'ROOM_INVITE';
export type InvitationStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'EXPIRED'
  | 'CANCELLED';

export interface InvitationDocument {
  inviteId: string;
  kind: InvitationKind;
  roomId: string;
  roomCode: string;
  senderId: string;
  recipientId: string;
  difficulty: Difficulty;
  status: InvitationStatus;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type InvitationHydratedDoc = HydratedDocument<InvitationDocument>;

const InvitationSchema = new Schema<InvitationDocument>(
  {
    inviteId: { type: String, required: true, unique: true, index: true },
    kind: { type: String, required: true, enum: ['ROOM_INVITE'], default: 'ROOM_INVITE' },
    roomId: { type: String, required: true, index: true },
    roomCode: { type: String, required: true },
    senderId: { type: String, required: true, index: true },
    recipientId: { type: String, required: true, index: true },
    difficulty: { type: String, required: true, enum: ['easy', 'medium', 'hard'], default: 'medium' },
    status: {
      type: String,
      required: true,
      enum: ['PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED'],
      default: 'PENDING',
    },
    expiresAt: { type: Date, required: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

InvitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
InvitationSchema.index({ recipientId: 1, status: 1 });

export const InvitationModel: Model<InvitationDocument> =
  (mongoose.models.Invitation as Model<InvitationDocument> | undefined) ??
  mongoose.model<InvitationDocument>('Invitation', InvitationSchema);
