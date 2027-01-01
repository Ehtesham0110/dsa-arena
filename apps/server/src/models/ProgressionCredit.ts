import mongoose, { Schema } from 'mongoose';
import type { MatchOutcome, PlayerId, XpBreakdown } from '@dsa-arena/shared';
import type { HydratedDocument, Model } from 'mongoose';

export type LedgerCreditStatus = 'PENDING' | 'CLAIMED' | 'CREDITED';

export interface CreditStatsDeltaSubdoc {
  totalMatches: number;
  wins: number;
  losses: number;
  draws: number;
  totalGatesCleared: number;
  totalQuestionsAttempted: number;
  totalCorrectAnswers: number;
}

export interface ProgressionCreditDocument {
  matchId: string;
  userId: string;
  slot: PlayerId;
  outcome: MatchOutcome;
  xpBreakdown: XpBreakdown;
  statsDelta: CreditStatsDeltaSubdoc;
  status: LedgerCreditStatus;
  credited: boolean;
  claimToken: string | null;
  claimedAt: Date | null;
  creditedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ProgressionCreditHydratedDoc = HydratedDocument<ProgressionCreditDocument>;

const XpBreakdownSchema = new Schema<XpBreakdown>(
  {
    correctAnswerXp: { type: Number, required: true, min: 0 },
    completionXp: { type: Number, required: true, min: 0 },
    victoryBonusXp: { type: Number, required: true, min: 0 },
    totalXp: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const CreditStatsDeltaSchema = new Schema<CreditStatsDeltaSubdoc>(
  {
    totalMatches: { type: Number, required: true, min: 0 },
    wins: { type: Number, required: true, min: 0 },
    losses: { type: Number, required: true, min: 0 },
    draws: { type: Number, required: true, min: 0 },
    totalGatesCleared: { type: Number, required: true, min: 0 },
    totalQuestionsAttempted: { type: Number, required: true, min: 0 },
    totalCorrectAnswers: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const ProgressionCreditSchema = new Schema<ProgressionCreditDocument>(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    slot: { type: String, required: true, enum: ['player1', 'player2'] },
    outcome: { type: String, required: true, enum: ['WIN', 'LOSS', 'DRAW'] },
    xpBreakdown: { type: XpBreakdownSchema, required: true },
    statsDelta: { type: CreditStatsDeltaSchema, required: true },
    status: {
      type: String,
      required: true,
      enum: ['PENDING', 'CLAIMED', 'CREDITED'],
      default: 'PENDING',
    },
    credited: { type: Boolean, required: true, default: false, index: true },
    claimToken: { type: String, default: null },
    claimedAt: { type: Date, default: null },
    creditedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Permanent one-credit-per-(userId, matchId) identity enforced by MongoDB
ProgressionCreditSchema.index({ userId: 1, matchId: 1 }, { unique: true });
// Discovery index for durable post-crash/restart recovery of unfinished credits
ProgressionCreditSchema.index({ credited: 1, status: 1, claimedAt: 1 });

export const ProgressionCreditModel: Model<ProgressionCreditDocument> =
  (mongoose.models.ProgressionCredit as Model<ProgressionCreditDocument> | undefined) ??
  mongoose.model<ProgressionCreditDocument>('ProgressionCredit', ProgressionCreditSchema);
