import { z } from 'zod';

const credentialSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('api_key') }),
  z.object({ kind: z.literal('claude_plan') }),
  z.object({ kind: z.literal('chatgpt_plan'), accountID: z.string(), planType: z.string() }),
]);

// `baseURL` is where the guest sends the request: the broker's or the gateway's URL for it.
export const loopTurnProfileSchema = z.object({
  api: z.enum(['anthropic-messages', 'openai-responses']),
  model: z.string(),
  baseURL: z.url(),
  effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
  cacheLifetime: z.enum(['short', 'long']),
  maxTokens: z.int().positive().exactOptional(),
  credential: credentialSchema,
  providerPin: z
    .object({ endpoint: z.string().min(1), contextWindow: z.int().positive() })
    .exactOptional(),
});

export type LoopTurnProfile = z.output<typeof loopTurnProfileSchema>;
