import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';
import { toLastingCause } from './to-lasting-cause.ts';

// The cause without the run of any thread that follows its starter. Such a thread works for its
// starter, so what it set stands after its own run is stopped, and still ends with the starter's work.
export async function readStarterCause(
  tx: ReadTx<ThreadsScope>,
  cause: readonly SubjectRef[],
): Promise<readonly SubjectRef[]> {
  let lasting = cause;

  for (const subject of cause) {
    const thread =
      subject.type === THREAD_SUBJECT_TYPE ? await readThreadRow(tx, subject.id) : null;

    if (thread !== null && thread.followed !== null) {
      lasting = toLastingCause(lasting, thread);
    }
  }

  return lasting;
}
