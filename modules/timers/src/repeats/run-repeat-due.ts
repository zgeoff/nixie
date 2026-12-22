import type { WriteTx } from '@heynixie/kernel';
import { readTimer } from '../timers/read-timer.ts';
import type { HandlerOutcome, TimersScope } from '../types.ts';
import { pickRepeatStep } from './pick-repeat-step.ts';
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

// Hands the newest time that came due to its feature, or lets it pass, then arms the next.
export async function runRepeatDue(
  tx: WriteTx<TimersScope>,
  readZone: ReadZone,
  due: RepeatDue,
): Promise<HandlerOutcome> {
  const repeat = due.repeat;

  const content = await readRepeatContent(tx, repeat);

  const zone = content.schedule.zone === 'owner' ? await readZone(tx.wired) : content.schedule.zone;

  const step = pickRepeatStep({
    repeat,
    schedule: content.schedule,
    dueAtMs: due.dueAtMs,
    zone,
    nowMs: tx.nowMs,
  });

  if (step.kind === 'none') {
    await writeRepeatArmed(tx, readZone, {
      repeat,
      ...content,
      afterMs: Math.min(repeat.after_ms, tx.nowMs),
      handledKey: repeat.handled_key,
      reason: 'moved-zone',
    });

    return DONE;
  }

  const outcome =
    step.kind === 'fire'
      ? await due.run({ key: repeat.key, dueAtMs: step.dueAtMs, missed: step.missed })
      : DONE;

  if (outcome.kind === 'threw' || outcome.value.kind === 'retry') {
    return outcome;
  }

  const isStillArmed = await probeStillArmed(tx, due);

  if (isStillArmed) {
    await writeRepeatArmed(tx, readZone, {
      repeat,
      ...content,
      afterMs: step.handled.scheduledFor,
      handledKey: step.handled.dedupeKey,
      reason: step.kind === 'fire' ? 'fired' : 'passed',
    });
  }

  return outcome;
}

// Whether the repeat still holds the timer that came due. A feature that cancelled the repeat, set it
// again or moved its time as it ran has chosen what comes next.
async function probeStillArmed(tx: WriteTx<TimersScope>, due: RepeatDue): Promise<boolean> {
  const repeat = await readRepeat(tx.db, due.repeat.key);

  const timer =
    typeof repeat?.timer_key === 'string' ? await readTimer(tx.db, repeat.timer_key) : undefined;

  return timer?.setEventID === due.setEventID;
}
