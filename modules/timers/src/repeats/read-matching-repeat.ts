import type { ReadTx } from '@heynixie/kernel';
import { toFilledSchedule } from '../schedule/to-filled-schedule.ts';
import type { RepeatSchedule } from '../schedule/types.ts';
import type { TimersScope } from '../types.ts';
import { isSameSchedule } from './is-same-schedule.ts';
import type { RepeatContent } from './parse-repeat-content.ts';
import { readRepeatContentIfWhole } from './read-repeat.ts';
import type { RepeatRow } from './read-repeat.ts';

export async function readMatchingRepeat(
  tx: ReadTx<TimersScope>,
  existing: RepeatRow | undefined,
  schedule: RepeatSchedule,
): Promise<RepeatContent | null> {
  const kept = existing === undefined ? null : await readRepeatContentIfWhole(tx, existing);

  if (kept === null) {
    return null;
  }

  const asked = toFilledSchedule(schedule, kept.schedule.repeat.starts ?? '');

  return isSameSchedule(asked, kept.schedule) ? kept : null;
}
