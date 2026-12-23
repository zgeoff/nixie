import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { readWaitMatch } from './read-wait-match.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

// Ends a wait for good, and tells the feature that offers its trigger in the same commit. A feature that has
// gone hears nothing. A forgotten wait, which nothing hears by, stays until its feature is back, so
// the feature still drops its timers.
export async function writeWaitStopped(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  row: WaitRow,
): Promise<void> {
  const offering = deps.getKnown().offers.get(row.trigger_name)?.offering;

  if (offering === undefined && row.is_forgotten === 1) {
    return;
  }

  const match = await readWaitMatch(tx, row);

  await tx.append({
    kind: WAIT_KINDS.ended,
    subject: { type: WAIT_SUBJECT_TYPE, id: row.wait_id },
  });

  const onWaitStopped = offering?.options.onWaitStopped;

  if (offering === undefined || onWaitStopped === undefined) {
    return;
  }

  await offering
    .getBinding()
    .runPort(tx.wired, (own) =>
      onWaitStopped(own, { waitID: row.wait_id, on: row.trigger_name, match }),
    );
}
