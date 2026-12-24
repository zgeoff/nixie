import type { ReadTx } from '@heynixie/kernel';
import type { RepeatSchedule } from '../schedule/types.ts';
import type { TimersScope } from '../types.ts';
import type { ReadZone } from './write-repeat-armed.ts';

// The IANA zone that a schedule reads in now: its own, or the user's.
export function readScheduleZone(
  tx: ReadTx<TimersScope>,
  readZone: ReadZone,
  schedule: RepeatSchedule,
): Promise<string> {
  return schedule.zone === 'owner' ? readZone(tx.wired) : Promise.resolve(schedule.zone);
}
