import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { CODE_KINDS } from '../constants.ts';
import type { CodeTables } from '../types.ts';
import { parseRunClear } from './parse-run-clear.ts';

// Reads only each event's clear fields, which a forget keeps, so a rebuild gives the same rows. The
// rows stay after a forget, because the files of a run can outlive its output, unless the event lost
// its clear fields.
export const codeProjection: Projection<CodeTables> = {
  name: 'runs',
  version: 6,
  kinds: [CODE_KINDS.ran, CODE_KINDS.runImported],
  reset: async (db) => {
    await db.deleteFrom('code_runs').execute();
    await db.deleteFrom('code_outputs').execute();
  },
  apply: (db, event) => applyCodeEvent(db, event),
  forget: (db, event) =>
    event.isClearLost === true ? removeCodeRows(db, event) : applyCodeEvent(db, event),
};

type CodeDb = Transaction<CodeTables>;

async function applyCodeEvent(db: CodeDb, event: EventEnvelope): Promise<void> {
  const clear = parseRunClear(event.kind, event.clear);

  await db
    .insertInto('code_runs')
    .values({ run_id: event.subject.id, event_id: event.eventID })
    .onConflict((conflict) => conflict.doNothing())
    .execute();

  for (const fileID of clear.files) {
    await db
      .insertInto('code_outputs')
      .values({ file_id: fileID, run_id: event.subject.id, event_id: event.eventID })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
}

// Nothing says which files a run with a lost clear part wrote, so no row can be rebuilt from it.
async function removeCodeRows(db: CodeDb, event: EventEnvelope): Promise<void> {
  await db.deleteFrom('code_runs').where('event_id', '=', event.eventID).execute();
  await db.deleteFrom('code_outputs').where('event_id', '=', event.eventID).execute();
}
