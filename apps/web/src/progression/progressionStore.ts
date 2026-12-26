import { useSyncExternalStore } from 'react';
import type { MatchUiSnapshot } from '../bridge/matchStore';
import { CHECKPOINT_CATEGORY_ORDER } from '@dsa-arena/shared';
import type { Difficulty, PlayerId, PuzzleCategory } from '@dsa-arena/shared';
import { getBrowserStorage } from '../profile/playerProfile';
import type { StorageLike } from '../profile/playerProfile';
import {
  computeAccuracyPercent,
  createEmptyLearningAnalytics,
  deriveLearningAnalyticsFromHistory,
} from './learningAnalytics';
import {
  createEmptyProgressionStats,
  createInitialProgressionState,
  isNonNegativeInteger,
  isValidTimestamp,
  processCompletedMatch,
} from './progression';
import type {
  CompletedMatchInput,
  LearningAnalyticsState,
  LearningDimensionStats,
  LevelCurveConfig,
  LevelProgress,
  MatchHistoryRecord,
  MatchOutcome,
  MatchQuestionOutcome,
  ProcessMatchResult,
  ProgressionState,
  ProgressionStats,
  XpBreakdown,
  XpRewardRules,
} from './progressionTypes';
import {
  DEFAULT_LEVEL_CURVE_CONFIG,
  DEFAULT_XP_REWARD_RULES,
  MAX_MATCH_HISTORY_RECORDS,
  getLevelProgress,
  isEligibleGameMode,
  normalizeTotalXp,
} from './xpRules';

export const PROGRESSION_STORAGE_KEY = 'dsa-arena.progression.v1';
export const PROGRESSION_SCHEMA_VERSION = 1;

interface StoredProgressionPayload {
  readonly version: typeof PROGRESSION_SCHEMA_VERSION;
  readonly totalXp: number;
  readonly rewardedMatchIds: readonly string[];
  readonly history: readonly MatchHistoryRecord[];
  readonly stats: ProgressionStats;
  readonly learning?: LearningAnalyticsState;
}

export interface ProgressionPersistenceStatus {
  /** True when the latest write succeeded in storage, or no write has failed yet. */
  readonly persisted: boolean;
  /** True when running on in-memory fallback because storage read or write failed. */
  readonly storageUnavailable: boolean;
  readonly lastError: string | null;
}

export interface RecordMatchResult extends ProcessMatchResult {
  /** True if the updated progression was persisted to storage; false if session-only or unrewarded. */
  readonly persisted: boolean;
  readonly persistenceError: string | null;
}

export interface ProgressionSnapshot {
  readonly state: ProgressionState;
  readonly levelProgress: LevelProgress;
  readonly persistence: ProgressionPersistenceStatus;
}

export interface ProgressionStoreOptions {
  readonly storage?: StorageLike | null;
  readonly rules?: XpRewardRules;
  readonly curve?: LevelCurveConfig;
  readonly maxHistoryRecords?: number;
}

const VALID_CATEGORIES = new Set<PuzzleCategory>(CHECKPOINT_CATEGORY_ORDER);

function isValidCategory(value: unknown): value is PuzzleCategory {
  return typeof value === 'string' && VALID_CATEGORIES.has(value as PuzzleCategory);
}

function isValidDifficulty(value: unknown): value is Difficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

function isValidOutcome(value: unknown): value is MatchOutcome {
  return value === 'WIN' || value === 'LOSS' || value === 'DRAW';
}

function parseQuestionOutcomes(raw: unknown): readonly MatchQuestionOutcome[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }

  const parsed: MatchQuestionOutcome[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      return undefined;
    }
    const obj = item as Partial<Record<keyof MatchQuestionOutcome, unknown>>;
    if (
      typeof obj.checkpointIndex !== 'number' ||
      !isNonNegativeInteger(obj.checkpointIndex) ||
      typeof obj.puzzleId !== 'string' ||
      !obj.puzzleId.trim() ||
      !isValidCategory(obj.category) ||
      typeof obj.topic !== 'string' ||
      !obj.topic.trim() ||
      !isValidDifficulty(obj.difficulty) ||
      typeof obj.question !== 'string' ||
      typeof obj.attempts !== 'number' ||
      !isNonNegativeInteger(obj.attempts) ||
      typeof obj.correct !== 'boolean' ||
      typeof obj.timedOutCount !== 'number' ||
      !isNonNegativeInteger(obj.timedOutCount) ||
      (obj.correct && obj.attempts <= 0)
    ) {
      return undefined;
    }

    parsed.push({
      checkpointIndex: obj.checkpointIndex,
      puzzleId: obj.puzzleId.trim(),
      category: obj.category,
      topic: obj.topic.trim(),
      difficulty: obj.difficulty,
      question: obj.question,
      ...(typeof obj.explanation === 'string' && obj.explanation.trim()
        ? { explanation: obj.explanation }
        : {}),
      attempts: obj.attempts,
      correct: obj.correct,
      timedOutCount: obj.timedOutCount,
    });
  }

  return parsed;
}

function parseDimensionBucket(raw: unknown): LearningDimensionStats | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Partial<Record<keyof LearningDimensionStats, unknown>>;
  if (
    typeof obj.attempted !== 'number' ||
    !isNonNegativeInteger(obj.attempted) ||
    typeof obj.correct !== 'number' ||
    !isNonNegativeInteger(obj.correct) ||
    obj.correct > obj.attempted
  ) {
    return null;
  }
  return {
    attempted: obj.attempted,
    correct: obj.correct,
    accuracyPercent: computeAccuracyPercent(obj.correct, obj.attempted),
  };
}

function parseLearningAnalytics(
  raw: unknown,
  totalMatches: number,
): LearningAnalyticsState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Partial<Record<keyof LearningAnalyticsState, unknown>>;
  if (
    typeof obj.trackedMatches !== 'number' ||
    !isNonNegativeInteger(obj.trackedMatches) ||
    typeof obj.legacyUnclassifiedMatches !== 'number' ||
    !isNonNegativeInteger(obj.legacyUnclassifiedMatches)
  ) {
    return null;
  }

  if (obj.trackedMatches + obj.legacyUnclassifiedMatches > totalMatches) {
    return null;
  }

  const byTopic: Record<string, LearningDimensionStats> = {};
  if (obj.byTopic && typeof obj.byTopic === 'object' && !Array.isArray(obj.byTopic)) {
    for (const [key, value] of Object.entries(obj.byTopic)) {
      const trimmed = key.trim();
      const bucket = parseDimensionBucket(value);
      if (trimmed && bucket) {
        byTopic[trimmed] = bucket;
      }
    }
  }

  const byCategory: Partial<Record<PuzzleCategory, LearningDimensionStats>> = {};
  if (
    obj.byCategory &&
    typeof obj.byCategory === 'object' &&
    !Array.isArray(obj.byCategory)
  ) {
    for (const [key, value] of Object.entries(obj.byCategory)) {
      if (isValidCategory(key)) {
        const bucket = parseDimensionBucket(value);
        if (bucket) {
          byCategory[key] = bucket;
        }
      }
    }
  }

  const byDifficulty: Partial<Record<Difficulty, LearningDimensionStats>> = {};
  if (
    obj.byDifficulty &&
    typeof obj.byDifficulty === 'object' &&
    !Array.isArray(obj.byDifficulty)
  ) {
    for (const [key, value] of Object.entries(obj.byDifficulty)) {
      if (isValidDifficulty(key)) {
        const bucket = parseDimensionBucket(value);
        if (bucket) {
          byDifficulty[key] = bucket;
        }
      }
    }
  }

  return {
    trackedMatches: obj.trackedMatches,
    legacyUnclassifiedMatches: obj.legacyUnclassifiedMatches,
    byTopic,
    byCategory,
    byDifficulty,
  };
}

function parseXpBreakdown(raw: unknown): XpBreakdown | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Partial<Record<keyof XpBreakdown, unknown>>;
  if (
    typeof obj.correctAnswerXp !== 'number' ||
    !isNonNegativeInteger(obj.correctAnswerXp) ||
    typeof obj.completionXp !== 'number' ||
    !isNonNegativeInteger(obj.completionXp) ||
    typeof obj.victoryBonusXp !== 'number' ||
    !isNonNegativeInteger(obj.victoryBonusXp) ||
    typeof obj.totalXp !== 'number' ||
    !isNonNegativeInteger(obj.totalXp)
  ) {
    return null;
  }
  if (
    obj.correctAnswerXp + obj.completionXp + obj.victoryBonusXp !==
    obj.totalXp
  ) {
    return null;
  }
  return {
    correctAnswerXp: obj.correctAnswerXp,
    completionXp: obj.completionXp,
    victoryBonusXp: obj.victoryBonusXp,
    totalXp: obj.totalXp,
  };
}

function parseHistoryRecord(raw: unknown): MatchHistoryRecord | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Partial<Record<keyof MatchHistoryRecord, unknown>>;
  if (typeof obj.matchId !== 'string' || !obj.matchId.trim()) {
    return null;
  }
  if (typeof obj.completedAt !== 'string' || !isValidTimestamp(obj.completedAt)) {
    return null;
  }
  if (typeof obj.mode !== 'string' || !isEligibleGameMode(obj.mode)) {
    return null;
  }
  if (!isValidDifficulty(obj.difficulty) || !isValidOutcome(obj.result)) {
    return null;
  }
  if (
    obj.completionTimeSeconds !== null &&
    (typeof obj.completionTimeSeconds !== 'number' ||
      !Number.isFinite(obj.completionTimeSeconds) ||
      obj.completionTimeSeconds < 0)
  ) {
    return null;
  }
  if (
    typeof obj.gatesCleared !== 'number' ||
    !isNonNegativeInteger(obj.gatesCleared) ||
    typeof obj.checkpointCount !== 'number' ||
    !isNonNegativeInteger(obj.checkpointCount) ||
    typeof obj.questionsAttempted !== 'number' ||
    !isNonNegativeInteger(obj.questionsAttempted) ||
    typeof obj.correctAnswers !== 'number' ||
    !isNonNegativeInteger(obj.correctAnswers) ||
    obj.gatesCleared > obj.checkpointCount ||
    obj.correctAnswers > obj.questionsAttempted
  ) {
    return null;
  }
  const xpBreakdown = parseXpBreakdown(obj.xpBreakdown);
  if (
    !xpBreakdown ||
    typeof obj.xpAwarded !== 'number' ||
    obj.xpAwarded !== xpBreakdown.totalXp
  ) {
    return null;
  }

  const questionOutcomes = parseQuestionOutcomes(obj.questionOutcomes);

  return {
    matchId: obj.matchId.trim(),
    completedAt: obj.completedAt,
    mode: obj.mode,
    difficulty: obj.difficulty,
    result: obj.result,
    completionTimeSeconds: obj.completionTimeSeconds,
    gatesCleared: obj.gatesCleared,
    checkpointCount: obj.checkpointCount,
    questionsAttempted: obj.questionsAttempted,
    correctAnswers: obj.correctAnswers,
    xpAwarded: obj.xpAwarded,
    xpBreakdown,
    ...(questionOutcomes ? { questionOutcomes } : {}),
  };
}

function parseStats(raw: unknown): ProgressionStats | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Partial<Record<keyof ProgressionStats, unknown>>;
  // Backward-compatible v1 migration: older saved v1 stats lack `draws`, default to 0 if wins + losses === totalMatches
  const draws = obj.draws === undefined ? 0 : obj.draws;
  if (
    typeof obj.totalMatches !== 'number' ||
    !isNonNegativeInteger(obj.totalMatches) ||
    typeof obj.wins !== 'number' ||
    !isNonNegativeInteger(obj.wins) ||
    typeof obj.losses !== 'number' ||
    !isNonNegativeInteger(obj.losses) ||
    typeof draws !== 'number' ||
    !isNonNegativeInteger(draws) ||
    obj.wins + obj.losses + draws !== obj.totalMatches ||
    typeof obj.totalGatesCleared !== 'number' ||
    !isNonNegativeInteger(obj.totalGatesCleared) ||
    typeof obj.totalQuestionsAttempted !== 'number' ||
    !isNonNegativeInteger(obj.totalQuestionsAttempted) ||
    typeof obj.totalCorrectAnswers !== 'number' ||
    !isNonNegativeInteger(obj.totalCorrectAnswers) ||
    obj.totalCorrectAnswers > obj.totalQuestionsAttempted
  ) {
    return null;
  }

  return {
    totalMatches: obj.totalMatches,
    wins: obj.wins,
    losses: obj.losses,
    draws,
    totalGatesCleared: obj.totalGatesCleared,
    totalQuestionsAttempted: obj.totalQuestionsAttempted,
    totalCorrectAnswers: obj.totalCorrectAnswers,
    accuracyPercent:
      obj.totalQuestionsAttempted > 0
        ? Math.round((obj.totalCorrectAnswers / obj.totalQuestionsAttempted) * 100)
        : null,
  };
}

function deriveStatsFromHistory(
  history: readonly MatchHistoryRecord[],
): ProgressionStats {
  if (history.length === 0) {
    return createEmptyProgressionStats();
  }
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let totalGatesCleared = 0;
  let totalQuestionsAttempted = 0;
  let totalCorrectAnswers = 0;

  for (const rec of history) {
    if (rec.result === 'WIN') wins += 1;
    else if (rec.result === 'DRAW') draws += 1;
    else losses += 1;
    totalGatesCleared += rec.gatesCleared;
    totalQuestionsAttempted += rec.questionsAttempted;
    totalCorrectAnswers += rec.correctAnswers;
  }

  return {
    totalMatches: history.length,
    wins,
    losses,
    draws,
    totalGatesCleared,
    totalQuestionsAttempted,
    totalCorrectAnswers,
    accuracyPercent:
      totalQuestionsAttempted > 0
        ? Math.round((totalCorrectAnswers / totalQuestionsAttempted) * 100)
        : null,
  };
}

/**
 * Strictly parses and validates stored progression JSON.
 * Validates the v1 schema version so incompatible future/unknown payloads are
 * never misinterpreted, while recovering valid v1 fields (totalXp, lifetime stats,
 * rewardedMatchIds, and history) whenever partial corruption occurs.
 */
export function parseStoredProgression(
  rawJson: string | null,
  maxHistoryRecords: number = MAX_MATCH_HISTORY_RECORDS,
): ProgressionState {
  if (!rawJson) {
    return createInitialProgressionState();
  }
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createInitialProgressionState();
    }
    const obj = parsed as Partial<Record<keyof StoredProgressionPayload, unknown>>;
    if (obj.version !== PROGRESSION_SCHEMA_VERSION) {
      return createInitialProgressionState();
    }

    const seenIds = new Set<string>();
    const rewardedMatchIds: string[] = [];
    if (Array.isArray(obj.rewardedMatchIds)) {
      for (const id of obj.rewardedMatchIds) {
        if (typeof id === 'string') {
          const trimmed = id.trim();
          if (trimmed && !seenIds.has(trimmed)) {
            seenIds.add(trimmed);
            rewardedMatchIds.push(trimmed);
          }
        }
      }
    }

    const history: MatchHistoryRecord[] = [];
    const seenHistoryIds = new Set<string>();
    if (Array.isArray(obj.history)) {
      for (const item of obj.history) {
        const record = parseHistoryRecord(item);
        if (record && !seenHistoryIds.has(record.matchId)) {
          seenHistoryIds.add(record.matchId);
          history.push(record);
          if (!seenIds.has(record.matchId)) {
            seenIds.add(record.matchId);
            rewardedMatchIds.push(record.matchId);
          }
        }
      }
    }

    history.sort((a, b) => {
      const timeDiff = Date.parse(b.completedAt) - Date.parse(a.completedAt);
      if (timeDiff !== 0) {
        return timeDiff;
      }
      return b.matchId.localeCompare(a.matchId);
    });

    const recoveredXpFromHistory = history.reduce(
      (sum, record) => sum + record.xpAwarded,
      0,
    );
    const rawTotalXp = obj.totalXp;
    const totalXp =
      typeof rawTotalXp === 'number' &&
      Number.isFinite(rawTotalXp) &&
      rawTotalXp >= 0
        ? Math.max(normalizeTotalXp(rawTotalXp), recoveredXpFromHistory)
        : recoveredXpFromHistory;

    const parsedStats = parseStats(obj.stats);
    // Derive fallback lifetime stats from ALL valid parsed history records before applying the history cap.
    const stats =
      parsedStats && parsedStats.totalMatches >= history.length
        ? parsedStats
        : deriveStatsFromHistory(history);

    // Recover learning analytics without ever fabricating topic stats for legacy records.
    const parsedLearning = parseLearningAnalytics(obj.learning, stats.totalMatches);
    const learning =
      parsedLearning ??
      (history.length === 0 && stats.totalMatches === 0
        ? createEmptyLearningAnalytics()
        : deriveLearningAnalyticsFromHistory(history, stats.totalMatches));

    const cappedHistory = history.slice(0, Math.max(0, Math.floor(maxHistoryRecords)));

    return {
      totalXp,
      rewardedMatchIds,
      history: cappedHistory,
      stats,
      learning,
    };
  } catch {
    return createInitialProgressionState();
  }
}

export function loadProgressionState(
  storage: StorageLike | null = getBrowserStorage(),
  maxHistoryRecords: number = MAX_MATCH_HISTORY_RECORDS,
): { readonly state: ProgressionState; readonly error: string | null } {
  if (!storage) {
    return {
      state: createInitialProgressionState(),
      error: 'Browser storage is unavailable; progression is session-only.',
    };
  }
  try {
    return {
      state: parseStoredProgression(
        storage.getItem(PROGRESSION_STORAGE_KEY),
        maxHistoryRecords,
      ),
      error: null,
    };
  } catch (err) {
    return {
      state: createInitialProgressionState(),
      error: err instanceof Error ? err.message : 'Failed to read progression storage.',
    };
  }
}

export function saveProgressionState(
  state: ProgressionState,
  storage: StorageLike | null = getBrowserStorage(),
): { readonly persisted: boolean; readonly error: string | null } {
  if (!storage) {
    return {
      persisted: false,
      error: 'Browser storage is unavailable; progression is session-only.',
    };
  }
  try {
    const payload: StoredProgressionPayload = {
      version: 1,
      totalXp: state.totalXp,
      rewardedMatchIds: state.rewardedMatchIds,
      history: state.history,
      stats: state.stats,
      learning: state.learning,
    };
    storage.setItem(PROGRESSION_STORAGE_KEY, JSON.stringify(payload));
    return { persisted: true, error: null };
  } catch (err) {
    return {
      persisted: false,
      error: err instanceof Error ? err.message : 'Failed to write progression storage.',
    };
  }
}

/**
 * Maps a `MatchUiSnapshot` into a `CompletedMatchInput` using the match's ORIGINAL
 * start metadata (`initialPlayer2Mode`, `initialDifficulty`) and genuine checkpoint state.
 *
 * Engine guarantee (src/engine/commands.ts:100-118):
 * - A checkpoint transitions to `UNLOCKED` exclusively upon a correct answer submission.
 * - `attempts` increments monotonically on every accepted submission (wrong or correct)
 *   and is never reset by timeout policies or respawns.
 */
export function buildCompletedMatchInput(
  snapshot: MatchUiSnapshot,
  localPlayerId: PlayerId = 'player1',
  fallbackCompletedAt: string = new Date().toISOString(),
): CompletedMatchInput {
  const player = snapshot.players[localPlayerId];
  const gatesCleared = player.checkpoints.filter(
    (cp) => cp.status === 'UNLOCKED',
  ).length;
  const questionsAttempted = player.checkpoints.reduce(
    (sum, cp) => sum + cp.attempts,
    0,
  );

  const puzzleMetaByIndex = new Map(
    snapshot.checkpointPuzzles.map((meta) => [meta.checkpointIndex, meta]),
  );
  const hasFullPuzzleMeta =
    snapshot.checkpointPuzzles.length === player.checkpoints.length &&
    player.checkpoints.every((cp) => puzzleMetaByIndex.has(cp.checkpointIndex));

  const questionOutcomes: readonly MatchQuestionOutcome[] | undefined = hasFullPuzzleMeta
    ? player.checkpoints.map((cp) => {
        const meta = puzzleMetaByIndex.get(cp.checkpointIndex)!;
        const explanation = meta.explanation ?? cp.feedback.explanation;
        return {
          checkpointIndex: cp.checkpointIndex,
          puzzleId: meta.id,
          category: meta.category,
          topic: meta.topic,
          difficulty: meta.difficulty,
          question: meta.question,
          ...(explanation ? { explanation } : {}),
          attempts: cp.attempts,
          correct: cp.status === 'UNLOCKED',
          timedOutCount: cp.timedOutCount,
        };
      })
    : undefined;

  return {
    matchId: snapshot.matchId,
    completedAt: snapshot.completedAt ?? fallbackCompletedAt,
    matchStatus: snapshot.status,
    finishReason: snapshot.finishReason,
    winnerId: snapshot.winnerId,
    localPlayerId,
    mode: snapshot.initialPlayer2Mode,
    difficulty: snapshot.initialDifficulty,
    completionTimeSeconds: player.finishTimeSeconds,
    checkpointCount: snapshot.checkpointCount,
    gatesCleared,
    questionsAttempted,
    correctAnswers: gatesCleared,
    ...(questionOutcomes ? { questionOutcomes } : {}),
  };
}

export type ProgressionStoreListener = (snapshot: ProgressionSnapshot) => void;

export interface ProgressionStore {
  getSnapshot(): ProgressionSnapshot;
  getState(): ProgressionState;
  getLevelProgress(): LevelProgress;
  subscribe(listener: ProgressionStoreListener): () => void;
  recordMatchResult(input: CompletedMatchInput): RecordMatchResult;
  recordMatchSnapshot(
    snapshot: MatchUiSnapshot,
    localPlayerId?: PlayerId,
  ): RecordMatchResult;
  reload(): ProgressionSnapshot;
}

export function createProgressionStore(
  options: ProgressionStoreOptions = {},
): ProgressionStore {
  const rules = options.rules ?? DEFAULT_XP_REWARD_RULES;
  const curve = options.curve ?? DEFAULT_LEVEL_CURVE_CONFIG;
  const maxHistoryRecords = options.maxHistoryRecords ?? MAX_MATCH_HISTORY_RECORDS;
  const resolveStorage = () =>
    options.storage === undefined ? getBrowserStorage() : options.storage;

  const initialLoad = loadProgressionState(resolveStorage(), maxHistoryRecords);
  let state: ProgressionState = initialLoad.state;
  let persistence: ProgressionPersistenceStatus = {
    persisted: initialLoad.error === null,
    storageUnavailable: initialLoad.error !== null,
    lastError: initialLoad.error,
  };
  let cachedSnapshot: ProgressionSnapshot = {
    state,
    levelProgress: getLevelProgress(state.totalXp, curve),
    persistence,
  };

  const listeners = new Set<ProgressionStoreListener>();

  function emit(): void {
    cachedSnapshot = {
      state,
      levelProgress: getLevelProgress(state.totalXp, curve),
      persistence,
    };
    for (const listener of [...listeners]) {
      listener(cachedSnapshot);
    }
  }

  function recordMatchResult(input: CompletedMatchInput): RecordMatchResult {
    const result = processCompletedMatch(
      state,
      input,
      rules,
      curve,
      maxHistoryRecords,
    );

    if (!result.rewarded) {
      return {
        ...result,
        persisted: false,
        persistenceError: null,
      };
    }

    state = result.state;
    const write = saveProgressionState(state, resolveStorage());
    persistence = {
      persisted: write.persisted,
      storageUnavailable: !write.persisted,
      lastError: write.error,
    };
    emit();

    return {
      ...result,
      persisted: write.persisted,
      persistenceError: write.error,
    };
  }

  function recordMatchSnapshot(
    snapshot: MatchUiSnapshot,
    localPlayerId: PlayerId = 'player1',
  ): RecordMatchResult {
    if (snapshot.status !== 'FINISHED') {
      const level = getLevelProgress(state.totalXp, curve).level;
      return {
        state,
        rewarded: false,
        reason: 'MATCH_INCOMPLETE',
        previousLevel: level,
        newLevel: level,
        leveledUp: false,
        pendingLevelRewards: [],
        persisted: false,
        persistenceError: null,
      };
    }
    return recordMatchResult(buildCompletedMatchInput(snapshot, localPlayerId));
  }

  function reload(): ProgressionSnapshot {
    const reloaded = loadProgressionState(resolveStorage(), maxHistoryRecords);
    state = reloaded.state;
    persistence = {
      persisted: reloaded.error === null,
      storageUnavailable: reloaded.error !== null,
      lastError: reloaded.error,
    };
    emit();
    return cachedSnapshot;
  }

  return {
    getSnapshot: () => cachedSnapshot,
    getState: () => state,
    getLevelProgress: () => cachedSnapshot.levelProgress,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    recordMatchResult,
    recordMatchSnapshot,
    reload,
  };
}

export const progressionStore: ProgressionStore = createProgressionStore();

export function useProgressionSnapshot(): ProgressionSnapshot {
  return useSyncExternalStore(
    progressionStore.subscribe,
    progressionStore.getSnapshot,
    progressionStore.getSnapshot,
  );
}
