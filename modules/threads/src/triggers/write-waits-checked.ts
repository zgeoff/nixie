import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import { readWaitMatch } from './read-wait-match.ts';
import type { TriggerDeps } from './types.ts';
import { writeWaitBroken } from './write-wait-broken.ts';
import { writeWaitMended } from './write-wait-mended.ts';
import { writeWaitStopped } from './write-wait-stopped.ts';

// Ends each wait past its end, keeps since when nothing offers a wait's trigger, and marks a wait
// broken once its trigger has been gone for sourceGoneMs, or once what it asks for no longer fits,
// and mends it once that fits again.
export async function writeWaitsChecked(
  tx: WriteTx<ThreadsScope>,
  deps: TriggerDeps,
  sourceGoneMs: number,
): Promise<void> {
  const offers = deps.getKnown().offers;

  const rows = await tx.db
    .selectFrom('threads_waits')
    .selectAll()
    .where('is_forgotten', '=', 0)
    .orderBy('wait_id')
    .execute();

  for (const row of rows) {
    const subject = { type: WAIT_SUBJECT_TYPE, id: row.wait_id } as const;
    const offer = offers.get(row.trigger_name);

    if (row.until_ms !== null && row.until_ms <= tx.nowMs) {
      await writeWaitStopped(tx, deps, row);

      continue;
    }

    if (offer === undefined && row.gone_since_ms === null) {
      await tx.append({ kind: WAIT_KINDS.gone, subject, clear: { goneSinceMs: tx.nowMs } });

      continue;
    }

    if (offer === undefined) {
      if (row.gone_since_ms !== null && tx.nowMs - row.gone_since_ms >= sourceGoneMs) {
        await writeWaitBroken(tx, deps, row, 'source-gone');
      }

      continue;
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
      continue;
    }

    if (offer.trigger.match.safeParse(match).success) {
      await writeWaitMended(tx, back);

      continue;
    }

    await writeWaitBroken(tx, deps, back, 'match');
  }
}
