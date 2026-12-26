import { UnreadableEventError } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import type { StoredBody } from '../items/build-memory-items.ts';
import { parseItemBody } from '../items/parse-item-body.ts';

// Search holds no text for an item whose version this release can't read. The older version's text
// would find an item that recall can't show, in the place of one that it can.
export function pickReadableBody(eventKind: string, payload: JsonObject): StoredBody | null {
  try {
    return parseItemBody(eventKind, payload);
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return null;
    }

    throw error;
  }
}
