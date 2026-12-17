import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CODE_KINDS } from '../constants.ts';
import type { CodeTables } from '../types.ts';

// Reads only each event's clear fields, so a rebuild gives the same rows, and forgetting an event
// removes every row it added.
export const codeProjection: Projection<CodeTables> = {
  name: 'runs',
  version: '3',
  kinds: [
    CODE_KINDS.ran,
    CODE_KINDS.fileWritten,
    CODE_KINDS.fileSent,
    CODE_KINDS.runImported,
    CODE_KINDS.fileImported,
    CODE_KINDS.sendImported,
  ],
  reset: async (db) => {
    await db.deleteFrom('code_runs').execute();
    await db.deleteFrom('code_files').execute();
    await db.deleteFrom('code_sends').execute();
  },
  apply: (db, event) => applyCodeEvent(db, event),
  forget: (db, event) => forgetCodeEvent(db, event),
};

type CodeDb = Transaction<CodeTables>;

const ranClear = z.object({ scope: z.string() });

const fileWrittenClear = z.object({
  scope: z.string(),
  runID: z.string(),
  bytes: z.int(),
  mediaType: z.string(),
});

const fileSentClear = z.object({ scope: z.string() });

async function applyCodeEvent(db: CodeDb, event: EventEnvelope): Promise<void> {
  await match(event.kind)
    .with(CODE_KINDS.ran, CODE_KINDS.runImported, async () => {
      const clear = parseClear(ranClear, event);

      await db
        .insertInto('code_runs')
        .values({ run_id: event.subject.id, event_id: event.eventID, scope: clear.scope })
        .execute();
    })
    .with(CODE_KINDS.fileWritten, CODE_KINDS.fileImported, async () => {
      const clear = parseClear(fileWrittenClear, event);

      await db
        .insertInto('code_files')
        .values({
          file_id: event.subject.id,
          run_id: clear.runID,
          event_id: event.eventID,
          scope: clear.scope,
          bytes: clear.bytes,
          media_type: clear.mediaType,
        })
        .execute();
    })
    .with(CODE_KINDS.fileSent, CODE_KINDS.sendImported, async () => {
      const clear = parseClear(fileSentClear, event);

      await db
        .insertInto('code_sends')
        .values({ event_id: event.eventID, file_id: event.subject.id, scope: clear.scope })
        .execute();
    })
    .otherwise(() => {
      invariant(false, `the code projection got an event of kind ${event.kind}`);
    });
}

function parseClear<T>(schema: z.ZodType<T>, event: EventEnvelope): T {
  const parsed = schema.safeParse(event.clear);

  invariant(parsed.success, () => `the code event ${event.eventID} has bad clear fields`);

  return parsed.data;
}

async function forgetCodeEvent(db: CodeDb, event: EventEnvelope): Promise<void> {
  await db.deleteFrom('code_runs').where('event_id', '=', event.eventID).execute();
  await db.deleteFrom('code_files').where('event_id', '=', event.eventID).execute();
  await db.deleteFrom('code_sends').where('event_id', '=', event.eventID).execute();
}
