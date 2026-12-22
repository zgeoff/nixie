import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { repeatEventKinds, repeatSubjectType } from '../constants.ts';
import { buildTimerReferences } from '../timers/build-timer-references.ts';
import { readTimer } from '../timers/read-timer.ts';
import { writeTimerSet } from '../timers/write-timer-set.ts';
import type { PostponeResult, TimersScope } from '../types.ts';
import { readPostponeRefusal } from './read-postpone-refusal.ts';
import type { Postponement } from './read-postpone-refusal.ts';
import { readRepeat, readRepeatContent } from './read-repeat.ts';
import type { ReadZone } from './write-repeat-armed.ts';

export async function writeRepeatPostponed(
  tx: WriteTx<TimersScope>,
  readZone: ReadZone,
  postponement: Postponement,
): Promise<PostponeResult> {
  const refusal = await readPostponeRefusal(tx, readZone, postponement);

  if (refusal !== null) {
    return refusal;
  }

  const repeat = await readRepeat(tx.db, postponement.key);

  const timer =
    typeof repeat?.timer_key === 'string' ? await readTimer(tx.db, repeat.timer_key) : undefined;

  invariant(repeat !== undefined && timer !== undefined, 'a time that may move has its timer');

  const content = await readRepeatContent(tx, repeat);

  await writeTimerSet(tx, {
    key: timer.key,
    topic: repeat.topic,
    dueAtMs: postponement.untilMs,
    payload: content.payload,
    ...(timer.copies === null ? {} : { copies: timer.copies }),
  });

  await tx.append({
    kind: repeatEventKinds.armed,
    subject: { type: repeatSubjectType, id: repeat.key },
    references: buildTimerReferences(timer.copies),
    clear: {
      afterMs: repeat.after_ms,
      handledKey: repeat.handled_key,
      slotMs: repeat.slot_ms,
      timerKey: repeat.timer_key,
      zone: repeat.zone,
      isPostponed: true,
      reason: 'postponed',
    },
  });

  return { kind: 'postponed' };
}
