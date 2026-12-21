import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CODE_KINDS } from '../constants.ts';
import type { CodeTables } from '../types.ts';

// Reads only each event's clear fields, so a rebuild gives the same rows, and forgetting an event
// removes every row it added.
export const codeProjection: Projection<CodeTables> = {
  name: 'runs',
  version: '4',
  kinds: [CODE_KINDS.ran, CODE_KINDS.runImported],
  reset: async (db) => {
    await db.deleteFrom('code_runs').execute();
    await db.deleteFrom('code_outputs').execute();
  },
  apply: (db, event) => applyCodeEvent(db, event),
  forget: (db, event) => forgetCodeEvent(db, event),
};

type CodeDb = Transaction<CodeTables>;

// The files the run wrote. A run recorded while the code feature kept its own files lists none, so
// a rebuild still reads its event.
const ranClear = z.object({ files: z.array(z.string()).default([]) });

async function applyCodeEvent(db: CodeDb, event: EventEnvelope): Promise<void> {
  const parsed = ranClear.safeParse(event.clear ?? {});

  invariant(parsed.success, () => `the code event ${event.eventID} has bad clear fields`);

  await db
    .insertInto('code_runs')
    .values({ run_id: event.subject.id, event_id: event.eventID })
    .execute();

  for (const fileID of parsed.data.files) {
    await db
      .insertInto('code_outputs')
      .values({ file_id: fileID, run_id: event.subject.id, event_id: event.eventID })
      .execute();
  }
}

async function forgetCodeEvent(db: CodeDb, event: EventEnvelope): Promise<void> {
  await db.deleteFrom('code_runs').where('event_id', '=', event.eventID).execute();
  await db.deleteFrom('code_outputs').where('event_id', '=', event.eventID).execute();
}
