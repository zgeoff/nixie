import type { ModelCallUsage } from '@heynixie/wire/loop';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import type { APIError, StreamEvent } from './types';

const inputDetailsSchema = z.object({
  cached_tokens: z.number().optional(),
  cache_write_tokens: z.number().optional(),
});

const outputDetailsSchema = z.object({ reasoning_tokens: z.number().optional() });

const responsesUsageSchema = z.object({
  input_tokens: z.number(),
  output_tokens: z.number(),
  input_tokens_details: inputDetailsSchema.nullish(),
  output_tokens_details: outputDetailsSchema.nullish(),
});

const errorFieldsSchema = z.object({
  code: z.string().nullish(),
  type: z.string().nullish(),
  message: z.string().nullish(),
});

const contentPartSchema = z.object({ type: z.string() });

const outputItemSchema = z.object({
  type: z.string(),
  content: z.array(contentPartSchema).nullish(),
});

const failedResponseSchema = z.object({
  error: errorFieldsSchema.nullish(),
  usage: responsesUsageSchema.nullish(),
});

const messagesUsageSchema = z.object({ input_tokens: z.number(), output_tokens: z.number() });

// A usage event counts as the API's report only when it holds the counts, because the plan route
// can end a failed response with `usage: null`.
const rawEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message_start'), message: z.object({ usage: messagesUsageSchema }) }),
  z.object({
    type: z.enum(['response.completed', 'response.incomplete', 'response.done']),
    response: z.object({ usage: responsesUsageSchema }),
  }),
  z.object({ type: z.literal('response.refusal.delta') }),
  z.object({ type: z.literal('response.output_item.done'), item: outputItemSchema }),
  z.object({ type: z.literal('response.failed'), response: failedResponseSchema.nullish() }),
  z.object({
    ...errorFieldsSchema.pick({ code: true, message: true }).shape,
    type: z.literal('error'),
    error: errorFieldsSchema.nullish(),
  }),
]);

// It reads each event as the package's response stream passes it, so it never throws: an event it
// can't read is null.
export function parseStreamEvent(event: unknown): StreamEvent | null {
  const parsed = rawEventSchema.safeParse(event);

  if (!parsed.success) {
    return null;
  }

  return match(parsed.data)
    .with(
      {
        type: P.union(
          'message_start',
          'response.completed',
          'response.incomplete',
          'response.done',
        ),
      },
      () => ({ kind: 'usage' as const }),
    )
    .with({ type: 'response.refusal.delta' }, () => ({ kind: 'refusal' as const }))
    .with({ type: 'response.output_item.done' }, (done) =>
      isRefusal(done.item) ? { kind: 'refusal' as const } : null,
    )
    .with({ type: 'response.failed' }, (failed) => ({
      kind: 'failed' as const,
      error: toAPIError(failed.response?.error ?? null),
      usage: failed.response?.usage ? toUsage(failed.response.usage) : null,
    }))
    .with({ type: 'error' }, (fields) => ({
      kind: 'failed' as const,
      error: toAPIError(fields.error ?? { code: fields.code, message: fields.message }),
      usage: null,
    }))
    .exhaustive();
}

function isRefusal(item: z.infer<typeof outputItemSchema>): boolean {
  return item.type === 'message' && (item.content ?? []).some((part) => part.type === 'refusal');
}

function toAPIError(fields: z.infer<typeof errorFieldsSchema> | null): APIError {
  return {
    status: null,
    code: fields?.code ?? fields?.type ?? null,
    message: fields?.message ?? '',
  };
}

// The Responses API counts the cached and cache-write tokens inside the input tokens, and the
// reasoning tokens inside the output tokens.
function toUsage(usage: z.infer<typeof responsesUsageSchema>): ModelCallUsage {
  const cacheReadTokens = usage.input_tokens_details?.cached_tokens ?? 0;
  const cacheWriteTokens = usage.input_tokens_details?.cache_write_tokens ?? 0;
  const reasoningTokens = usage.output_tokens_details?.reasoning_tokens;

  return {
    uncachedInputTokens: Math.max(0, usage.input_tokens - cacheReadTokens - cacheWriteTokens),
    cacheReadTokens,
    cacheWrite5mTokens: cacheWriteTokens,
    cacheWrite1hTokens: 0,
    outputTokens: usage.output_tokens,
    ...(reasoningTokens === undefined ? {} : { reasoningTokens }),
  };
}
