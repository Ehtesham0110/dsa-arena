import type { Difficulty, PuzzleCategory } from '@dsa-arena/shared';
import type {
  LearningAnalyticsState,
  LearningDimensionStats,
  MatchHistoryRecord,
  MatchLearningSummary,
  MatchQuestionOutcome,
  StruggledTopicInsight,
} from './progressionTypes';

export interface TopicAccuracyEntry {
  readonly topic: string;
  readonly attempted: number;
  readonly correct: number;
  readonly accuracyPercent: number | null;
}

export function computeAccuracyPercent(
  correct: number,
  attempted: number,
): number | null {
  if (attempted <= 0) {
    return null;
  }
  return Math.round((correct / attempted) * 100);
}

export function createEmptyLearningAnalytics(): LearningAnalyticsState {
  return {
    trackedMatches: 0,
    legacyUnclassifiedMatches: 0,
    byTopic: {},
    byCategory: {},
    byDifficulty: {},
  };
}

function addToBucket(
  existing: LearningDimensionStats | undefined,
  attempts: number,
  correctDelta: number,
): LearningDimensionStats {
  const nextAttempted = (existing?.attempted ?? 0) + attempts;
  const nextCorrect = (existing?.correct ?? 0) + correctDelta;
  return {
    attempted: nextAttempted,
    correct: nextCorrect,
    accuracyPercent: computeAccuracyPercent(nextCorrect, nextAttempted),
  };
}

/**
 * Updates topic-, category-, and difficulty-wise learning analytics from a completed
 * match's genuine question outcomes.
 *
 * - Counts only questions with `attempts > 0` (accepted answer submissions).
 * - When `questionOutcomes` is omitted (e.g., legacy data), increments
 *   `legacyUnclassifiedMatches` without fabricating topic statistics.
 */
export function updateLearningAnalytics(
  current: LearningAnalyticsState,
  questionOutcomes?: readonly MatchQuestionOutcome[],
): LearningAnalyticsState {
  if (!questionOutcomes) {
    return {
      ...current,
      legacyUnclassifiedMatches: current.legacyUnclassifiedMatches + 1,
    };
  }

  const nextByTopic: Record<string, LearningDimensionStats> = { ...current.byTopic };
  const nextByCategory: Partial<Record<PuzzleCategory, LearningDimensionStats>> = {
    ...current.byCategory,
  };
  const nextByDifficulty: Partial<Record<Difficulty, LearningDimensionStats>> = {
    ...current.byDifficulty,
  };

  for (const item of questionOutcomes) {
    if (item.attempts <= 0) {
      continue;
    }
    const correctDelta = item.correct ? 1 : 0;
    nextByTopic[item.topic] = addToBucket(
      nextByTopic[item.topic],
      item.attempts,
      correctDelta,
    );
    nextByCategory[item.category] = addToBucket(
      nextByCategory[item.category],
      item.attempts,
      correctDelta,
    );
    nextByDifficulty[item.difficulty] = addToBucket(
      nextByDifficulty[item.difficulty],
      item.attempts,
      correctDelta,
    );
  }

  return {
    trackedMatches: current.trackedMatches + 1,
    legacyUnclassifiedMatches: current.legacyUnclassifiedMatches,
    byTopic: nextByTopic,
    byCategory: nextByCategory,
    byDifficulty: nextByDifficulty,
  };
}

/**
 * Reconstructs learning analytics from stored history records when needed,
 * marking any records lacking `questionOutcomes` (plus any lifetime matches beyond
 * the history cap) honestly as `legacyUnclassifiedMatches`.
 */
export function deriveLearningAnalyticsFromHistory(
  history: readonly MatchHistoryRecord[],
  lifetimeTotalMatches = history.length,
): LearningAnalyticsState {
  let state = createEmptyLearningAnalytics();
  for (const rec of history) {
    state = updateLearningAnalytics(state, rec.questionOutcomes);
  }
  const extraMatchesBeyondHistory = Math.max(0, lifetimeTotalMatches - history.length);
  if (extraMatchesBeyondHistory > 0) {
    state = {
      ...state,
      legacyUnclassifiedMatches:
        state.legacyUnclassifiedMatches + extraMatchesBeyondHistory,
    };
  }
  return state;
}

/**
 * Produces a concise post-race learning summary from genuine per-question outcomes.
 */
export function summarizeMatchLearning(
  questionOutcomes: readonly MatchQuestionOutcome[] | undefined,
  fallbackAttempted: number,
  fallbackCorrect: number,
): MatchLearningSummary {
  if (!questionOutcomes || questionOutcomes.length === 0) {
    return {
      hasTopicBreakdown: false,
      questionsAttempted: fallbackAttempted,
      correctAnswers: fallbackCorrect,
      matchAccuracyPercent: computeAccuracyPercent(fallbackCorrect, fallbackAttempted),
      masteredTopics: [],
      struggledTopics: [],
    };
  }

  const attemptedQuestions = questionOutcomes.filter((q) => q.attempts > 0);
  const questionsAttempted = attemptedQuestions.reduce((sum, q) => sum + q.attempts, 0);
  const correctAnswers = attemptedQuestions.reduce(
    (sum, q) => sum + (q.correct ? 1 : 0),
    0,
  );

  // Track per-topic mastery within this match: mastered only if every attempted question
  // in that topic was solved on the very first attempt with zero timeouts.
  const topicCleanMap = new Map<string, boolean>();
  const struggledTopics: StruggledTopicInsight[] = [];

  for (const q of attemptedQuestions) {
    const cleanSolve = q.correct && q.attempts === 1 && q.timedOutCount === 0;
    const prevClean = topicCleanMap.get(q.topic);
    topicCleanMap.set(q.topic, prevClean === undefined ? cleanSolve : prevClean && cleanSolve);

    if (!cleanSolve) {
      struggledTopics.push({
        topic: q.topic,
        category: q.category,
        difficulty: q.difficulty,
        attempts: q.attempts,
        solved: q.correct,
        timedOutCount: q.timedOutCount,
        ...(q.explanation ? { explanation: q.explanation } : {}),
      });
    }
  }

  const masteredTopics: string[] = [];
  for (const [topic, isClean] of topicCleanMap.entries()) {
    if (isClean) {
      masteredTopics.push(topic);
    }
  }

  // Prioritize unresolved mistakes first, then highest attempt count
  struggledTopics.sort((a, b) => {
    if (a.solved !== b.solved) {
      return a.solved ? 1 : -1;
    }
    return b.attempts - a.attempts;
  });

  return {
    hasTopicBreakdown: true,
    questionsAttempted,
    correctAnswers,
    matchAccuracyPercent: computeAccuracyPercent(correctAnswers, questionsAttempted),
    masteredTopics,
    struggledTopics,
  };
}

/**
 * Returns tracked topic accuracy entries sorted by most attempted first, then alphabetically.
 */
export function getTopicAccuracyList(
  learning: LearningAnalyticsState,
): readonly TopicAccuracyEntry[] {
  return Object.entries(learning.byTopic)
    .map(([topic, stats]) => ({
      topic,
      attempted: stats.attempted,
      correct: stats.correct,
      accuracyPercent: stats.accuracyPercent,
    }))
    .sort((a, b) => {
      if (b.attempted !== a.attempted) {
        return b.attempted - a.attempted;
      }
      return a.topic.localeCompare(b.topic);
    });
}
