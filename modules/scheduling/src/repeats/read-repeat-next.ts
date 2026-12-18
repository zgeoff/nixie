import type { ReadTx } from '@heynixie/kernel';
import { collectNextFires } from '../schedule/collect-next-fires.ts';
import { readTimer } from '../timers/read-timer.ts';
import type { SchedulingScope } from '../types.ts';
import { readRepeat, readRepeatContent } from './read-repeat.ts';
import type { ReadZone } from './write-repeat-armed.ts';

export interface NextTimesQuery {
  readonly key: string;
  readonly count: number;
}

export async function readRepeatNext(
  tx: ReadTx<SchedulingScope>,
  readZone: ReadZone,
  query: NextTimesQuery,
): Promise<readonly number[]> {
  const repeat = await readRepeat(tx.db, query.key);

  const timer =
    typeof repeat?.timer_key === 'string' ? await readTimer(tx.db, repeat.timer_key) : undefined;

  if (repeat === undefined || repeat.slot_ms === null || timer === undefined) {
    return [];
  }

  const content = await readRepeatContent(tx, repeat);

  const zone = content.schedule.zone === 'owner' ? await readZone(tx.wired) : content.schedule.zone;

  const later = collectNextFires(
    repeat.key,
    { schedule: content.schedule },
    { afterMs: repeat.slot_ms, zone, count: query.count - 1 },
  );

  return [timer.dueAtMs, ...later.map((fire) => fire.scheduledFor)];
}
