import type { EventEnvelope, JsonObject } from '@heynixie/kernel';
import { COPY_KINDS } from './constants.ts';

// An event's payload without the key that opens the copy of a request, for whoever copies the log out.
// Every other payload stays as it is.
export function toKeylessCopyPayload(
  event: Pick<EventEnvelope, 'kind'>,
  payload: JsonObject,
): JsonObject {
  if (event.kind !== COPY_KINDS.kept) {
    return payload;
  }

  const { key: _, ...rest } = payload;

  return rest;
}
