import mongoose, { Schema } from 'mongoose';
import type { HydratedDocument, Model } from 'mongoose';

export type AccessoryKind = 'none' | 'fin' | 'jetpack' | 'antenna' | 'winglet';

export interface AppearanceSubdoc {
  primaryColor: string;
  accentColor: string;
  visorColor: string;
  accessory: AccessoryKind;
}

export interface UserStatsSubdoc {
  totalMatches: number;
  wins: number;
  losses: number;
  draws: number;
  totalGatesCleared: number;
  totalQuestionsAttempted: number;
  totalCorrectAnswers: number;
}

export interface UserDocument {
  userId: string;
  username: string;
  usernameLower: string;
  friendCode: string;
  appearance: AppearanceSubdoc;
  totalXp: number;
  stats: UserStatsSubdoc;
  unlockedBadges: string[];
  /**
   * Permanent per-user, per-match credit markers updated atomically in the exact
   * same single-document findOneAndUpdate as XP and lifetime statistics.
   */
  creditedMatchIds: string[];
  /** Bounded diagnostic cache only; permanent idempotency is enforced by creditedMatchIds + ProgressionCredit. */
  recentRewardedMatchIds: string[];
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

const UserStatsSchema = new Schema<UserStatsSubdoc>(
  {
    totalMatches: { type: Number, required: true, default: 0, min: 0 },
    wins: { type: Number, required: true, default: 0, min: 0 },
    losses: { type: Number, required: true, default: 0, min: 0 },
    draws: { type: Number, required: true, default: 0, min: 0 },
    totalGatesCleared: { type: Number, required: true, default: 0, min: 0 },
    totalQuestionsAttempted: { type: Number, required: true, default: 0, min: 0 },
    totalCorrectAnswers: { type: Number, required: true, default: 0, min: 0 },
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
    stats: { type: UserStatsSchema, required: true, default: () => ({}) },
    unlockedBadges: { type: [String], required: true, default: [] },
    creditedMatchIds: { type: [String], required: true, default: [], select: false },
    recentRewardedMatchIds: { type: [String], required: true, default: [], select: false },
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
