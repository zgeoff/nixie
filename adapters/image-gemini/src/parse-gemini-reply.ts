import { z } from 'zod';
import { parseJSON } from './parse-json.ts';
import { parseRetryAfterMs } from './parse-retry-after-ms.ts';
import type { DrawReply } from './types.ts';

const errorReply = z.object({ error: z.object({ message: z.string().nullish() }) });

// The API refuses a prompt with the status of a bad request, and only its words tell the two apart.
const BLOCKED_WORDS = /safety|blocked|prohibited|policy/iu;

// What the API says, as one of the answers that a draw can get.
export function parseGeminiReply(
  response: Pick<Response, 'headers' | 'status'>,
  text: string,
): DrawReply {
  const body = parseJSON(text);

  if (response.status === 200) {
    return parseInteraction(body);
  }

  // Google's own words can quote part of the key, so neither answer repeats them.
  if (response.status === 403) {
    return {
      kind: 'failed',
      message: 'Google refused the API key, or the key may not use this model.',
      isBilled: false,
    };
  }

  if (response.status === 401) {
    return { kind: 'failed', message: 'Google refused the API key.', isBilled: false };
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
function parseInteraction(body: unknown): DrawReply {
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
    return { kind: 'image', bytes: Uint8Array.fromBase64(picture) };
  }

  // The model answered in words and drew nothing.
  const said = blocks.find((made) => made.type === 'text')?.text;

  return {
    kind: 'refused',
    message: said ?? 'Gemini drew no picture for this prompt.',
    isBilled: true,
  };
}
