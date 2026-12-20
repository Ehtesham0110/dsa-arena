import { useSyncExternalStore } from 'react';
import {
  DEFAULT_APPEARANCE,
  loadPlayerProfile,
  sanitizeAppearance,
  savePlayerProfile,
  validateUsername,
} from './playerProfile';
import type { CharacterAppearance, PlayerProfile, StorageLike } from './playerProfile';

export type ProfileStoreListener = (profile: PlayerProfile) => void;

export interface SaveProfileResult {
  readonly ok: boolean;
  readonly persisted?: boolean;
  readonly profile: PlayerProfile;
  readonly error?: string;
}

export interface ProfileStore {
  getProfile(): PlayerProfile;
  subscribe(listener: ProfileStoreListener): () => void;
  saveChanges(username: string, appearance: CharacterAppearance): SaveProfileResult;
  resetAppearance(): PlayerProfile;
  reload(): PlayerProfile;
}

export function createProfileStore(storage?: StorageLike | null): ProfileStore {
  const resolveStorage = () => (storage === undefined ? undefined : storage);
  let profile: PlayerProfile = loadPlayerProfile(resolveStorage());
  const listeners = new Set<ProfileStoreListener>();

  const emit = (next: PlayerProfile) => {
    profile = next;
    for (const listener of [...listeners]) {
      listener(profile);
    }
  };

  return {
    getProfile: () => profile,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    saveChanges(rawUsername, rawAppearance) {
      const check = validateUsername(rawUsername);
      if (!check.valid) {
        return {
          ok: false,
          profile,
          error: check.error,
        };
      }

      const nextProfile: PlayerProfile = {
        ...profile,
        username: check.value,
        appearance: sanitizeAppearance(rawAppearance),
      };
      const persisted = savePlayerProfile(nextProfile, resolveStorage());
      emit(nextProfile);
      return { ok: true, persisted, profile: nextProfile };
    },
    resetAppearance() {
      const nextProfile: PlayerProfile = {
        ...profile,
        appearance: { ...DEFAULT_APPEARANCE },
      };
      savePlayerProfile(nextProfile, resolveStorage());
      emit(nextProfile);
      return nextProfile;
    },
    reload() {
      const reloaded = loadPlayerProfile(resolveStorage());
      emit(reloaded);
      return reloaded;
    },
  };
}

export const profileStore: ProfileStore = createProfileStore();

export function usePlayerProfile(): PlayerProfile {
  return useSyncExternalStore(
    profileStore.subscribe,
    profileStore.getProfile,
    profileStore.getProfile,
  );
}
