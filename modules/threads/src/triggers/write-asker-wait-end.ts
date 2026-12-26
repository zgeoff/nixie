import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { readStandingWait } from './read-standing-wait.ts';

// Gives the wait that a feature set for an asker its end. It does nothing when none stands.
export async function writeAskerWaitEnd(
  tx: WriteTx<ThreadsScope>,
  feature: string,
  key: string,
  untilMs: number,
): Promise<void> {
  const row = await readStandingWait(tx, { owner: 'asker', feature, key });

  if (row !== null) {
    await tx.append({
      kind: WAIT_KINDS.untilSet,
      subject: { type: WAIT_SUBJECT_TYPE, id: row.wait_id },
      clear: { untilMs },
    });
  }
}
