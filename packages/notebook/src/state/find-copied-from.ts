import type { EventEnvelope } from '@heynixie/core';
import { COPIED_FROM_ROLE, EVENT_TARGET_TYPE } from '../constants.ts';

// The history event an imported notebook event was copied from, which forgetting the note erases.
// Only the import writes such a reference; on a native event it is ignored, so no notebook event
// can make a forget erase another feature's event.
export function findCopiedFrom(event: Pick<EventEnvelope, 'origin' | 'references'>): string | null {
  if (event.origin !== 'imported') {
    return null;
  }

  const reference = event.references.find(
    (candidate) =>
      candidate.role === COPIED_FROM_ROLE && candidate.target.type === EVENT_TARGET_TYPE,
  );

  return reference?.target.id ?? null;
}
