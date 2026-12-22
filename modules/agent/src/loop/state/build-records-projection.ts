import type { EventEnvelope, FeatureKit, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import type { LoopTables } from './types.ts';

// Copies each event's envelope, whose clear part holds no words, so a rebuild gives the same rows.
// An erasure flags the row, so the next request knows the transcript lost words.
export function buildRecordsProjection(kit: FeatureKit<LoopScope>): Projection<LoopTables> {
  return kit.projection({
    name: 'records',
    version: '3',
    kinds: Object.values(LOOP_KINDS),
    reset: async (db) => {
      await db.deleteFrom('agent_records').execute();
    },
    apply: async (db, event) => {
      await writeRecord(db, event, false);
    },
    forget: async (db, event) => {
      await writeRecord(db, event, true);
    },
  });
}

async function writeRecord(
  db: Transaction<LoopTables>,
  event: EventEnvelope,
  erased: boolean,
): Promise<void> {
  const erasedFlag = erased ? 1 : 0;

  await db
    .insertInto('agent_records')
    .values({
      event_id: event.eventID,
      seq: event.seq,
      at_ms: event.atMs,
      thread_id: event.subject.id,
      kind: event.kind,
      clear_json: JSON.stringify(event.clear),
      erased: erasedFlag,
    })
    .onConflict((conflict) => conflict.column('event_id').doUpdateSet({ erased: erasedFlag }))
    .execute();
}
