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

  const error = errorReply.safeParse(body).data?.error;
  const said = error?.message ?? 'it gave no reason';

  if (error?.code === 'moderation_blocked' || error?.type === 'image_generation_user_error') {
    return {
      kind: 'refused',
      message: said,

      // A block of the output comes after the picture was drawn.
      isBilled: (error.moderation_details?.moderation_stage ?? 'input') !== 'input',
    };
  }

  const message = `OpenAI answered ${String(response.status)}: ${said}`;

  return response.status === 429
    ? { kind: 'rate-limited', retryAfterMs: parseRetryAfterMs(response.headers), message }
    : { kind: 'failed', message, isBilled: false };
}
