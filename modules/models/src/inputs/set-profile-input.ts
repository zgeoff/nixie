import { z } from 'zod';
import { profileIDField } from './profile-id-field.ts';

// The route fields are optional and only checked: a profile always runs on the deployment's binding.
export const setProfileInput = z.strictObject({
  profileID: profileIDField,
  model: z.string().trim().min(1).describe("The provider's model ID."),
  effort: z.string().min(1).describe('The reasoning effort: low, medium, high or xhigh.'),
  cacheLifetime: z.string().min(1).optional().describe('short or long; short when left out.'),
  maxTokens: z.int().positive().optional().describe('The most output tokens of one answer.'),
  contextWindow: z.int().positive().describe("The model's context window in tokens."),
  prices: z
    .record(z.string(), z.json())
    .nullable()
    .describe(
      'Dollars per million tokens: input, cache_write, cache_write_1h, cached_input, output and an optional long_prompt with over_tokens; null for none.',
    ),
  api: z.string().optional(),
  baseURL: z.string().optional(),
  credential: z.string().optional(),
  base: z.int().nonnegative().optional().describe('The settings version the change was made from.'),
});

export type SetProfileInput = z.infer<typeof setProfileInput>;
