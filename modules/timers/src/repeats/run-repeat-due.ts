import type { WriteTx } from '@heynixie/kernel';
import { pickDueFire } from '../schedule/pick-due-fire.ts';
import { readTimer } from '../timers/read-timer.ts';
import type { HandlerOutcome, TimersScope } from '../types.ts';
import { readRepeat, readRepeatContent } from './read-repeat.ts';
import type { RepeatRow } from './read-repeat.ts';
import { writeRepeatArmed } from './write-repeat-armed.ts';
import type { ReadZone } from './write-repeat-armed.ts';

interface FiredTime {
  readonly key: string;
  readonly dueAtMs: number;
  readonly missed: number;
}

export interface RepeatDue {
  readonly repeat: RepeatRow;

  // The armed timer's time, which the user may have moved.
  readonly dueAtMs: number;

  // The event that armed it, which tells whether the feature changed the repeat as it ran.
  readonly setEventID: string;
  readonly run: (fired: FiredTime) => Promise<HandlerOutcome>;
}

const DONE: HandlerOutcome = { kind: 'returned', value: { kind: 'done' } };

// Decides what the newest time that came due does: the times before it were missed, and one that is
// too late for its schedule passes in silence. Then it arms the next.
export async function runRepeatDue(
  tx: WriteTx<TimersScope>,
  readZone: ReadZone,
  due: RepeatDue,
): Promise<HandlerOutcome> {
  const repeat = due.repeat;

  const content = await readRepeatContent(tx, repeat);

  const zone = content.schedule.zone === 'owner' ? await readZone(tx.wired) : content.schedule.zone;

  const step = pickDueFire({
    key: repeat.key,
    timing: { schedule: content.schedule },
    afterMs: pickCountedFromMs(repeat),
    zone,
    nowMs: tx.nowMs,
  });

  // The zone moved under the timer, so its time is no longer one of the schedule's.
  if (step.kind === 'none') {
    await writeRepeatArmed(tx, readZone, {
      repeat,
      ...content,
      afterMs: repeat.after_ms,
      reason: 'moved-zone',
    });

    return DONE;
  }

  // A time the user moved comes however late, until the one after it is due.
  const isPostponed = repeat.is_postponed === 1 && step.slot.scheduledFor === repeat.slot_ms;
  const isFired = step.kind === 'fire' || isPostponed;

  const outcome = isFired
    ? await due.run({
        key: repeat.key,
        dueAtMs: isPostponed ? due.dueAtMs : step.slot.scheduledFor,
        missed: step.missedCount,
      })
    : DONE;

  if (outcome.kind === 'threw' || outcome.value.kind === 'retry') {
    return outcome;
  }

  const isStillArmed = await probeStillArmed(tx, due);

  if (isStillArmed) {
    await writeRepeatArmed(tx, readZone, {
      repeat,
      ...content,
      afterMs: step.slot.scheduledFor,
      reason: isFired ? 'fired' : 'passed',
    });
  }

  return outcome;
}

// Arming passed over each time before the armed one, such as a local date that fired in another zone,
// so none of them was missed. A time the user moved stays when the zone changes, and then the armed
// time is one of the old zone's.
function pickCountedFromMs(repeat: RepeatRow): number {
  return repeat.slot_ms === null || repeat.is_postponed === 1
    ? repeat.after_ms
    : repeat.slot_ms - 1;
}

// Whether the repeat still holds the timer that came due. A feature that cancelled the repeat, set it
// again or moved its time as it ran has chosen what comes next.
async function probeStillArmed(tx: WriteTx<TimersScope>, due: RepeatDue): Promise<boolean> {
  const repeat = await readRepeat(tx.db, due.repeat.key);

  const timer =
    typeof repeat?.timer_key === 'string' ? await readTimer(tx.db, repeat.timer_key) : undefined;

  return timer?.setEventID === due.setEventID;
}
