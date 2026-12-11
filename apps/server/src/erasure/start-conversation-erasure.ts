import type { APIContext } from '@heynixie/api';
import { readCodeRunSequences } from '@heynixie/connectors/code';
import type { ErasureStart } from '@heynixie/log/erasure';
import { ErasureRefusedError, readErasures } from '@heynixie/log/erasure';
import type { LogTables, WriteTransaction } from '@heynixie/log/records';
import { writeThreadPurgeSets } from '@heynixie/memory';
import { conversationTaskID } from '@heynixie/tasks/task';

// The start transaction of a reset of the conversations. It refuses a reset that is open, and
// captures the conversation's whole thread, each code sandbox that a call on it started, and the
// purge set of every record of the thread that a memory item quotes.
export async function startConversationErasure(
  tx: WriteTransaction,
  context: APIContext,
): Promise<ErasureStart> {
  const log = { writer: { ...context.log.writer, db: tx } };

  const erasures = await readErasures(log, { kind: 'conversation', targetID: conversationTaskID });

  if (erasures.some((erasure) => !erasure.isFinished)) {
    throw new ErasureRefusedError('already_begun');
  }

  const calls = await readCodeRunSequences(tx, conversationTaskID);
  const floor = await readNextSequence(tx);
  const lastSequence = await readLastThreadSequence(tx, conversationTaskID);

  // A purge set reads the evidence of items that the purge then re-keys, so it is fixed before any
  // key goes.
  const purges = await writeThreadPurgeSets(tx, context, conversationTaskID);

  return {
    target: { kind: 'conversation', targetID: conversationTaskID, version: null },
    shortID: null,
    capture: {
      keys: { thread: conversationTaskID },
      cleanupKeys: [],
      sandboxCallIDs: calls.map(String),
      purges: purges.map((purge) => ({
        recordSequence: purge.recordSequence,
        itemIDs: [...purge.itemIDs],
      })),

      // Any task can read the thread, so the last record's forget cleans every task's session.
      sessionCause: lastSequence === null ? { sessions: 'none' } : { recordSequence: lastSequence },

      // The floor sits past the last record, so a thread that no cleanup names loses no request.
      turnInputs: { threads: [conversationTaskID], cleaned: lastSequence !== null, floor },
    },
  };
}

// The sequence that the next record takes: past the last record of the log.
async function readNextSequence(tx: WriteTransaction): Promise<number> {
  const row = await tx
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select((eb) => eb.fn.max('sequence').as('last'))
    .executeTakeFirst();

  return (row?.last ?? 0) + 1;
}

// The sequence of the last record on the thread, or null when the thread holds none.
async function readLastThreadSequence(
  tx: WriteTransaction,
  thread: string,
): Promise<number | null> {
  const row = await tx
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select((eb) => eb.fn.max('sequence').as('last'))
    .where('thread', '=', thread)
    .executeTakeFirst();

  return row?.last ?? null;
}
