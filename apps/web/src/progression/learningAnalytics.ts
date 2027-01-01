import {
  computeAccuracyPercent,
  createEmptyLearningAnalytics,
  updateLearningAnalytics,
} from '@dsa-arena/shared';
import type {
  LearningAnalyticsState,
  MatchHistoryRecord,
  MatchLearningSummary,
  MatchQuestionOutcome,
  StruggledTopicInsight,
} from './progressionTypes';

export {
  computeAccuracyPercent,
  createEmptyLearningAnalytics,
  updateLearningAnalytics,
};

export interface TopicAccuracyEntry {
  readonly topic: string;
  readonly attempted: number;
  readonly correct: number;
  readonly accuracyPercent: number | null;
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
