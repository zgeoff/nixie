import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { z } from 'zod';
import {
  EDITED_KIND,
  LINKED_KIND,
  TOOL_USE_KEPT_KIND,
  UNLINKED_KIND,
  WRITTEN_KIND,
} from '../constants.ts';
import type { MomentOwnTables, MomentTables } from '../types.ts';
import { parseMomentClear } from './parse-moment-clear.ts';
import { parseToolUseClear } from './parse-tool-use-clear.ts';

// Reads only the envelope, so a rebuild gives the same rows. Every version of a moment goes in one
// forget, and takes the moment's rows with it.
export const stretchesProjection: Projection<MomentTables> = {
  name: 'stretches',
  version: 1,
  kinds: [WRITTEN_KIND, EDITED_KIND, TOOL_USE_KEPT_KIND, LINKED_KIND, UNLINKED_KIND],
  reset: async (db) => {
    const own = toOwnTables(db);

    await own.deleteFrom('moments_stretches').execute();
    await own.deleteFrom('moments_tool_uses').execute();
    await own.deleteFrom('moments_links').execute();
  },
  apply: async (db, event) => {
    const own = toOwnTables(db);

    await match(event.kind)
      .with(WRITTEN_KIND, () => writeStretch(own, event))
      .with(EDITED_KIND, () => updateStretch(own, event))
      .with(TOOL_USE_KEPT_KIND, () => writeToolUse(own, event))
      .with(LINKED_KIND, () => writeLink(own, event))
      .with(UNLINKED_KIND, () => removeLink(own, event))
      .otherwise(() => Promise.resolve());
  },
  forget: async (db, event) => {
    const own = toOwnTables(db);

    await match(event.kind)
      .with(WRITTEN_KIND, EDITED_KIND, () => removeMoment(own, event.subject.id))
      .with(TOOL_USE_KEPT_KIND, () => keepForgottenToolUse(own, event))
      .with(LINKED_KIND, async () => {
        await own.deleteFrom('moments_links').where('event_id', '=', event.eventID).execute();
      })
      .otherwise(() => Promise.resolve());
  },
};

function toOwnTables(db: Transaction<MomentTables>): Transaction<MomentOwnTables> {
  return db;
}

async function writeStretch(db: Transaction<MomentOwnTables>, event: EventEnvelope): Promise<void> {
  const clear = parseMomentClear(event.kind, event.clear);

  await db
    .insertInto('moments_stretches')
    .values({
      moment_id: event.subject.id,
      thread_id: clear.threadID,
      first_seq: clear.firstSeq,
      last_seq: clear.lastSeq,
      kept_at_ms: event.atMs,
      kept_seq: event.seq,
      edited_at_ms: null,
      reflection_count: clear.reflectionCount,
    })
    .execute();
}

async function updateStretch(
  db: Transaction<MomentOwnTables>,
  event: EventEnvelope,
): Promise<void> {
  const clear = parseMomentClear(event.kind, event.clear);

  await db
    .updateTable('moments_stretches')
    .set({
      first_seq: clear.firstSeq,
      last_seq: clear.lastSeq,
      edited_at_ms: event.atMs,
      reflection_count: clear.reflectionCount,
    })
    .where('moment_id', '=', event.subject.id)
    .execute();
}

async function writeToolUse(db: Transaction<MomentOwnTables>, event: EventEnvelope): Promise<void> {
  const clear = parseToolUseClear(event.clear);

  await db
    .insertInto('moments_tool_uses')
    .values({
      event_id: event.eventID,
      moment_id: clear.momentID,
      seq: clear.seq,
      position: clear.position,
      at_ms: clear.atMs,
      action_id: clear.actionID,
      name: clear.name,
      outcome: clear.outcome,
    })
    .onConflict((conflict) => conflict.column('event_id').doNothing())
    .execute();
}

const linkClear = z.object({ itemType: z.string(), itemID: z.string() });

async function writeLink(db: Transaction<MomentOwnTables>, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, linkClear, event.clear);

  await db
    .insertInto('moments_links')
    .values({
      event_id: event.eventID,
      moment_id: event.subject.id,
      item_type: clear.itemType,
      item_id: clear.itemID,
    })
    .execute();
}

async function removeLink(db: Transaction<MomentOwnTables>, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, linkClear, event.clear);

  await db
    .deleteFrom('moments_links')
    .where('moment_id', '=', event.subject.id)
    .where('item_type', '=', clear.itemType)
    .where('item_id', '=', clear.itemID)
    .execute();
}

async function removeMoment(db: Transaction<MomentOwnTables>, momentID: string): Promise<void> {
  await db.deleteFrom('moments_stretches').where('moment_id', '=', momentID).execute();
  await db.deleteFrom('moments_tool_uses').where('moment_id', '=', momentID).execute();
  await db.deleteFrom('moments_links').where('moment_id', '=', momentID).execute();
}

// A forget of the action takes the words of its copy alone, so the moment still says which tool ran
// there. The rows of a forgotten moment are gone, and stay gone.
async function keepForgottenToolUse(
  db: Transaction<MomentOwnTables>,
  event: EventEnvelope,
): Promise<void> {
  const clear = parseToolUseClear(event.clear);

  const stretch = await db
    .selectFrom('moments_stretches')
    .select('moment_id')
    .where('moment_id', '=', clear.momentID)
    .executeTakeFirst();

  if (stretch !== undefined) {
    await writeToolUse(db, event);
  }
}
