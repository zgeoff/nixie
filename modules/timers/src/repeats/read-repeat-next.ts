import type { ReadTx } from '@heynixie/kernel';
import { pickUnhandledFire } from '../schedule/pick-unhandled-fire.ts';
import { toNormalizedSchedule } from '../schedule/to-normalized-schedule.ts';
import { readTimer } from '../timers/read-timer.ts';
import type { TimersScope } from '../types.ts';
import { readRepeat, readRepeatContent } from './read-repeat.ts';
import { readScheduleZone } from './read-schedule-zone.ts';
import type { ReadZone } from './write-repeat-armed.ts';

export interface NextTimesQuery {
  readonly key: string;
  readonly count: number;
}

export async function readRepeatNext(
  tx: ReadTx<TimersScope>,
  readZone: ReadZone,
  query: NextTimesQuery,
): Promise<readonly number[]> {
  const repeat = await readRepeat(tx.db, query.key);

  const timer =
    typeof repeat?.timer_key === 'string' ? await readTimer(tx.db, repeat.timer_key) : undefined;

  if (repeat === undefined || repeat.slot_ms === null || timer === undefined) {
    return [];
  }

  // The next time alone needs neither the schedule nor the zone.
  if (query.count <= 1) {
    return [timer.dueAtMs];
  }

  const content = await readRepeatContent(tx, repeat);
  const zone = await readScheduleZone(tx, readZone, content.schedule);

  const schedule = toNormalizedSchedule(content.schedule);
  const times = [timer.dueAtMs];

  // A zone may bring a time before a moved one, and the moved one stands for both.
  while (times.length < query.count) {
    const next = pickUnhandledFire(
      repeat.key,
      schedule,
      { afterMs: times.at(-1) ?? timer.dueAtMs, handledKey: timer.key },
      zone,
    );

    if (next === null) {
      break;
    }

    times.push(next.scheduledFor);
  }

  return times;
}
