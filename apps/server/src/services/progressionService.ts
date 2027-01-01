import crypto from 'node:crypto';
import {
  MAX_MATCH_HISTORY_RECORDS,
  calculateMatchXp,
  computeAccuracyPercent,
  createEmptyLearningAnalytics,
  getBadgeKeysForLevel,
  getLevelProgress,
  getUnlockedLevelRewards,
  normalizeTotalXp,
  updateLearningAnalytics,
} from '@dsa-arena/shared';
import type {
  CourseProfile,
  Difficulty,
  LearningAnalyticsState,
  LevelProgress,
  LevelRewardMetadata,
  MatchFinishReason,
  MatchOutcome,
  MatchQuestionOutcome,
  PlayerId,
  ProgressionStats,
  XpBreakdown,
} from '@dsa-arena/shared';
import { MatchHistoryModel } from '../models/MatchHistory';
import type { MatchHistoryDocument, MatchParticipantSubdoc } from '../models/MatchHistory';
import { ProgressionCreditModel } from '../models/ProgressionCredit';
import type {
  CreditStatsDeltaSubdoc,
  ProgressionCreditDocument,
} from '../models/ProgressionCredit';
import { UserModel } from '../models/User';
import type { UserStatsSubdoc } from '../models/User';
import { AppError } from '../security/errors';
import { toPublicUserProfile } from './authService';
import type { PublicUserProfile } from './authService';

const DEFAULT_STALE_CLAIM_MS = 60_000;
const RECENT_MATCH_DIAGNOSTIC_LIMIT = 200;

export interface AuthoritativeParticipantSummary {
  readonly userId: string;
  readonly username: string;
  readonly slot: PlayerId;
  readonly finishTimeSeconds: number | null;
  readonly gatesCleared: number;
  readonly questionsAttempted: number;
  readonly questionsCorrect: number;
  readonly heartsRemaining: number;
  readonly questionOutcomes: readonly MatchQuestionOutcome[];
}

export interface AuthoritativeOnlineMatchInput {
  readonly matchId: string;
  readonly roomId: string;
  readonly difficulty: Difficulty;
  readonly courseProfile: CourseProfile;
  readonly checkpointCount: number;
  readonly winnerSlot: PlayerId | null;
  readonly finishReason: MatchFinishReason;
  readonly startedAt: Date;
  readonly completedAt: Date;
  readonly durationSeconds: number;
  readonly participants: readonly [
    AuthoritativeParticipantSummary,
    AuthoritativeParticipantSummary,
  ];
}

export interface ParticipantMatchProgressionResult {
  readonly matchId: string;
  readonly userId: string;
  readonly slot: PlayerId;
  readonly outcome: MatchOutcome;
  readonly xpBreakdown: XpBreakdown;
  readonly previousTotalXp: number;
  readonly newTotalXp: number;
  readonly previousLevel: number;
  readonly newLevel: number;
  readonly leveledUp: boolean;
  readonly levelProgress: LevelProgress;
  readonly newlyUnlockedBadges: readonly LevelRewardMetadata[];
  readonly unlockedBadges: readonly string[];
  readonly stats: ProgressionStats;
  readonly credited: boolean;
  readonly alreadyCredited: boolean;
}

export interface RecordOnlineMatchResult {
  readonly matchId: string;
  readonly persisted: boolean;
  readonly alreadyRecorded: boolean;
  readonly participants: Readonly<Record<PlayerId, ParticipantMatchProgressionResult>>;
}

export interface RecordOnlineMatchOptions {
  readonly beforeCreditSlot?: (slot: PlayerId, userId: string) => Promise<void> | void;
  /** Test/fault hook invoked AFTER claiming ProgressionCredit and immediately BEFORE atomic User update. */
  readonly beforeUserIncrement?: (slot: PlayerId, userId: string) => Promise<void> | void;
  /** Fault-injection hook called immediately after User XP/stats increment, before ledger finalization. */
  readonly afterUserIncrementBeforeFinalize?: (
    slot: PlayerId,
    userId: string,
  ) => Promise<void> | void;
  readonly staleClaimMs?: number;
}

export interface RecoverPendingCreditsOptions {
  readonly staleClaimMs?: number;
  readonly limit?: number;
}

export interface RecoverPendingCreditsSummary {
  readonly scannedMatches: number;
  readonly finalizedMatches: number;
  readonly recoveredParticipants: number;
}

export interface OnlineMatchHistoryEntry {
  readonly matchId: string;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly mode: 'ONLINE_HUMAN';
  readonly difficulty: Difficulty;
  readonly courseProfile: CourseProfile;
  readonly finishReason: MatchFinishReason;
  readonly result: MatchOutcome;
  readonly completionTimeSeconds: number | null;
  readonly durationSeconds: number;
  readonly gatesCleared: number;
  readonly checkpointCount: number;
  readonly questionsAttempted: number;
  readonly correctAnswers: number;
  readonly heartsRemaining: number;
  readonly xpAwarded: number;
  readonly xpBreakdown: XpBreakdown;
  readonly opponent: {
    readonly userId: string;
    readonly username: string;
    readonly outcome: MatchOutcome;
  } | null;
  readonly questionOutcomes: readonly MatchQuestionOutcome[];
}

export interface UserProgressionResponse {
  readonly user: PublicUserProfile;
  readonly levelProgress: LevelProgress;
  readonly stats: ProgressionStats;
  readonly unlockedBadges: readonly string[];
  readonly history: readonly OnlineMatchHistoryEntry[];
  readonly learning: LearningAnalyticsState;
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  );
}

function sanitizeCount(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function resolveParticipantOutcome(
  winnerSlot: PlayerId | null,
  slot: PlayerId,
): MatchOutcome {
  if (winnerSlot === null) {
    return 'DRAW';
  }
  return winnerSlot === slot ? 'WIN' : 'LOSS';
}

function toProgressionStats(raw?: Partial<UserStatsSubdoc> | null): ProgressionStats {
  const totalMatches = sanitizeCount(raw?.totalMatches ?? 0);
  const wins = sanitizeCount(raw?.wins ?? 0);
  const losses = sanitizeCount(raw?.losses ?? 0);
  const draws = sanitizeCount(raw?.draws ?? 0);
  const totalGatesCleared = sanitizeCount(raw?.totalGatesCleared ?? 0);
  const totalQuestionsAttempted = sanitizeCount(raw?.totalQuestionsAttempted ?? 0);
  const totalCorrectAnswers = sanitizeCount(raw?.totalCorrectAnswers ?? 0);

  return {
    totalMatches,
    wins,
    losses,
    draws,
    totalGatesCleared,
    totalQuestionsAttempted,
    totalCorrectAnswers,
    accuracyPercent: computeAccuracyPercent(totalCorrectAnswers, totalQuestionsAttempted),
  };
}

function buildStatsDelta(participant: MatchParticipantSubdoc): CreditStatsDeltaSubdoc {
  return {
    totalMatches: 1,
    wins: participant.outcome === 'WIN' ? 1 : 0,
    losses: participant.outcome === 'LOSS' ? 1 : 0,
    draws: participant.outcome === 'DRAW' ? 1 : 0,
    totalGatesCleared: sanitizeCount(participant.gatesCleared),
    totalQuestionsAttempted: sanitizeCount(participant.questionsAttempted),
    totalCorrectAnswers: sanitizeCount(participant.questionsCorrect),
  };
}

function buildParticipantSubdoc(
  summary: AuthoritativeParticipantSummary,
  winnerSlot: PlayerId | null,
): MatchParticipantSubdoc {
  const outcome = resolveParticipantOutcome(winnerSlot, summary.slot);
  const questionsCorrect = sanitizeCount(summary.questionsCorrect);
  const questionsAttempted = Math.max(
    questionsCorrect,
    sanitizeCount(summary.questionsAttempted),
  );
  const gatesCleared = sanitizeCount(summary.gatesCleared);
  const xpBreakdown = calculateMatchXp(questionsCorrect, outcome);

  return {
    userId: summary.userId,
    username: summary.username,
    slot: summary.slot,
    outcome,
    finishTimeSeconds: summary.finishTimeSeconds,
    gatesCleared,
    questionsAttempted,
    questionsCorrect,
    heartsRemaining: sanitizeCount(summary.heartsRemaining),
    xpAwarded: xpBreakdown.totalXp,
    xpBreakdown,
    xpCredited: false,
    xpCreditState: 'PENDING',
    xpCreditClaimedAt: null,
    questionOutcomes: summary.questionOutcomes.map((q) => ({
      checkpointIndex: q.checkpointIndex,
      puzzleId: q.puzzleId,
      category: q.category,
      topic: q.topic,
      difficulty: q.difficulty,
      question: q.question,
      ...(q.explanation ? { explanation: q.explanation } : {}),
      attempts: q.attempts,
      correct: q.correct,
      timedOutCount: q.timedOutCount,
    })),
  };
}

function buildUncreditedResult(
  matchId: string,
  participant: MatchParticipantSubdoc,
  userDoc: {
    readonly totalXp?: number;
    readonly stats?: Partial<UserStatsSubdoc>;
    readonly unlockedBadges?: readonly string[];
  } | null,
  alreadyCredited: boolean,
): ParticipantMatchProgressionResult {
  const totalXp = normalizeTotalXp(userDoc?.totalXp ?? 0);
  const levelProgress = getLevelProgress(totalXp);
  return {
    matchId,
    userId: participant.userId,
    slot: participant.slot,
    outcome: participant.outcome,
    xpBreakdown: {
      correctAnswerXp: participant.xpBreakdown.correctAnswerXp,
      completionXp: participant.xpBreakdown.completionXp,
      victoryBonusXp: participant.xpBreakdown.victoryBonusXp,
      totalXp: participant.xpBreakdown.totalXp,
    },
    previousTotalXp: totalXp,
    newTotalXp: totalXp,
    previousLevel: levelProgress.level,
    newLevel: levelProgress.level,
    leveledUp: false,
    levelProgress,
    newlyUnlockedBadges: [],
    unlockedBadges: [...(userDoc?.unlockedBadges ?? [])],
    stats: toProgressionStats(userDoc?.stats),
    credited: false,
    alreadyCredited,
  };
}

async function ensureMatchHistoryDocument(
  input: AuthoritativeOnlineMatchInput,
): Promise<{
  readonly doc: MatchHistoryDocument;
  readonly alreadyExisted: boolean;
}> {
  const p1Subdoc = buildParticipantSubdoc(input.participants[0], input.winnerSlot);
  const p2Subdoc = buildParticipantSubdoc(input.participants[1], input.winnerSlot);
  const winnerParticipant =
    input.winnerSlot === 'player1'
      ? p1Subdoc
      : input.winnerSlot === 'player2'
        ? p2Subdoc
        : null;

  const endReason: MatchHistoryDocument['endReason'] =
    input.finishReason === 'DISCONNECT_FORFEIT' ? 'FORFEIT' : 'FINISHED';

  try {
    const created = await MatchHistoryModel.create({
      matchId: input.matchId,
      roomId: input.roomId,
      mode: 'ONLINE_HUMAN',
      difficulty: input.difficulty,
      courseProfile: input.courseProfile,
      checkpointCount: Math.max(1, sanitizeCount(input.checkpointCount)),
      winnerUserId: winnerParticipant ? winnerParticipant.userId : null,
      winnerSlot: input.winnerSlot,
      finishReason: input.finishReason,
      endReason,
      durationSeconds: Math.max(0, input.durationSeconds),
      participants: [p1Subdoc, p2Subdoc],
      startedAt: input.startedAt,
      completedAt: input.completedAt,
    });
    return {
      doc: created.toObject(),
      alreadyExisted: false,
    };
  } catch (err) {
    if (!isDuplicateKeyError(err)) {
      throw err;
    }
    const existing = await MatchHistoryModel.findOne({ matchId: input.matchId }).lean();
    if (!existing) {
      throw err;
    }
    return {
      doc: existing,
      alreadyExisted: true,
    };
  }
}

async function ensureProgressionCreditDocument(
  matchId: string,
  participant: MatchParticipantSubdoc,
): Promise<ProgressionCreditDocument> {
  const xpBreakdown: XpBreakdown = participant.xpBreakdown ?? {
    correctAnswerXp: 0,
    completionXp: 0,
    victoryBonusXp: 0,
    totalXp: sanitizeCount(participant.xpAwarded),
  };

  try {
    const created = await ProgressionCreditModel.create({
      matchId,
      userId: participant.userId,
      slot: participant.slot,
      outcome: participant.outcome,
      xpBreakdown,
      statsDelta: buildStatsDelta(participant),
      status: participant.xpCredited ? 'CREDITED' : 'PENDING',
      credited: Boolean(participant.xpCredited),
      claimToken: null,
      claimedAt: null,
      creditedAt: participant.xpCredited ? new Date() : null,
    });
    return created.toObject();
  } catch (err) {
    if (!isDuplicateKeyError(err)) {
      throw err;
    }
    const existing = await ProgressionCreditModel.findOne({
      userId: participant.userId,
      matchId,
    }).lean();
    if (!existing) {
      throw err;
    }
    return existing;
  }
}

async function markParticipantMatchHistoryCredited(
  matchId: string,
  userId: string,
  slot: PlayerId,
): Promise<void> {
  await MatchHistoryModel.updateOne(
    {
      matchId,
      participants: {
        $elemMatch: { userId, slot, xpCredited: false },
      },
    },
    {
      $set: {
        'participants.$.xpCredited': true,
        'participants.$.xpCreditState': 'CREDITED',
      },
    },
  );
}

async function syncUserBadgesForLevel(
  userId: string,
  level: number,
  currentBadges: readonly string[],
): Promise<string[]> {
  const expectedBadges = getBadgeKeysForLevel(level);
  const existingSet = new Set(currentBadges);
  const missingBadges = expectedBadges.filter((key) => !existingSet.has(key));
  const result = [...currentBadges];

  if (missingBadges.length > 0) {
    await UserModel.updateOne(
      { userId },
      { $addToSet: { unlockedBadges: { $each: missingBadges } } },
    );
    for (const key of missingBadges) {
      if (!existingSet.has(key)) {
        result.push(key);
      }
    }
  }
  return result;
}

async function finalizeLedgerAfterUserCredit(
  matchId: string,
  participant: MatchParticipantSubdoc,
  claimToken: string,
): Promise<boolean> {
  const finalized = await ProgressionCreditModel.findOneAndUpdate(
    {
      userId: participant.userId,
      matchId,
      credited: false,
      status: 'CLAIMED',
      claimToken,
    },
    {
      $set: {
        status: 'CREDITED',
        credited: true,
        claimToken: null,
        creditedAt: new Date(),
      },
    },
    { returnDocument: 'after' },
  ).lean();

  if (!finalized) {
    // Recovery path if another worker replaced claimToken before finalizing
    const recoveryFinalized = await ProgressionCreditModel.findOneAndUpdate(
      {
        userId: participant.userId,
        matchId,
        credited: false,
      },
      {
        $set: {
          status: 'CREDITED',
          credited: true,
          claimToken: null,
          creditedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    ).lean();
    if (!recoveryFinalized) {
      const check = await ProgressionCreditModel.findOne({
        userId: participant.userId,
        matchId,
      }).lean();
      if (!check?.credited) {
        return false;
      }
      if (!participant.xpCredited) {
        await markParticipantMatchHistoryCredited(matchId, participant.userId, participant.slot);
      }
      return false;
    }
  }

  await markParticipantMatchHistoryCredited(matchId, participant.userId, participant.slot);
  return true;
}

async function creditSingleParticipant(
  matchId: string,
  participant: MatchParticipantSubdoc,
  options: RecordOnlineMatchOptions,
): Promise<ParticipantMatchProgressionResult> {
  // Fast exit when MatchHistory is already finalized
  if (participant.xpCredited) {
    const existingCredit = await ProgressionCreditModel.findOne({
      userId: participant.userId,
      matchId,
    }).lean();
    if (!existingCredit) {
      await ensureProgressionCreditDocument(matchId, participant);
    }
    if (!existingCredit || existingCredit.credited) {
      const existingUser = await UserModel.findOne({ userId: participant.userId }).lean();
      return buildUncreditedResult(matchId, participant, existingUser, true);
    }
  }

  if (options.beforeCreditSlot) {
    await options.beforeCreditSlot(participant.slot, participant.userId);
  }

  const now = new Date();
  const staleClaimMs = Math.max(1000, options.staleClaimMs ?? DEFAULT_STALE_CLAIM_MS);
  const staleCutoff = new Date(now.getTime() - staleClaimMs);
  const claimToken = crypto.randomUUID();
  const xpBreakdown: XpBreakdown = participant.xpBreakdown ?? {
    correctAnswerXp: 0,
    completionXp: 0,
    victoryBonusXp: 0,
    totalXp: sanitizeCount(participant.xpAwarded),
  };
  const statsDelta = buildStatsDelta(participant);

  let claimedCredit: ProgressionCreditDocument | null = null;

  try {
    const created = await ProgressionCreditModel.create({
      matchId,
      userId: participant.userId,
      slot: participant.slot,
      outcome: participant.outcome,
      xpBreakdown,
      statsDelta,
      status: 'CLAIMED',
      credited: false,
      claimToken,
      claimedAt: now,
      creditedAt: null,
    });
    claimedCredit = created.toObject();
  } catch (err) {
    if (!isDuplicateKeyError(err)) {
      throw err;
    }
    claimedCredit = await ProgressionCreditModel.findOneAndUpdate(
      {
        userId: participant.userId,
        matchId,
        credited: false,
        $or: [
          { status: 'PENDING' },
          { status: 'CLAIMED', claimedAt: { $lt: staleCutoff } },
        ],
      },
      {
        $set: {
          status: 'CLAIMED',
          claimToken,
          claimedAt: now,
        },
      },
      { returnDocument: 'after' },
    ).lean();
  }

  if (!claimedCredit) {
    const existingCredit = await ProgressionCreditModel.findOne({
      userId: participant.userId,
      matchId,
    }).lean();
    if (existingCredit?.credited && !participant.xpCredited) {
      await markParticipantMatchHistoryCredited(matchId, participant.userId, participant.slot);
    }
    const existingUser = await UserModel.findOne({ userId: participant.userId }).lean();
    return buildUncreditedResult(
      matchId,
      participant,
      existingUser,
      Boolean(existingCredit?.credited),
    );
  }

  try {
    if (options.beforeUserIncrement) {
      await options.beforeUserIncrement(participant.slot, participant.userId);
    }

    const xpDelta = sanitizeCount(claimedCredit.xpBreakdown.totalXp);
    // Single-document atomic guard + XP/stats increment + permanent creditedMatchIds marker
    const updatedUser = await UserModel.findOneAndUpdate(
      {
        userId: participant.userId,
        creditedMatchIds: { $ne: matchId },
      },
      {
        $inc: {
          totalXp: xpDelta,
          'stats.totalMatches': claimedCredit.statsDelta.totalMatches,
          'stats.wins': claimedCredit.statsDelta.wins,
          'stats.losses': claimedCredit.statsDelta.losses,
          'stats.draws': claimedCredit.statsDelta.draws,
          'stats.totalGatesCleared': claimedCredit.statsDelta.totalGatesCleared,
          'stats.totalQuestionsAttempted': claimedCredit.statsDelta.totalQuestionsAttempted,
          'stats.totalCorrectAnswers': claimedCredit.statsDelta.totalCorrectAnswers,
        },
        $addToSet: {
          creditedMatchIds: matchId,
        },
        $push: {
          recentRewardedMatchIds: {
            $each: [matchId],
            $slice: -RECENT_MATCH_DIAGNOSTIC_LIMIT,
          },
        },
      },
      { returnDocument: 'after' },
    ).lean();

    if (!updatedUser) {
      const existingUser = await UserModel.findOne({ userId: participant.userId })
        .select('+creditedMatchIds')
        .lean();

      if (!existingUser) {
        await ProgressionCreditModel.updateOne(
          { userId: participant.userId, matchId, credited: false, claimToken },
          { $set: { status: 'PENDING', claimToken: null, claimedAt: null } },
        );
        return buildUncreditedResult(matchId, participant, null, false);
      }

      if (existingUser.creditedMatchIds?.includes(matchId)) {
        // Another worker (or earlier run) ALREADY atomically credited User for this matchId.
        // Safely finalize ledger only if still unfinalized; never overwrite completed credits.
        const currentProgress = getLevelProgress(existingUser.totalXp);
        const syncedBadges = await syncUserBadgesForLevel(
          participant.userId,
          currentProgress.level,
          existingUser.unlockedBadges ?? [],
        );
        await finalizeLedgerAfterUserCredit(matchId, participant, claimToken);
        return buildUncreditedResult(
          matchId,
          participant,
          { ...existingUser, unlockedBadges: syncedBadges },
          true,
        );
      }

      await ProgressionCreditModel.updateOne(
        { userId: participant.userId, matchId, credited: false, claimToken },
        { $set: { status: 'PENDING', claimToken: null, claimedAt: null } },
      );
      return buildUncreditedResult(matchId, participant, existingUser, false);
    }

    const newTotalXp = normalizeTotalXp(updatedUser.totalXp);
    const previousTotalXp = Math.max(0, newTotalXp - xpDelta);
    const previousProgress = getLevelProgress(previousTotalXp);
    const levelProgress = getLevelProgress(newTotalXp);
    const newlyUnlockedBadges = getUnlockedLevelRewards(
      previousProgress.level,
      levelProgress.level,
    );
    const finalUnlockedBadges = await syncUserBadgesForLevel(
      participant.userId,
      levelProgress.level,
      updatedUser.unlockedBadges ?? [],
    );

    if (options.afterUserIncrementBeforeFinalize) {
      await options.afterUserIncrementBeforeFinalize(participant.slot, participant.userId);
    }

    await finalizeLedgerAfterUserCredit(matchId, participant, claimToken);

    return {
      matchId,
      userId: participant.userId,
      slot: participant.slot,
      outcome: participant.outcome,
      xpBreakdown: {
        correctAnswerXp: claimedCredit.xpBreakdown.correctAnswerXp,
        completionXp: claimedCredit.xpBreakdown.completionXp,
        victoryBonusXp: claimedCredit.xpBreakdown.victoryBonusXp,
        totalXp: claimedCredit.xpBreakdown.totalXp,
      },
      previousTotalXp,
      newTotalXp,
      previousLevel: previousProgress.level,
      newLevel: levelProgress.level,
      leveledUp: levelProgress.level > previousProgress.level,
      levelProgress,
      newlyUnlockedBadges,
      unlockedBadges: finalUnlockedBadges,
      stats: toProgressionStats(updatedUser.stats),
      credited: true,
      alreadyCredited: false,
    };
  } catch (err) {
    // Fenced rollback: only release if WE still own claimToken and it has not been credited
    await ProgressionCreditModel.updateOne(
      {
        userId: participant.userId,
        matchId,
        credited: false,
        status: 'CLAIMED',
        claimToken,
      },
      {
        $set: {
          status: 'PENDING',
          claimToken: null,
          claimedAt: null,
        },
      },
    ).catch(() => undefined);

    await MatchHistoryModel.updateOne(
      {
        matchId,
        participants: {
          $elemMatch: { userId: participant.userId, slot: participant.slot, xpCredited: false },
        },
      },
      {
        $set: {
          'participants.$.xpCreditState': 'PENDING',
          'participants.$.xpCreditClaimedAt': null,
        },
      },
    ).catch(() => undefined);
    throw err;
  }
}

/**
 * Authoritatively persists a completed Online 1v1 match into MongoDB and awards
 * each participant's XP, lifetime stats, and level badges at most once.
 */
export async function recordOnlineMatch(
  input: AuthoritativeOnlineMatchInput,
  options: RecordOnlineMatchOptions = {},
): Promise<RecordOnlineMatchResult> {
  if (!input.matchId || !input.matchId.trim()) {
    throw new Error('Cannot record online match without a valid matchId.');
  }

  const { doc, alreadyExisted } = await ensureMatchHistoryDocument(input);
  const bySlot: Partial<Record<PlayerId, ParticipantMatchProgressionResult>> = {};

  if (
    !options.beforeCreditSlot &&
    !options.beforeUserIncrement &&
    !options.afterUserIncrementBeforeFinalize
  ) {
    const results = await Promise.all(
      doc.participants.map((participant) =>
        creditSingleParticipant(doc.matchId, participant, options),
      ),
    );
    doc.participants.forEach((participant, idx) => {
      bySlot[participant.slot] = results[idx];
    });
  } else {
    for (const participant of doc.participants) {
      bySlot[participant.slot] = await creditSingleParticipant(
        doc.matchId,
        participant,
        options,
      );
    }
  }

  const p1 = bySlot.player1;
  const p2 = bySlot.player2;
  if (!p1 || !p2) {
    throw new Error(`MatchHistory "${doc.matchId}" is missing participant slots.`);
  }

  return {
    matchId: doc.matchId,
    persisted: true,
    alreadyRecorded: alreadyExisted && p1.alreadyCredited && p2.alreadyCredited,
    participants: {
      player1: p1,
      player2: p2,
    },
  };
}

/**
 * Durably discovers and recovers any unfinished match credits after a crash/restart.
 * Safe to invoke multiple times or concurrently across recovery workers.
 */
export async function recoverPendingProgressionCredits(
  options: RecoverPendingCreditsOptions = {},
): Promise<RecoverPendingCreditsSummary> {
  const limit = Math.max(1, Math.min(200, options.limit ?? 50));
  const staleClaimMs = Math.max(1000, options.staleClaimMs ?? DEFAULT_STALE_CLAIM_MS);
  const staleCutoff = new Date(Date.now() - staleClaimMs);

  const [pendingMatches, pendingCredits] = await Promise.all([
    MatchHistoryModel.find({ 'participants.xpCredited': false })
      .sort({ completedAt: 1 })
      .limit(limit)
      .lean(),
    ProgressionCreditModel.find({
      credited: false,
      $or: [
        { status: 'PENDING' },
        { status: 'CLAIMED', claimedAt: { $lt: staleCutoff } },
      ],
    })
      .sort({ createdAt: 1 })
      .limit(limit)
      .lean(),
  ]);

  const matchIdsToRecover = new Set<string>();
  for (const m of pendingMatches) {
    matchIdsToRecover.add(m.matchId);
  }
  for (const c of pendingCredits) {
    matchIdsToRecover.add(c.matchId);
  }

  let scannedMatches = 0;
  let finalizedMatches = 0;
  let recoveredParticipants = 0;

  for (const matchId of matchIdsToRecover) {
    scannedMatches += 1;
    const matchDoc = await MatchHistoryModel.findOne({ matchId }).lean();
    if (!matchDoc) {
      continue;
    }

    let matchRecoveredAll = true;
    for (const participant of matchDoc.participants) {
      if (participant.xpCredited) {
        continue;
      }
      const res = await creditSingleParticipant(matchId, participant, {
        staleClaimMs,
      });
      if (res.credited || res.alreadyCredited) {
        recoveredParticipants += 1;
      } else {
        matchRecoveredAll = false;
      }
    }

    if (matchRecoveredAll) {
      finalizedMatches += 1;
    }
  }

  return {
    scannedMatches,
    finalizedMatches,
    recoveredParticipants,
  };
}

/**
 * Loads the authenticated user's authoritative Online 1v1 progression:
 * total XP, level progress, lifetime stats, badges, recent match history (max 100),
 * and topic/category/difficulty learning analytics.
 */
export async function getUserProgression(userId: string): Promise<UserProgressionResponse> {
  // A history row is created before either credit. Only expose this user's
  // finalized rewards, then read totals so they include every visible award.
  const historyDocs = await MatchHistoryModel.find({
    participants: { $elemMatch: { userId, xpCredited: true } },
  })
    .sort({ completedAt: -1, matchId: -1 })
    .limit(MAX_MATCH_HISTORY_RECORDS)
    .lean();

  const userDoc = await UserModel.findOne({ userId }).lean();
  if (!userDoc) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found.');
  }

  const history: OnlineMatchHistoryEntry[] = [];
  let learning = createEmptyLearningAnalytics();

  for (const doc of historyDocs) {
    const mine = doc.participants.find((p) => p.userId === userId);
    if (!mine) continue;
    const opp = doc.participants.find((p) => p.userId !== userId) ?? null;

    const cleanOutcomes: MatchQuestionOutcome[] = (mine.questionOutcomes ?? []).map((q) => ({
      checkpointIndex: q.checkpointIndex,
      puzzleId: q.puzzleId,
      category: q.category,
      topic: q.topic,
      difficulty: q.difficulty,
      question: q.question,
      ...(q.explanation ? { explanation: q.explanation } : {}),
      attempts: q.attempts,
      correct: q.correct,
      timedOutCount: q.timedOutCount,
    }));

    const xpBreakdown = mine.xpBreakdown
      ? {
          correctAnswerXp: mine.xpBreakdown.correctAnswerXp,
          completionXp: mine.xpBreakdown.completionXp,
          victoryBonusXp: mine.xpBreakdown.victoryBonusXp,
          totalXp: mine.xpBreakdown.totalXp,
        }
      : calculateMatchXp(mine.questionsCorrect, mine.outcome ?? 'LOSS');

    const hasTrackedOutcomes = cleanOutcomes.length > 0;
    if (hasTrackedOutcomes) {
      learning = updateLearningAnalytics(learning, cleanOutcomes);
    } else {
      learning = updateLearningAnalytics(learning, undefined);
    }

    history.push({
      matchId: doc.matchId,
      startedAt: doc.startedAt.toISOString(),
      completedAt: doc.completedAt.toISOString(),
      mode: 'ONLINE_HUMAN',
      difficulty: doc.difficulty,
      courseProfile: doc.courseProfile ?? 'full',
      finishReason: doc.finishReason ?? 'RACE_FINISH',
      result: mine.outcome,
      completionTimeSeconds: mine.finishTimeSeconds ?? null,
      durationSeconds: doc.durationSeconds ?? 0,
      gatesCleared: mine.gatesCleared,
      checkpointCount: doc.checkpointCount ?? 5,
      questionsAttempted: mine.questionsAttempted,
      correctAnswers: mine.questionsCorrect,
      heartsRemaining: mine.heartsRemaining ?? 0,
      xpAwarded: mine.xpAwarded,
      xpBreakdown,
      opponent: opp
        ? {
            userId: opp.userId,
            username: opp.username || 'Opponent',
            outcome: opp.outcome,
          }
        : null,
      questionOutcomes: cleanOutcomes,
    });
  }

  const stats = toProgressionStats(userDoc.stats);
  const extraMatchesBeyondCap = Math.max(0, stats.totalMatches - history.length);
  if (extraMatchesBeyondCap > 0) {
    learning = {
      ...learning,
      legacyUnclassifiedMatches: learning.legacyUnclassifiedMatches + extraMatchesBeyondCap,
    };
  }

  const totalXp = normalizeTotalXp(userDoc.totalXp);
  const levelProgress = getLevelProgress(totalXp);

  return {
    user: toPublicUserProfile(userDoc),
    levelProgress,
    stats,
    unlockedBadges: [...(userDoc.unlockedBadges ?? [])],
    history,
    learning,
  };
}
