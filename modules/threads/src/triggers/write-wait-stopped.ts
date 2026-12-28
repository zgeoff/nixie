import type { WriteTx } from '@heynixie/kernel';
import { OVER_UNTIL_MS, UNTOLD_UNTIL_MS, WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { readWaitMatch } from './read-wait-match.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

// Ends a wait for good, and tells the feature that offers its trigger in the same commit. While that
// feature is gone, the wait stays and hears nothing, so the feature hears of its end once it is back
// and drops its timers.
export async function writeWaitStopped(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  row: WaitRow,
): Promise<void> {
  const known = deps.getKnown();
  const offering = known.offers.get(row.trigger_name)?.offering;
  const subject = { type: WAIT_SUBJECT_TYPE, id: row.wait_id } as const;

  const isUntold =
    row.is_forgotten === 1 &&
    row.owner === 'waiter' &&
    !known.waiters.has(row.feature) &&
    (row.until_ms === null || row.until_ms > tx.nowMs || row.until_ms === UNTOLD_UNTIL_MS);

  if (row.is_forgotten === 1 && row.until_ms === UNTOLD_UNTIL_MS) {
    if (!isUntold) {
      await tx.append({ kind: WAIT_KINDS.ended, subject });
      await tx.forget(subject);
    }

    return;
  }

  await tx.withdrawQuestions(subject);

  if (offering === undefined) {
    if (!isUntold && row.until_ms !== OVER_UNTIL_MS) {
      await tx.append({ kind: WAIT_KINDS.untilSet, subject, clear: { untilMs: OVER_UNTIL_MS } });

      if (row.is_forgotten === 1) {
        await tx.forget(subject);
      }
    }

    return;
  }

  const match = await readWaitMatch(tx, row);

  const end = isUntold
    ? ({ kind: WAIT_KINDS.untilSet, subject, clear: { untilMs: UNTOLD_UNTIL_MS } } as const)
    : ({ kind: WAIT_KINDS.ended, subject } as const);

  await tx.append(end);

  // The projection replays the clear end even when erased. Leaving the event intact would
  // make a forgotten wait present again to anyone reading a reference to it.
  if (row.is_forgotten === 1) {
    await tx.forget(subject);
  }

  const onWaitStopped = offering.options.onWaitStopped;

  if (onWaitStopped === undefined) {
    return;
  }

  await offering
    .getBinding()
    .runPort(tx.wired, (own) =>
      onWaitStopped(own, { waitID: row.wait_id, on: row.trigger_name, match }),
    );
}
