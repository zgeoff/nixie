import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { z } from 'zod';
import { CODE_KINDS } from '../constants.ts';
import type { CodeTables } from '../types.ts';
import { parseRunClear } from './parse-run-clear.ts';

// Reads only each event's clear fields, which a forget keeps, so a rebuild gives the same rows. The
// rows of a code run stay after a forget, because its files can outlive its output. The row of a
// sent file goes with the code run that wrote it, or with the file when no code run did.
export const codeProjection: Projection<CodeTables> = {
  name: 'runs',
  version: 7,
  kinds: [CODE_KINDS.ran, CODE_KINDS.runImported, CODE_KINDS.fileSent],
  reset: async (db) => {
    await db.deleteFrom('code_runs').execute();
    await db.deleteFrom('code_outputs').execute();
    await db.deleteFrom('code_sends').execute();
  },
  apply: (db, event) =>
    event.kind === CODE_KINDS.fileSent ? insertSend(db, event) : insertRun(db, event),
  forget: (db, event) =>
    event.kind === CODE_KINDS.fileSent ? removeSend(db, event) : insertRun(db, event),
};

type CodeDb = Transaction<CodeTables>;

const storedSend = z.object({ file: z.string() });

async function insertSend(db: CodeDb, event: EventEnvelope): Promise<void> {
  const clear = parseStored(event.kind, storedSend, event.clear);

  await db
    .insertInto('code_sends')
    .values({ event_id: event.eventID, file_id: clear.file })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

async function insertRun(db: CodeDb, event: EventEnvelope): Promise<void> {
  const clear = parseRunClear(event.kind, event.clear);

  const streams = new Set(clear.streams);

  await db
    .insertInto('code_runs')
    .values({ run_id: event.subject.id, event_id: event.eventID })
    .onConflict((conflict) => conflict.doNothing())
    .execute();

  for (const fileID of clear.files) {
    await db
      .insertInto('code_outputs')
      .values({
        file_id: fileID,
        run_id: event.subject.id,
        event_id: event.eventID,
        is_stream: streams.has(fileID) ? 1 : 0,
      })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
}

async function removeSend(db: CodeDb, event: EventEnvelope): Promise<void> {
  await db.deleteFrom('code_sends').where('event_id', '=', event.eventID).execute();
}
