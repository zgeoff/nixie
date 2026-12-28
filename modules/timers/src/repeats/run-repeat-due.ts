import type { JsonObject, WriteTx } from '@heynixie/kernel';
import { getLateLimitMs } from '../schedule/get-late-limit-ms.ts';
import type { PassReason } from '../schedule/pick-due-fire.ts';
import { toNormalizedSchedule } from '../schedule/to-normalized-schedule.ts';
import { parseSubjects } from '../timers/parse-subjects.ts';
import { readTimer } from '../timers/read-timer.ts';
import type { HandlerOutcome, TimersScope } from '../types.ts';
import { isSameSchedule } from './is-same-schedule.ts';
import type { RepeatContent } from './parse-repeat-content.ts';
import { pickRepeatStep } from './pick-repeat-step.ts';
import { readRepeat, readRepeatContent } from './read-repeat.ts';
import type { RepeatRow } from './read-repeat.ts';
import { readScheduleZone } from './read-schedule-zone.ts';
import { writeRepeatArmed } from './write-repeat-armed.ts';
import type { ReadZone } from './write-repeat-armed.ts';

interface FiredTime {
  readonly key: string;
  readonly dueAtMs: number;
  readonly payload: JsonObject;
  readonly missed: number;
}

export interface RepeatDue {
  readonly repeat: RepeatRow;

  // The armed timer's time, which the user may have moved.
  readonly dueAtMs: number;
  readonly run: (fired: FiredTime) => Promise<HandlerOutcome>;
}

export interface RepeatOutcome {
  readonly outcome: HandlerOutcome;

  // Whether this time still belongs to its schedule, though the feature may have set that schedule
  // again as it ran, under a new event.
  readonly isStillArmed: boolean;

  // The last moment the time may come, or null when it may come however late.
  readonly lastAtMs: number | null;

  // The time that came or passed, with why it passed, or null when none did.
  readonly time: {
    readonly dueAtMs: number;
    readonly missed: number;
    readonly reason: PassReason | null;
  } | null;
}

const DONE: HandlerOutcome = { kind: 'returned', value: { kind: 'done' } };

// Hands the newest time that came due to its feature, or lets it pass, then arms the next.
export async function runRepeatDue(
  tx: WriteTx<TimersScope>,
  readZone: ReadZone,
  due: RepeatDue,
): Promise<RepeatOutcome> {
  const repeat = due.repeat;

  const content = await readRepeatContent(tx, repeat);
  const zone = await readDueZone(tx, readZone, repeat, content.schedule);

  const step = pickRepeatStep({
    repeat,
    schedule: content.schedule,
    dueAtMs: due.dueAtMs,
    zone,
    nowMs: tx.nowMs,
  });

  if (step.kind === 'none') {
    await writeRepeatArmed(tx, {
      repeat,
      subjects: parseSubjects(repeat.subjects),
      ...content,
      zone,
      afterMs: Math.min(repeat.after_ms, tx.nowMs),
      handledKey: repeat.handled_key,
      reason: 'moved-zone',
    });

    return { outcome: DONE, lastAtMs: null, time: null, isStillArmed: false };
  }

  const outcome =
    step.kind === 'fire'
      ? await due.run({
          key: repeat.key,
          dueAtMs: step.dueAtMs,
          payload: content.payload,
          missed: step.missed,
        })
      : DONE;

  const time = { dueAtMs: step.dueAtMs, missed: step.missed, reason: step.reason };
  const lastAtMs = step.dueAtMs + getLateLimitMs(toNormalizedSchedule(content.schedule));

  if (outcome.kind === 'threw' || outcome.value.kind !== 'done') {
    return { outcome, lastAtMs, time, isStillArmed: true };
  }

  const armed = await readStillArmed(tx, due, content);

  if (armed !== null) {
    await writeRepeatArmed(tx, {
      repeat: armed.repeat,
      subjects: parseSubjects(armed.repeat.subjects),
      ...armed.content,
      zone,
      afterMs: step.handled.scheduledFor,
      handledKey: step.handled.dedupeKey,
      reason: step.kind === 'fire' ? 'fired' : 'passed',
    });
  }

  return { outcome, lastAtMs, time, isStillArmed: armed !== null };
}

// The zone it was last armed in stands in for the user's while that can't be read, so a due time never
// waits for it. The worker logs the failure as it looks for a change of zone.
async function readDueZone(
  tx: WriteTx<TimersScope>,
  readZone: ReadZone,
  repeat: RepeatRow,
  schedule: Parameters<typeof readScheduleZone>[2],
): Promise<string> {
  try {
    return await readScheduleZone(tx, readZone, schedule);
  } catch (error) {
    if (repeat.zone === null) {
      throw error;
    }

    return repeat.zone;
  }
}

interface StillArmed {
  readonly repeat: RepeatRow;
  readonly content: RepeatContent;
}

// The repeat while it still holds the time that came due, or null. A feature that cancelled the
// repeat, gave it another schedule or moved its time as it ran has chosen what comes next. One that
// set the same schedule for another subject has not.
async function readStillArmed(
  tx: WriteTx<TimersScope>,
  due: RepeatDue,
  before: RepeatContent,
): Promise<StillArmed | null> {
  const repeat = await readRepeat(tx.db, due.repeat.key);

  if (repeat === undefined || repeat.timer_key === null) {
    return null;
  }

  const timer = await readTimer(tx.db, repeat.timer_key);

  if (timer?.state !== 'pending' || timer.dueAtMs !== due.dueAtMs) {
    return null;
  }

  if (repeat.set_event_id === due.repeat.set_event_id) {
    return { repeat, content: before };
  }

  // Another schedule can come due at the same moment.
  const content = await readRepeatContent(tx, repeat);

  return isSameSchedule(content.schedule, before.schedule) ? { repeat, content } : null;
}
