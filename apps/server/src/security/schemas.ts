import { z } from 'zod';

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const USERNAME_REGEX = /^[A-Za-z0-9 _-]+$/;

export const AppearanceSchema = z.object({
  primaryColor: z.string().regex(HEX_COLOR_REGEX, 'Invalid primaryColor hex.'),
  accentColor: z.string().regex(HEX_COLOR_REGEX, 'Invalid accentColor hex.'),
  visorColor: z.string().regex(HEX_COLOR_REGEX, 'Invalid visorColor hex.'),
  accessory: z.enum(['none', 'fin', 'jetpack', 'antenna', 'winglet']),
});

export const UsernameSchema = z
  .string()
  .trim()
  .min(2, 'Username must be at least 2 characters.')
  .max(16, 'Username must be 16 characters or fewer.')
  .regex(USERNAME_REGEX, 'Username can contain letters, numbers, spaces, _ and -.');

export const GuestAuthSchema = z
  .object({
    username: UsernameSchema.optional(),
    appearance: AppearanceSchema.optional(),
  })
  .optional();

export const UpdateProfileSchema = z
  .object({
    username: UsernameSchema.optional(),
    appearance: AppearanceSchema.optional(),
  })
  .refine((v) => v.username !== undefined || v.appearance !== undefined, {
    message: 'At least one profile field must be provided.',
  });

export const FriendRequestSchema = z.object({
  target: z.string().trim().min(2, 'Friend code or username is required.').max(32),
});

export const FriendRespondSchema = z.object({
  requesterId: z.string().uuid('Invalid requester userId.'),
  action: z.enum(['ACCEPT', 'DECLINE']),
});

export const DifficultySchema = z.enum(['easy', 'medium', 'hard']);

export const CreateRoomSchema = z
  .object({
    difficulty: DifficultySchema.optional(),
  })
  .optional();

export const JoinRoomSchema = z.object({
  roomCode: z.string().trim().min(4).max(12),
});

export const InviteFriendSchema = z.object({
  recipientId: z.string().uuid('Invalid recipient userId.'),
});

export const RespondInviteSchema = z.object({
  inviteId: z.string().uuid('Invalid inviteId.'),
  action: z.enum(['ACCEPT', 'DECLINE']),
});

export const SetReadySchema = z.object({
  ready: z.boolean(),
});

export const SetDifficultySchema = z.object({
  difficulty: DifficultySchema,
});

export const StartMatchSchema = z
  .object({
    roomId: z.string().uuid('Invalid roomId.').optional(),
  })
  .strict()
  .optional();

export const PlayerInputControlsSchema = z
  .object({
    forward: z.boolean(),
    slide: z.boolean(),
    left: z.boolean(),
    right: z.boolean(),
    jump: z.boolean().optional(),
  })
  .strict();

export const MatchInputSchema = z
  .object({
    matchId: z.string().uuid('Invalid matchId.'),
    seq: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    input: PlayerInputControlsSchema,
  })
  .strict();

export const MatchSubmitAnswerSchema = z
  .object({
    matchId: z.string().uuid('Invalid matchId.'),
    optionIndex: z.number().int().min(0).max(10),
    checkpointIndex: z.number().int().min(0).max(10),
  })
  .strict();

export const ReconnectMatchSchema = z
  .object({
    matchId: z.string().uuid('Invalid matchId.').optional(),
  })
  .strict()
  .optional();

export const RematchRequestSchema = z
  .object({
    matchId: z.string().uuid('Invalid matchId.'),
  })
  .strict();

export const RematchRespondSchema = z
  .object({
    matchId: z.string().uuid('Invalid matchId.'),
    action: z.enum(['ACCEPT', 'DECLINE']),
  })
  .strict();
