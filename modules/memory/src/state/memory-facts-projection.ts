import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { parseVersionsClear } from '@heynixie/versions';
import type { Transaction } from 'kysely';
import { EDITED_KIND, WRITTEN_KIND } from '../constants.ts';
import type { MemoryOwnTables, MemoryTables } from '../types.ts';
import { parseMemoryClear } from './parse-memory-clear.ts';

const MEMORY_ITEM_KINDS = [
  WRITTEN_KIND,
  EDITED_KIND,
  'memory.item-retired',
  'memory.item-restored',
  'memory.item-flagged',
];

// Reads only the envelope, never a payload or the clock, so a rebuild gives the same rows. Each
// version's clear facts, and a notice for each change an actor other than the owner chose here. An
// imported change already happened elsewhere, so it gives no notice.
export const memoryFactsProjection: Projection<MemoryTables> = {
  name: 'facts',
  version: 2,
  kinds: MEMORY_ITEM_KINDS,
  reset: async (db) => {
    await toOwnTables(db).deleteFrom('memory_facts').execute();
    await toOwnTables(db).deleteFrom('memory_notices').execute();
  },
  apply: async (db, event) => {
    const own = toOwnTables(db);
    const clear = parseMemoryClear(event.kind, event.clear);

    if (clear.kind === 'version') {
      await own
        .insertInto('memory_facts')
        .values({
          item_id: event.subject.id,
          version: clear.version,
          subject: clear.subject,
          provenance: clear.provenance,
          until_ms: clear.untilMs,
        })
        .onConflict((conflict) => conflict.columns(['item_id', 'version']).doNothing())
        .execute();
    }

    if (event.origin === 'native' && clear.byOwner === false) {
      await own
        .insertInto('memory_notices')
        .values({ change_id: event.eventID, item_id: event.subject.id, seq: event.seq })
        .execute();
    }
  },
  forget: (db, envelope) => forgetMemoryEvent(toOwnTables(db), envelope),
};

function toOwnTables(db: Transaction<MemoryTables>): Transaction<MemoryOwnTables> {
  return db;
}

// An erased change leaves no notice. An erased version leaves no facts, so nothing about it shows.
// It reads no more than the version number, so another field that doesn't fit never stops a forget.
async function forgetMemoryEvent(
  db: Transaction<MemoryOwnTables>,
  envelope: EventEnvelope,
): Promise<void> {
  await db.deleteFrom('memory_notices').where('change_id', '=', envelope.eventID).execute();

  if (envelope.kind === WRITTEN_KIND || envelope.kind === EDITED_KIND) {
    const clear = parseVersionsClear(envelope.kind, envelope.clear);

    await db
      .deleteFrom('memory_facts')
      .where('item_id', '=', envelope.subject.id)
      .where('version', '=', clear.version)
      .execute();
  }
}
