import type { WorkerContext } from '@heynixie/kernel';
import { writeTimerCancel } from '../timers/write-timer-cancel.ts';
import type { TimersScope } from '../types.ts';
import { readRepeatContent } from './read-repeat.ts';
import { writeRepeatArmed } from './write-repeat-armed.ts';
import type { ReadZone } from './write-repeat-armed.ts';

// Arms each repeat in the user's zone again once that zone changes, so 09:00 stays 09:00 where the
// user is now. A time the user moved stays where they put it.
export async function runZoneChange(
  context: WorkerContext<TimersScope>,
  readZone: ReadZone,
): Promise<void> {
  const isMoved = await context.read(async (tx) => {
    const zones = await tx.db
      .selectFrom('timers_repeats')
      .select('zone')
      .where('zone', 'is not', null)
      .where('is_postponed', '=', 0)
      .distinct()
      .execute();

    const zone = zones.length === 0 ? null : await readZone(tx.wired);

    return zones.some((row) => row.zone !== zone);
  });

  if (!isMoved) {
    return;
  }

  await context.write(async (tx) => {
    const zone = await readZone(tx.wired);

    const moved = await tx.db
      .selectFrom('timers_repeats')
      .selectAll()
      .where('zone', 'is not', null)
      .where('zone', '!=', zone)
      .where('is_postponed', '=', 0)
      .execute();

    for (const repeat of moved) {
      if (repeat.timer_key !== null) {
        await writeTimerCancel(tx, repeat.timer_key);
      }

      await writeRepeatArmed(tx, readZone, {
        repeat,
        ...(await readRepeatContent(tx, repeat)),

        // A skip counts from a time still ahead, and another zone may bring one before it.
        afterMs: Math.min(repeat.after_ms, tx.nowMs),
        handledKey: repeat.handled_key,
        reason: 'moved-zone',
      });
    }
  });
}
