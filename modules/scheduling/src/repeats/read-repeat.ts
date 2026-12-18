import type { JsonObject, ReadDb, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { RepeatSchedule } from '../schedule/types.ts';
import type { SchedulingScope, SchedulingTables } from '../types.ts';

export type RepeatRow = SchedulingTables['scheduling_repeats'];

export function readRepeat(
  db: ReadDb<SchedulingTables>,
  key: string,
): Promise<RepeatRow | undefined> {
  return db.selectFrom('scheduling_repeats').selectAll().where('key', '=', key).executeTakeFirst();
}

// The repeat that armed a timer, or undefined for a timer that stands alone.
export function readRepeatOfTimer(
  db: ReadDb<SchedulingTables>,
  timerKey: string,
): Promise<RepeatRow | undefined> {
  return db
    .selectFrom('scheduling_repeats')
    .selectAll()
    .where('timer_key', '=', timerKey)
    .executeTakeFirst();
}

export interface RepeatContent {
  readonly schedule: RepeatSchedule;
  readonly payload: JsonObject;
}

// Only what writeRepeatSet took is ever stored.
const storedContent = z.custom<RepeatContent>(
  (value) =>
    typeof value === 'object' && value !== null && 'schedule' in value && 'payload' in value,
);

// The table holds no schedule, because its event is what a forget erases.
export async function readRepeatContent(
  tx: ReadTx<SchedulingScope>,
  repeat: RepeatRow,
): Promise<RepeatContent> {
  const opened = await tx.readPayload(repeat.set_event_id);

  if (opened.kind !== 'present') {
    throw new Error(`the schedule of ${repeat.key} is ${opened.kind}, but its row remains`);
  }

  return storedContent.parse(opened.payload);
}
