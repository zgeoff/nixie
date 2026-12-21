import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { readWaitMatch } from './read-wait-match.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

// Ends a wait, and tells the feature that offers its trigger in the same commit. A feature that has
// gone hears nothing. A wait whose match was forgotten tells nothing either, since the feature can't
// know what it asked for.
export async function writeWaitStopped(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  row: WaitRow,
): Promise<void> {
  const match = await readWaitMatch(tx, row);

  await tx.append({
    kind: WAIT_KINDS.ended,
    subject: { type: WAIT_SUBJECT_TYPE, id: row.wait_id },
  });

  const offering = deps.getKnown().offers.get(row.trigger_name)?.offering;
  const onWaitStopped = offering?.options.onWaitStopped;

  if (offering === undefined || onWaitStopped === undefined || match === undefined) {
    return;
  }

  await offering
    .getBinding()
    .runPort(tx.wired, (own) =>
      onWaitStopped(own, { waitID: row.wait_id, on: row.trigger_name, match }),
    );
}
