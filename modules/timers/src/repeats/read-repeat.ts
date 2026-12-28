import type { ReadDb, ReadTx } from '@heynixie/kernel';
import type { TimersScope, TimersTables } from '../types.ts';
import { parseRepeatContent } from './parse-repeat-content.ts';
import type { RepeatContent } from './parse-repeat-content.ts';

export type RepeatRow = TimersTables['timers_repeats'];

export function readRepeat(db: ReadDb<TimersTables>, key: string): Promise<RepeatRow | undefined> {
  return db.selectFrom('timers_repeats').selectAll().where('key', '=', key).executeTakeFirst();
}

// The repeat that armed a timer, or undefined for a timer that stands alone.
export function readRepeatOfTimer(
  db: ReadDb<TimersTables>,
  timerKey: string,
): Promise<RepeatRow | undefined> {
  return db
    .selectFrom('timers_repeats')
    .selectAll()
    .where('timer_key', '=', timerKey)
    .executeTakeFirst();
}

// null for a schedule that was erased or damaged, which a new one may replace.
export async function readRepeatContentIfWhole(
  tx: ReadTx<TimersScope>,
  repeat: RepeatRow,
): Promise<RepeatContent | null> {
  const opened = await tx.readPayload(repeat.set_event_id);

  return opened.kind === 'present' ? parseRepeatContent(opened.payload) : null;
}

// The schedule stays in the sealed event. Cancelling the repeat removes its row.
export async function readRepeatContent(
  tx: ReadTx<TimersScope>,
  repeat: RepeatRow,
): Promise<RepeatContent> {
  const opened = await tx.readPayload(repeat.set_event_id);

  if (opened.kind !== 'present') {
    throw new Error(`the schedule of ${repeat.key} is ${opened.kind}, but its row remains`);
  }

  return parseRepeatContent(opened.payload);
}
