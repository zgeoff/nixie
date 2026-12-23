import { UnreadableEventError } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import type { StoredBody } from '../items/build-memory-items.ts';
import { parseItemBody } from '../items/parse-item-body.ts';

// Null for a version that this release can't read. Search leaves that item out and keeps the
// others, and a read of the item answers damaged.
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
