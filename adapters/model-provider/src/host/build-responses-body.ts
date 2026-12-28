import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import type { ProviderProfile } from '../types.ts';

const inputPart = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('input_text'), text: z.string() }),

  // A picture goes in the request itself. The provider would fetch one that is only an address.
  z.strictObject({
    type: z.literal('input_image'),
    detail: z.literal('auto'),
    image_url: z.string().startsWith('data:'),
  }),
]);

// Any other type is a tool that the provider runs itself, or a tool server that it calls.
const tool = z.strictObject({
  type: z.literal('function'),
  name: z.string(),
  description: z.string(),
  parameters: z.custom<Readonly<Record<string, unknown>>>(isRecord),
  strict: z.literal(false).nullable().optional(),
});

const prompt = z.discriminatedUnion('role', [
  z.strictObject({ role: z.literal('developer'), content: z.string() }),
  z.strictObject({ role: z.literal('system'), content: z.string() }),
  z.strictObject({ role: z.literal('user'), content: z.array(inputPart) }),
]);

const outputText = z.strictObject({
  type: z.literal('output_text'),
  text: z.string(),
  annotations: z.tuple([]),
});

const toolOutput = z.union([z.string(), z.array(inputPart)]);
const effort = z.string();
const reasoningPart = z.object({ type: z.string(), text: z.string() });

// The provider's own item, which it may give more fields. Those stay here, because a refusal would
// end every later turn of the conversation.
const reasoningItem = z.object({
  type: z.literal('reasoning'),
  id: z.string().optional(),
  summary: z.array(reasoningPart).optional(),
  content: z.array(reasoningPart).nullish(),
  encrypted_content: z.string().nullish(),
  status: z.string().nullish(),
});

const item = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('message'),
    role: z.literal('assistant'),
    content: z.array(outputText),
    status: z.literal('completed'),
    id: z.string(),
    phase: z.enum(['commentary', 'final_answer']).optional(),
  }),
  z.strictObject({
    type: z.literal('function_call'),
    id: z.string().optional(),
    call_id: z.string(),
    name: z.string(),
    status: z.literal('completed'),
    arguments: z.string(),
  }),
  z.strictObject({
    type: z.literal('function_call_output'),
    call_id: z.string(),
    output: toolOutput,
  }),

  reasoningItem,
  z.strictObject({
    type: z.literal('additional_tools'),
    role: z.literal('developer'),
    tools: z.array(tool),
  }),
  z.strictObject({
    type: z.literal('configuration_update'),
    reasoning: z.strictObject({ effort }),
  }),
]);

const LONG_CACHE = {
  prompt_cache_retention: z.literal('24h').optional(),
  prompt_cache_options: z.strictObject({ ttl: z.literal('30m') }).optional(),
};

// Every shape in which nixie sends a request to the Responses API, on any of its routes, for one
// lifetime of the cache. Each object but a reasoning item is strict, so a field that nixie never sends
// is refused.
export function buildResponsesBody(lifetime: ProviderProfile['cacheLifetime']) {
  return z.strictObject({
    model: z.string(),
    input: z.array(z.union([prompt, item])),
    stream: z.literal(true),

    // The provider keeps no copy of the conversation.
    store: z.literal(false),
    prompt_cache_key: z.string().optional(),
    ...(lifetime === 'long' ? LONG_CACHE : {}),
    max_output_tokens: z.number().optional(),
    tools: z.array(tool).optional(),
    tool_choice: z.enum(['auto', 'none']).optional(),
    parallel_tool_calls: z.literal(true).optional(),
    reasoning: z.strictObject({ effort, summary: z.literal('auto').optional() }).optional(),
    include: z.tuple([z.literal('reasoning.encrypted_content')]).optional(),
    text: z.strictObject({ verbosity: z.literal('low') }).optional(),
  });
}
