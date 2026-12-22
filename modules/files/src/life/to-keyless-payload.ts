import type { EventEnvelope, JsonObject } from '@heynixie/kernel';
import { FILE_KINDS } from '../constants.ts';

// An event's payload without the key that opens a file's bytes, for whoever copies the log out. Every
// other payload stays as it is.
export function toKeylessPayload(
  event: Pick<EventEnvelope, 'kind'>,
  payload: JsonObject,
): JsonObject {
  if (event.kind !== FILE_KINDS.saved) {
    return payload;
  }

  const { key: _, ...rest } = payload;

  return rest;
}
