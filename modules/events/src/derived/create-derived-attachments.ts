import type { ReadTransaction } from '@heynixie/storage';
import { sealBytes, unsealBytes } from '../crypto/seal-bytes.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { findKeyRingIssue } from '../log/find-key-ring-issue.ts';
import { openDataKey } from '../log/read-envelope.ts';
import type { EventLog, KeyRing, KeyRingCheck } from '../types.ts';
import { buildDerivedSealContext } from './build-derived-seal-context.ts';

// Bytes such as search vectors, sealed under their source event's own key, outside the payload's
// sealed attachment list, and erased with the event. Not an event: no seq, no projection, no import.
export function createDerivedAttachments(
  keyRing: KeyRing,
  checkKeyRing: (tx: ReadTransaction) => Promise<KeyRingCheck>,
): EventLog['derived'] {
  return {
    put: async (tx, draft) => {
      const keyRingCheck = await checkKeyRing(tx);

      const keyRingIssue = findKeyRingIssue(keyRingCheck);

      if (keyRingIssue !== null) {
        throw new Error(`cannot store derived ${draft.name}: ${keyRingIssue}`);
      }

      const db = EVENTS_OWNER.toTables(tx);

      const source = await db
        .selectFrom('events_log')
        .select(['kind', 'key_id', 'erased'])
        .where('event_id', '=', draft.eventID)
        .executeTakeFirst();

      if (source === undefined) {
        return 'source-missing';
      }

      if (source.erased === 1 || source.key_id === null) {
        return 'source-erased';
      }

      const dataKey = await openDataKey(tx, keyRing, draft.eventID, source.key_id);

      const context = buildDerivedSealContext(
        draft.eventID,
        source.kind,
        draft.name,
        draft.producer,
      );

      await db
        .insertInto('events_derived')
        .values({
          event_id: draft.eventID,
          name: draft.name,
          producer: draft.producer,
          content: sealBytes(dataKey(), draft.bytes, context),
        })
        .onConflict((conflict) =>
          conflict.columns(['event_id', 'name']).doUpdateSet((eb) => ({
            producer: eb.ref('excluded.producer'),
            content: eb.ref('excluded.content'),
          })),
        )
        .execute();

      return 'stored';
    },
    read: async (tx, eventID, name) => {
      const db = EVENTS_OWNER.toTables(tx);

      const row = await db
        .selectFrom('events_derived')
        .innerJoin('events_log', 'events_log.event_id', 'events_derived.event_id')
        .select([
          'events_derived.producer',
          'events_derived.content',
          'events_log.kind',
          'events_log.key_id',
        ])
        .where('events_derived.event_id', '=', eventID)
        .where('events_derived.name', '=', name)
        .where('events_log.erased', '=', 0)
        .executeTakeFirst();

      if (row?.key_id === null || row === undefined) {
        return { kind: 'missing' };
      }

      const keyID = row.key_id;

      try {
        const dataKey = await openDataKey(tx, keyRing, eventID, keyID);

        const context = buildDerivedSealContext(eventID, row.kind, name, row.producer);

        return {
          kind: 'present',
          producer: row.producer,
          bytes: unsealBytes(dataKey(), row.content, context),
        };
      } catch {
        return { kind: 'unreadable' };
      }
    },
  };
}
