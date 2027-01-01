import mongoose, { Schema } from 'mongoose';
import type {
  CourseProfile,
  Difficulty,
  MatchFinishReason,
  MatchOutcome,
  MatchQuestionOutcome,
  PlayerId,
  XpBreakdown,
} from '@dsa-arena/shared';
import type { HydratedDocument, Model } from 'mongoose';

export type ParticipantCreditState = 'PENDING' | 'IN_FLIGHT' | 'CREDITED';

export interface MatchParticipantSubdoc {
  userId: string;
  username: string;
  slot: PlayerId;
  outcome: MatchOutcome;
  finishTimeSeconds: number | null;
  gatesCleared: number;
  questionsAttempted: number;
  questionsCorrect: number;
  heartsRemaining: number;
  xpAwarded: number;
  xpBreakdown: XpBreakdown;
  xpCredited: boolean;
  xpCreditState: ParticipantCreditState;
  xpCreditClaimedAt: Date | null;
  questionOutcomes: MatchQuestionOutcome[];
}

export interface MatchHistoryDocument {
  matchId: string;
  roomId: string;
  mode: 'ONLINE_HUMAN' | 'ONLINE_FRIENDS';
  difficulty: Difficulty;
  courseProfile: CourseProfile;
  checkpointCount: number;
  winnerUserId: string | null;
  winnerSlot: PlayerId | null;
  finishReason: MatchFinishReason;
  endReason: 'FINISHED' | 'FORFEIT' | 'ABANDONED';
  durationSeconds: number;
  participants: MatchParticipantSubdoc[];
  startedAt: Date;
  completedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type MatchHistoryHydratedDoc = HydratedDocument<MatchHistoryDocument>;

const XpBreakdownSchema = new Schema<XpBreakdown>(
  {
    correctAnswerXp: { type: Number, required: true, min: 0 },
    completionXp: { type: Number, required: true, min: 0 },
    victoryBonusXp: { type: Number, required: true, min: 0 },
    totalXp: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const MatchQuestionOutcomeSchema = new Schema<MatchQuestionOutcome>(
  {
    checkpointIndex: { type: Number, required: true, min: 0 },
    puzzleId: { type: String, required: true },
    category: {
      type: String,
      required: true,
      enum: ['CODE_TRACING', 'DATA_STRUCTURES', 'DEBUGGING', 'ALGORITHM_TRACING', 'COMPLEXITY'],
    },
    topic: { type: String, required: true },
    difficulty: { type: String, required: true, enum: ['easy', 'medium', 'hard'] },
    question: { type: String, required: true },
    explanation: { type: String, required: false },
    attempts: { type: Number, required: true, min: 0 },
    correct: { type: Boolean, required: true },
    timedOutCount: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const MatchParticipantSchema = new Schema<MatchParticipantSubdoc>(
  {
    userId: { type: String, required: true, index: true },
    username: { type: String, required: true, default: '' },
    slot: { type: String, required: true, enum: ['player1', 'player2'] },
    outcome: { type: String, required: true, enum: ['WIN', 'LOSS', 'DRAW'] },
    finishTimeSeconds: { type: Number, default: null },
    gatesCleared: { type: Number, required: true, min: 0 },
    questionsAttempted: { type: Number, required: true, min: 0 },
    questionsCorrect: { type: Number, required: true, min: 0 },
    heartsRemaining: { type: Number, required: true, min: 0, default: 0 },
    xpAwarded: { type: Number, required: true, min: 0 },
    xpBreakdown: {
      type: XpBreakdownSchema,
      required: true,
      default: () => ({
        correctAnswerXp: 0,
        completionXp: 0,
        victoryBonusXp: 0,
        totalXp: 0,
      }),
    },
    xpCredited: { type: Boolean, required: true, default: false },
    xpCreditState: {
      type: String,
      required: true,
      enum: ['PENDING', 'IN_FLIGHT', 'CREDITED'],
      default: 'PENDING',
    },
    xpCreditClaimedAt: { type: Date, default: null },
    questionOutcomes: { type: [MatchQuestionOutcomeSchema], required: true, default: [] },
  },
  { _id: false },
);

const MatchHistorySchema = new Schema<MatchHistoryDocument>(
  {
    matchId: { type: String, required: true, unique: true, index: true },
    roomId: { type: String, required: true, default: '', index: true },
    mode: {
      type: String,
      required: true,
      enum: ['ONLINE_HUMAN', 'ONLINE_FRIENDS'],
      default: 'ONLINE_HUMAN',
    },
    difficulty: { type: String, required: true, enum: ['easy', 'medium', 'hard'] },
    courseProfile: {
      type: String,
      required: true,
      enum: ['compact', 'full'],
      default: 'full',
    },
    checkpointCount: { type: Number, required: true, min: 1, default: 5 },
    winnerUserId: { type: String, default: null },
    winnerSlot: { type: String, enum: ['player1', 'player2', null], default: null },
    finishReason: {
      type: String,
      required: true,
      enum: ['RACE_FINISH', 'ELIMINATION', 'DRAW', 'DISCONNECT_FORFEIT'],
      default: 'RACE_FINISH',
    },
    endReason: {
      type: String,
      required: true,
      enum: ['FINISHED', 'FORFEIT', 'ABANDONED'],
      default: 'FINISHED',
    },
    durationSeconds: { type: Number, required: true, min: 0, default: 0 },
    participants: { type: [MatchParticipantSchema], required: true, default: [] },
    startedAt: { type: Date, required: true },
    completedAt: { type: Date, required: true, index: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

MatchHistorySchema.index({ 'participants.userId': 1, completedAt: -1, matchId: -1 });
MatchHistorySchema.index({ 'participants.xpCredited': 1, completedAt: 1 });

export const MatchHistoryModel: Model<MatchHistoryDocument> =
  (mongoose.models.MatchHistory as Model<MatchHistoryDocument> | undefined) ??
  mongoose.model<MatchHistoryDocument>('MatchHistory', MatchHistorySchema);
