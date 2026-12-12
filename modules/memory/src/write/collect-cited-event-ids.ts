import type { ImageRef } from './types';

// The events a write cites: the photo's message counts as a source whether or not the call cites
// it, so the decision and the stored sources see the same events.
export function collectCitedEventIDs(
  eventIDs: readonly number[],
  image: ImageRef | undefined,
): readonly number[] {
  if (image === undefined || eventIDs.includes(image.messageSequence)) {
    return eventIDs;
  }

  return [...eventIDs, image.messageSequence];
}
