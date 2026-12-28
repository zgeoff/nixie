import type { WriteTx } from '@heynixie/kernel';
import {
  ENDED_WAIT_KEPT_MS,
  UNTOLD_UNTIL_MS,
  WAIT_KINDS,
  WAIT_SUBJECT_TYPE,
} from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { readStandingWait } from './read-standing-wait.ts';
import { readWaitMatch } from './read-wait-match.ts';
import type { TriggerDeps } from './types.ts';
import { writeWaitBroken } from './write-wait-broken.ts';
import { writeWaitMended } from './write-wait-mended.ts';
import { writeWaitStopped } from './write-wait-stopped.ts';

// Ends a wait that was forgotten, and one past its end by so long that no late news is expected. One
// that stands breaks once nothing has offered its trigger for sourceGoneMs, or once what it asks for
// no longer fits, and mends once it fits again.
export async function writeWaitChecked(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  waitID: string,
  sourceGoneMs: number,
): Promise<void> {
  const row = await tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('wait_id', '=', waitID)
    .executeTakeFirst();

  if (row === undefined) {
    return;
  }

  const offer = deps.getKnown().offers.get(row.trigger_name);

  if (row.is_forgotten === 1) {
    // A new wait can already stand under this key. The old source still needs to stop its timers.
    if (row.owner === 'waiter' && (await readStandingWait(tx, row)) === null) {
      const waiting = row.until_ms === UNTOLD_UNTIL_MS ? { ...row, until_ms: null } : row;

      await writeWaitBroken(tx, deps, waiting, 'forgotten');
    }

    await writeWaitStopped(tx, deps, row);

    return;
  }

  if (row.until_ms !== null && row.until_ms <= tx.nowMs) {
    if (tx.nowMs - row.until_ms >= ENDED_WAIT_KEPT_MS) {
      await writeWaitStopped(tx, deps, row);
    }

    return;
  }

  const subject = { type: WAIT_SUBJECT_TYPE, id: row.wait_id } as const;

  if (offer === undefined && row.gone_since_ms === null) {
    await tx.append({ kind: WAIT_KINDS.gone, subject, clear: { goneSinceMs: tx.nowMs } });

    return;
  }

  if (offer === undefined) {
    if (row.gone_since_ms !== null && tx.nowMs - row.gone_since_ms >= sourceGoneMs) {
      await writeWaitBroken(tx, deps, row, 'source-gone');
    }

    return;
  }

  if (row.gone_since_ms !== null) {
    await tx.append({ kind: WAIT_KINDS.gone, subject, clear: { goneSinceMs: null } });
  }

  // The source is back, which cleared a mark its going left.
  const back = {
    ...row,
    gone_since_ms: null,
    broken: row.broken === 'source-gone' ? null : row.broken,
  };

  const match = await readWaitMatch(tx, back);

  if (match === undefined) {
    return;
  }

  if (offer.trigger.match.safeParse(match).success) {
    await writeWaitMended(tx, back);

    return;
  }

  await writeWaitBroken(tx, deps, back, 'match');
}
