import type { WriteTx } from '@heynixie/kernel';
import { pickDueFire } from '../schedule/pick-due-fire.ts';
import type { HandlerOutcome, SchedulingScope } from '../types.ts';
import { readRepeatContent } from './read-repeat.ts';
import type { RepeatRow } from './read-repeat.ts';
import { writeRepeatArmed } from './write-repeat-armed.ts';
import type { ReadZone } from './write-repeat-armed.ts';

export interface FiredTime {
  readonly key: string;
  readonly dueAtMs: number;
  readonly missed: number;
}

export interface RepeatDue {
  readonly repeat: RepeatRow;

  // The armed timer's time, which the user may have moved.
  readonly dueAtMs: number;
  readonly run: (fired: FiredTime) => Promise<HandlerOutcome>;
}

const DONE: HandlerOutcome = { kind: 'returned', value: { kind: 'done' } };

// Decides what the newest time that came due does: the times before it were missed, and one that is
// too late for its schedule passes in silence. Then it arms the next.
export async function runRepeatDue(
  tx: WriteTx<SchedulingScope>,
  readZone: ReadZone,
  due: RepeatDue,
): Promise<HandlerOutcome> {
  const repeat = due.repeat;

  const content = await readRepeatContent(tx, repeat);

  const zone = content.schedule.zone === 'owner' ? await readZone(tx.wired) : content.schedule.zone;

  const step = pickDueFire({
    jobID: repeat.key,
    trigger: { schedule: content.schedule },
    afterMs: repeat.after_ms,
    zone,
    nowMs: tx.nowMs,
    lastMessageAtMs: null,
  });

  // The zone moved under the timer, so its time is no longer one of the schedule's.
  if (step.kind === 'none' || step.kind === 'wait') {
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

  if (outcome.kind === 'returned' && outcome.value.kind === 'done') {
    await writeRepeatArmed(tx, readZone, {
      repeat,
      ...content,
      afterMs: step.slot.scheduledFor,
      reason: isFired ? 'fired' : 'passed',
    });
  }

  return outcome;
}
