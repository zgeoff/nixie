import type { JsonObject, WiredRead, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { repeatEventKinds, repeatSubjectType } from '../constants.ts';
import { pickScheduleFire } from '../schedule/pick-next-fire.ts';
import { pickUnhandledFire } from '../schedule/pick-unhandled-fire.ts';
import { toNormalizedSchedule } from '../schedule/to-normalized-schedule.ts';
import type { RepeatSchedule } from '../schedule/types.ts';
import { buildTimerReferences } from '../timers/build-timer-references.ts';
import { readTimer } from '../timers/read-timer.ts';
import { writeTimerSet } from '../timers/write-timer-set.ts';
import type { NextTime, TimersScope } from '../types.ts';
import type { RepeatRow } from './read-repeat.ts';

export type ReadZone = (wired: WiredRead) => Promise<string>;

export interface Arming {
  readonly repeat: Pick<RepeatRow, 'key' | 'topic' | 'copies_type' | 'copies_id'>;
  readonly schedule: RepeatSchedule;
  readonly payload: JsonObject;

  // The next time comes after this one, and after the local date and time in this key.
  readonly afterMs: number;
  readonly handledKey: string | null;

  // Why it arms, for activity.
  readonly reason: 'set' | 'fired' | 'passed' | 'skipped' | 'moved-zone';
}

// A move to an earlier zone repeats at most one local day, which holds this many five-minute times.
const MAX_FIRED_TIMES = 300;

// Arms the timer of a repeat's next time. Its key is the local date and time, so a day that a move
// between zones repeats comes once.
export async function writeRepeatArmed(
  tx: WriteTx<TimersScope>,
  readZone: ReadZone,
  arming: Arming,
): Promise<NextTime> {
  const repeat = arming.repeat;
  const followsUser = arming.schedule.zone === 'owner';
  const zone = followsUser ? await readZone(tx.wired) : arming.schedule.zone;
  const schedule = toNormalizedSchedule(arming.schedule);
  let next = pickUnhandledFire(repeat.key, schedule, arming, zone);

  for (let tried = 0; next !== null; tried += 1) {
    invariant(tried < MAX_FIRED_TIMES, () => `${repeat.key} found only times already handled`);

    const timer = await readTimer(tx.db, next.dedupeKey);

    if (timer?.state !== 'fired') {
      break;
    }

    next = pickScheduleFire(repeat.key, schedule, next.scheduledFor, zone);
  }

  const copies =
    repeat.copies_type === null || repeat.copies_id === null
      ? null
      : { type: repeat.copies_type, id: repeat.copies_id };

  if (next !== null) {
    await writeTimerSet(tx, {
      key: next.dedupeKey,
      topic: repeat.topic,
      dueAtMs: next.scheduledFor,
      payload: arming.payload,
      ...(copies === null ? {} : { copies }),
    });
  }

  await tx.append({
    kind: repeatEventKinds.armed,
    subject: { type: repeatSubjectType, id: repeat.key },
    references: buildTimerReferences(copies),
    clear: {
      afterMs: arming.afterMs,
      handledKey: arming.handledKey,
      slotMs: next?.scheduledFor ?? null,
      timerKey: next?.dedupeKey ?? null,
      zone: followsUser ? zone : null,
      isPostponed: false,
      reason: arming.reason,
    },
  });

  return { nextAtMs: next?.scheduledFor ?? null };
}
