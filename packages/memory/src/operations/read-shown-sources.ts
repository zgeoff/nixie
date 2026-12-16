import type { WriteTx } from '@heynixie/core';
import type { ShownSource } from '../types.ts';

// Each cited event, shown as forgotten once it is gone. The item stays either way.
export function readShownSources(tx: WriteTx, eventIDs: readonly string[]): ShownSource[] {
  return eventIDs.map((eventID) => {
    const opened = tx.attempt((scoped) => scoped.readPayload(eventID));

    return { eventID, isForgotten: opened.kind === 'threw' || opened.value.kind === 'erased' };
  });
}
