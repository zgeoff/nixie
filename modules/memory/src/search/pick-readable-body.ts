import { UnreadableEventError } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import type { StoredBody } from '../items/build-memory-items.ts';
import { parseItemBody } from '../items/parse-item-body.ts';

// Null for a version that this release can't read. Search then holds no text for the item, because the
// older version's text would find an item that recall can't show, in the place of one that it can.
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
