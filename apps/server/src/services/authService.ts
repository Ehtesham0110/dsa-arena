import crypto from 'node:crypto';
import type { ServerConfig } from '../config/env';
import { UserModel } from '../models/User';
import type { AppearanceSubdoc, UserHydratedDoc } from '../models/User';
import { AppError } from '../security/errors';
import {
  hashSessionToken,
  signSessionToken,
  verifySessionToken,
} from '../security/sessionToken';

export interface PublicUserProfile {
  readonly userId: string;
  readonly username: string;
  readonly friendCode: string;
  readonly level: number;
  readonly totalXp: number;
  readonly appearance: AppearanceSubdoc;
}

const DEFAULT_APPEARANCE: AppearanceSubdoc = {
  primaryColor: '#2563eb',
  accentColor: '#67e8f9',
  visorColor: '#0f172a',
  accessory: 'none',
};

const FRIEND_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function computeLevelFromXp(totalXp: number): number {
  let level = 1;
  let remaining = Math.max(0, Math.floor(totalXp));
  let needed = 100;
  while (remaining >= needed) {
    remaining -= needed;
    level += 1;
    needed = 100 + (level - 1) * 50;
  }
  return level;
}

export function toPublicUserProfile(doc: {
  readonly userId: string;
  readonly username: string;
  readonly friendCode: string;
  readonly totalXp: number;
  readonly appearance: AppearanceSubdoc;
}): PublicUserProfile {
  return {
    userId: doc.userId,
    username: doc.username,
    friendCode: doc.friendCode,
    level: computeLevelFromXp(doc.totalXp),
    totalXp: doc.totalXp,
    appearance: {
      primaryColor: doc.appearance.primaryColor,
      accentColor: doc.appearance.accentColor,
      visorColor: doc.appearance.visorColor,
      accessory: doc.appearance.accessory,
    },
  };
}

function generateFriendCode(): string {
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += FRIEND_CODE_CHARS[bytes[i] % FRIEND_CODE_CHARS.length];
  }
  return `DSA-${suffix}`;
}

function generateGuestUsername(): string {
  const num = crypto.randomInt(1000, 99999);
  return `RUNNER_${num}`;
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  );
}

export async function createGuestAccount(
  input: { readonly username?: string; readonly appearance?: AppearanceSubdoc },
  config: ServerConfig,
): Promise<{ readonly token: string; readonly user: PublicUserProfile }> {
  const explicitUsername = input.username?.trim();
  const baseAppearance: AppearanceSubdoc = input.appearance
    ? { ...input.appearance }
    : { ...DEFAULT_APPEARANCE };

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const userId = crypto.randomUUID();
    const username = explicitUsername ?? generateGuestUsername();
    const usernameLower = username.toLowerCase();
    const friendCode = generateFriendCode();
    const { token, tokenHash } = signSessionToken(userId, config.sessionSecret);

    try {
      const created = await UserModel.create({
        userId,
        username,
        usernameLower,
        friendCode,
        appearance: baseAppearance,
        totalXp: 0,
        sessionTokenHash: tokenHash,
        lastSeenAt: new Date(),
      });

      return {
        token,
        user: toPublicUserProfile(created),
      };
    } catch (err) {
      if (!isDuplicateKeyError(err)) {
        throw err;
      }
      if (explicitUsername) {
        const conflict = await UserModel.exists({ usernameLower });
        if (conflict) {
          throw new AppError(409, 'USERNAME_TAKEN', `Username "${username}" is already taken.`);
        }
      }
    }
  }

  throw new AppError(503, 'ACCOUNT_CREATION_FAILED', 'Could not allocate unique guest identity.');
}

export async function authenticateSessionToken(
  rawToken: string | undefined,
  config: ServerConfig,
): Promise<UserHydratedDoc> {
  if (!rawToken) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication token is required.');
  }
  const verified = verifySessionToken(rawToken, config.sessionSecret);
  if (!verified) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired session token.');
  }

  const user = await UserModel.findOne({ userId: verified.userId }).select('+sessionTokenHash');
  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Session account does not exist.');
  }

  const incomingHash = hashSessionToken(verified.rawToken);
  const a = Buffer.from(incomingHash, 'utf8');
  const b = Buffer.from(user.sessionTokenHash, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError(401, 'UNAUTHORIZED', 'Session token is no longer valid.');
  }

  return user;
}

export function extractBearerToken(authorizationHeader?: string): string | undefined {
  if (!authorizationHeader) return undefined;
  const [scheme, token] = authorizationHeader.trim().split(/\s+/);
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return undefined;
  }
  return token;
}

export async function updateUserProfile(
  userId: string,
  updates: { readonly username?: string; readonly appearance?: AppearanceSubdoc },
): Promise<PublicUserProfile> {
  const user = await UserModel.findOne({ userId });
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found.');
  }

  if (updates.username !== undefined) {
    const trimmed = updates.username.trim();
    const lower = trimmed.toLowerCase();
    const existing = await UserModel.findOne({
      usernameLower: lower,
      userId: { $ne: userId },
    });
    if (existing) {
      throw new AppError(409, 'USERNAME_TAKEN', `Username "${trimmed}" is already taken.`);
    }
    user.username = trimmed;
    user.usernameLower = lower;
  }

  if (updates.appearance !== undefined) {
    user.appearance = { ...updates.appearance };
  }

  user.lastSeenAt = new Date();
  await user.save();
  return toPublicUserProfile(user);
}
