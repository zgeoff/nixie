import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import type { ProviderProfile } from '../types.ts';

// What a model or a tool wrote, which no provider acts on.
const anyObject = z.custom<Readonly<Record<string, unknown>>>(isRecord);

const thinking = z.strictObject({
  type: z.literal('thinking'),
  thinking: z.string(),
  signature: z.string(),
});

const redactedThinking = z.strictObject({
  type: z.literal('redacted_thinking'),
  data: z.string(),
});

const toolUse = z.strictObject({
  type: z.literal('tool_use'),
  id: z.string(),
  name: z.string(),
  input: anyObject,
});

const outputConfig = z.strictObject({ effort: z.string() });
const display = z.literal('summarized');
const blockBinding = z.strictObject({ prefix_mismatch_behavior: z.literal('drop_block') });

const thinkingMode = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('disabled') }),
  z.strictObject({ type: z.literal('enabled'), budget_tokens: z.number(), display }),
  z.strictObject({
    type: z.literal('adaptive'),
    display,
    block_binding: blockBinding.optional(),
  }),
]);

const CACHE_CONTROLS = {
  short: z.strictObject({ type: z.literal('ephemeral') }),
  long: z.strictObject({ type: z.literal('ephemeral'), ttl: z.literal('1h').optional() }),
};

// Every shape in which nixie sends a request to the Messages API, on any of its routes, for one
// lifetime of the cache. Each object is strict, so a field that nixie never sends is refused wherever
// it is. A field that one of its requests can leave out is optional.
export function buildMessagesBody(lifetime: ProviderProfile['cacheLifetime']) {
  const cached = { cache_control: CACHE_CONTROLS[lifetime].optional() };
  const text = z.strictObject({ type: z.literal('text'), text: z.string(), ...cached });

  // A picture goes in the request itself. The provider would fetch one that is only an address.
  const image = z.strictObject({
    type: z.literal('image'),
    source: z.strictObject({
      type: z.literal('base64'),
      media_type: z.string(),
      data: z.string(),
    }),
    ...cached,
  });

  // A tool that the provider runs itself has a type, and nixie's own tools have none.
  const tool = z.strictObject({
    name: z.string(),
    description: z.string(),
    eager_input_streaming: z.literal(true).optional(),
    input_schema: anyObject,
    defer_loading: z.literal(true).optional(),
    ...cached,
  });

  const textOrImage = z.discriminatedUnion('type', [text, image]);

  const toolResult = z.strictObject({
    type: z.literal('tool_result'),
    tool_use_id: z.string(),
    content: z.union([z.string(), z.array(textOrImage)]),
    is_error: z.boolean().optional(),
    ...cached,
  });

  const toolAddition = z.strictObject({
    type: z.literal('tool_addition'),
    tool: z.strictObject({ type: z.literal('tool_definition'), definition: tool }),
    ...cached,
  });

  const userBlock = z.discriminatedUnion('type', [text, image, toolResult]);
  const answerBlock = z.discriminatedUnion('type', [text, thinking, redactedThinking, toolUse]);

  const message = z.discriminatedUnion('role', [
    z.strictObject({
      role: z.literal('user'),
      content: z.array(userBlock),
    }),
    z.strictObject({
      role: z.literal('assistant'),
      content: z.array(answerBlock),
    }),
    z.strictObject({
      role: z.literal('system'),
      content: z.array(toolAddition),
      output_config: outputConfig.optional(),
    }),
  ]);

  return z.strictObject({
    model: z.string(),
    messages: z.array(message),
    max_tokens: z.number(),
    stream: z.literal(true),
    system: z.array(text).optional(),
    tools: z.array(tool).optional(),
    tool_choice: z.strictObject({ type: z.literal('none') }).optional(),
    thinking: thinkingMode.optional(),
    output_config: outputConfig.optional(),

    // OpenRouter's own field, which the caller compares with the upstream that the user chose.
    provider: z.unknown().optional(),
  });
}
