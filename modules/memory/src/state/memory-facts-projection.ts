import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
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
  version: '1',
  kinds: MEMORY_ITEM_KINDS,
  reset: async (db) => {
    await toOwnTables(db).deleteFrom('memory_facts').execute();
    await toOwnTables(db).deleteFrom('memory_notices').execute();
  },
  apply: async (db, event) => {
    const own = toOwnTables(db);
    const clear = parseMemoryClear(event.clear, event.eventID);
    const memory = clear.memory;

    if (isContentKind(event.kind)) {
      invariant(
        memory.subject !== undefined && memory.provenance !== undefined,
        () => `memory version ${event.eventID} lacks its subject or provenance`,
      );

      await own
        .insertInto('memory_facts')
        .values({
          item_id: event.subject.id,
          version: clear.version,
          subject: memory.subject,
          provenance: memory.provenance,
          until_ms: memory.untilMs ?? null,
        })
        .onConflict((conflict) => conflict.columns(['item_id', 'version']).doNothing())
        .execute();
    }

    if (event.origin === 'native' && memory.byOwner === false) {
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

function isContentKind(kind: string): boolean {
  return kind === WRITTEN_KIND || kind === EDITED_KIND;
}

// An erased change leaves no notice. An erased version leaves no facts, so nothing about it shows.
async function forgetMemoryEvent(
  db: Transaction<MemoryOwnTables>,
  envelope: EventEnvelope,
): Promise<void> {
  await db.deleteFrom('memory_notices').where('change_id', '=', envelope.eventID).execute();

  if (isContentKind(envelope.kind)) {
    const clear = parseMemoryClear(envelope.clear, envelope.eventID);

    await db
      .deleteFrom('memory_facts')
      .where('item_id', '=', envelope.subject.id)
      .where('version', '=', clear.version)
      .execute();
  }
}
