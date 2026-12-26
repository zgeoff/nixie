import type { EventEnvelope } from '@heynixie/events';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { Store } from '@heynixie/storage';

const MAX_EVENTS = 1000;

// Every envelope in the store's event log, oldest first, read through the events package. Reading
// envelopes opens no payload, so the key ring here needs no match with the host's.
export function readLogEvents(store: Store): Promise<readonly EventEnvelope[]> {
  const log = openEventLog({
    keyRing: openLocalKeyRing(new Uint8Array(32)),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [],
    inMemory: [],
  });

  return store.withReadTransaction((tx) => log.read(tx, { limit: MAX_EVENTS }));
}
