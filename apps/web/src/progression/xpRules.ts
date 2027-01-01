import {
  DEFAULT_LEVEL_CURVE_CONFIG,
  DEFAULT_XP_REWARD_RULES,
  LEVEL_REWARD_MILESTONES,
  MAX_MATCH_HISTORY_RECORDS,
  calculateMatchXp,
  getLevelProgress,
  getUnlockedLevelRewards,
  getXpRequiredForLevelUp,
  normalizeTotalXp,
} from '@dsa-arena/shared';
import type { EligibleGameMode } from './progressionTypes';

export {
  DEFAULT_LEVEL_CURVE_CONFIG,
  DEFAULT_XP_REWARD_RULES,
  LEVEL_REWARD_MILESTONES,
  MAX_MATCH_HISTORY_RECORDS,
  calculateMatchXp,
  getLevelProgress,
  getUnlockedLevelRewards,
  getXpRequiredForLevelUp,
  normalizeTotalXp,
};

export const ELIGIBLE_GAME_MODES: readonly EligibleGameMode[] = [
  'AUTO_RIVAL',
  'LOCAL_HUMAN',
] as const;

export function isEligibleGameMode(mode: string): mode is EligibleGameMode {
  return mode === 'AUTO_RIVAL' || mode === 'LOCAL_HUMAN';
}
