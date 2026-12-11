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

// The usage and each output item are read apart, so a malformed one never hides a refusal or the
// counts of another.
const terminalResponseSchema = z.object({
  usage: z.unknown().optional(),
  output: z.unknown().optional(),
});

const messagesUsageSchema = z.object({ input_tokens: z.number(), output_tokens: z.number() });

// A usage event counts as the API's report only when it holds the counts, because the plan route
// can end a failed response with `usage: null`.
const rawEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message_start'), message: z.object({ usage: messagesUsageSchema }) }),
  z.object({
    type: z.enum(['response.completed', 'response.incomplete', 'response.done']),
    response: terminalResponseSchema,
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
// can't read says nothing. A terminal Responses event can hold a refusal that no earlier event
// showed, in the output it repeats.
export function parseStreamEvent(event: unknown): readonly StreamEvent[] {
  const parsed = rawEventSchema.safeParse(event);

  if (!parsed.success) {
    return [];
  }

  return match(parsed.data)
    .with({ type: 'message_start' }, (): StreamEvent[] => [{ kind: 'usage' }])
    .with(
      { type: P.union('response.completed', 'response.incomplete', 'response.done') },
      (terminal) => collectTerminalEvents(terminal.response),
    )
    .with({ type: 'response.refusal.delta' }, (): StreamEvent[] => [{ kind: 'refusal' }])
    .with({ type: 'response.output_item.done' }, (done): StreamEvent[] =>
      isRefusal(done.item) ? [{ kind: 'refusal' }] : [],
    )
    .with({ type: 'response.failed' }, (failed): StreamEvent[] => [
      {
        kind: 'failed',
        error: toAPIError(failed.response?.error ?? null),
        usage: failed.response?.usage ? toUsage(failed.response.usage) : null,
      },
    ])
    .with({ type: 'error' }, (fields): StreamEvent[] => [
      {
        kind: 'failed',
        error: toAPIError(fields.error ?? { code: fields.code, message: fields.message }),
        usage: null,
      },
    ])
    .exhaustive();
}

function collectTerminalEvents(response: z.infer<typeof terminalResponseSchema>): StreamEvent[] {
  const items = Array.isArray(response.output) ? response.output : [];
  const isReported = responsesUsageSchema.safeParse(response.usage).success;
  const usage: StreamEvent[] = isReported ? [{ kind: 'usage' }] : [];

  const refusal: StreamEvent[] = items.some((item: unknown) => isRefusalItem(item))
    ? [{ kind: 'refusal' }]
    : [];

  return [...usage, ...refusal];
}

function isRefusalItem(item: unknown): boolean {
  const parsed = outputItemSchema.safeParse(item);

  return parsed.success && isRefusal(parsed.data);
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
