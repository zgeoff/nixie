import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { EVENTS_OWNER } from '../log/events-owner.ts';

export interface SealedEvent {
  readonly kind: string;
  readonly subjectID: string;
}

// Reads the sealed payload of the one event of a kind on a subject, as the store keeps it, so a test
// can look for those bytes on disk. Throws when there is no such event, or its payload is erased.
export async function readSealedPayload(store: Store, event: SealedEvent): Promise<Uint8Array> {
  const row = await store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('payload')
      .where('kind', '=', event.kind)
      .where('subject_id', '=', event.subjectID)
      .executeTakeFirstOrThrow(),
  );

  invariant(row.payload !== null, `the ${event.kind} event has no sealed payload`);

  return row.payload;
}
