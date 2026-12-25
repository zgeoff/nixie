import { z } from 'zod';
import { parseJSON } from './parse-json.ts';
import { parseRetryAfterMs } from './parse-retry-after-ms.ts';
import type { DrawReply } from './types.ts';

const drawnPicture = z.object({ b64_json: z.base64().min(1) });
const drawnReply = z.object({ data: z.tuple([drawnPicture]).rest(z.unknown()) });
const words = z.string().nullish();
const details = z.object({ moderation_stage: words }).nullish();

const errorBody = z.object({
  type: words,
  code: words,
  message: words,
  moderation_details: details,
});

const errorReply = z.object({ error: errorBody });

// What the API says, as one of the answers that a draw can get.
export function parseOpenAIReply(
  response: Pick<Response, 'headers' | 'status'>,
  text: string,
): DrawReply {
  const body = parseJSON(text);

  if (response.status === 200) {
    const drawn = drawnReply.safeParse(body);

    // The call was answered, so it may be billed.
    return drawn.success
      ? { kind: 'image', bytes: Uint8Array.fromBase64(drawn.data.data[0].b64_json) }
      : {
          kind: 'failed',
          message: 'OpenAI answered with no picture that nixie can read.',
          isBilled: true,
        };
  }

  // OpenAI's own words can quote part of the key, so neither answer repeats them.
  if (response.status === 403) {
    return {
      kind: 'failed',
      message: 'OpenAI refused the API key, or the key may not use this model.',
      isBilled: false,
    };
  }

  if (response.status === 401) {
    return { kind: 'failed', message: 'OpenAI refused the API key.', isBilled: false };
  }

  const error = errorReply.safeParse(body).data?.error;
  const said = error?.message ?? 'it gave no reason';
  const isBlocked = error?.code === 'moderation_blocked';

  if (isBlocked || error?.type === 'image_generation_user_error') {
    const stage = error.moderation_details?.moderation_stage ?? null;

    return {
      kind: 'refused',
      message: said,

      // A block of the output comes after the picture was drawn, and OpenAI can leave the stage out.
      isBilled: stage === null ? isBlocked : stage !== 'input',
    };
  }

  const message = `OpenAI answered ${String(response.status)}: ${said}`;

  return response.status === 429
    ? { kind: 'rate-limited', retryAfterMs: parseRetryAfterMs(response.headers), message }
    : { kind: 'failed', message, isBilled: canBeBilled(response.status) };
}

// OpenAI doesn't say whether a draw that its server failed is billed, and the picture may have been
// drawn by then. An overloaded server answers 503 before it draws.
function canBeBilled(status: number): boolean {
  return status === 408 || (status >= 500 && status !== 503);
}
