import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { CODING_KINDS } from '../constants.ts';
import { CODING_CLEARS } from '../record/coding-clears.ts';
import type { CodingTables } from '../types.ts';

const KINDS = [CODING_KINDS.steered, CODING_KINDS.messageSent, CODING_KINDS.told] as const;

// How often in a row a session woke a thread that wrote to it. What you write to the session starts
// each count again.
export const roundsProjection: Projection<CodingTables> = {
  name: 'rounds',
  version: 1,
  kinds: KINDS,
  reset: async (db) => {
    await db.deleteFrom('coding_rounds').execute();
  },
  apply: async (db, event) => {
    const sessionID = event.subject.id;

    await match(event.kind)
      .with(CODING_KINDS.steered, CODING_KINDS.messageSent, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        await applyWritten(db, sessionID, clear.threadID);
      })
      .with(CODING_KINDS.told, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        if (clear.threadID === null || clear.rounds === null) {
          return;
        }

        const row = {
          rounds: clear.rounds.count,
          message_id: clear.rounds.messageID,
          has_written: 0,
        } as const;

        await db
          .insertInto('coding_rounds')
          .values({ session_id: sessionID, thread_id: clear.threadID, ...row })
          .onConflict((conflict) => conflict.columns(['session_id', 'thread_id']).doUpdateSet(row))
          .execute();
      })
      .otherwise(() => Promise.resolve());
  },
  forget: async (db, event) => {
    await db.deleteFrom('coding_rounds').where('session_id', '=', event.subject.id).execute();
  },
};

async function applyWritten(
  db: Transaction<CodingTables>,
  sessionID: string,
  threadID: string | null,
): Promise<void> {
  if (threadID === null) {
    await db
      .updateTable('coding_rounds')
      .set({ rounds: 0 })
      .where('session_id', '=', sessionID)
      .execute();

    return;
  }

  await db
    .insertInto('coding_rounds')
    .values({
      session_id: sessionID,
      thread_id: threadID,
      rounds: 0,
      message_id: null,
      has_written: 1,
    })
    .onConflict((conflict) =>
      conflict.columns(['session_id', 'thread_id']).doUpdateSet({ has_written: 1 }),
    )
    .execute();
}
