import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { readTimerRow } from '../state/read-timer-row.ts';
import type { TimeScope } from '../types.ts';
import type { MovePorts } from './types.ts';

export const targetRefusalSchema = z.strictObject({
  kind: z.enum(['unknown-wait', 'not-repeating', 'no-next-time']),
  sentence: z.string(),
});

export type TargetRefusal = z.infer<typeof targetRefusalSchema>;

export type MovedTimer =
  | { readonly kind: 'found'; readonly timerKey: string }
  | { readonly kind: 'refused'; readonly refusal: TargetRefusal };

export const NO_NEXT_TIME: TargetRefusal = {
  kind: 'no-next-time',
  sentence: 'That trigger has no next time to change.',
};

// The timer whose next time a skip or a postponement moves, or the refusal to hand back. A wait that
// whoever acts may not stop reads as one that isn't there.
export async function readMovedTimer(
  tx: ReadTx<TimeScope>,
  ports: MovePorts,
  waitID: string,
  by: Pick<ActionOrigin, 'actor' | 'cause' | 'mayUse'>,
): Promise<MovedTimer> {
  if (!(await ports.mayStop(tx.wired, waitID, by))) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'unknown-wait',
        sentence: 'No trigger for a time that you may change has that ID.',
      },
    };
  }

  const row = await readTimerRow(tx, waitID);

  if (row?.name === 'at') {
    return {
      kind: 'refused',
      refusal: {
        kind: 'not-repeating',
        sentence:
          'That trigger is for one time. To move it, set a new trigger and stop this one. To drop it, stop it.',
      },
    };
  }

  const next = row === undefined ? [] : await ports.due.readNext(tx.wired, row.timer_key, 1);

  return row === undefined || next.length === 0
    ? { kind: 'refused', refusal: NO_NEXT_TIME }
    : { kind: 'found', timerKey: row.timer_key };
}
