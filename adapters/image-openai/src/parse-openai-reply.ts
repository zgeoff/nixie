import { z } from 'zod';
import { parseJSON } from './parse-json.ts';
import { parseRetryAfterMs } from './parse-retry-after-ms.ts';
import type { DrawReply } from './types.ts';

const drawnPicture = z.object({ b64_json: z.base64().min(1) });
const drawnReply = z.object({ data: z.tuple([drawnPicture]).rest(z.unknown()) });
const words = z.string().nullish();
const details = z.object({ moderation_stage: words }).nullish();

const errorBody = z.object({
  code: words,
  message: words,
  moderation_details: details,
});

const errorReply = z.object({ error: errorBody });

// What the API says, as one of the answers that a draw can get.
export function parseOpenAIReply(
  response: Pick<Response, 'headers' | 'status'>,
  text: string,
  model?: string,
): DrawReply {
  const body = parseJSON(text);

  if (response.status === 200) {
    const drawn = drawnReply.safeParse(body);
    const reportedDollars = calculateCost(body, model);

    // The call was answered, so it may be billed.
    return drawn.success
      ? {
          kind: 'image',
          bytes: Uint8Array.fromBase64(drawn.data.data[0].b64_json),
          ...(reportedDollars === null ? {} : { reportedDollars }),
        }
      : {
          kind: 'failed',
          message: 'OpenAI answered with no picture that nixie can read.',
          isBilled: true,
          ...(reportedDollars === null ? {} : { reportedDollars }),
        };
  }

  const error = errorReply.safeParse(body).data?.error;
  const said = error?.message ?? 'it gave no reason';

  if (error?.code === 'moderation_blocked') {
    return {
      kind: 'refused',
      message: said,

      // a block of the output comes after the picture was drawn
      isBilled: error.moderation_details?.moderation_stage === 'output',
    };
  }

  const message = `OpenAI answered ${String(response.status)}: ${said}`;

  return response.status === 429
    ? { kind: 'rate-limited', retryAfterMs: parseRetryAfterMs(response.headers), message }
    : { kind: 'failed', message, isBilled: false };
}

const count = z.int().min(0).max(10_000_000);
const noCache = z.literal(0).optional();

const usage = z.object({
  usage: z.object({
    input_tokens_details: z.object({
      text_tokens: count,
      image_tokens: count,
      cached_tokens: noCache,
    }),
    output_tokens: count,
  }),
});

// https://developers.openai.com/api/docs/models/gpt-image-2.6-flare
function calculateCost(body: unknown, model: string | undefined) {
  if (
    model === undefined ||
    !/^gpt-image-2\.[56]-(?:flare|sunburst)(?:-\d{4}-\d{2}-\d{2})?$/u.test(model)
  ) {
    return null;
  }

  const used = usage.safeParse(body).data?.usage;

  if (used === undefined) {
    return null;
  }

  return (
    (used.input_tokens_details.text_tokens * 5 +
      used.input_tokens_details.image_tokens * 8 +
      used.output_tokens * 30) /
    1_000_000
  );
}
