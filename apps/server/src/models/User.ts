import mongoose, { Schema } from 'mongoose';
import type { HydratedDocument, Model } from 'mongoose';

export type AccessoryKind = 'none' | 'fin' | 'jetpack' | 'antenna' | 'winglet';

export interface AppearanceSubdoc {
  primaryColor: string;
  accentColor: string;
  visorColor: string;
  accessory: AccessoryKind;
}

export interface UserDocument {
  userId: string;
  username: string;
  usernameLower: string;
  friendCode: string;
  appearance: AppearanceSubdoc;
  totalXp: number;
  sessionTokenHash: string;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type UserHydratedDoc = HydratedDocument<UserDocument>;

const AppearanceSchema = new Schema<AppearanceSubdoc>(
  {
    primaryColor: { type: String, required: true, default: '#2563eb' },
    accentColor: { type: String, required: true, default: '#67e8f9' },
    visorColor: { type: String, required: true, default: '#0f172a' },
    accessory: {
      type: String,
      required: true,
      enum: ['none', 'fin', 'jetpack', 'antenna', 'winglet'],
      default: 'none',
    },
  },
  { _id: false },
);

const UserSchema = new Schema<UserDocument>(
  {
    userId: { type: String, required: true, unique: true, index: true },
    username: { type: String, required: true, trim: true, minlength: 2, maxlength: 16 },
    usernameLower: { type: String, required: true, unique: true, index: true },
    friendCode: { type: String, required: true, unique: true, index: true },
    appearance: { type: AppearanceSchema, required: true, default: () => ({}) },
    totalXp: { type: Number, required: true, default: 0, min: 0 },
    sessionTokenHash: { type: String, required: true, select: false },
    lastSeenAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

export const UserModel: Model<UserDocument> =
  (mongoose.models.User as Model<UserDocument> | undefined) ??
  mongoose.model<UserDocument>('User', UserSchema);
