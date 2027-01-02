import { ERASED_KIND } from '@heynixie/events';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { parseVersionsClear } from '@heynixie/versions';
import type { Transaction } from 'kysely';
import {
  ACTION_SOURCE_TYPE,
  EDITED_KIND,
  MEMORY_ITEM_TYPE,
  NOTICE_ACTION_ROLE,
  WRITTEN_KIND,
} from '../constants.ts';
import type { MemoryOwnTables, MemoryTables } from '../types.ts';
import { parseMemoryClear } from './parse-memory-clear.ts';
import type { ParsedClear } from './parse-memory-clear.ts';
import { toOwnTables } from './to-own-tables.ts';

const MEMORY_ITEM_KINDS = [
  WRITTEN_KIND,
  EDITED_KIND,
  'memory.item-retired',
  'memory.item-restored',
];

// Reads only the envelope, never a payload or the clock, so a rebuild gives the same rows. Each
// version's clear facts and local changes. Keep imported end-time facts for history alone.
export const memoryFactsProjection: Projection<MemoryTables> = {
  name: 'facts',
  version: 10,
  kinds: [...MEMORY_ITEM_KINDS, ERASED_KIND],
  reset: async (db) => {
    const own = toOwnTables(db);

    await own.deleteFrom('memory_facts').execute();
    await own.deleteFrom('memory_changes').execute();
  },
  apply: async (db, event) => {
    const own = toOwnTables(db);

    if (event.kind === ERASED_KIND) {
      if (event.subject.type === MEMORY_ITEM_TYPE && event.origin === 'native') {
        await own
          .insertInto('memory_changes')
          .values({
            change_id: event.eventID,
            action_id: null,
            item_id: event.subject.id,
            seq: event.seq,
            made_by: 'owner',
            thread_id: null,
            move_id: null,
            is_news: 1,
          })
          .execute();
      }

      return;
    }

    const clear = parseMemoryClear(event.kind, event.clear);

    if (clear.kind === 'version') {
      await writeVersionFacts(own, event, clear);
    }

    const maker = clear.maker;

    if (
      maker !== null &&
      (event.origin === 'native' || (clear.kind === 'state-change' && maker.madeBy === 'end-time'))
    ) {
      const isNews =
        event.origin === 'native' &&
        (clear.kind !== 'version' || clear.wordsVersion === clear.version);

      const action = event.references.find(
        (reference) =>
          reference.role === NOTICE_ACTION_ROLE && reference.target.type === ACTION_SOURCE_TYPE,
      );

      await own
        .insertInto('memory_changes')
        .values({
          change_id: event.eventID,
          action_id: action?.target.id ?? null,
          item_id: event.subject.id,
          seq: event.seq,
          made_by: maker.madeBy,
          thread_id: maker.threadID,
          move_id: maker.moveID,
          is_news: isNews ? 1 : 0,
        })
        .execute();
    }
  },
  forget: (db, envelope) => forgetMemoryEvent(toOwnTables(db), envelope),
};

async function writeVersionFacts(
  db: Transaction<MemoryOwnTables>,
  event: EventEnvelope,
  clear: Extract<ParsedClear, { kind: 'version' }>,
): Promise<void> {
  await db
    .insertInto('memory_facts')
    .values({
      item_id: event.subject.id,
      version: clear.version,
      subject: clear.subject,
      provenance: clear.provenance,
      until_ms: clear.untilMs,
      words_version: clear.wordsVersion,
      edited_version: clear.editedVersion,
      is_approved: clear.isApproved ? 1 : 0,
      is_by_owner: clear.writer.byOwner ? 1 : 0,
      thread_id: clear.writer.threadID,
      model: clear.writer.model,
    })
    .onConflict((conflict) => conflict.columns(['item_id', 'version']).doNothing())
    .execute();
}

// An erased change leaves no notice and no news. An erased version leaves no facts, so nothing about
// it shows. It reads none of memory's own fields, so one that doesn't fit never stops a forget.
async function forgetMemoryEvent(
  db: Transaction<MemoryOwnTables>,
  envelope: EventEnvelope,
): Promise<void> {
  await db.deleteFrom('memory_changes').where('change_id', '=', envelope.eventID).execute();

  if (envelope.kind === WRITTEN_KIND || envelope.kind === EDITED_KIND) {
    const clear = parseVersionsClear(envelope.kind, envelope.clear);

    await db
      .deleteFrom('memory_facts')
      .where('item_id', '=', envelope.subject.id)
      .where('version', '=', clear.version)
      .execute();
  }
}
