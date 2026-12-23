export type CharacterAccessoryId = 'none' | 'fin' | 'jetpack' | 'antenna' | 'winglet';

export interface CharacterAppearance {
  readonly primaryColor: string;
  readonly accentColor: string;
  readonly visorColor: string;
  readonly accessory: CharacterAccessoryId;
}

export interface PlayerProfile {
  readonly username: string;
  readonly level: number;
  readonly appearance: CharacterAppearance;
}

export interface ColorOption {
  readonly id: string;
  readonly label: string;
  readonly hex: string;
  readonly emissiveHex?: string;
}

export interface AccessoryOption {
  readonly id: CharacterAccessoryId;
  readonly label: string;
  readonly description: string;
}

export interface UsernameValidationResult {
  readonly valid: boolean;
  readonly value: string;
  readonly error?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const PROFILE_STORAGE_KEY = 'dsa-arena.player-profile.v1';
export const DEFAULT_USERNAME = 'RUNNER_01';
export const DEFAULT_PLAYER_LEVEL = 1;
export const MIN_USERNAME_LENGTH = 2;
export const MAX_USERNAME_LENGTH = 16;

const USERNAME_PATTERN = /^[A-Za-z0-9 _-]+$/;

export const PRIMARY_COLOR_OPTIONS: readonly ColorOption[] = [
  { id: 'cobalt', label: 'Cobalt Blue', hex: '#2563eb' },
  { id: 'cyan', label: 'Cyber Cyan', hex: '#0891b2' },
  { id: 'emerald', label: 'Aero Emerald', hex: '#059669' },
  { id: 'violet', label: 'Pulse Violet', hex: '#7c3aed' },
  { id: 'crimson', label: 'Nitro Crimson', hex: '#dc2626' },
  { id: 'slate', label: 'Stealth Slate', hex: '#334155' },
] as const;

export const ACCENT_COLOR_OPTIONS: readonly ColorOption[] = [
  { id: 'cyan', label: 'Neon Cyan', hex: '#67e8f9', emissiveHex: '#06b6d4' },
  { id: 'orange', label: 'Solar Orange', hex: '#fdba74', emissiveHex: '#f97316' },
  { id: 'lime', label: 'Volt Lime', hex: '#a3e635', emissiveHex: '#65a30d' },
  { id: 'magenta', label: 'Hyper Magenta', hex: '#f0abfc', emissiveHex: '#c026d3' },
  { id: 'gold', label: 'Apex Gold', hex: '#fde047', emissiveHex: '#ca8a04' },
  { id: 'ice', label: 'Frost White', hex: '#e0f2fe', emissiveHex: '#38bdf8' },
] as const;

export const VISOR_COLOR_OPTIONS: readonly ColorOption[] = [
  { id: 'ocean', label: 'Ocean Slate', hex: '#0f172a', emissiveHex: '#0891b2' },
  { id: 'solar', label: 'Solar Amber', hex: '#431407', emissiveHex: '#f97316' },
  { id: 'emerald', label: 'Matrix Green', hex: '#022c22', emissiveHex: '#10b981' },
  { id: 'plasma', label: 'Plasma Violet', hex: '#2e1065', emissiveHex: '#a855f7' },
  { id: 'frost', label: 'Frost Cyan', hex: '#082f49', emissiveHex: '#38bdf8' },
] as const;

export const ACCESSORY_OPTIONS: readonly AccessoryOption[] = [
  { id: 'none', label: 'Standard', description: 'Classic streamlined racer cap.' },
  { id: 'fin', label: 'Aero Fin', description: 'Top-mounted helmet stabilizer crest.' },
  { id: 'jetpack', label: 'Jetpack', description: 'Compact twin-vent dorsal pack.' },
  { id: 'antenna', label: 'Antenna', description: 'Side comms whip with glowing tip.' },
  { id: 'winglet', label: 'Winglets', description: 'Low-poly angled back aero fins.' },
] as const;

export const DEFAULT_APPEARANCE: CharacterAppearance = {
  primaryColor: PRIMARY_COLOR_OPTIONS[0].hex,
  accentColor: ACCENT_COLOR_OPTIONS[0].hex,
  visorColor: VISOR_COLOR_OPTIONS[0].hex,
  accessory: 'none',
};

export function createDefaultProfile(): PlayerProfile {
  return {
    username: DEFAULT_USERNAME,
    level: DEFAULT_PLAYER_LEVEL,
    appearance: { ...DEFAULT_APPEARANCE },
  };
}

export function getAccentEmissive(accentColor: string): string {
  return (
    ACCENT_COLOR_OPTIONS.find((opt) => opt.hex === accentColor)?.emissiveHex ??
    ACCENT_COLOR_OPTIONS[0].emissiveHex!
  );
}

export function getVisorEmissive(visorColor: string): string {
  return (
    VISOR_COLOR_OPTIONS.find((opt) => opt.hex === visorColor)?.emissiveHex ??
    VISOR_COLOR_OPTIONS[0].emissiveHex!
  );
}

export function validateUsername(raw: string): UsernameValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, value: '', error: 'Username cannot be empty.' };
  }
  if (trimmed.length < MIN_USERNAME_LENGTH) {
    return {
      valid: false,
      value: trimmed,
      error: `Username must be at least ${MIN_USERNAME_LENGTH} characters.`,
    };
  }
  if (trimmed.length > MAX_USERNAME_LENGTH) {
    return {
      valid: false,
      value: trimmed,
      error: `Username must be ${MAX_USERNAME_LENGTH} characters or fewer.`,
    };
  }
  if (!USERNAME_PATTERN.test(trimmed)) {
    return {
      valid: false,
      value: trimmed,
      error: 'Use only letters, numbers, spaces, hyphens, or underscores.',
    };
  }
  return { valid: true, value: trimmed };
}

function isAllowedColor(
  options: readonly ColorOption[],
  value: unknown,
): value is string {
  return typeof value === 'string' && options.some((opt) => opt.hex === value);
}

function isAllowedAccessory(value: unknown): value is CharacterAccessoryId {
  return (
    typeof value === 'string' && ACCESSORY_OPTIONS.some((opt) => opt.id === value)
  );
}

export function sanitizeAppearance(raw: unknown): CharacterAppearance {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_APPEARANCE };
  }
  const obj = raw as Partial<Record<keyof CharacterAppearance, unknown>>;
  return {
    primaryColor: isAllowedColor(PRIMARY_COLOR_OPTIONS, obj.primaryColor)
      ? obj.primaryColor
      : DEFAULT_APPEARANCE.primaryColor,
    accentColor: isAllowedColor(ACCENT_COLOR_OPTIONS, obj.accentColor)
      ? obj.accentColor
      : DEFAULT_APPEARANCE.accentColor,
    visorColor: isAllowedColor(VISOR_COLOR_OPTIONS, obj.visorColor)
      ? obj.visorColor
      : DEFAULT_APPEARANCE.visorColor,
    accessory: isAllowedAccessory(obj.accessory)
      ? obj.accessory
      : DEFAULT_APPEARANCE.accessory,
  };
}

export function parseStoredProfile(rawJson: string | null): PlayerProfile {
  if (!rawJson) {
    return createDefaultProfile();
  }
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object') {
      return createDefaultProfile();
    }
    const obj = parsed as Partial<Record<keyof PlayerProfile, unknown>>;
    const usernameCheck =
      typeof obj.username === 'string' ? validateUsername(obj.username) : null;

    return {
      username: usernameCheck?.valid ? usernameCheck.value : DEFAULT_USERNAME,
      level: DEFAULT_PLAYER_LEVEL,
      appearance: sanitizeAppearance(obj.appearance),
    };
  } catch {
    return createDefaultProfile();
  }
}

export function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Restricted storage access
  }
  return null;
}

export function loadPlayerProfile(
  storage: StorageLike | null = getBrowserStorage(),
): PlayerProfile {
  if (!storage) {
    return createDefaultProfile();
  }
  try {
    return parseStoredProfile(storage.getItem(PROFILE_STORAGE_KEY));
  } catch {
    return createDefaultProfile();
  }
}

export function savePlayerProfile(
  profile: PlayerProfile,
  storage: StorageLike | null = getBrowserStorage(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    const payload = {
      username: profile.username,
      appearance: sanitizeAppearance(profile.appearance),
    };
    storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function appearancesEqual(
  a: CharacterAppearance,
  b: CharacterAppearance,
): boolean {
  return (
    a.primaryColor === b.primaryColor &&
    a.accentColor === b.accentColor &&
    a.visorColor === b.visorColor &&
    a.accessory === b.accessory
  );
}
