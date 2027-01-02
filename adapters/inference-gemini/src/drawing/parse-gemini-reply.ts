import { z } from 'zod';
import { parseJSONText } from '../reply/parse-json-text.ts';
import { parseRetryAfterMs } from './parse-retry-after-ms.ts';
import type { DrawReply } from './types.ts';

const errorReply = z.object({ error: z.object({ message: z.string().nullish() }) });

// The API refuses a prompt with the status of a bad request, and only its words tell the two apart.
const BLOCKED_WORDS = /safety|blocked|prohibited|policy/iu;

// What the API says, as one of the answers that a draw can get.
export function parseGeminiReply(
  response: Pick<Response, 'headers' | 'status'>,
  text: string,
  model?: string,
): DrawReply {
  const body = parseJSONText(text);

  if (response.status === 200) {
    const reply = parseInteraction(body);
    const reportedDollars = calculateCost(body, model);

    return reportedDollars === null ? reply : { ...reply, reportedDollars };
  }

  const said = errorReply.safeParse(body).data?.error.message ?? 'it gave no reason';

  if (response.status === 400 && BLOCKED_WORDS.test(said)) {
    return { kind: 'refused', message: said, isBilled: false };
  }

  const message = `Gemini answered ${String(response.status)}: ${said}`;

  // Google bills no request that it answers with an error.
  return response.status === 429
    ? { kind: 'rate-limited', retryAfterMs: parseRetryAfterMs(response.headers), message }
    : { kind: 'failed', message, isBilled: false };
}

const block = z.object({
  type: z.string(),
  text: z.string().optional(),
  data: z.base64().min(1).optional(),
});

const step = z.object({ type: z.string(), content: z.array(block).optional() });
const interaction = z.object({ steps: z.array(step) });

// The call was answered, so it may be billed whatever it holds.
function parseInteraction(body: unknown): Exclude<DrawReply, { kind: 'rate-limited' }> {
  const parsed = interaction.safeParse(body);

  if (!parsed.success) {
    return {
      kind: 'failed',
      message: 'Gemini answered with a reply that nixie cannot read.',
      isBilled: true,
    };
  }

  const blocks = parsed.data.steps
    .filter((made) => made.type === 'model_output')
    .flatMap((made) => made.content ?? []);

  const picture = blocks.find((made) => made.type === 'image')?.data;

  if (picture !== undefined) {
    return {
      kind: 'image',
      bytes: Uint8Array.fromBase64(picture),
    };
  }

  // The model answered in words and drew nothing.
  const said = blocks.find((made) => made.type === 'text')?.text;

  return {
    kind: 'refused',
    message: said ?? 'Gemini drew no picture for this prompt.',
    isBilled: true,
  };
}

const count = z.int().min(0).max(10_000_000);
const modality = z.object({ modality: z.string(), tokens: count });

const usage = z.object({
  usage: z.object({
    total_input_tokens: count,
    total_output_tokens: count.optional(),
    total_thought_tokens: count.optional(),
    total_cached_tokens: z.literal(0).optional(),
    output_tokens_by_modality: z.array(modality).default([]),
  }),
});

// https://ai.google.dev/gemini-api/docs/pricing
const RATES: Readonly<Record<string, { input: number; text: number; image: number }>> = {
  'gemini-nano-banana-3': { input: 1.5, text: 7.5, image: 30 },
  'gemini-nano-banana-2.1': { input: 1.5, text: 7.5, image: 30 },
  'gemini-3.1-flash-image': { input: 0.5, text: 3, image: 60 },
  'gemini-3.1-flash-lite-image': { input: 0.25, text: 1.5, image: 30 },
};

function calculateCost(body: unknown, model: string | undefined) {
  const rates = model === undefined || !Object.hasOwn(RATES, model) ? undefined : RATES[model];

  if (rates === undefined) {
    return null;
  }

  const used = usage.safeParse(body).data?.usage;

  if (used === undefined) {
    return null;
  }

  const images = used.output_tokens_by_modality.find(
    (item) => item.modality.toLowerCase() === 'image',
  );

  const words = used.output_tokens_by_modality.find(
    (item) => item.modality.toLowerCase() === 'text',
  );

  if (images === undefined && words === undefined && used.total_output_tokens !== 0) {
    return null;
  }

  return (
    (used.total_input_tokens * rates.input +
      ((words?.tokens ?? 0) + (used.total_thought_tokens ?? 0)) * rates.text +
      (images?.tokens ?? 0) * rates.image) /
    1_000_000
  );
}
