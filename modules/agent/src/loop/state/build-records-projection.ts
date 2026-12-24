import type { EventEnvelope, FeatureKit, Projection, SubjectRef } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import { parseLoopClear } from './parse-loop-clear.ts';
import type { LoopTables } from './types.ts';

// Copies each event's envelope, whose clear part holds no words, so a rebuild gives the same rows.
// An erasure flags the row, so the next request knows the transcript lost words. An event that the
// loop can't read is refused here, so a start fails in place of a later turn.
export function buildRecordsProjection(kit: FeatureKit<LoopScope>): Projection<LoopTables> {
  return kit.projection({
    name: 'records',
    version: 8,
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

  parseLoopClear(event);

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
      references_json: JSON.stringify(collectQuoted(event)),
    })
    .onConflict((conflict) => conflict.column('event_id').doUpdateSet({ erased: erasedFlag }))
    .execute();
}

function collectQuoted(event: EventEnvelope): SubjectRef[] {
  return event.references
    .filter((reference) => reference.role === 'copies' || reference.role === 'quotes')
    .map((reference) => ({ type: reference.target.type, id: reference.target.id }));
}
