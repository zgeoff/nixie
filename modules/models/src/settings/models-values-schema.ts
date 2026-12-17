import { z } from 'zod';
import { PROFILE_ID_PATTERN } from '../constants.ts';

const profileIDSchema = z.string().regex(PROFILE_ID_PATTERN);

export const storedProfileSchema = z.object({
  model: z.string().min(1),
  effort: z.string().min(1),
  cacheLifetime: z.string().min(1).nullable(),
  maxTokens: z.int().positive().nullable(),
  contextWindow: z.int().positive(),
  prices: z.record(z.string(), z.json()).nullable(),

  // when the profile's own fields last changed, so a request priced from it knows its rates held
  changedAtMs: z.int().nonnegative(),
});

export const storedRolesSchema = z.object({
  conversation: profileIDSchema.nullable(),
  task: profileIDSchema.nullable(),

  // when either role last moved to another profile; null before the first choice
  changedAtMs: z.int().nonnegative().nullable(),
});

export const modelsValuesSchema = z.object({
  profiles: z.record(profileIDSchema, storedProfileSchema),
  roles: storedRolesSchema,
});
