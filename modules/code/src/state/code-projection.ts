import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { CODE_KINDS } from '../constants.ts';
import type { CodeTables } from '../types.ts';
import { parseRunClear } from './parse-run-clear.ts';
import { parseSentClear } from './parse-sent-clear.ts';

// Reads only each event's clear fields, which a forget keeps, so a rebuild gives the same rows. The
// rows of a run stay after a forget, because its files can outlive its output. The row of a sent file
// goes.
export const codeProjection: Projection<CodeTables> = {
  name: 'runs',
  version: 8,
  kinds: [CODE_KINDS.ran, CODE_KINDS.runImported, CODE_KINDS.fileSent],
  reset: async (db) => {
    await db.deleteFrom('code_runs').execute();
    await db.deleteFrom('code_outputs').execute();
    await db.deleteFrom('code_sends').execute();
  },
  apply: (db, event) =>
    event.kind === CODE_KINDS.fileSent ? writeSent(db, event) : writeRun(db, event),
  forget: async (db, event) => {
    if (event.kind === CODE_KINDS.fileSent) {
      await db.deleteFrom('code_sends').where('event_id', '=', event.eventID).execute();

      return;
    }

    await writeRun(db, event);
  },
};

type CodeDb = Transaction<CodeTables>;

async function writeSent(db: CodeDb, event: EventEnvelope): Promise<void> {
  const clear = parseSentClear(event.kind, event.clear);

  await db
    .insertInto('code_sends')
    .values({ event_id: event.eventID, file_id: clear.file })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

async function writeRun(db: CodeDb, event: EventEnvelope): Promise<void> {
  const clear = parseRunClear(event.kind, event.clear);

  const streams = new Set(clear.streams);

  await db
    .insertInto('code_runs')
    .values({
      run_id: event.subject.id,
      event_id: event.eventID,
      is_imported: event.kind === CODE_KINDS.runImported ? 1 : 0,
    })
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
