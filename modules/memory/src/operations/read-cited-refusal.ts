import type { WriteTx } from '@heynixie/core';
import type { Refused } from '../types.ts';

// Each cited event must exist and still hold its payload, so a source the item shows is real.
export function readCitedRefusal(tx: WriteTx, eventIDs: readonly string[]): Refused | undefined {
  const unknown = eventIDs.filter((eventID) => {
    const opened = tx.attempt((scoped) => scoped.readPayload(eventID));

    return opened.kind === 'threw' || opened.value.kind === 'erased';
  });

  return unknown.length === 0
    ? undefined
    : {
        kind: 'refused',
        code: 'UNKNOWN_EVENT',
        message: `no readable event ${unknown.join(', ')}; cite only event IDs from the conversation`,
      };
}
