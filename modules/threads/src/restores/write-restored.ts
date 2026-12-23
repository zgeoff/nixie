import type { ReadTx, WriteTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { RESTORE_SUBJECT_TYPE, THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { RESTORED_THREADS } from '../state/thread-schemas.ts';
import type { ThreadsScope } from '../types.ts';

// Lists the threads that a restore cut in the middle of something, once for each copy. A start cut
// before it ended runs this again.
export async function writeRestored(tx: WriteTx<ThreadsScope>): Promise<void> {
  const holds = await tx.readHolds();

  const copy = holds.map((hold) => hold.reason).find((reason) => reason.kind === 'restored');

  if (copy === undefined) {
    return;
  }

  const known = await tx.db
    .selectFrom('threads_restored')
    .select('copy_id')
    .where('copy_id', '=', copy.copyID)
    .executeTakeFirst();

  if (known !== undefined) {
    return;
  }

  const threads = await readCutThreads(tx);

  await tx.append({
    kind: THREAD_KINDS.restored,
    subject: { type: RESTORE_SUBJECT_TYPE, id: copy.copyID },
    clear: { copiedAtMs: copy.takenAtMs, threads },
  });
}

async function readCutThreads(tx: ReadTx<ThreadsScope>): Promise<z.infer<typeof RESTORED_THREADS>> {
  const openActions = await tx.readOpenActionCounts(THREAD_SUBJECT_TYPE);

  const rows = await tx.db
    .selectFrom('threads_threads')
    .select(['thread_id', 'kind', 'run_id', 'is_stepping', 'is_turn_open', 'woken_by'])
    .orderBy('thread_id')
    .execute();

  return rows
    .map((row) => ({
      threadID: row.thread_id,
      kind: row.kind,
      hasOpenRun: row.run_id !== null,

      // A step says what woke it as it begins, before it takes anything. A turn that waits to go on is
      // as open as one that a step was in.
      hasOpenStep: row.is_stepping === 1 || row.is_turn_open === 1 || row.woken_by !== null,
      openActions: openActions.get(row.thread_id) ?? 0,
    }))
    .filter((thread) => thread.hasOpenRun || thread.hasOpenStep || thread.openActions > 0);
}
