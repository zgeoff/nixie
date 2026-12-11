import type { APIContext } from '@heynixie/api';
import { readCodeRunSequences } from '@heynixie/connectors/code';
import type { ErasureStart } from '@heynixie/log/erasure';
import { ErasureRefusedError, readErasures } from '@heynixie/log/erasure';
import type { LogTables, WriteTransaction } from '@heynixie/log/records';
import { writeThreadPurgeSets } from '@heynixie/memory';
import { conversationTaskID } from '@heynixie/tasks/task';

// The start transaction of a reset of the conversations. It refuses a reset that is open, and
// captures the conversation's whole thread, each code sandbox that a call on it started, the purge
// set of every record of the thread that a memory item quotes, and the saved requests it removes.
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
  const floor = await readFirstThreadSequence(tx);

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
      sessionCause: { sessions: 'none' },

      // Any task can read the conversation, so a request on any thread taken in from the
      // conversation's first record can hold its text.
      turnInputs: { threads: [conversationTaskID], cleaned: false, floor },
    },
  };
}

// The sequence of the conversation's first record after the last reset's boundary, because that
// reset forgot every earlier one. With no such record, the sequence that the next record takes.
async function readFirstThreadSequence(tx: WriteTransaction): Promise<number> {
  const db = tx.$extendTables<LogTables>();

  const boundary = await db
    .selectFrom('records')
    .select((eb) => eb.fn.max('sequence').as('last'))
    .where('kind', '=', 'log_reset')
    .executeTakeFirst();

  const first = await db
    .selectFrom('records')
    .select((eb) => eb.fn.min('sequence').as('first'))
    .where('thread', '=', conversationTaskID)
    .where('sequence', '>', boundary?.last ?? 0)
    .executeTakeFirst();

  if (first?.first !== null && first?.first !== undefined) {
    return first.first;
  }

  const last = await db
    .selectFrom('records')
    .select((eb) => eb.fn.max('sequence').as('last'))
    .executeTakeFirst();

  return (last?.last ?? 0) + 1;
}
