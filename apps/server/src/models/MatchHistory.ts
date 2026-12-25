import mongoose, { Schema } from 'mongoose';
import type { Difficulty, PlayerId } from '@dsa-arena/shared';
import type { HydratedDocument, Model } from 'mongoose';

export interface MatchParticipantSubdoc {
  userId: string;
  slot: PlayerId;
  finishTimeSeconds: number | null;
  gatesCleared: number;
  questionsAttempted: number;
  questionsCorrect: number;
  xpAwarded: number;
}

export interface MatchHistoryDocument {
  matchId: string;
  mode: 'ONLINE_FRIENDS';
  difficulty: Difficulty;
  winnerUserId: string | null;
  endReason: 'FINISHED' | 'FORFEIT' | 'ABANDONED';
  participants: MatchParticipantSubdoc[];
  startedAt: Date;
  completedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type MatchHistoryHydratedDoc = HydratedDocument<MatchHistoryDocument>;

const MatchParticipantSchema = new Schema<MatchParticipantSubdoc>(
  {
    userId: { type: String, required: true, index: true },
    slot: { type: String, required: true, enum: ['player1', 'player2'] },
    finishTimeSeconds: { type: Number, default: null },
    gatesCleared: { type: Number, required: true, min: 0 },
    questionsAttempted: { type: Number, required: true, min: 0 },
    questionsCorrect: { type: Number, required: true, min: 0 },
    xpAwarded: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const MatchHistorySchema = new Schema<MatchHistoryDocument>(
  {
    matchId: { type: String, required: true, unique: true, index: true },
    mode: { type: String, required: true, enum: ['ONLINE_FRIENDS'], default: 'ONLINE_FRIENDS' },
    difficulty: { type: String, required: true, enum: ['easy', 'medium', 'hard'] },
    winnerUserId: { type: String, default: null },
    endReason: {
      type: String,
      required: true,
      enum: ['FINISHED', 'FORFEIT', 'ABANDONED'],
      default: 'FINISHED',
    },
    participants: { type: [MatchParticipantSchema], required: true, default: [] },
    startedAt: { type: Date, required: true },
    completedAt: { type: Date, required: true, index: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

export const MatchHistoryModel: Model<MatchHistoryDocument> =
  (mongoose.models.MatchHistory as Model<MatchHistoryDocument> | undefined) ??
  mongoose.model<MatchHistoryDocument>('MatchHistory', MatchHistorySchema);
