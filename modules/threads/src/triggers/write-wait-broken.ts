import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope, WaitBreak } from '../types.ts';
import { readWaitHearers } from './read-wait-hearers.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

type BrokenWait = Pick<
  WaitRow,
  'wait_id' | 'broken' | 'thread_id' | 'target_id' | 'agent_id' | 'trigger_name' | 'until_ms'
>;

// Tells the threads the wait would wake that it can no longer fire, then marks it, once until it
// mends. Nobody waits for more from a wait past its end, so nobody is told of it.
export async function writeWaitBroken(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'tellBroken' | 'getKnown' | 'targets'>,
  row: BrokenWait,
  reason: WaitBreak,
): Promise<void> {
  if (row.until_ms !== null && row.until_ms <= tx.nowMs) {
    return;
  }

  if (row.broken !== null) {
    return;
  }

  for (const threadID of await readWaitHearers(tx, deps, row, [])) {
    await deps.tellBroken(tx.wired, threadID, {
      waitID: row.wait_id,
      on: row.trigger_name,
      reason,
    });
  }

  await tx.append({
    kind: WAIT_KINDS.broken,
    subject: { type: WAIT_SUBJECT_TYPE, id: row.wait_id },
    clear: { reason },
  });
}
