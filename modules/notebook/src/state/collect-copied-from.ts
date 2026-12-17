import type { EventEnvelope } from '@heynixie/kernel';
import { COPIED_FROM_ROLE, EVENT_TARGET_TYPE } from '../constants.ts';

// The history events an imported notebook event was copied from, in reference order, which
// forgetting the note erases. Only the import writes such a reference; on a native event it is
// ignored, so no notebook event can make a forget erase another feature's event.
export function collectCopiedFrom(event: Pick<EventEnvelope, 'origin' | 'references'>): string[] {
  if (event.origin !== 'imported') {
    return [];
  }

  return event.references
    .filter(
      (candidate) =>
        candidate.role === COPIED_FROM_ROLE && candidate.target.type === EVENT_TARGET_TYPE,
    )
    .map((reference) => reference.target.id);
}
