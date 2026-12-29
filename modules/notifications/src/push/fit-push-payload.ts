import type { PushPayload } from '../types.ts';
import { MAX_CONTENT_BYTES } from './cipher/encrypt-record.ts';

const CUT_MARK = '…';

// Cuts the text so the whole payload fits the one record of a push, which a browser's push service
// takes no more of. It cuts whole characters, and counts the bytes that each takes in JSON.
export function fitPushPayload(payload: PushPayload): PushPayload {
  if (countJSONBytes(payload) <= MAX_CONTENT_BYTES) {
    return payload;
  }

  const budget = MAX_CONTENT_BYTES - countJSONBytes({ ...payload, text: CUT_MARK });
  let used = 0;
  let kept = '';

  for (const character of payload.text) {
    // Without the quotes around it.
    used += countJSONBytes(character) - 2;

    if (used > budget) {
      break;
    }

    kept += character;
  }

  return { ...payload, text: `${kept}${CUT_MARK}` };
}

function countJSONBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value));
}
